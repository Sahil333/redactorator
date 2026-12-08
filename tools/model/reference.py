"""The parity references: what the `gliner2` library gives for each text of texts.json, with the
published model file on Python ONNX Runtime. The app's adapter is tested against them.

    uv run --project tools/model --group export python tools/model/reference.py OUT.json [--model FILE]

The model file is by default models/export/model.onnx in the data folder; it must be the file
whose pieces publish.py published, which OUT.json names by its SHA-256. The tokenizer is the
authors' tokenizer.json. Every text is read as one window, whatever its length: the library does
not cut a text, so the cutting into windows is not in these references.

OUT.json holds:
  library, revision              the `gliner2` version and the model's revision
  labels, maxWidth, floor        what every text was asked: library.LABELS, spans of up to MAX_WIDTH
                                 words, and every span that scored at least FLOOR
  model, tokenizer               the size and SHA-256 of the files used
  prompt                         the tokens and ids of the labels' prompt, the same for every text
  texts[]                        for each text, by its name in texts.json:
    words[]                      the library's words (lower-cased), each with its start and end
                                 in UTF-16 units and the tokens and ids it was cut into
    tensors                      the graph's inputs (library.INPUTS), with their batch axis of one
    spans[]                      the library's spans: label, start and end in UTF-16 units, score
  selfTest                       the spec's self-test: its text, and its spans that scored at least
                                 SELF_TEST_FLOOR, without their scores
Positions are counted in UTF-16 units, as JavaScript counts them; the library counts code points.
"""

import argparse
import json
import sys
from importlib.metadata import version
from pathlib import Path

import numpy as np
import torch

from datafolder import MODEL, REVISION, WEIGHTS, sha256
from library import LABELS, MAX_WIDTH, collate, entity_schema, graph_feed, load_processor, onnx_runner

FLOOR = 0.5  # the lowest threshold any kind has; the adapter returns every span at or above it
SELF_TEST_FLOOR = 0.8  # the self-test expects only spans this strong (docs/designs/model-stage.md, TP 5)
TEXTS = Path(__file__).resolve().parent / "texts.json"


def utf16(text: str, index: int) -> int:
    """A position counted in code points, counted in UTF-16 units."""
    return len(text[:index].encode("utf-16-le")) // 2


def library_extractor(processor, run):
    """The library's `batch_extract`, with the graph run on ONNX Runtime in place of PyTorch.
    Everything before and after the graph is the library's own code, called unchanged."""
    from gliner2.inference.runtime import ExtractorRuntimeMixin

    class OnnxExtractor(ExtractorRuntimeMixin, torch.nn.Module):
        architecture = "span"

        def __init__(self, processor, run):
            super().__init__()
            self.processor, self.run, self.max_width = processor, run, MAX_WIDTH
            # batch_extract reads the device and type off a parameter.
            self._anchor = torch.nn.Parameter(torch.zeros(1), requires_grad=False)

        def _extract_from_batch(self, batch, threshold, metadata_list, include_confidence, include_spans,
                                hidden_states=None):
            span_logits, count_logits = self.run(graph_feed(batch))
            labels = span_logits.shape[1]
            results = []
            for row in range(len(batch)):
                count = int(np.argmax(count_logits[row]))
                words = batch.text_word_counts[row]
                logits = torch.from_numpy(np.ascontiguousarray(span_logits[row, :, :words, :])).unsqueeze(0)
                results.append(self._extract_sample(
                    token_embs=None,
                    schema_embs=[[torch.zeros(1)] * (labels + 1)],  # only checked for being non-empty
                    schema_tokens_list=batch.schema_tokens_list[row],
                    task_types=batch.task_types[row],
                    text_tokens=batch.text_tokens[row],
                    original_text=batch.original_texts[row],
                    schema=batch.original_schemas[row],
                    start_mapping=batch.start_mappings[row],
                    end_mapping=batch.end_mappings[row],
                    threshold=threshold,
                    metadata=metadata_list[row],
                    include_confidence=include_confidence,
                    include_spans=include_spans,
                    raw_span_logits=[logits if count > 0 else None],  # the count gate
                    pred_counts=[count],
                ))
            return results

    return OnnxExtractor(processor, run)


