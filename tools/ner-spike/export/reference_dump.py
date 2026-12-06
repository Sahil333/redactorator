"""Reference outputs for a TypeScript port, stage by stage, from the gliner2 library itself.

    uv run python -m export.reference_dump TEXTS.jsonl OUT.jsonl [--labels small] [--file fp32] [--threshold 0.5]

TEXTS.jsonl: one {"text": ...} per line. For each text, OUT.jsonl gets: the words with code-point
and UTF-16 offsets, every subword with its id, the graph's index tensors, the count logits, the
span probabilities as nested lists, and the library's final spans (via `OnnxExtractor`, which
calls the library's decoder; fp32 matches PyTorch to 4e-5 in probability).
"""

import argparse
import json

import numpy as np

from export.gliner_onnx import (
    FILES, LABEL_SETS, ONNX_DIR, OnnxExtractor, collate, entity_schema, graph_feed, load_processor, ort_runner,
    ort_session, spans_from_result,
)


def u16(text, i):  # code-point offset -> UTF-16 offset
    return len(text[:i].encode("utf-16-le")) // 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("texts"), ap.add_argument("out")
    ap.add_argument("--labels", default="small"), ap.add_argument("--file", default="fp32")
    ap.add_argument("--threshold", type=float, default=0.5), ap.add_argument("--max-width", type=int, default=8)
    a = ap.parse_args()
    labels, proc = LABEL_SETS.get(a.labels) or a.labels.split(","), load_processor()
    run = ort_runner(ort_session(ONNX_DIR / FILES[a.file]))
    ex = OnnxExtractor(proc, run, a.max_width)
    with open(a.out, "w") as out:
        for line in open(a.texts):
            text = json.loads(line)["text"]
            batch = collate(proc, [text], labels)
            feed = graph_feed(batch, a.max_width)
            span, count = run(feed)
            ids = feed["input_ids"][0].tolist()
            starts, ends = batch.start_mappings[0], batch.end_mappings[0]
            result = ex.batch_extract([text], entity_schema(labels), batch_size=1, threshold=a.threshold,
                                      include_confidence=True, include_spans=True)[0]
            out.write(json.dumps({
                "text": text, "labels": labels, "file": a.file, "threshold": a.threshold,
                "words": [{"word": w, "start": s, "end": e, "start16": u16(text, s), "end16": u16(text, e)}
                          for w, s, e in zip(batch.text_tokens[0], starts, ends)],
                "subwords": [[t, i] for t, i in zip(proc.tokenizer.convert_ids_to_tokens(ids), ids)],
                "feed": {k: v.tolist() for k, v in feed.items()},
                "count_logits": count[0].tolist(), "count": int(np.argmax(count[0])),
                "span_probs": np.where(np.isfinite(span[0]), 1 / (1 + np.exp(-span[0].astype(np.float64))), None).tolist(),
                "spans": [{"start": s, "end": e, "start16": u16(text, s), "end16": u16(text, e), "label": l, "score": c}
                          for s, e, l, c in spans_from_result(result)],
            }, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
