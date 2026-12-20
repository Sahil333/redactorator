# tests/parity

## Overview

Two specs, each run by `pnpm parity` only. `pipeline.spec.ts` is below;
`ocr.spec.ts`, the OCR engine in the built app, has [a section of its own](#the-ocr-engine-ocrspects).
`pnpm parity` also runs, under Node with Vitest, the share of values the writer refuses on scans,
[`refusals.test.ts`](#the-share-of-values-refused-on-scans); this configuration runs only the
`*.spec.ts` files.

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
| `runs/settled-rows.jsonl` | The spike's rows: one JSON object a line, `{"document", "page", "type", "start", "end"}`, the page an index from 0, for Person, Address, Company and Tax ID, the four kinds on by default when the spike made it, after every rule and the pattern filter | The spike's tools, below |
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
   rows = sorted((r["doc"], r["page"], r["start"], r["end"], TYPES[r["kind"]]) for r in pipeline(ctx, {"person": 0.5, "address": 0.5, "organisation": 0.6, "tax-id": 0.8}))
   with (data_dir() / "runs" / "settled-rows.jsonl").open("w") as out:
       out.writelines(json.dumps({"document": d, "page": p, "type": t, "start": s, "end": e}) + "\n" for d, p, s, e, t in rows)
   print(len(ctx.doc_ids), "documents,", len(rows), "rows")
   '
   ```

   It prints "106 documents, 1708 rows". The spike's `DEFAULT` thresholds hold Company at 0.7;
   the design holds it at 0.6 since 20 December 2026 (T31; 0.9 before, D74), as the spec has it,
   so the command passes the spec's four.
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

The spec opens the app with Auto running both stages and with the four kinds the rows file covers
switched on and every other kind off: Bank account, Date of birth and Phone have been on by default
too since 19 December 2026 (`docs/designs/model-stage.md`, T30), and the rows file has no rows of
them; makes a project of the first document; chooses the packs the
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

## The OCR engine (`ocr.spec.ts`)

The phase 7 engine (`docs/designs/ocr-and-images.md`, slice S5, G30) in the
built app: the real engine reads the phase 7 spike's program-made pages, through
the whole app, from add to join, and its words are compared with those the
spike's own browser worker read of the same pictures. A difference is not a
failure: the lists and G30's measures are for the owner to read.

### The data folder

It reads the phase 7 spike's data folder (by default `~/redactorator-data/phase-7`)
as the folder `ocr` inside the data folder above, so that one variable,
`REDACTORATOR_DATA`, names both phases' data. Link it there once:

```sh
ln -s ~/redactorator-data/phase-7 ~/redactorator-data/phase-6/ocr
```

| Path, in `ocr/` | What | Made by |
| --- | --- | --- |
| `runs/c2-ppocrv5-latin-web-wasm/s1-t2/`, `.../s2-phone/` | The spike's browser readings of 40 pages of each set, one JSON file a page, whose names are the pages it reads | The spike's tier 2 (`tools/ocr-spike/browser/run.mjs` on branch `claude/awesome-jang-b7c44a` at `b80d1ba`) |
| `sets/s1-t2/<page>.jpg`, `sets/s2-phone/<page>.jpg` | Those pages' pictures: program-made pages at 300 dots an inch, turned 2 degrees, and as imitated phone photos | The spike's `tools/ocr-spike/synth.py` |
| `sets/s1-t2/<page>.ink.png`, `sets/s2-phone/<page>.ink.png`, `sets/pages.json` | Each picture's ink, labelled by character, and each page's words and labelled values in the typed form's text, for Auto's recall | The same |

Auto's recall also reads, from the data folder itself, the typed forms
`filled/<document>.pdf` and the model's `models/published/`, as
`pipeline.spec.ts` does.

The test of a scan stored as strips needs none of these: it reads only
`fixtures/ocr-strips.pdf` and `fixtures/ocr-strips.json`. It runs first, so
that a missing data folder does not skip it; every other test of the spec
needs the folder, and the first of them fails, naming each path, when one of
these is missing. The spec runs in order and stops at its first failure, so a
failure of the strips test skips the measures after it: run them alone with
`--grep-invert Q4`.

### What it does

- A scan stored as strips (slice S9, Q4): `fixtures/ocr-strips.pdf`, one page
  stored as four pictures stacked top to bottom, the second edge running
  through a line of writing, the other two between lines; and the same page as
  one picture, made from the strips' own pixels. The real engine reads both, in
  one project with OCR on. Each word of the page, as `fixtures/ocr-strips.json`
  gives it, is then read, read with something more on it, read as something
  else, or lost: each word the app read counts on the word its upright box
  overlaps most.

- For each set, one PDF of its 40 pictures, each drawn over a page of its own at
  300 dots an inch, added to a new project with OCR on; the time from add to
  join, and each page's time from the explorer's "Reading page n of 40"; the
  tab's peak memory, as the spike and M0 read it with macOS `footprint`: the
  renderers plus the graphics process above what it held at rest. Then each
  page's stored words, taken back to the picture's pixels, are paired with the
  spike's by text and nearest place.
- `s1-t2` again with two threads, by telling the engine's file, as the worker
  asks for it, that the machine has four cores (T42 gives it two).
- The wait for a typed letter whose only picture is a logo of 240 by 80 pixels,
  against the same letter without it.
- How long a page view of a typed letter takes to draw while a 10-page scan is
  read, against while nothing is.
- Auto's recall on the scanned forms against the same forms as typed PDFs
  (slice S3). Auto runs both stages, with the model downloaded from the data
  folder's `models/published/` as `pipeline.spec.ts` downloads it, the kinds at
  their defaults (seven since 19 December 2026, when Bank account, Date of
  birth and Phone were turned on; four before, so recall measured before then
  is not comparable), and the packs the spike's pattern findings were made with
  (universal, United States, India, Finance). The typed forms are the phase 6
  documents of the sets' pages (`filled/<document>.pdf`), each added with OCR
  off; each set's scan is read by the app with OCR on. Each labelled value of
  the pages is scored as the spike's `tools/ocr-spike/auto.py` and `score.py`
  scored it: found by a stage when a finding of that stage, of any type, as
  its review resolves it, overlaps the value's characters on the typed form,
  or on a scan the characters of the read words on it. A read word is on a
  true word when its quad holds at least 25% of that word's ink, or that
  word's ink is at least half the true ink inside the quad; the ink is the
  page's `<page>.ink.png`, each pixel labelled with its character's offset
  in the typed page's text plus 1. Recall is the share of values found by
  the pattern stage, the model stage and either, over all and by type.

### Output

Into `runs/parity-ocr/` in the data folder: `measures.json`, G30's measures
(Auto's recall under "Auto's recall, typed forms" and "Auto's recall, <set>",
and the strips' counts under "Q4, a page stored as strips"); `strips-words.json`:
for each edge between two strips, the line it runs through and the nearest above
and below it, each word with its ink box and what each reading read on it and
where, and every word the two readings read differently (the fixture's text is
made up); and
for each run `<set>-<threads>-words.json`: for each page, its words read by the
app and by the spike, those the same in text and within 2 pixels, those of the
same text elsewhere (with how far), and those only one side read. No text of a
page is written.

`pnpm exec playwright test -c playwright.parity.config.ts tests/parity/ocr.spec.ts`
runs it alone.

## The share of values refused on scans

`refusals.test.ts` (`docs/designs/ocr-and-images.md`, G30, slice S7), run by `pnpm parity` with
the variable `PARITY` set, under Node; `pnpm test` skips it. It measures how
often the writer and its check refuse a value on a scan, in Redact and in Pseudonymise, on the
four sets the write-path probes ran (level, tilted 2 degrees, tilted 5 degrees, imitated phone
photos), on the pages probes 8 and 9 ran: every third document, about 680 values a set.

### The data folder

It reads, in the `ocr` folder of the data folder (the phase 7 folder, linked as above):

| Path, in `ocr/` | What | Made by |
| --- | --- | --- |
| `probe7/<set>/<page>.json` | Each page's size in pixels, its words as PaddleOCR read them (text, quad in pixels, line) and its values, each with the words it marks | The probes' `probe7_prep.py` (branch `claude/nervous-swirles-dc2d4f` at `5f0861e`) |
| `probe8/results/<set>-<n>.jsonl` | The pages probe 8 ran: the sample | The probes' `probe8.mjs` |
| `sets/<set>/<page>.jpg` | The pages' pictures, 300 dots an inch | The engine spike's `synth.py` |

### What it does

For each page: its picture, at a quarter of its size in grey as the probes drew it, over a page
of its own at 300 dots an inch; then, as the app's workers do it, `prepare` and `open` to the PDF
worker's handler (`engine/pdf/handler.ts`, its replies taken through `messages.ts:setSend`), the
OCR worker's layer step (`engine/ocr/layer.ts:layerStep`) with the page's words between them; then
each value alone, its marked words joined into runs as the probes joined them, sent as `apply`
with a text edit (Redact) or a stand-in a run (Pseudonymise). A page, or a document, counts as
refused when one of its values is. MuPDF.js frees its objects when JavaScript collects them, through
a `FinalizationRegistry`, whose callbacks run only when the event loop turns; so after each page the
test asks for a collection and yields, or MuPDF's heap runs out a hundred pages in. A run takes
about three quarters of an hour.

### Output

`runs/parity-refusals/measures.json` in the data folder: for each set and mode, the values, those
refused, by refusal code, and the shares refused per value, per page and per document; and the
values none of whose words the layer holds. No text of a page is written.
