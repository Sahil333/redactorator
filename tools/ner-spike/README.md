# tools/ner-spike

The phase 6 spike: a synthetic set of accountants' documents, and a harness
that measures a named-entity model on it. Nothing here is shipped with the app
and nothing here changes it. The plan is
`phase-6-research/gliner2-spike-plan.md`; the results are in
`phase-6-research/gliner2-spike.md`.

## Where things live

Code is here. Data is outside the repository, in `~/redactorator-data/phase-6/`
(or `REDACTORATOR_DATA`):

```
blanks/us/   the six IRS blanks        (fetch.py blanks/manifest.json)
blanks/in/   the 19 Indian blanks      (copied by hand; hashes in blanks/manifest-in.json)
models/      model files               (fetch.py models/manifest.json), and models/onnx/
filled/      <doc_id>.pdf              the synthetic documents
plants/      <doc_id>.plants.json      what the generator printed, and where
             <doc_id>.located.json     every plant with its offsets, for scoring
truth/       <doc_id>.truth.json       dataset/ground-truth.schema.json
             <doc_id>.orgs.json        organisations (the schema has no type for them)
text/        <doc_id>.text.json        the page text, read the way the app reads it
runs/        model outputs and scores
```

No blank, filled PDF, truth file, plant list, page text or model file may be
committed. `.gitignore` here refuses them, and
`python3 -I tools/ner-spike/check_staged.py` must pass before every commit.

Downloaded files are untrusted data: scripts live here, files live there, and
paths are passed as arguments.

## Commands

Run from `tools/ner-spike` unless a path says otherwise.

```
uv sync                                              # the Python packages
python3 -I fetch.py blanks/manifest.json             # IRS blanks, hash-checked
python3 -I fetch.py blanks/manifest-in.json          # checks the Indian blanks' hashes
python3 -I fetch.py models/manifest.json             # model files, hash-checked
uv run python -m synth.build                         # build the set, locate, validate, count
uv run python -m synth.build --only w2 --verify-rebuild
uv run python -m synth.build --counts                # count what is in the data folder
uv run python -m synth.selftest.sample               # a sample generator, end to end
node ../../tools/ner-spike/pagetext/extract.mjs --out <folder> <file.pdf>...   # from the repo root
```

## The synthetic set

A generator is a function `make(doc_id, seed) -> Doc` (`synth/common.py`),
named in the REGISTRY of `synth/build.py`. It writes one PDF to `doc.pdf_path`
and calls `doc.plant(...)` once for each made-up string it printed. It never
reads the PDF back. `synth/selftest/sample.py` shows the whole job in one
screen.

`synth/build.py` then saves the plant list, reads the page text with
`pagetext/extract.mjs` (the repo's own MuPDF build, the app's reading options
and the app's `readingOrder`), and `synth/locate.py` finds every plant in that
text and writes the ground truth, which `tools/dataset/validate.py` checks.

Rules for plants. The locator is strict, on purpose:

- **What is planted.** Every made-up person, address, organisation and date of
  birth printed, and every identifier (with its type from
  `dataset/ground-truth.schema.json`: `us-ssn`, `us-ein`, `in-pan`, `in-tan`,
  `in-gstin`, `in-aadhaar`, `in-ifsc`, `in-bank-account`, `in-upi-id`,
  `in-uan`, `us-routing-number`, `us-bank-account`, `us-ptin`, `phone`,
  `email`, ...). Amounts, years, reference numbers and dates that are not dates
  of birth are printed and not planted.
- **One plant per printed string per place.** `type` is `person`, `address`,
  `organisation`, `date-of-birth` or an identifier type. `link_id` is shared by
  every spelling and part of one thing in the document (`person:1`,
  `address:2`, `org:1`).
- **Persons** need `origin` (the name-origin group from `synth/world`) and a
  `role` (`employee`, `spouse`, `father`, `signatory`, ...). A name cut short
  in a bank narration is planted as printed, with role `narration-cut`.
- **Organisations** need `org_kind`: `employer-or-client` (any business),
  `bank`, or `public-body`.
- **Addresses.** A whole address in one run of text (it may wrap over lines) is
  one plant with role `full`. An address a form splits over boxes is one plant
  per box, same `link_id`, with the part as its role: `part:street`,
  `part:unit`, `part:city-state-zip`, `part:city`, `part:state`, `part:zip`
  (US); `part:flat`, `part:premises`, `part:road`, `part:area`, `part:town`,
  `part:state`, `part:pin`, `part:country` (India).
- **Exactly as many times as planted.** A planted string must be on its page
  exactly as often as it was planted there, counted outside the places longer
  plants took. So never print a planted string where you do not plant it. A
  value is matched as its words in order with any whitespace between them, and
  not inside a longer word or number.
- **One character to a box.** Use `Filler.write_boxes`; the plant is `spaced`
  and is matched with optional gaps between characters.
- **The same string as two things** on one page (a firm named exactly after its
  owner) needs a `rect` on each plant.
- **Never real people.** Names are composed from parts. Banks and public
  bodies may be real institutions.

Helpers: `synth/flatform.py` writes on an official blank (it refuses text that
overflows its room or lands on the form's print); `synth/htmlpdf.py` prints our
own HTML templates with the installed Chrome; `common.save_pdf` saves without
dates or random ids so a seed rebuilds the same bytes; `common.rng_for(seed,
doc_id)` gives each document its own random source.

## The harness

`harness/adapter.py` is the contract a model meets. Adding a model is one file,
`harness/adapters/<name>.py`. See `harness/README.md`.
