# tools/model

## Overview

The Python tools for the model stage of Auto mode (`docs/designs/model-stage.md`).
They export GLiNER2-PII, the authors' weights of
`fastino/gliner2-privacy-filter-PII-multi` at revision
`1cb4166094dc58fa8d836429f060d6c95f62b495`, to one ONNX graph; make from it the
649 MB file the app ships; cut that file and the two tokenizer files into the
pieces the app downloads; and record what the `gliner2` 2.2.0 library gives for
made-up texts, which the app's adapter is tested against. They were ported from
the phase 6 spike (branch `claude/phase-6-ner-spike-80c085`, commit `aaaf2b3`,
`tools/ner-spike/export/`).

The `uv` project (`redactorator-model`, not a package) needs Python 3.12: the
library's word splitter reads Python's Unicode tables, and the export was
measured on 3.12. pytest 9.2.0 is in its `dev` group. The export's packages
(`gliner2` 2.2.0, `torch`, `onnx`, `onnxruntime` and what they need, pinned to
the spike's versions) are in the group `export`, which `uv run` installs only
when it is given `--group export`. `publish.py` and the tests need none of them.

## The data folder

Model files, published pieces and documents never enter the repository. The
tools read and write them in the data folder: the variable `REDACTORATOR_DATA`,
by default `~/redactorator-data/phase-6`. It holds:

| Path | What | Made by |
| --- | --- | --- |
| `models/gliner2-pii/<revision>/` | The authors' files: `model.safetensors`, `config.json`, `encoder_config/config.json`, `tokenizer.json`, `tokenizer_config.json` | `export.py`, which fetches a missing one |
| `models/export/full.onnx` | The whole graph at 32 bits, 1,225 MB | `export.py` |
| `models/export/model.onnx` | The file the app ships, 649 MB | `variants.py` |
| `models/published/` | The pieces, `<file's SHA-256>/<piece number>`, and the licences, as the app fetches them. The design has the preview server serve `/models/` from here (TP 11, TP 14) | `publish.py` |

## Commands

Run from the repository's root.

1.  **Export.**
    `uv run --project tools/model --group export python tools/model/export.py`.
    It fetches any of the authors' files that is missing from the Hugging Face
    Hub, with a plain `GET` that carries no token and no cookie, and stops if a
    file's SHA-256 is not the one pinned in `export.py`. It writes
    `full.onnx` and prints its size, its SHA-256 and the largest difference in
    logits from the library's own PyTorch model; above `LOGIT_TOLERANCE` it fails.
2.  **The shipped file.**
    `uv run --project tools/model --group export python tools/model/variants.py`
    writes `model.onnx`: the word-embedding table at 8 bits, with one scale per
    row; every other weight and operator as in `full.onnx`.
3.  **Publish.** `uv run --project tools/model python tools/model/publish.py`
    replaces `models/published/` with the pieces of `model.onnx`,
    `tokenizer.json` and `tokenizer_config.json` and the three files of
    `licences/`, and prints the spec's `files` field. `--model` publishes
    another file as `model.onnx`; `--tokenizer` names another folder for the
    tokenizer files; `--out` another folder to replace.
4.  **Fill the spec.** Paste the printed field over `files` in
    `engine/model/modelSpec.ts`.
5.  **Remake the references.**
    `uv run --project tools/model --group export python tools/model/reference.py <out.json>`,
    with `--model` naming the published file if it is not `model.onnx`. Copy
    `selfTest` from it into the spec. Where the rest of the file is committed is
    decided in slice A1 (`parity.fixture.json`).
6.  **Run the parity tests** against the new file (`pnpm parity`, from slice
    A2).

A new export gives new bytes and new hashes. The spec's `files`, the published
pieces and the references must therefore come from one run of `publish.py`
and one model file: never paste a `files` field from another run, and remake
the references whenever the model file changes. This is CUJ 17 of the design.

## Interface

- `datafolder.py`: the data folder's paths (`DATA`, `WEIGHTS`, `FULL`, `MODEL`,
  `PUBLISHED`), the model's `REPOSITORY` and `REVISION`, and `sha256(path)`.
  Standard library only.
