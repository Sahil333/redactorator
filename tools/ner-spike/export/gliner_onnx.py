"""GLiNER2-PII as one ONNX graph, with the library's own pre- and post-processing around it.

The graph holds only the tensor computation of the entity path of `gliner2` 2.2.0 (span
architecture): the mDeBERTa encoder, the gather of word and label vectors, the count head, the
count-aware label queries and the span scorer. Everything before it (word splitting, prompt
layout, tokenisation, index building) and after it (sigmoid, threshold, overlap removal, mapping
to characters) is the library's own code, called unchanged:

- inputs come from `SchemaTransformer.collate_fn_inference` (through the library's
  `ExtractorCollator`), read off the `PreprocessedBatch` by `graph_feed`;
- outputs go back into `ExtractorRuntimeMixin._extract_sample`, the same decoder the PyTorch
  model calls on CPU.

Graph inputs (all int64):
  input_ids      [B, T]  subword ids, 0-padded             (batch.input_ids)
  attention_mask [B, T]  1 for real subwords                (batch.attention_mask)
  word_index     [B, L]  first-subword position of each text word, 0-padded (batch.text_word_indices)
  word_count     [B]     words per row                      (batch.text_word_counts)
  label_index    [B, Q]  position of each [E] marker        (batch.schema_special_indices[i][0][1:])
  prompt_index   [B]     position of the [P] marker         (batch.schema_special_indices[i][0][0])
  span_widths    [K]     0..max_width-1; K sets max_width (8 as trained, 12 to try longer spans)
Graph outputs (float32):
  span_logits    [B, Q, L, K]  raw span logits, -inf where start+width >= word_count
  count_logits   [B, 20]       count head; argmax 0 means the library returns no entities
"""

from __future__ import annotations

import os

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

DATA = Path(os.environ.get("REDACTORATOR_DATA", Path.home() / "redactorator-data" / "phase-6"))
REVISION = "1cb4166094dc58fa8d836429f060d6c95f62b495"
MODEL_DIR = DATA / "models" / "gliner2-pii" / REVISION
ONNX_DIR = DATA / "models" / "onnx"
FILES = {"fp32": "gliner2-pii.fp32.onnx", "fp16": "gliner2-pii.fp16.onnx", "int8": "gliner2-pii.int8.onnx", "int8pc": "gliner2-pii.int8-per-channel.onnx",
         # export/variants.py
         "fp16w": "gliner2-pii.fp16w.onnx", "int8w": "gliner2-pii.int8w.onnx",
         "fp16mix": "gliner2-pii.fp16mix.onnx", "fp16mixln": "gliner2-pii.fp16mixln.onnx",
         "fp16head": "gliner2-pii.fp16head.onnx",
         "fp16emb": "gliner2-pii.fp16emb.onnx", "int8emb": "gliner2-pii.int8emb.onnx",
         "int8embort": "gliner2-pii.int8emb.ort"}  # ORT format, see README "Memory options"
INPUTS = ("input_ids", "attention_mask", "word_index", "word_count", "label_index", "prompt_index", "span_widths")
OUTPUTS = ("span_logits", "count_logits")
# The label lists, in the order the harness's PyTorch adapter gives them to the model (order
# changes the prompt, so parity and bench use the same order as the accuracy run).
from harness.adapters.gliner2_pii import LABEL_SETS as _HARNESS_SETS  # noqa: E402

LABEL_SETS = {name: [label for group in _HARNESS_SETS[name].values() for label in group] for name in ("small", "trained42", "trained42org")}
TRAINED42 = LABEL_SETS["trained42"]
assert len(TRAINED42) == 42 == len(set(TRAINED42))


def load_torch_model(model_dir: Path = MODEL_DIR):
    """The authors' model, as the library loads it (CPU, fp32, eval)."""
    from gliner2 import GLiNER2

    model = GLiNER2.from_pretrained(str(model_dir), map_location="cpu")
    model.eval()
    return model


def set_torch_max_width(model, max_width: int) -> None:
    """No weight depends on max_width; the library reads it from these two attributes."""
    model.max_width = max_width
    model.span_rep.span_rep_layer.max_width = max_width


