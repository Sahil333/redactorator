"""GLiNER2-PII from our ONNX export, in ONNX Runtime (CPU), with the library's own pre- and
post-processing.

    load(file=<manifest name> | <path.onnx>, labels="small" | "trained42" | "untrained" | "full" | "trained42org",
         max_width=8, batch_size=8, threads=0, org=None | <ORG_VARIANTS key of gliner2_pii>)

Only the tensor computation changes against `gliner2_pii` (PyTorch). The label lists, the label
order, the token counting, the batching and the conversion to `Span`s are that adapter's; the
collation, word splitting, tokenisation, decoding and overlap rule are the `gliner2` library's
(see `export/gliner_onnx.py`: `OnnxExtractor` hands the ONNX logits to the library's
`_extract_sample`). The PyTorch weights are not loaded. `max_width` is a graph input
(`span_widths`), so no file changes for 12.
"""

from __future__ import annotations

import json
from importlib.metadata import version
from pathlib import Path

import numpy as np

from export.gliner_onnx import (
    FILES, MODEL_DIR, ONNX_DIR, REVISION, OnnxExtractor, entity_schema, graph_feed, load_processor, ort_runner,
    ort_session,
)

from .gliner2_pii import UNTRAINED_LABELS, Gliner2Pii, entity_spec, label_config


class Gliner2PiiOnnx:
    def __init__(self, file: str = "fp16", labels: str = "trained42", max_width: int = 8, batch_size: int = 8, threads: int = 0, org: str | None = None):
        self.path = Path(file).expanduser() if file.endswith(".onnx") else ONNX_DIR / FILES[file]
        self.labels, self.label_list, self.descriptions, labels = label_config(labels, org)
        self.max_width, self.batch_size = int(max_width), int(batch_size)
        self.processor = load_processor()
        self.session = ort_session(self.path, threads or None)
        self.extractor = OnnxExtractor(self.processor, ort_runner(self.session), self.max_width)
        from gliner2 import Schema

        self.schema = Schema().entities(entity_spec(self.label_list, self.descriptions))
        self._prompt = self._record("x", self.schema).text_word_first_positions[0]
        self._count_schema = entity_schema(["x"])
        self._count_prompt = self._record("x", self._count_schema).text_word_first_positions[0]
        manifest_path = ONNX_DIR / "manifest.json"
        manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"files": {}}
        entry = next((e for e in manifest["files"].values() if e["file"] == self.path.name), None)
        tag = file if not file.endswith(".onnx") else self.path.stem
        self.name = f"gliner2-pii-onnx-{tag}-{labels}" + (f"-w{self.max_width}" if self.max_width != 8 else "")
        self.description = {
            "model": "fastino/gliner2-privacy-filter-PII-multi",
            "revision": REVISION,
            "onnx_file": str(self.path),
            "onnx_manifest_entry": {k: v for k, v in (entry or {}).items() if k != "operators"},
            "library": "gliner2 pre/post-processing; tensor computation in ONNX Runtime (CPUExecutionProvider)",
            "versions": {pkg: version(pkg) for pkg in ("gliner2", "onnxruntime", "tokenizers")},
            "device": "cpu",
            "labels": self.labels,
            "label_set": labels,
            "descriptions": self.descriptions,
            "untrained_labels": [label for label in self.label_list if label in UNTRAINED_LABELS],
            "max_width_words": self.max_width,
            "overlap_policy": "library default for span models (None: confidence-first greedy, per label)",
            "batch_size": self.batch_size,
            "prompt_tokens": self._prompt,
        }

    def hash_files(self) -> dict:
        from export.export import sha256

        return {self.path.name: sha256(self.path), "tokenizer.json": sha256(MODEL_DIR / "tokenizer.json")}

    def _record(self, text, schema):
        return self.processor.transform_record(text, schema)

    def prompt_tokens(self) -> int:
        return self._prompt

    def count_tokens(self, text: str) -> int:
        return len(self._record(text, self._count_schema).input_ids) - self._count_prompt

    _spans = staticmethod(Gliner2Pii._spans)

    def predict(self, texts: list[str], threshold: float):
        results = self.extractor.batch_extract(
            texts, self.schema, batch_size=self.batch_size, threshold=threshold, include_confidence=True, include_spans=True
        )
        return [self._spans(result) for result in results]

    def predict_thresholds(self, texts: list[str], thresholds: list[float]):
        """One ONNX run per batch; the library decodes each threshold from the same outputs."""
        from gliner2.training.trainer import ExtractorCollator

        self.processor.change_mode(is_training=False)
        collator = ExtractorCollator(self.processor, is_training=False, architecture="span")
        out = {threshold: [] for threshold in thresholds}
        for start in range(0, len(texts), self.batch_size):
            chunk = texts[start : start + self.batch_size]
            # The library's collation of this adapter's own schema (descriptions included).
            outputs = ort_runner(self.session)(graph_feed(collator([(text, self.schema) for text in chunk]), self.max_width))
            replay = OnnxExtractor(self.processor, lambda feed, o=outputs: o, self.max_width)
            for threshold in thresholds:
                results = replay.batch_extract(
                    chunk, self.schema, batch_size=len(chunk), threshold=threshold, include_confidence=True, include_spans=True
                )
                out[threshold] += [self._spans(result) for result in results]
        return out


def load(**options) -> Gliner2PiiOnnx:
    return Gliner2PiiOnnx(**options)