- `publish.py`:
  - `PIECE_BYTES`: the largest size of a piece, 8 MB as the design asks.
  - `publish_file(name, source, out) -> dict` writes one file's
    pieces into `out/<its SHA-256>/0`, `1`, … and returns its `ModelFile`
    entry: `name`, `size`, `sha256` and `pieces`, each with `size` and
    `sha256`.
  - `publish(sources, published) -> list[dict]` writes every file
    and the licences into `<published>.new`, then swaps it in for
    `published`.
  - `spec_text(files) -> str` is the `files` field as TypeScript, one piece a
    line.
- `library.py` (group `export`): `LABELS`, the labels the app asks in the
  order it asks them; `MAX_WIDTH`; the graph's `INPUTS` and `OUTPUTS`;
  `load_processor`, `entity_schema` and `collate`, the library's own
  preparation of a text; `graph_feed(batch)`, the graph's inputs read off the
  library's batch; and `onnx_runner(path)`.
- `export.py` (group `export`): `SpanGraph`, the exported computation, and the
  command above. The graph's inputs and outputs are listed in `library.py`.
- `variants.py` (group `export`): `narrow_table(model)` and the command above.
- `reference.py` (group `export`): the command above. Its docstring describes
  the file it writes.
- `texts.json`: the made-up texts of the parity tests, each with a name, and
  `selfTest`, the name of the text the spec's self-test uses. Every text is
  invented. Between them they hold what the design's table "E1: the tools"
  asks for, each case named by its text's name; one of them is a line longer
  than a window.
- `licences/`: `LICENSE`, the Apache License 2.0; `LICENSE-mdeberta`, the MIT
  License of the base encoder with Microsoft's copyright notice; `NOTICE`,
  which names the authors, the source and revision, and what was changed.
- `tests/` holds the pytest suite (`test_publish.py`). This contract does not
  cover it.

## Invariants

- Pieces are numbered from 0, in the file's order, and every piece but the last
  is exactly `PIECE_BYTES`; no piece is empty.
- The folder of a file's pieces is named by the SHA-256 of the whole file.
- `models/published/` only ever holds one run's pieces: a run writes beside it
  and swaps it in at the end; a run that stops leaves the old one whole, as
  `published` or, if it stopped inside the swap, as `published.old`.
- `export.py` and `variants.py` write under a `.part` name and give a file its
  name only once its checks pass, so a failed run never leaves a file that
  `variants.py` or `publish.py` would take up.
- `publish.py` stops before writing when a source file is missing.
- `reference.py` reads every text as one input, whatever its length: the
  library does not cut a text into windows, so the references hold no windows.
  It gives positions in UTF-16 units; the library counts code points.
- The self-test's expected spans are the spans of the self-test text that
  scored 0.8 or more.
- The tools never send a document or a text anywhere. The one request they make
  is `export.py`'s fetch of the authors' files.

## Licences

Read from the model cards on the Hugging Face Hub on 8 December 2026:

- GLiNER2-PII, `fastino/gliner2-privacy-filter-PII-multi` at the revision
  above: `license: apache-2.0`, and "Apache 2.0" in its License section. The
  repository holds no `LICENSE` or `NOTICE` file.
- Its base encoder, `microsoft/mdeberta-v3-base` (named in the model's
  `config.json`): `license: mit`. The repository holds no licence file; the
  MIT text with Microsoft's copyright notice is from `microsoft/DeBERTa` on
  GitHub.

`publish.py` puts the three files of `licences/` beside the pieces. The
`NOTICE` file is ours: Apache 2.0 asks that changed files say they were
changed, and `model.onnx` is.

## Side Effects

- `export.py` fetches missing authors' files over HTTPS and writes
  `models/export/full.onnx`.
- `variants.py` writes `models/export/model.onnx`.
- `publish.py` deletes and rewrites `models/published/`, and writes progress to
  stderr and the `files` field to stdout.
- `reference.py` writes the file named on its command line, and progress to
  stderr.

## Verification

- Run: `uv run --project tools/model python -m pytest tools/model -q`. This runs
  as part of `pnpm test:tools`, which `pnpm test` includes, and installs none of
  the export's packages.
- The export, the shipped file and the references need the model and are run by
  hand, as above.