def load_processor(model_dir: Path = MODEL_DIR):
    """The library's preprocessor without the weights: what `from_pretrained` builds."""
    from gliner2.configuration import ExtractorConfig
    from gliner2.models.base import load_extractor_tokenizer
    from gliner2.processor import SchemaTransformer

    config = ExtractorConfig.from_pretrained(str(model_dir / "config.json"))
    return SchemaTransformer(tokenizer=load_extractor_tokenizer(str(model_dir)), token_pooling=config.token_pooling)


class SpanGraph(torch.nn.Module):
    """The exported computation. Same modules and weights as the library's model."""

    def __init__(self, model):
        super().__init__()
        self.encoder = model.encoder
        self.marker = model.span_rep.span_rep_layer  # SpanMarkerV0
        self.count_pred = model.count_pred
        self.count_embed = model.count_embed  # CountLSTM

    def forward(self, input_ids, attention_mask, word_index, word_count, label_index, prompt_index, span_widths):
        h = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state  # B,T,H
        hidden = h.shape[2]
        words = torch.gather(h, 1, word_index.unsqueeze(-1).expand(-1, -1, hidden))  # B,L,H
        labels = torch.gather(h, 1, label_index.unsqueeze(-1).expand(-1, -1, hidden))  # B,Q,H
        prompt = torch.gather(h, 1, prompt_index.view(-1, 1, 1).expand(-1, 1, hidden)).squeeze(1)  # B,H
        count_logits = self.count_pred(prompt)
        # The library keeps only count instance 0 for entities; the GRU's first step does not
        # depend on the predicted count, so running one step gives the same query vectors.
        queries = self.count_embed(labels.reshape(-1, hidden), 1)[0].reshape(labels.shape)  # B,Q,H

        # SpanMarkerV0.score_queries, with the width axis built from span_widths and a gather
        # in place of pad+unfold, so the width is an input and no shape is baked in.
        m = self.marker
        first, final = m.out_project[0], m.out_project[3]
        start_hidden = F.linear(m.project_start(words).relu(), first.weight[:, :hidden])  # B,L,4H
        end_hidden = F.linear(m.project_end(words).relu(), first.weight[:, hidden:])
        pos = torch.arange(words.shape[1], device=words.device)
        ends = pos.unsqueeze(1) + span_widths.unsqueeze(0)  # L,K
        valid = ends.unsqueeze(0) < word_count.view(-1, 1, 1)  # B,L,K
        ends = torch.minimum(ends, pos[-1])
        span_hidden = (start_hidden.unsqueeze(2) + end_hidden[:, ends] + first.bias).relu()  # B,L,K,4H
        folded = torch.matmul(queries, final.weight)  # B,Q,4H
        logits = torch.matmul(span_hidden.flatten(1, 2), folded.transpose(1, 2))  # B,L*K,Q
        logits = logits + torch.matmul(queries, final.bias).unsqueeze(1)
        logits = logits.reshape(span_hidden.shape[0], span_hidden.shape[1], span_hidden.shape[2], -1)
        logits = logits.permute(0, 3, 1, 2).masked_fill(~valid.unsqueeze(1), float("-inf"))
        return logits, count_logits


def entity_schema(labels):
    from gliner2 import Schema

    return Schema().entities(list(labels))


def collate(processor, texts, labels):
    """The library's own inference collation of texts with one entity schema."""
    from gliner2.training.trainer import ExtractorCollator

    processor.change_mode(is_training=False)
    schema = entity_schema(labels)
    return ExtractorCollator(processor, is_training=False, architecture="span")([(t, schema) for t in texts])