def reference(processor, extract, text: str) -> tuple[dict, list[int]]:
    """One text's words, tensors and spans; and the ids of its prompt."""
    batch = collate(processor, [text], LABELS)
    tensors = graph_feed(batch)
    ids = tensors["input_ids"][0].tolist()
    starts = tensors["word_index"][0].tolist()
    ends = starts[1:] + [len(ids)]
    words = [{"text": word, "start": utf16(text, start), "end": utf16(text, end),
              "tokens": processor.tokenizer.convert_ids_to_tokens(ids[first:after]), "ids": ids[first:after]}
             for word, start, end, first, after in zip(batch.text_tokens[0], batch.start_mappings[0],
                                                       batch.end_mappings[0], starts, ends)]
    result = extract.batch_extract([text], entity_schema(LABELS), batch_size=1, threshold=FLOOR,
                                   include_confidence=True, include_spans=True)[0]
    spans = sorted(({"label": label, "start": utf16(text, span["start"]), "end": utf16(text, span["end"]),
                     "score": span["confidence"]}
                    for label, found in (result.get("entities") or {}).items() for span in found),
                   key=lambda span: (span["start"], span["end"], span["label"]))
    return ({"words": words, "tensors": {name: value.tolist() for name, value in tensors.items()}, "spans": spans},
            ids[: starts[0]])


def main(argv: list[str]) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("out", type=Path, help="the JSON file to write")
    parser.add_argument("--model", type=Path, default=MODEL, help="the published model file")
    args = parser.parse_args(argv)
    if not args.model.is_file():
        sys.exit(f"{args.model} is missing: run variants.py, or name the published file with --model")
    texts = json.loads(TEXTS.read_text())
    if texts["selfTest"] not in {entry["name"] for entry in texts["texts"]}:
        sys.exit(f"texts.json names the self-test {texts['selfTest']!r}, which no text has: name one of its texts")
    processor = load_processor()
    extract = library_extractor(processor, onnx_runner(args.model))

    results, prompts = [], set()
    for entry in texts["texts"]:
        result, prompt = reference(processor, extract, entry["text"])
        results.append({"name": entry["name"], "text": entry["text"]} | result)
        prompts.add(tuple(prompt))
        print(f"{entry['name']}: {len(result['words'])} words, {len(result['spans'])} spans", file=sys.stderr)
    if len(prompts) != 1:
        sys.exit("the prompt differs between texts, so the library's prompt now depends on the text: "
                 "the references cannot give one prompt, and reference.py must be changed")
    prompt = list(prompts.pop())
    self_test = next(result for result in results if result["name"] == texts["selfTest"])
    tokenizer = WEIGHTS / "tokenizer.json"

    unfinished = args.out.with_name(args.out.name + ".part")  # takes OUT's name only once it is whole
    unfinished.write_text(json.dumps({
        "library": f"gliner2 {version('gliner2')}",
        "revision": REVISION,
        "labels": LABELS,
        "maxWidth": MAX_WIDTH,
        "floor": FLOOR,
        "model": {"size": args.model.stat().st_size, "sha256": sha256(args.model)},
        "tokenizer": {"size": tokenizer.stat().st_size, "sha256": sha256(tokenizer)},
        "prompt": {"tokens": processor.tokenizer.convert_ids_to_tokens(prompt), "ids": prompt},
        "texts": results,
        "selfTest": {"text": self_test["text"],
                     "spans": [{"label": span["label"], "start": span["start"], "end": span["end"]}
                               for span in self_test["spans"] if span["score"] >= SELF_TEST_FLOOR]},
    }, ensure_ascii=False, indent=1) + "\n")
    unfinished.rename(args.out)


if __name__ == "__main__":
    main(sys.argv[1:])
