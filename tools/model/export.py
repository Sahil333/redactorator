"""Exports the entity path of GLiNER2-PII, from the authors' weights at the pinned revision, to one
ONNX graph at 32 bits: models/export/full.onnx in the data folder.

    uv run --project tools/model --group export python tools/model/export.py

First it makes sure the authors' files are in models/gliner2-pii/<REVISION>/, each with the
SHA-256 pinned below, fetching a missing one from the Hugging Face Hub with a plain GET that
carries no token and no cookie. Then it traces SpanGraph with the TorchScript exporter, checks the
file with `onnx.checker`, and compares its logits with the library's own PyTorch model on texts
of other lengths than the traced one. It exits non-zero when a hash or the comparison is wrong.

The graph holds only the tensor work: the encoder, the gathers of word and label vectors, the
count head, the label queries and the span scorer. What comes before and after it (words, prompt,
tokens, index tensors; sigmoid, threshold, overlaps, positions) is the library's code, which the
app's adapter ports and reference.py records. library.py lists the inputs and outputs.
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
import onnx
import torch
import torch.nn.functional as F

from datafolder import FULL, REPOSITORY, REVISION, WEIGHTS, sha256
from library import INPUTS, LABELS, MAX_WIDTH, OUTPUTS, collate, graph_feed, onnx_runner

AUTHORS_FILES = {
    "config.json": "164f17362bcf9d114067d3465e7374bfdd79ce6b605acb745de5a49dabb9595c",
    "encoder_config/config.json": "f27dd63cc43a248d2566f0b6ad7a115db353676ce0561dcbca45bac766464c1a",
    "tokenizer.json": "f6df10ec83bea993035b2dd7c39345a3d4fcf23421c2adb6cb4ffc1e6d1bc4b5",
    "tokenizer_config.json": "233beed1f1095cccfc7907cde31a8d90a0c6aa4fdfaf6493f8e55fd162e81ae6",
    "model.safetensors": "0280f6f39f6012da50b6640bad438d9b7e763a1b0102094115d1b710c4dd79b6",
}
FETCH_TIMEOUT = 60  # seconds without a byte before a fetch fails
OPSET = 17
# The text and labels the graph is traced with. Any would do, as every axis is dynamic; these are
# the spike's, so a new export can be compared with its file byte for byte.
TRACE_TEXT = "Employee: Jane Q. Doe, 1200 Main St, Springfield, IL 62701. Employer: Acme Tools LLC"
TRACE_LABELS = ["person", "full_name", "address"]
# Texts of other lengths than the traced one, so that a shape fixed by the trace would show.
CHECK_TEXTS = [
    "Ravi Kumar Sharma, Flat 4B, Shanti Apartments, MG Road, Pune 411001",
    "Pay to the order of Maria Lopez. Account 1234. Signed: Thomas Reed, Partner, Reed & Lake CPAs, "
    "88 Elm Street, Suite 210, Hartford, CT 06103. Date of birth 04/12/1979.",
]
LOGIT_TOLERANCE = 0.01  # the spike measured 0.0009
# The named axes of each input and output, in the order of INPUTS and OUTPUTS: every one dynamic.
DYNAMIC_AXES = dict(zip(INPUTS + OUTPUTS, [
    {0: "batch", 1: "tokens"},
    {0: "batch", 1: "tokens"},
    {0: "batch", 1: "words"},
    {0: "batch"},
    {0: "batch", 1: "labels"},
    {0: "batch"},
    {0: "widths"},
    {0: "batch", 1: "labels", 2: "words", 3: "widths"},
    {0: "batch"},
], strict=True))


def fetch_authors_files() -> None:
    """Fetches each of the authors' files that is missing, and checks every one's hash. A fetched
    file takes its name only once its hash is right."""
    for name, expected in AUTHORS_FILES.items():
        path = WEIGHTS / name
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            partial = path.with_name(path.name + ".part")
            url = f"https://huggingface.co/{REPOSITORY}/resolve/{REVISION}/{name}"
            print(f"fetching {url}", file=sys.stderr)
            request = urllib.request.Request(url, headers={"User-Agent": "python-urllib"})
            with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT) as response, partial.open("wb") as file:
                while block := response.read(1 << 20):
                    file.write(block)
            if sha256(partial) != expected:
                sys.exit(f"{url}: the file fetched does not have the pinned SHA-256. Run export.py again; "
                         "if it happens again, the Hub serves other bytes for this revision and REVISION "
                         "and AUTHORS_FILES must be checked")
            partial.rename(path)
        elif sha256(path) != expected:
            sys.exit(f"{path}: its SHA-256 is not the pinned one; delete it to fetch it again")


class SpanGraph(torch.nn.Module):
    """The exported computation: the library's own modules and weights, with three rewrites that
    give the same numbers. (1) The count embedding runs one step: the library keeps only the first
    instance for entities, and that step does not depend on the predicted count. (2) Span ends are
    gathered with `span_widths` in place of pad and unfold, so the width is an input. (3) The batch
    axis replaces the library's loop over rows."""

    def __init__(self, model):
        super().__init__()
        self.encoder = model.encoder
        self.marker = model.span_rep.span_rep_layer
        self.count_pred = model.count_pred
        self.count_embed = model.count_embed

    def forward(self, input_ids, attention_mask, word_index, word_count, label_index, prompt_index, span_widths):
        states = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        hidden = states.shape[2]
        words = torch.gather(states, 1, word_index.unsqueeze(-1).expand(-1, -1, hidden))
        labels = torch.gather(states, 1, label_index.unsqueeze(-1).expand(-1, -1, hidden))
        prompt = torch.gather(states, 1, prompt_index.view(-1, 1, 1).expand(-1, 1, hidden)).squeeze(1)
        count_logits = self.count_pred(prompt)
        queries = self.count_embed(labels.reshape(-1, hidden), 1)[0].reshape(labels.shape)

        first, last = self.marker.out_project[0], self.marker.out_project[3]
        start = F.linear(self.marker.project_start(words).relu(), first.weight[:, :hidden])
        end = F.linear(self.marker.project_end(words).relu(), first.weight[:, hidden:])
        positions = torch.arange(words.shape[1], device=words.device)
        ends = positions.unsqueeze(1) + span_widths.unsqueeze(0)
        valid = ends.unsqueeze(0) < word_count.view(-1, 1, 1)
        ends = torch.minimum(ends, positions[-1])
        spans = (start.unsqueeze(2) + end[:, ends] + first.bias).relu()
        folded = torch.matmul(queries, last.weight)
        logits = torch.matmul(spans.flatten(1, 2), folded.transpose(1, 2))
        logits = logits + torch.matmul(queries, last.bias).unsqueeze(1)
        logits = logits.reshape(spans.shape[0], spans.shape[1], spans.shape[2], -1)
        return logits.permute(0, 3, 1, 2).masked_fill(~valid.unsqueeze(1), float("-inf")), count_logits