def graph_feed(batch, max_width: int) -> dict[str, np.ndarray]:
    """Graph inputs read off a PreprocessedBatch. Only one entity task per row is supported."""
    rows = len(batch)
    for i in range(rows):
        if batch.task_types[i] != ["entities"]:
            raise NotImplementedError(f"the graph covers one entity task, row {i} has {batch.task_types[i]}")
    markers = [batch.schema_special_indices[i][0] for i in range(rows)]
    if len({len(m) for m in markers}) != 1:
        raise ValueError("every row in a batch must have the same labels")
    i64 = lambda a: np.ascontiguousarray(np.asarray(a, dtype=np.int64))
    return {
        "input_ids": i64(batch.input_ids.numpy()),
        "attention_mask": i64(batch.attention_mask.numpy()),
        "word_index": i64(batch.text_word_indices.numpy()),
        "word_count": i64(batch.text_word_counts),
        "label_index": i64([m[1:] for m in markers]),
        "prompt_index": i64([m[0] for m in markers]),
        "span_widths": np.arange(max_width, dtype=np.int64),
    }


def ort_session(path: Path, threads: int | None = None):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.log_severity_level = 3  # the fp16 file logs one harmless constant-folding warning per layer
    if threads:
        options.intra_op_num_threads = threads
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def ort_runner(session):
    def run(feed):
        span_logits, count_logits = session.run(list(OUTPUTS), feed)
        return span_logits.astype(np.float32, copy=False), count_logits.astype(np.float32, copy=False)

    return run


def _runtime_mixin():
    from gliner2.inference.runtime import ExtractorRuntimeMixin

    return ExtractorRuntimeMixin


class OnnxExtractor(_runtime_mixin(), torch.nn.Module):
    """The library's public extraction API (`batch_extract`, `extract_entities`) with the tensor
    computation done by `run(feed) -> (span_logits, count_logits)` instead of PyTorch."""

    architecture = "span"

    def __init__(self, processor, run, max_width: int = 8):
        super().__init__()
        self.processor = processor
        self.run = run
        self.max_width = max_width
        self._anchor = torch.nn.Parameter(torch.zeros(1), requires_grad=False)  # batch_extract reads device/dtype

    def _extract_from_batch(self, batch, threshold, metadata_list, include_confidence, include_spans, hidden_states=None):
        feed = graph_feed(batch, self.max_width)
        span_logits, count_logits = self.run(feed)
        labels = feed["label_index"].shape[1]
        results = []
        for i in range(len(batch)):
            n = batch.text_word_counts[i]
            pred = int(np.argmax(count_logits[i]))
            raw = torch.from_numpy(np.ascontiguousarray(span_logits[i, :, :n, :])).unsqueeze(0)  # count 1, Q, n, K
            results.append(
                self._extract_sample(
                    token_embs=None,
                    schema_embs=[[torch.zeros(1)] * (labels + 1)],  # only checked for being non-empty
                    schema_tokens_list=batch.schema_tokens_list[i],
                    task_types=batch.task_types[i],
                    text_tokens=batch.text_tokens[i],
                    original_text=batch.original_texts[i],
                    schema=batch.original_schemas[i],
                    start_mapping=batch.start_mappings[i],
                    end_mapping=batch.end_mappings[i],
                    threshold=threshold,
                    metadata=metadata_list[i],
                    include_confidence=include_confidence,
                    include_spans=include_spans,
                    raw_span_logits=[raw if pred > 0 else None],
                    pred_counts=[pred],
                )
            )
        return results


@torch.inference_mode()
def library_logits(model, batch):
    """The PyTorch model's own span logits [Q, L, W] and count logits [20] for a one-row batch,
    computed by the library's methods in the order `_extract_from_batch` calls them."""
    token_embs, schema_embs = model.processor.extract_embeddings_from_batch(
        model.encode_tokens(batch), batch.input_ids, batch
    )
    raw, _ = model._compute_direct_span_logits_batched(batch, token_embs, schema_embs)
    count = model.count_pred(torch.stack(schema_embs[0][0])[0:1])[0]
    span = raw[0][0]
    return (None if span is None else span[0].float().numpy()), count.float().numpy()


def spans_from_result(result: dict) -> list[tuple[int, int, str, float]]:
    """(start, end, label, score) from a formatted `batch_extract` result with spans and confidence."""
    out = []
    for label, items in (result.get("entities") or {}).items():
        for item in items or []:
            out.append((int(item["start"]), int(item["end"]), label, float(item["confidence"])))
    return sorted(out)
