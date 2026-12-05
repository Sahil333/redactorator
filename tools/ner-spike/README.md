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
             <doc_id>.side.json        the kinds the schema has no type for (organisations, dates, amounts, ...)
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

- **What is planted: every made-up value the generator prints.** Not only
  names, addresses, dates of birth and organisations, but identifiers, emails,
  phone numbers, dates of every kind, money amounts, and descriptive fields
  (designation or occupation, gender, nationality, status, a printed
  relationship) where a document prints them. A tick in a box is not a value.
  The form's own print and a template's fixed labels are not planted.
- **One plant per printed string per place.** `link_id` is shared by every
  spelling and part of one thing in the document (`person:1`, `address:2`,
  `org:1`, `date:3`).
- **The type.** `doc.plant` refuses anything else:
  - a type of `dataset/ground-truth.schema.json`: `person`, `address`,
    `date-of-birth`, `email`, `phone`, `payment-card`, `government-id`,
    `financial-account`, `url`, or an identifier type (`us-ssn`, `us-ein`,
    `us-ptin`, `us-routing-number`, `us-bank-account`, `in-pan`, `in-tan`,
    `in-gstin`, `in-aadhaar`, `in-ifsc`, `in-bank-account`, `in-upi-id`,
    `in-uan`, ...). These go into the truth file.
  - or a side kind (`common.SIDE_KINDS`), written to `truth/<id>.side.json`
    because the schema has no type for it: `organisation`; `date` (any date
    that is not a date of birth, with `role` saying which: `joining`, `issue`,
    `period-start`, `period-end`, `transaction`, `statement`, `signature`,
    `tax-year`); `amount` (money, as printed); `designation`; `gender`;
    `nationality`; `status`; `relationship`; `reference-number` (an identifier
    with no schema type, with `role` saying which: `employee-number`,
    `certificate-number`, `cin`, `membership-number`, `policy-number`,
    `transaction-reference`, ...).
  - An identifier with no type of its own that a government issued is
    `government-id`; an account-like number with no type of its own is
    `financial-account`; anything else is `reference-number`.
  - A place of signing ("Place: Pune") is an `address` with role `part:place`;
    a bank branch's name is an `address` with role `part:branch`.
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
  plants took. So never print a made-up string you do not plant. A value is
  matched as its words in order with any whitespace between them, and not
  inside a longer word or number. On an official blank, a short value (an
  amount, a status) may also be in the form's own print: give every plant its
  `rect` (`Filler` and field rectangles do), and the locator takes the places
  under the rects and counts the others as strays.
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
