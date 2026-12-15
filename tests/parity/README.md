# tests/parity

## Overview

The third parity tier of the model stage (`docs/designs/model-stage.md`, Technical Plan, section
14): the built app, with the real download and the real model worker, run over the synthetic
documents of the phase 6 spike, and its model findings compared with the spike's settled rows.
`pnpm parity` runs it after the second tier; `pnpm test` never does, since the default Playwright
configuration's folder is `tests/e2e/`. A difference is not a failure of the phase (goal G28): the
list of differences is for the owner to read.

## The data folder

Documents, model files and rows never enter the repository. They are in the data folder: the
variable `REDACTORATOR_DATA`, by default `~/redactorator-data/phase-6`. The run needs:

| Path | What | Made by |
| --- | --- | --- |
| `models/published/` | The model's published pieces, which the Node server (`server/`) serves at `/models/` | `tools/model/publish.py`; see `tools/model/README.md` |
| `runs/settled-rows.jsonl` | The spike's rows: one JSON object a line, `{"document", "page", "type", "start", "end"}`, the page an index from 0, for the four kinds on by default, after every rule and the pattern filter | The spike's tools, below |
| `filled/<document>.pdf` | Each document the rows file names | The spike's tools, below |

The spec fails at its first test, naming each path, when one of these is missing. The documents
it runs are those the rows file names: each of the 106 has at least one row.

### Made by the spike's tools

The spike is on the branch `claude/phase-6-ner-spike-80c085`, at commit `aaaf2b3`. Its tools are
not copied into this repository (design, alternative 43). Run them from a checkout of that commit
(for example `git worktree add <folder> aaaf2b3`, removed afterwards), from its `tools/ner-spike`
folder unless a command says otherwise. Each writes only into the data folder. Its README and
`harness/README.md` say more of each command.

1. **The documents, their page text and the pattern findings.** `uv sync`, then
   `python3 -I fetch.py blanks/manifest.json`, `python3 -I fetch.py blanks/manifest-in.json`,
   `uv run python -m synth.build`. From the checkout's root, after `pnpm packs`:
   `node tools/ner-spike/patterns/run.mjs`. These write `filled/`, `text/`, `plants/`, `truth/`
   and `patterns/`.
2. **The model's stored predictions.** With the 649 MB file the app ships at
   `models/onnx/gliner2-pii.int8emb.onnx`:
   `uv run python -m harness.windows --adapter gliner2_pii_onnx --option file=int8emb --option org=orgname-acct --budget 2048 --name followup-b2048 --docs $D`,
   where `D` is the first set's ids
   (`uv run python -c "from synth.build import doc_ids, FIRST_SET; print(' '.join(doc_ids(FIRST_SET)))"`),
   then
   `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company --windows followup-b2048 --name followup-company-b2048`.
   This writes `runs/followup-company-b2048/`.
3. **The rows.** The spike's own rules (`harness/rules.py`, its `pipeline`), over that run's
   predictions and the stored pattern findings, with the spec's thresholds:

   ```sh
   uv run --offline python -c '
   import json
   from harness.followup import first_set
   from harness.load import data_dir
   from harness.rules import Context, pipeline
   TYPES = {"person": "person", "address": "address", "organisation": "company", "tax-id": "tax-id"}
   ctx = Context("followup-company-b2048", sorted(first_set()))
   rows = sorted((r["doc"], r["page"], r["start"], r["end"], TYPES[r["kind"]]) for r in pipeline(ctx, {"person": 0.5, "address": 0.5, "organisation": 0.9, "tax-id": 0.8}))
   with (data_dir() / "runs" / "settled-rows.jsonl").open("w") as out:
       out.writelines(json.dumps({"document": d, "page": p, "type": t, "start": s, "end": e}) + "\n" for d, p, s, e, t in rows)
   print(len(ctx.doc_ids), "documents,", len(rows), "rows")
   '
   ```

   It prints "106 documents, 1536 rows". The spike's `DEFAULT` thresholds hold Company at 0.7;
   the design settled it at 0.9 (D74), as the spec has it, so the command passes the spec's four.
   The spike's other steps, in its order: the pattern filter (a row at or inside a pattern
   finding's place, then a row whose value a pattern finding holds anywhere in the document), the
   nested-row rule, the address join, the country rule.

### The 106 documents and the 112

`filled/` holds 112 PDFs. The spike's settled rows are of its first set, `FIRST_SET` in
`synth/build.py`: the 84 documents of `first-84` and the 22 of `extra`, 106 in all, 207 pages.
The other six, `us-identity-sheet-01` to `03` and `in-kyc-sheet-01` to `03`, are the group
`followup`, made later to measure the passport and licence kinds; the spike ran them in a run of
their own (`followup-identity-orgco-b2048`), with other labels, and made no settled rows of them.

### Positions

A row's `start` and `end` count the page's characters as the app reads them: the spike read the
page text with the app's own MuPDF build, reading options and `readingOrder`
(`pagetext/extract.mjs`), and its report found it identical, character for character, to the
text the built app stored for all 106 documents (reader `pdf-3`; `pdf-4`, from phase 7's slice S1,
reads a document with no stored words of OCR the same, and the parity run reads none). Its offsets count characters
(`chars`), as the app's do, not UTF-16 units.

## What it does

The spec opens the app with Auto running both stages and the kinds left at their defaults, which
are the four the rows file covers; makes a project of the first document; chooses the packs the
spike's pattern findings were made with (universal, United States, India, Finance); and answers
the download question, so the real download worker fetches the model's pieces from the Node
server. Then, for each document in turn, in the same project: it adds the document, presses Auto,
waits until the model stage has read every page, reads the stored model hits, and resolves them
with `resolve` of `engine/model/resolver.ts` and the pattern stage's keys and places, as the panel
does. Each place of each finding is a row, typed as its finding. It imports nothing from the model
worker.

Two rows match when their document, page, mark type, start and end are equal. The rows that do not
match are grouped into places: rows of one page joined by a chain of shared characters. A place
with rows of one side only is "only in the app" or "only in the spike"; one with rows of both is
"another range or type".

## Output

Into `runs/parity/` in the data folder:

- `differences.json`: the counts, by mark type too, and every place that differs, each with its
  document, page (an index from 0), and each side's rows there (type, start, end). No text from a document.
- `app-rows.jsonl`: the app's rows, in the rows file's format.
- `app-hits.jsonl`: for each document, what its model stage stored, without the text of a value:
  the spans the guards dropped, the pattern stage's places, and the hits with their labels, from
  which the causes of the differences can be worked out. A stage whose review would have had no
  row leaves no hits file, so only its dropped spans are there.
- `timings.json`: the whole run, the model's download, and for each document its pages, the time
  from the press of Auto to the end of the model stage, and the model's loading (from the stage's
  start to its first page).

## Verification

`pnpm parity`, or this tier alone: `pnpm exec playwright test -c playwright.parity.config.ts`.
It builds the app and the Node server (`server/`), which serves the app on `127.0.0.1:4173` with
the data folder's pieces at `/models/`, as the browser tests do: wait until nothing
listens there first. `--grep "data folder|<document>"` runs a few documents; the list then covers
only those.