def export(model, path: Path) -> None:
    feed = graph_feed(collate(model.processor, [TRACE_TEXT], TRACE_LABELS))
    path.parent.mkdir(parents=True, exist_ok=True)
    with torch.inference_mode():
        torch.onnx.export(
            SpanGraph(model).eval(), tuple(torch.from_numpy(feed[name]) for name in INPUTS), str(path),
            dynamo=False, opset_version=OPSET, input_names=list(INPUTS), output_names=list(OUTPUTS),
            dynamic_axes=DYNAMIC_AXES, do_constant_folding=True,
        )
    onnx.checker.check_model(str(path), full_check=True)


@torch.inference_mode()
def library_logits(model, batch) -> np.ndarray | None:
    """The library's own span logits [labels, words, widths] for a batch of one row, by the
    methods its `_extract_from_batch` calls; None when its count head says there is no entity."""
    token_embs, schema_embs = model.processor.extract_embeddings_from_batch(
        model.encode_tokens(batch), batch.input_ids, batch)
    span_logits, _ = model._compute_direct_span_logits_batched(batch, token_embs, schema_embs)
    row = span_logits[0][0]
    return None if row is None else row[0].float().numpy()


def largest_difference(model, path: Path) -> float:
    """The largest difference in logits between the file and the library, over valid spans; the
    difference is infinite when the two do not agree on which spans are valid."""
    run, largest = onnx_runner(path), 0.0
    for text in CHECK_TEXTS:
        batch = collate(model.processor, [text], LABELS)
        expected = library_logits(model, batch)
        if expected is None:
            raise ValueError(f"the library finds no entity in the check text {text!r}: choose another")
        got = run(graph_feed(batch))[0][0, :, : batch.text_word_counts[0]]
        valid = np.isfinite(expected)
        if not (np.isfinite(got) == valid).all():
            return float("inf")
        largest = max(largest, float(np.abs(got[valid] - expected[valid]).max()))
    return largest


def main() -> None:
    from gliner2 import GLiNER2

    fetch_authors_files()
    model = GLiNER2.from_pretrained(str(WEIGHTS), map_location="cpu").eval()
    if model.max_width != MAX_WIDTH:
        sys.exit(f"the authors' model has max_width {model.max_width}, not {MAX_WIDTH}: check that "
                 "WEIGHTS holds the pinned revision")
    unchecked = FULL.with_name(FULL.name + ".part")  # takes FULL's name only once it is checked
    export(model, unchecked)
    difference = largest_difference(model, unchecked)
    print(f"largest logit difference from the library: {difference:.2e}")
    if difference > LOGIT_TOLERANCE:
        unchecked.unlink()
        sys.exit(f"the difference is above {LOGIT_TOLERANCE}, so the graph is not the library's: check "
                 "the installed versions against uv.lock (uv sync --group export) and SpanGraph against "
                 "the library's source")
    unchecked.rename(FULL)
    print(f"{FULL}: {FULL.stat().st_size} bytes, SHA-256 {sha256(FULL)}")


if __name__ == "__main__":
    main()
