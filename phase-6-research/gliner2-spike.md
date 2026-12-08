# The GLiNER2 spike: results

Run on 5 and 6 December 2026, on branch `claude/phase-6-ner-spike-80c085`. The
plan is `gliner2-spike-plan.md` in the phase 6 brainstorm worktree. Code is in
`tools/ner-spike/`; data is outside the repository in
`~/redactorator-data/phase-6/`.

Every number below comes from a command that was run; the command is named
beside it. Estimates are marked as estimates. The full score tables (numbers
only, no document text) are in `gliner2-spike-tables/` beside this file.

A follow-up round of measurements, made after the owner's decisions of 8
December, is in `gliner2-spike-followup.md`.

## Summary

**1. Does GLiNER2-PII find names, addresses and organisations on accountants'
documents?** It touches most of them, and it also marks a great deal that is
not one. No threshold is picked; 0.3, 0.5 and 0.7 are shown.

| Type (planted occurrences) | Labels | Recall, overlap, at 0.3 / 0.5 / 0.7 | Precision, overlap, at 0.3 / 0.5 / 0.7 | Recall, exact span, at 0.5 |
|---|---|---|---|---|
| Person (580) | 42 trained | 0.96 / 0.93 / 0.89 | 0.73 / 0.80 / 0.82 | 0.75 |
| Address (451) | 42 trained | 0.88 / 0.85 / 0.82 | 0.57 / 0.67 / 0.78 | 0.40 |
| Date of birth (61) | 42 trained | 0.95 / 0.95 / 0.95 | 0.13 / 0.15 / 0.18 | 0.95 |
| Organisation (372) | untrained `organization`, `company` | 0.95 / 0.91 / 0.89 | 0.16 / 0.20 / 0.26 | 0.87 |

*   Indian names are found less often than US names (recall 0.91 against 0.97
    at 0.5), and Indian addresses less often than US ones (0.82 against 0.91).
*   A value written one letter to a box is mostly missed (person recall 0.58
    at 0.5, address 0.21, SSN 0.00).
*   A whole address is nearly always touched (0.99) but is fully covered only
    35% of the time at 0.5. Raising the span limit from 8 words to 12 lifts
    that to 38%.
*   With the 42 trained labels a user would face about 29 model rows a page at
    0.5, of which 59% are true.
*   A 512-token window costs precision. With 2,048-token windows, address
    precision at 0.5 is 0.84 against 0.67 and person 0.88 against 0.81, with
    recall within two points ("Bigger windows").

**2. Does it run in Chrome?** Yes, on this machine. Every file loaded on every
backend and no tab crashed. Only the fp32 file (1,225 MB) gives Python's
outputs on all three backends.

| fp32 file, per window of at most 301 text tokens (this machine only) | 9 labels | 42 labels | Projected for 100 pages, 9 / 42 labels |
|---|---:|---:|---|
| WebGPU | 105 ms | 164 ms | 39 s / 65 s |
| WebAssembly, 4 threads | 417 ms | 629 ms | 2.6 min / 4.1 min |
| WebAssembly, 1 thread | 1,528 ms | 2,258 ms | 9.7 min / 14.8 min |

*   A load on demand takes 1.3 to 1.7 s for fp32 on WebAssembly and 2.0 to
    3.2 s on WebGPU, reading the file from the browser's own storage. Memory
    comes back only when the worker that holds the model is terminated;
    releasing the session returns nothing on WebAssembly.
*   Chrome's process tree held about 3.4 GB (macOS footprint) while running
    fp32 on WebAssembly and about 7 GB on WebGPU; fp16 on WebAssembly about
    2.1 GB.
*   **fp16 is wrong on WebGPU** (outputs far from Python's) and one cell off
    in 40 windows on WebAssembly with 42 labels. The 8-bit file is wrong
    everywhere.
*   A dense page of this set is 4.3 windows.

**3. What would it cost to ship?** Our own export from the authors' weights
works. Quantising everything to 8 bits does not: person recall falls from
0.93 to 0.63 at 0.5. Everything at fp16 is right in Python and on WebAssembly
but wrong on WebGPU. **A file with only the embedding table at 8 bits (649
MB) is right on every backend, runs at fp32's speed, and cuts memory in the
tab from 3.4 GB to 2.0 GB on WebAssembly and from 6.5 GB to 2.7 GB on WebGPU,
with person and address scores unchanged to within 0.006** ("Smaller files,
and memory in the tab"). The TypeScript to
own is 12 steps, guessed at 350 to 650 lines, with the word splitter and the
tokenizer carrying the risk (`tools/ner-spike/export/ts-work-list.md`).

**What fell short or was not done** is listed in "Shortfalls and open
points" at the end. In brief: some fields on some Indian forms could not be
placed; two layouts per template, not three; the 8-bit file is not usable;
the processor throttle reaches only the main thread; one machine, synthetic
text, one split.

## What was built and run

*   **Machine:** Apple M3 Pro, 11 cores, 18 GB, macOS (Darwin 27). The only
    machine. Every speed and memory number is for this machine only.
*   **Model:** `fastino/gliner2-privacy-filter-PII-multi`, revision
    `1cb4166094dc58fa8d836429f060d6c95f62b495`, fetched anonymously.
    `model.safetensors` is 1,228,421,964 bytes, SHA-256
    `0280f6f39f6012da50b6640bad438d9b7e763a1b0102094115d1b710c4dd79b6`, which
    is the hash the publisher's own file listing gives. All file hashes are in
    `tools/ner-spike/models/manifest.json`.
*   **Library:** `gliner2` 2.2.0 from PyPI, with `torch` 2.15.0,
    `transformers` 5.26.0, `tokenizers` 0.23.3, `onnx` 1.23.2, `onnxruntime`
    1.32.0, `pymupdf` 2.2, `pypdf` 7.2.0. Browser: Chrome 158 with
    `onnxruntime-web` 1.31.1.
*   **Who did what:** the coordinating session wrote the shared pieces (page
    text reader, plant list, locator, form filler, build registry, checks),
    checked each part and wrote this report. Subagents wrote the generators,
    the four groups of documents, the harness, the export and the bench. On
    the owner's instruction every subagent ran on Opus.

## Track A: the synthetic set

**Result: 106 of 106 documents have a PDF and ground truth.** That is the 84 of
the first set (44 US, 40 India) and 22 extras, and every one of the 19
downloaded Indian forms is used. 207 pages, 5,203 planted occurrences.

Command: `cd tools/ner-spike && uv run python -m synth.build --verify-rebuild`.
It printed "rebuild: 318 of 318 files identical" (each PDF, plant list and
truth file, built twice from seed 20261205) and "106 of 106 documents have a
PDF and ground truth", and the validator `tools/dataset/validate.py` passed on
every truth file.

### How the documents are made

*   **Made-up people and organisations only** (`synth/world/`). Names are
    composed from parts lists written for this repository, in 8 US and 7
    Indian name-origin groups; every planted person carries its group. Banks
    and public bodies use real institution names, as a real statement does.
    Identifiers are made to pass Python ports of the pattern packs' checks
    (`uv run python -m synth.world.selftest`: "11400 printed identifiers
    checked", "world selftest passed").
*   **IRS forms:** each value is set as the form field's own value, then the
    page is flattened. No form field, XFA layer or metadata is left in any of
    the 44 US files (checked with PyMuPDF over all 44).
*   **Indian official forms:** text is written onto the downloaded page at
    positions found from the printed labels. Form 15G stores its print as
    glyph codes, so its positions were taken from a picture of the page.
*   **Templates:** our own HTML printed to PDF by the installed Chrome, two
    layouts per kind. Each page says in small print that it is a synthetic
    specimen.
*   **Ground truth:** a generator records every string it prints (a "plant").
    A separate step finds each plant in the page text and fails the document
    when a value is found fewer or more times than planted. Types the
    ground-truth schema has go to `truth/<id>.truth.json`; kinds it has no type
    for (organisation, date, amount, designation, gender, nationality, status,
    relationship, reference number) go to `truth/<id>.side.json`. The schema
    was not changed. Every document is marked `development`.
*   **Every planted kind is recorded** (the owner's scope change of
    5 December). No document was built with four types only and extended
    later; all were built after the change.

### Counts against the target

From `uv run python -m synth.build --counts`. Persons, addresses,
organisations and dates of birth are planted occurrences; "design" is the
count `synthetic-set.md` designed for the kind. Counts run above the design
because a name or address split over boxes is one plant per box.

| Kind | Country | Target | Built | Persons | Addresses | Organisations | Dates of birth | Other schema types | Other kinds | Design P/A/O/D |
|---|---|---|---|---|---|---|---|---|---|---|
| W-2 | US | 6 | 6 | 12 | 18 | 6 | 0 | 12 | 63 | 6/12/6/0 |
| W-9 | US | 6 | 6 | 4 | 17 | 12 | 0 | 6 | 2 | 4/12/12/0 |
| 1040, pages 1 and 2 | US | 6 | 6 | 58 | 30 | 6 | 0 | 69 | 161 | 30/12/6/0 |
| 1099-NEC | US | 4 | 4 | 4 | 34 | 4 | 0 | 12 | 21 | 4/8/4/0 |
| 1095-A | US | 4 | 4 | 24 | 16 | 8 | 24 | 20 | 185 | 16/4/4/16 |
| Schedule K-1 (1065) | US | 4 | 4 | 4 | 8 | 5 | 0 | 9 | 83 | 4/8/4/0 |
| Bank statement | US | 4 | 4 | 29 | 8 | 100 | 0 | 16 | 375 | 20/8/24/0 |
| Payroll register | US | 3 | 3 | 39 | 3 | 3 | 0 | 26 | 318 | 36/3/3/0 |
| Client intake sheet | US | 4 | 4 | 16 | 8 | 16 | 16 | 44 | 36 | 16/4/8/16 |
| Engagement letter | US | 3 | 3 | 31 | 6 | 10 | 0 | 9 | 17 | 9/6/6/0 |
| Form 16 (3 on Form 16, 3 on Form 130) | IN | 6 | 6 | 36 | 34 | 9 | 0 | 24 | 167 | 18/12/6/0 |
| Form 15G | IN | 2 | 2 | 4 | 10 | 2 | 0 | 8 | 29 | 2/4/2/0 |
| Form 15H | IN | 2 | 2 | 4 | 19 | 2 | 2 | 18 | 25 | 2/4/2/2 |
| PAN application (2 on 49A, 1 on 93, 1 on 94) | IN | 4 | 4 | 25 | 36 | 3 | 3 | 15 | 14 | 12/8/4/4 |
| Tax audit report (3CB and page 1 of 3CD) | IN | 3 | 3 | 11 | 15 | 9 | 0 | 9 | 41 | 12/6/6/0 |
| Form 26AS (2) and Form 168 (2) | IN | 4 | 4 | 5 | 4 | 26 | 2 | 32 | 175 | 4/4/16/0 |
| ITR-1 as filed | IN | 4 | 4 | 17 | 35 | 20 | 4 | 44 | 88 | 8/4/4/4 |
| GST registration certificate | IN | 4 | 4 | 15 | 18 | 29 | 0 | 12 | 36 | 8/8/8/0 |
| Salary slip | IN | 4 | 4 | 4 | 4 | 12 | 2 | 12 | 74 | 4/4/8/2 |
| Bank statement | IN | 4 | 4 | 121 | 12 | 59 | 0 | 129 | 836 | 24/8/20/0 |
| Rent receipts | IN | 3 | 3 | 28 | 14 | 0 | 0 | 14 | 84 | 6/3/0/0 |
| Form 16A | IN, extra | 2 | 2 | 8 | 14 | 2 | 0 | 6 | 47 | none |
| Form 60 | IN, extra | 2 | 2 | 13 | 21 | 4 | 2 | 7 | 17 | none |
| Form 12BB | IN, extra | 2 | 2 | 10 | 8 | 2 | 0 | 6 | 19 | none |
| Form 3CA | IN, extra | 2 | 2 | 2 | 4 | 6 | 0 | 0 | 10 | none |
| Form 131 | IN, extra | 2 | 2 | 6 | 6 | 2 | 0 | 12 | 44 | none |
| Form 121 | IN, extra | 2 | 2 | 12 | 10 | 2 | 2 | 19 | 39 | none |
| Form 93 | IN, extra | 2 | 2 | 10 | 6 | 0 | 2 | 11 | 8 | none |
| Form 94 | IN, extra | 2 | 2 | 6 | 8 | 2 | 0 | 12 | 12 | none |
| Form 97 | IN, extra | 2 | 2 | 8 | 12 | 5 | 2 | 9 | 21 | none |
| Form 124 | IN, extra | 2 | 2 | 8 | 8 | 2 | 0 | 13 | 16 | none |
| Form 26 (pages 1 to 4) | IN, extra | 2 | 2 | 6 | 5 | 4 | 0 | 12 | 29 | none |
| **Total** | | **106** | **106** | **580** | **451** | **372** | **61** | | | |

Planted occurrences by type: address 451, amount 1593, date 854,
date-of-birth 61, designation 116, email 56, gender 5, government-id 5,
in-aadhaar 15, in-bank-account 24, in-gstin 15, in-ifsc 12, in-pan 103,
in-tan 44, in-uan 4, in-upi-id 109, organisation 372, person 580, phone 94,
reference-number 376, relationship 22, status 126, us-bank-account 29,
us-ein 27, us-ptin 6, us-routing-number 14, us-ssn 90.

Other facts about the set, from a tally over the located plants:

*   **Name-origin groups:** each of the 15 groups has between 14 and 26
    distinct people and between 20 and 65 planted occurrences.
*   **Addresses:** 178 are whole addresses in one run of text, 45 of them
    longer than twelve words. The rest are parts in boxes: 57 places of
    signing, 46 bare states, 24 streets, 21 towns, 19 PIN codes, 18 cities, 18
    ZIP codes and smaller groups.
*   **Organisations:** 288 businesses, 56 banks, 28 public bodies.
*   **One letter to a box:** 26 person, 19 address and 28 SSN occurrences read
    with gaps in the page text.
*   **Bank narrations:** 85 whole names and 27 names cut short.
*   **Strays:** 51 short values on official forms (an amount, a status) were
    also in the form's own print; the locator took the place under the
    plant's rectangle and set the others aside.

### Looked at

Every kind was rendered and looked at by the subagent that built it, which
fixed what it saw (values on the wrong leader, a wrong column, a clipped third
line on the K-1, SSNs and phone numbers wrapping in table cells). The
coordinator looked at one page each of the Indian bank statement, ITR-1,
Form 15G, Form 49A, the 1040 and the W-2: values sit in their fields and
nothing overlaps a label.

### Fields that could not be placed, and other shortfalls in the set

Nothing was dropped quietly; these are the places where a document holds less
than it should.

*   **Form 15G:** the declarant's flat, premises, road, area, town and email
    are not printed, because the labels fill those cells; only the state and
    PIN carry the address. The payer's PAN, phone and amount, and item 17,
    are empty.
*   **Form 130:** the deductor's name, PAN and capacity in the declaration are
    empty (the leaders are too short). **Form 16 (1962):** the Part B salary
    rows are empty.
*   **Form 3CB:** the number of branches and the observations are blank.
    **Form 3CA:** the assessee's address has no room on the page and is not
    printed; the PAN did not fit after the name.
*   **Form 26:** only pages 1 to 4 of 30 are kept. Two name blanks are empty
    because their labels end at the margin; those names are in Part C and the
    stamp. Its dates fall in 2026 to 2028.
*   **Forms 121, 124, 97:** some value cells are filled by a printed note, so
    values are written beside the label or in small type (down to 4 pt on
    Form 124). **Forms 131, 97, 121, 94:** a few declaration blanks are
    empty. No tick boxes are ticked on the extra forms.
*   **W-2:** the page holds two copies of the form; the top one is filled.
    **1099-NEC:** country boxes are empty. **1040:** no signature dates (the
    form has no field for them).
*   **Templates:** two layouts per kind, not the "two or three" the research
    suggested. The three rent-receipt copies all drew the same payment mode.
*   **The overlap check is switched off** where a value is written on a dotted
    or underscore leader (after a check that it touches only the dots), and
    for every Form 15G value, which was checked against a picture instead.
*   **Known flaws in the made-up addresses:** an occasional ", ," where a part
    is empty, and "1th Floor". Left as they are, because the forms were fitted
    to the text.
*   **Fonts:** templates are printed with this machine's fonts, so another
    machine may give different bytes for the same seed.

### Choices made where no rule existed (for the owner to confirm)

*   A place of signing ("Place: Pune") is an `address` with role
    `part:place`; a bank branch name is an `address` with role `part:branch`.
*   Profit-sharing ratios, TDS rates, nature-of-payment sections and document
    codes are planted as `status` with a role that says what each is.
*   Amounts in words are planted as `amount`.
*   TDS section codes, challan heads, bank codes at the end of UPI narrations
    and "+91" are left unplanted, as codes.
*   Form 168 carries a date of birth, because the notified page has that row.
*   The payroll register's "DD *1234" is a `us-bank-account` with role
    `last-four`.

### The page text, against the app's own

The spike reads page text in Node with the repo's own MuPDF build, the app's
reading options and the app's `readingOrder`
(`tools/ner-spike/pagetext/extract.mjs`). The app reads a prepared working
copy; the spike reads the file itself. To check that this does not matter,
the built app was served on port 4319 and driven with Playwright, all 106
documents were opened as one project, and each document's stored text was
copied out of Chrome's private storage, with no change to app code.

Commands: `pnpm build`, then
`node tools/ner-spike/pagetext/app_text.mjs --out <folder> ~/redactorator-data/phase-6/filled/*.pdf`,
then `python3 -I tools/ner-spike/pagetext/compare_app_text.py <folder> ~/redactorator-data/phase-6/text`.

**Result: on all 106 documents (not only the five the plan asked for) the
app's stored text is identical to the spike's, character for character, on
every page** (reader tag `pdf-3`). So the text was not taken from the app
instead. The app's preparation reported removing app data, accessibility
tags, marked content and the like, none of which changed the text. It
reported "form-data" on seven documents built on Indian blanks (Forms 124 and
131 and the tax audit report): those blanks carry an empty form entry with no
field, which PyMuPDF confirms.

## B1: accuracy, offline in Python

The authors' `gliner2` library does everything between the text and the
spans: word splitting, tokenizing, the encoder, the span head and decoding
with its own overlap rule at each threshold. The harness reads the page text,
cuts windows, maps labels to kinds and scores.

Commands, from `tools/ner-spike`:

```
uv run python -m harness.windows --adapter gliner2_pii --option labels=full
uv run python -m harness.adapters.gliner2_pii_check --windows gliner2-pii-full-b512
for s in small trained42 untrained full; do uv run python -m harness.run --option labels=$s --option device=mps --windows gliner2-pii-full-b512; done
uv run python -m harness.run --option labels=trained42 --option max_width=12 --option device=mps --windows gliner2-pii-full-b512
uv run python -m harness.report
```

### Definitions

*   **Window:** whole lines of one page under 512 tokens, prompt included
    (512 is the length the encoder was trained at). Windows overlap by at most
    64 tokens of whole lines; a span is kept only from the window that owns
    its first character. Every run used the same 888 windows over 207 pages
    (193,048 text tokens in the pages), cut for the largest label set.
*   **Label sets:** `small` (9 labels: person, full_name, address,
    street_address, city, postal_code, date_of_birth, organization, company);
    `trained42` (the 42 labels of the model card); `untrained` (10 labels the
    model was not trained on: organization, company, job title, relative
    name, money amount, gender, nationality, status, relationship, reference
    number); `full` (all 52).
*   **Row:** one distinct (page, start, end, kind) the model returned at a
    threshold. `person` and `full_name` on the same characters are one row.
*   **True row:** a row that shares at least one character with a plant its
    kind counts for. **Exact:** same start and end.
*   **Recall:** the share of planted occurrences that a row of the right kind
    overlaps. **Precision:** the share of rows that are true.
*   **Trained and untrained labels are different claims.** An untrained label
    is a word the model was never taught; its numbers say what the model does
    with that word, not what it was built for.

The adapter checks on real windows passed (`runs/checks/`): CPU and MPS give
the same spans at every threshold, the one-pass path gives the same spans and
scores as calling the library per threshold, and the width-12 model loads
every weight strictly.

### The four headline types

Person, address and date of birth from `trained42`; organisation from
`untrained`.

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Person (n=580): recall, overlap | 0.98 | 0.97 | 0.96 | 0.95 | 0.93 | 0.91 | 0.89 | 0.88 | 0.82 |
| Person: precision, overlap | 0.56 | 0.66 | 0.73 | 0.76 | 0.80 | 0.81 | 0.82 | 0.84 | 0.86 |
| Person: recall, exact | 0.81 | 0.79 | 0.78 | 0.77 | 0.75 | 0.73 | 0.71 | 0.71 | 0.66 |
| Person: precision, exact | 0.15 | 0.19 | 0.22 | 0.23 | 0.25 | 0.26 | 0.28 | 0.31 | 0.36 |
| Person: values found at least once | 0.98 | 0.97 | 0.96 | 0.96 | 0.95 | 0.92 | 0.90 | 0.89 | 0.84 |
| Address (n=451): recall, overlap | 0.90 | 0.89 | 0.88 | 0.86 | 0.85 | 0.84 | 0.82 | 0.80 | 0.76 |
| Address: precision, overlap | 0.46 | 0.52 | 0.57 | 0.62 | 0.67 | 0.73 | 0.78 | 0.81 | 0.86 |
| Address: recall, exact | 0.47 | 0.46 | 0.44 | 0.43 | 0.40 | 0.39 | 0.38 | 0.37 | 0.34 |
| Address: precision, exact | 0.09 | 0.11 | 0.12 | 0.13 | 0.14 | 0.15 | 0.16 | 0.17 | 0.18 |
| Address: values found at least once | 0.90 | 0.90 | 0.89 | 0.87 | 0.85 | 0.85 | 0.83 | 0.80 | 0.76 |
| Date of birth (n=61): recall, overlap | 0.98 | 0.97 | 0.95 | 0.95 | 0.95 | 0.95 | 0.95 | 0.93 | 0.93 |
| Date of birth: precision, overlap | 0.10 | 0.12 | 0.13 | 0.14 | 0.15 | 0.16 | 0.18 | 0.21 | 0.27 |
| Date of birth: recall, exact | 0.97 | 0.97 | 0.95 | 0.95 | 0.95 | 0.95 | 0.95 | 0.93 | 0.93 |
| Date of birth: values found at least once | 0.98 | 0.96 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.92 | 0.92 |
| Organisation (n=372, untrained): recall, overlap | 0.98 | 0.96 | 0.95 | 0.93 | 0.91 | 0.90 | 0.89 | 0.84 | 0.77 |
| Organisation: precision, overlap | 0.12 | 0.14 | 0.16 | 0.18 | 0.20 | 0.23 | 0.26 | 0.31 | 0.39 |
| Organisation: recall, exact | 0.89 | 0.89 | 0.88 | 0.88 | 0.87 | 0.86 | 0.85 | 0.80 | 0.75 |
| Organisation: values found at least once | 0.98 | 0.96 | 0.95 | 0.93 | 0.90 | 0.88 | 0.88 | 0.82 | 0.74 |

How to read it:

*   **Exact precision for persons and addresses is low by construction.** The
    trained set has `first_name`, `middle_name` and `last_name` as well as
    `person`, and `city`, `postal_code`, `state_or_region` as well as
    `address`, so one planted name or address gets several rows, most of them
    a part of it.
*   **Date-of-birth precision is low because the label fires on other dates.**
    At 0.5, 279 date-of-birth rows fall on a planted date that is not a date
    of birth.
*   **Organisation precision is low.** With rows that fall on a printed public
    body ("Internal Revenue Service", "Income Tax Department" and nine more)
    left out, it is 0.17 / 0.22 / 0.28 at 0.3 / 0.5 / 0.7 against 0.16 / 0.20
    / 0.26 strict; 87 rows were left out. Most false organisation rows are on
    the forms' own print.

### By country and by name-origin group (trained42, overlap)

| | Recall at 0.3 / 0.5 / 0.7 | Precision at 0.3 / 0.5 / 0.7 |
|---|---|---|
| Person, India (n=359) | 0.95 / 0.91 / 0.86 | 0.70 / 0.75 / 0.77 |
| Person, US (n=221) | 0.97 / 0.97 / 0.94 | 0.79 / 0.86 / 0.88 |
| Address, India (n=303) | 0.85 / 0.82 / 0.80 | 0.64 / 0.73 / 0.82 |
| Address, US (n=148) | 0.95 / 0.91 / 0.88 | 0.48 / 0.58 / 0.71 |
| Date of birth, India (n=21) | 0.86 / 0.86 / 0.86 | 0.05 / 0.06 / 0.07 |
| Date of birth, US (n=40) | 1.00 / 1.00 / 1.00 | 0.50 / 0.60 / 0.62 |

Person recall by name-origin group:

| Group (occurrences) | 0.3 | 0.5 | 0.7 |
|---|---:|---:|---:|
| in-bengali-odia-assamese (49) | 0.96 | 0.94 | 0.92 |
| in-gujarati-marathi (55) | 0.93 | 0.84 | 0.82 |
| in-hindi-belt (49) | 0.92 | 0.92 | 0.90 |
| in-kannada-malayalam (65) | 0.92 | 0.88 | 0.69 |
| in-muslim-christian-parsi (45) | 0.96 | 0.96 | 0.93 |
| in-tamil (57) | 0.98 | 0.96 | 0.93 |
| in-telugu (39) | 0.97 | 0.90 | 0.87 |
| us-african-american (20) | 1.00 | 1.00 | 1.00 |
| us-anglo (29) | 1.00 | 1.00 | 1.00 |
| us-arabic (38) | 1.00 | 1.00 | 0.97 |
| us-east-asian (35) | 0.97 | 0.97 | 0.91 |
| us-eastern-european (27) | 1.00 | 1.00 | 0.96 |
| us-hispanic (29) | 0.86 | 0.86 | 0.79 |
| us-south-asian (20) | 1.00 | 1.00 | 1.00 |
| us-west-african (23) | 0.96 | 0.96 | 0.91 |

The groups are small (20 to 65 occurrences), so a difference of a few points
between two groups is within what a different seed could give. The gaps that
are large enough to note: Kannada and Malayalam names at higher thresholds,
Gujarati and Marathi names, and US Hispanic names (two surnames).

Persons by role, where the role has at least 10 occurrences and recall at 0.5
is below 0.90: applicant on the PAN forms 0.69 (n=16; names written one
letter to a box), landlord 0.67 (n=18), father 0.88 (n=33), dependent 0.88
(n=34), declarant 0.89 (n=27), narration-cut 0.89 (n=27; whole narration
names 0.95, n=85). By document kind at 0.5, person recall is lowest on Form
60 (0.62, n=13), the PAN application (0.68, n=25), Form 93 (0.80, n=10) and
rent receipts (0.82, n=28); precision is lowest on the PAN application (0.35)
and Form 26AS (0.43).

### Organisations by kind (untrained labels, recall, overlap)

| Kind (occurrences) | 0.3 | 0.5 | 0.7 |
|---|---:|---:|---:|
| Employer or client business (288) | 0.96 | 0.94 | 0.93 |
| Bank (56) | 0.98 | 0.91 | 0.86 |
| Public body (28) | 0.79 | 0.57 | 0.54 |

Organisation precision at 0.5 varies widely by document kind: 0.98 on the US
bank statement, 1.00 on the salary slip, 0.95 on the ITR-1; 0.03 on Form 16,
0.08 on the 1040 and the W-2, 0.02 on the PAN application.

### Addresses, and the 8-word limit both ways

The model cannot return a span longer than 8 words, and a "word" in its
splitter is any run of letters or digits or any single other character, so
"Dayton, OH 45402" is four words.

**Found in parts, at the model's own limit of 8** (trained42):

| | 0.3 | 0.5 | 0.7 |
|---|---:|---:|---:|
| All address plants (451): recall, overlap | 0.88 | 0.85 | 0.82 |
| Without bare state and country (397): recall, overlap | 0.88 | 0.85 | 0.82 |
| Whole addresses (178): recall, overlap | 0.99 | 0.99 | 0.99 |
| Whole addresses: fully covered by address rows | 0.40 | 0.35 | 0.33 |
| Whole addresses: mean share of characters covered | 0.79 | 0.72 | 0.67 |
| All address plants: fully covered | 0.61 | 0.57 | 0.54 |

**With the limit raised to 12** (the span head's `max_width` changed in
memory; the library's strict weight load succeeds because no weight depends
on the width; the model never saw a span longer than 8 words in training):

| | 0.3 | 0.5 | 0.7 |
|---|---:|---:|---:|
| Address recall, overlap | 0.88 | 0.85 | 0.83 |
| Address recall, exact (width 8: 0.44 / 0.40 / 0.38) | 0.47 | 0.41 | 0.38 |
| Whole addresses: fully covered | 0.44 | 0.38 | 0.35 |
| Whole addresses: mean share covered | 0.81 | 0.74 | 0.69 |
| Person recall / precision, overlap | 0.96 / 0.72 | 0.94 / 0.79 | 0.89 / 0.81 |

Raising the limit helps a little and costs nothing measurable in person
scores. It does not fix long addresses: at 0.5 most whole addresses are still
found as pieces with gaps.

**Address parts in boxes** (trained42, recall, overlap at 0.5): ZIP 1.00
(n=18), city 0.94 (18), street 0.83 (24), state 0.83 (46), town 0.81 (21),
place of signing 0.79 (57), PIN 0.68 (19), road 0.60 (10), premises 0.36
(14), area 0.36 (14), flat 0.10 (10). A flat number or a premises name alone
in a box, with its label on another line, is mostly not seen as an address.

### One letter to a box, and Form 15G

**Read with gaps** (trained42, recall by the right kind, overlap):

| Type (occurrences) | 0.3 | 0.5 | 0.7 |
|---|---:|---:|---:|
| Person (26) | 0.81 | 0.58 | 0.27 |
| Address (19) | 0.21 | 0.21 | 0.21 |
| SSN (28) | 0.00 | 0.00 | 0.00 |

A name the form takes as "M E N O N" is a real case on Form 49A and on the
1040's SSN boxes. The model reads each letter as a word. This is as much a
question for the reader (joining boxed letters) as for the model.

**Form 15G** (2 documents, 53 plants; in the totals above and apart here). Its
printed labels read as U+FFFD, which the tokenizer turns into unknown tokens;
the values we wrote are ordinary text. Too few plants to score most kinds:
person 4 of 4 found at 0.5; address recall 0.80 (n=10) at every threshold;
date recall 0.89 (n=19). Person precision on these two documents is 0.88 at
0.5. So on this form the model found the written values without readable
labels; two documents are too few to say more. The scores without the two
documents differ from the totals by less than 0.01 for person and address.

### Every other type

Recall by a row of the right kind, overlap. Trained labels from `trained42`,
untrained from `untrained`. "Packs" marks a type the app's pattern packs
already find (`engine/detect/README.md`); for those the number shows only
whether the model could serve as a second opinion, which the owner has not
asked for.

| Type (occurrences) | Label kind | 0.3 | 0.5 | 0.7 | |
|---|---|---:|---:|---:|---|
| Date, not of birth (854) | trained: date | 0.90 | 0.86 | 0.82 | |
| Email (56) | trained | 1.00 | 1.00 | 1.00 | packs |
| Phone (94) | trained | 0.91 | 0.91 | 0.90 | packs |
| UPI ID (109) | trained: account id | 0.92 | 0.83 | 0.81 | packs |
| Indian bank account (24) | trained | 1.00 | 1.00 | 1.00 | packs |
| US bank account (29) | trained | 0.45 | 0.45 | 0.41 | packs |
| US routing number (14) | trained | 0.57 | 0.57 | 0.57 | packs |
| IFSC (12) | trained: routing | 0.00 | 0.00 | 0.00 | packs |
| PAN (103) | trained: government or tax id | 0.68 | 0.62 | 0.34 | packs |
| TAN (44) | trained: government or tax id | 0.39 | 0.27 | 0.16 | packs |
| GSTIN (15) | trained: government or tax id | 1.00 | 0.47 | 0.20 | packs |
| Aadhaar (15) | trained: government or tax id | 0.33 | 0.27 | 0.20 | packs |
| SSN (90) | trained: government or tax id | 0.62 | 0.53 | 0.42 | packs |
| EIN (27) | trained: government or tax id | 0.78 | 0.56 | 0.41 | packs |
| Reference number (376) | trained: account id | 0.16 | 0.13 | 0.09 | |
| Amount (1593) | untrained: money amount | 0.90 | 0.82 | 0.60 | |
| Designation (116) | untrained: job title | 0.85 | 0.79 | 0.70 | |
| Relationship (22) | untrained | 1.00 | 1.00 | 0.95 | |
| Status (126) | untrained | 0.19 | 0.17 | 0.13 | |
| Relative's name (71 persons with a relative's role) | untrained: relative name | 0.37 | 0.21 | 0.04 | |

Precision, overlap, of each kind's rows at 0.3 / 0.5 / 0.7. Trained: date
0.74 / 0.80 / 0.87; email 0.29 / 0.32 / 0.35 (104 email rows at 0.5 are on a
UPI ID, which looks like an email address; US email precision is 1.00); phone
0.46 / 0.56 / 0.67; government or tax id 0.30 / 0.37 / 0.40; bank account
0.06 / 0.09 / 0.11; routing 0.31 / 0.33 / 0.38; account id 0.52 / 0.62 /
0.75. Untrained: amount 0.64 / 0.78 / 0.85; designation 0.12 / 0.17 / 0.21;
relationship 0.03 / 0.04 / 0.05; status 0.03 / 0.04 / 0.08; reference number
0.19 / 0.30 / 0.48; relative's name 0.13 / 0.27 / 0.23.

Labels with nothing planted in the set still returned rows, all false:
payment card 0.82 rows a page at 0.5 (mostly on dates and amounts), IP
address 0.37, passport 0.06, licence 0.05, credential 0.01, nationality 0.73.

**Too rare to score** (under 10 occurrences): gender (5), government-id (5),
in-uan (4), us-ptin (6). No passport, licence, payment card, IP address,
credential or nationality is planted.

Reading it: the model is not a replacement for the pattern packs on
identifiers (PAN 0.62, TAN 0.27, SSN 0.53 at 0.5; IFSC never). It is strong
on dates and emails, usable on amounts and job titles as untrained labels at
low thresholds, and weak on status and on telling a relative's name from any
other name.

### The cost of more labels

Accuracy, the four headline kinds with each label set (recall / precision,
overlap):

| | 0.3 | 0.5 | 0.7 |
|---|---|---|---|
| Person, small | 0.93 / 0.46 | 0.89 / 0.60 | 0.82 / 0.74 |
| Person, trained42 | 0.96 / 0.73 | 0.93 / 0.80 | 0.89 / 0.82 |
| Person, full | 0.96 / 0.73 | 0.93 / 0.82 | 0.90 / 0.86 |
| Address, small | 0.83 / 0.31 | 0.80 / 0.38 | 0.75 / 0.46 |
| Address, trained42 | 0.88 / 0.57 | 0.85 / 0.67 | 0.82 / 0.78 |
| Address, full | 0.88 / 0.61 | 0.86 / 0.72 | 0.84 / 0.81 |
| Date of birth, small | 0.95 / 0.09 | 0.95 / 0.10 | 0.95 / 0.12 |
| Date of birth, trained42 | 0.95 / 0.13 | 0.95 / 0.15 | 0.95 / 0.18 |
| Date of birth, full | 0.95 / 0.11 | 0.95 / 0.13 | 0.95 / 0.16 |
| Organisation, small | 0.97 / 0.17 | 0.95 / 0.22 | 0.90 / 0.28 |
| Organisation, untrained | 0.95 / 0.16 | 0.91 / 0.20 | 0.89 / 0.26 |
| Organisation, full | 0.90 / 0.29 | 0.85 / 0.35 | 0.81 / 0.44 |

More labels did not lose accuracy here; they gained it. With the other
trained labels present, text that the small set marked as a person or an
address goes to a better-fitting label instead, and precision rises by 20 to
29 points for person and address at 0.5. With all 52 labels, organisation
precision rises too (0.35 against 0.20) at a cost in recall (0.85 against
0.91).

Prompt tokens, paid again in every window: small 39, trained42 184,
untrained 38, full 211. With a 512-token window that leaves 473, 328, 474 and
301 tokens of text. All runs here used the 301-token windows, so the small
set could have had 172 more text tokens a window, which would mean fewer
windows a page.

Time per window in Python, this machine only. Command:
`uv run python -m harness.time_labels --windows gliner2-pii-full-b512 --sample 20 --repeats 5`
(PyTorch, 20 of the set's windows of at most 301 text tokens, five repeats
after one warm-up, nothing else of the spike running):

| Device | Label set | Prompt tokens | Milliseconds per window, median | Lowest | Highest |
|---|---|---:|---:|---:|---:|
| CPU | small | 39 | 157 | 156 | 159 |
| CPU | trained42 | 184 | 235 | 227 | 282 |
| CPU | full | 211 | 246 | 245 | 263 |
| MPS (Apple GPU) | small | 39 | 81 | 81 | 81 |
| MPS | trained42 | 184 | 136 | 136 | 137 |
| MPS | full | 211 | 148 | 147 | 151 |

Going from 9 labels to 42 costs about 50% more time a window on CPU and 68%
more on the GPU, for the same text. Ten more labels on top cost another 5 to
9%. The browser's figures for the two label sets are in B3.

### Rows a user would face

Model rows per page and the share that are true, over all 207 pages:

| Label set | 0.3 | 0.5 | 0.7 |
|---|---|---|---|
| small (9 labels) | 31.9 rows, 27% true | 23.8, 34% | 18.2, 40% |
| trained42 | 37.2, 51% | 29.5, 59% | 23.5, 66% |
| untrained (10) | 42.8, 26% | 28.6, 34% | 18.9, 41% |
| full (52) | 59.7, 46% | 44.3, 54% | 33.3, 61% |

By kind with trained42 at 0.5: person 8.4 rows a page, address 6.4, date 4.4,
bank account 2.1, government or tax id 2.0, date of birth 1.9, account id
1.3. These pages are dense forms and statements; a page of a real client
file may hold less.

### What the false rows fall on

Rows that are not true, trained42 at 0.5, the largest groups: a
date-of-birth row on another date (279); an address row on nothing planted
(194) or on an amount (184); a date row on nothing planted (173); a person
row on nothing planted (160) or on an organisation (155); a tax-id row on a
reference number (147); a bank-account row on nothing planted (138) or on an
organisation (119); an email row on a UPI ID (104); a payment-card row on a
date (93).

155 person rows on organisations is the confusion the model card warns of:
firms named after people are in the set on purpose.

### Pages read with an overlap

The owner decided the product puts the last lines of page N in front of page
N+1. Measured on the 65 documents of two pages or more (166 pages, 3,810
plants), `full` label set, with 0, 3 and 10 lines carried; a span lying wholly
in the carried lines is not counted again.

Commands: `harness.windows ... --carry-lines 3` and `10`, two runs, then
`uv run python -m harness.carry --runs gliner2-pii-full gliner2-pii-full-carry3 gliner2-pii-full-carry10`.

| Recall / precision, overlap, at 0.5 | No carry | 3 lines | 10 lines |
|---|---|---|---|
| Person | 0.92 / 0.77 | 0.93 / 0.78 | 0.94 / 0.78 |
| Address | 0.84 / 0.71 | 0.84 / 0.69 | 0.84 / 0.69 |
| Date of birth | 0.84 / 0.04 | 0.84 / 0.04 | 0.84 / 0.04 |
| Organisation | 0.86 / 0.36 | 0.87 / 0.36 | 0.86 / 0.37 |

*   **The overlap changes recall and precision by at most two points, at any
    threshold.** On this set it neither helps nor hurts.
*   **What the carried lines were:** with 3 lines, 87 of 230 carried lines
    were a footer or page number, and 16 of 101 pages carried nothing but
    footer lines; with 10 lines, 274 of 832 and 3 of 101. A line counts as a
    footer when it holds no letters besides "page" and "of", or when the same
    line is among the last 10 lines of every page of its document. Every
    template carries a "synthetic specimen" footer, which a real document
    would not, so the footer share here is higher than real files would give.
*   **Values that cross a page break:** the set holds one (a name in the
    two-page engagement letter, first name ending page 1, surname starting
    page 2). It was not found as one row with 0, 3 or 10 carried lines; each
    half was found separately. One value is too few to conclude from. No
    document was built only for this, as instructed.

### Bigger windows

Added at the owner's request on 8 December, after the main runs: is a
512-token window too small? The 42 trained labels on the same 106 documents,
with windows cut at 512, 1,024 and 2,048 tokens (prompt included) and with
each page as one window. Everything else is unchanged. **Above 512 the model
runs outside the length it was trained at;** the library has no length check.

Commands, for each budget B of 512, 1024, 2048 and 8192:
`uv run python -m harness.windows --adapter gliner2_pii --option labels=trained42 --budget B --name gliner2-pii-trained42-bB`,
then
`uv run python -m harness.run --option labels=trained42 --option device=mps --option batch_size=1 --windows gliner2-pii-trained42-bB --name gliner2-pii-trained42-bB`.
The whole-page run failed on the Apple GPU ("command buffer exited with error
status", probably out of GPU memory; not confirmed) and was run on the CPU
instead. The 512 row is not the main run above: those windows were cut for the
52-label prompt (301 text tokens); these are cut for the 42-label prompt (328).

Recall / precision, overlap, at 0.5:

| Window, prompt included (text tokens) | Windows for 207 pages | Person | Address | Date of birth | Date | Tax or government id | Rows a page, share true |
|---|---:|---|---|---|---|---|---|
| 512 (328) | 797 | 0.94 / 0.81 | 0.86 / 0.67 | 0.95 / 0.14 | 0.86 / 0.81 | 0.50 / 0.39 | 28.8, 59% |
| 1,024 (840) | 328 | 0.92 / 0.85 | 0.86 / 0.80 | 0.97 / 0.18 | 0.87 / 0.86 | 0.43 / 0.41 | 24.7, 66% |
| 2,048 (1,864) | 231 | 0.93 / 0.88 | 0.85 / 0.84 | 0.97 / 0.27 | 0.87 / 0.90 | 0.42 / 0.40 | 22.6, 71% |
| Whole page (up to 6,002) | 207 | 0.92 / 0.88 | 0.86 / 0.83 | 0.97 / 0.26 | 0.87 / 0.90 | 0.41 / 0.40 | 22.5, 71% |

At 0.3 and 0.7 the pattern is the same: person 0.96 / 0.74 and 0.91 / 0.84 at
512 against 0.95 / 0.81 and 0.88 / 0.90 at 2,048; address 0.88 / 0.57 and 0.82
/ 0.79 against 0.89 / 0.81 and 0.83 / 0.84.

*   **Bigger windows raise precision and leave recall about where it was.**
    From 512 to 2,048, address precision at 0.5 goes from 0.67 to 0.84, person
    from 0.81 to 0.88, date of birth from 0.14 to 0.27, while recall moves by
    two points or less. A user faces 22.6 rows a page instead of 28.8, and
    71% of them are true instead of 59%.
*   **Most of the gain is in by 1,024 for addresses, and by 2,048 for the
    rest.** A whole page as one window is the same as 2,048 to within a
    point: half the pages are under 706 tokens and only a few exceed 1,864.
*   **Running past the trained length did not break the model on this set.**
*   **What got worse:** recall on tax and government ids falls from 0.50 to
    0.42 (the pattern packs cover those); Indian person recall slips from
    0.92 to 0.89 while US rises from 0.98 to 0.99; phone recall drops from
    0.93 to 0.90 only with whole pages.
*   **It does not fix long addresses.** Whole addresses fully covered at 0.5:
    0.37, 0.37, 0.35, 0.34. That is the 8-word span limit, not the window.
*   **Speed and memory with bigger windows were not measured in the
    browser.** The bench's inputs are windows of at most 485 tokens.
    Attention cost grows faster than the length, so a 2,048-token window
    costs more than four 512-token ones in the encoder, while the label
    prompt is paid once instead of four times. In Python the whole set took
    184 s at 512, 171 s at 1,024 and 200 s at 2,048 on the Apple GPU with
    other work running, which is not a measurement, and 328 s for whole pages
    on the CPU.
*   **Caution:** this comparison was made after the main results were seen,
    on the same documents. It was not used to pick anything, but it is one
    set and one split.

## B2: the ONNX file, and what it loses

### The export

*   **Our own, from the authors' weights.** `torch.onnx.export` (the
    TorchScript exporter, `dynamo=False`), opset 17, of a wrapper around the
    library's own modules (`tools/ner-spike/export/gliner_onnx.py`). The
    library was not changed. No package was added for it.
*   **The public export scripts were not used.** They sit on GitHub and in a
    third-party Hugging Face repository, neither on the approved list, so
    they were not fetched. The plan said "with the public export scripts";
    the export was written from the installed library source instead.
*   **One graph.** Inputs, all int64: `input_ids`, `attention_mask`,
    `word_index`, `word_count`, `label_index`, `prompt_index`, `span_widths`.
    Outputs: `span_logits` and `count_logits`. The labels are part of the
    input and the label count is dynamic, so one file serves any label set;
    the span width is an input too, so one file serves 8 and 12.
*   **Three rewrites, each giving the same numbers:** only the first step of
    the count GRU is run (entity extraction uses only that); span ends are
    gathered with a `span_widths` input; the batch is a graph dimension.
*   All operators are in the default ONNX domain; no file uses external data.

| File | Bytes | SHA-256 (start) | How |
|---|---:|---|---|
| `gliner2-pii.fp32.onnx` | 1,224,528,606 | `26fe49a5` | the export |
| `gliner2-pii.fp16.onnx` | 613,072,419 | `5e36b291` | ONNX Runtime's float16 converter, inputs and outputs kept |
| `gliner2-pii.int8.onnx` | 379,676,260 | `8814a112` | ONNX Runtime dynamic quantisation, QInt8, per tensor |

Full hashes are in `models/onnx/manifest.json` in the data folder.

### Each file against PyTorch, on all 888 windows of the set

Command: `uv run python -m export.compare <windows.jsonl> --labels small`
and `--labels trained42`. PyTorch on CPU at fp32 against each file in ONNX
Runtime on CPU; both sides decoded by the same library code. "Windows that
differ" is at threshold 0.5; the spans PyTorch returned at 0.5 number 6,743
(small) and 8,634 (trained42).

| File | Labels | Largest change in a span probability | Windows that differ at 0.5 (of 888) | Spans added / lost at 0.5 |
|---|---|---:|---:|---|
| fp32 | small | 0.00005 | 0 | 0 / 0 |
| fp32 | trained42 | 0.00006 | 0 | 0 / 0 |
| fp16 | small | 0.018 | 8 | 1 / 7 |
| fp16 | trained42 | 0.016 | 21 | 8 / 14 |
| 8-bit | small | 0.993 | 718 | 849 / 3,823 |
| 8-bit | trained42 | 0.999 | 614 | 640 / 5,862 |

*   **fp32 is the same model:** no span differs at 0.3, 0.5 or 0.7.
*   **fp16 stays close:** at 0.3 it differs in 20 and 22 windows, at 0.7 in 11
    and 6; a dozen or two spans out of thousands, all near the threshold.
*   **The 8-bit file does not work.** It loses more than half the spans.
    Per-channel quantisation was no better on the sample windows (9 of 16
    windows differing against 10), and keeping the head or the embedding
    table at fp32 did not help; the loss is in the quantised encoder. Other
    ways to an 8-bit or 4-bit file (static quantisation with calibration,
    quantising only some operators) were not tried.
*   At width 12, on the first 300 windows with trained42: fp32 no difference;
    fp16 8 windows at 0.5.

**The smallest file that stays close is fp16, 613 MB.**

### B1 again on fp16

Command: `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=fp16 --option labels=trained42 --windows gliner2-pii-full-b512`,
and the same with `labels=untrained`. Same windows, same Python pre- and
post-processing; only the tensor computation goes through ONNX Runtime.

| Overlap, at 0.5 | PyTorch: recall / precision (rows) | fp16: recall / precision (rows) |
|---|---|---|
| Person | 0.9345 / 0.7962 (1,742) | 0.9345 / 0.7962 (1,742) |
| Address | 0.8514 / 0.6689 (1,326) | 0.8514 / 0.6712 (1,323) |
| Date of birth | 0.9508 / 0.1495 (388) | 0.9508 / 0.1491 (389) |
| Organisation (untrained) | 0.9086 / 0.2047 (1,656) | 0.9086 / 0.2048 (1,655) |

Over every kind and every threshold, the largest difference in any recall or
precision is 0.0045 with trained42 and 0.0141 with the untrained labels (on a
kind with few rows). The fp16 file loses nothing that matters on this set.

### Memory in Python

Command: `uv run python -m export.memory <windows.jsonl> -n 20`. This machine
only. Each run is a fresh process on CPU with the `small` labels and 20 real
windows; resident memory is polled every 5 ms from a thread with `psutil`,
and `ru_maxrss` is the kernel's own peak for the process. Nothing else of the
spike was running. (The result file's note says other agents were running;
that line is fixed text from an earlier run and was not true of this one.)

| Run | Resident after imports | After load | Peak while running | Kernel's peak |
|---|---:|---:|---:|---:|
| PyTorch, fp32 | 381 MB | 1,574 MB | 1,682 MB | 2,912 MB |
| ONNX Runtime, fp32 | 387 MB | 2,423 MB | 2,434 MB | 2,757 MB |
| ONNX Runtime, fp16 | 375 MB | 1,963 MB | 1,967 MB | 1,967 MB |
| ONNX Runtime, 8-bit | 381 MB | 1,648 MB | 1,657 MB | 1,657 MB |

The fp16 file is half the size of fp32 on disk and holds about 1.6 GB above
the bare process against 2.0 GB: ONNX Runtime's CPU provider does not keep it
at half. Why was not looked into. These are Python numbers; the browser's are
in B3.

## B3: speed and memory in Chrome

A bench page of its own (`tools/ner-spike/bench/`), served from this machine
on port 4321 and driven by Playwright in headless Chrome 158 with ONNX
Runtime Web 1.31.1. The page feeds the graph the exact tensors the Python side
prepared and hands back the raw outputs, so no pre- or post-processing is
written in TypeScript. The browser context refuses every origin but the local
server; it blocked 0 requests.

Command: `caffeinate -dimsu node tools/ner-spike/bench/run.mjs --all --run-name awake-2026-12-08`
(8 December 2026, 86 minutes). Inputs: 40 windows of the real set, spread
from short to long, prepared with `uv run python -m export.prepare_bench <windows.jsonl> -n 40`,
for two label sets: `small` (9 labels, 39 prompt tokens, inputs of 109 to 340
tokens) and `trained42` (42 labels, 184 prompt tokens, 254 to 485 tokens).
Each window runs once untimed, then five times.

**Everything in this section is this machine only: Apple M3 Pro, 18 GB,
Chrome 158.0.8127.108, on battery power with low power mode off.**

*   **A first full run is discarded.** The Mac is set to sleep after one
    minute idle and slept part-way through it; every configuration after that
    timed out. The run reported here kept the machine awake with
    `caffeinate`. Its first four configurations agree with the four that
    finished before the sleep (105 against 106 ms, 164 against 162, 1,528
    against 1,527, 2,258 against 2,257).
*   **WebGPU works headless with no extra flag.** The adapter reported is
    Apple, `metal-3`, with `shader-f16`.
*   **"Several threads" is four,** ONNX Runtime Web's own default on this
    machine (11 logical cores). The server sends the two cross-origin
    isolation headers threads need.

### Did each file load, and are its outputs right?

All 18 configurations loaded and ran; nothing crashed. The outputs are
compared with Python ONNX Runtime's for the same file and inputs. "Cells
that flip" counts span cells above the threshold in one and not the other,
over all 40 windows.

| File | Backend | Largest change in a span logit, 9 / 42 labels | Cells that flip at 0.5, 9 / 42 labels | Right? |
|---|---|---|---|---|
| fp32 | WebGPU | 0.007 / 0.006 | 0 / 0 | yes |
| fp32 | WebAssembly, 1 and 4 threads | 0.003 / 0.002 | 0 / 0 | yes |
| fp16 | WebGPU | 30 / 49 | 8 / 19 | **no** |
| fp16 | WebAssembly, 1 and 4 threads | 0.38 / 0.69 | 0 / 1 | nearly: one cell lost at 0.3 and 0.5 with 42 labels, none at 0.7 |
| 8-bit | WebGPU | 31 / 24 | 89 / 64 | **no** |
| 8-bit | WebAssembly, 1 and 4 threads | 36 / 34 | 79 / 60 | **no** |

*   **fp32 is right on every backend.**
*   **fp16 breaks on WebGPU.** Seen in two separate runs. Why was not looked
    into; the fp16 file was made by ONNX Runtime's float16 converter and the
    adapter offers `shader-f16`. An fp16 file made another way, or an fp32
    file run with fp16 on the GPU only, was not tried.
*   **fp16 on WebAssembly is close but not identical** to Python's fp16.
*   **The 8-bit file is wrong everywhere,** as in Python.

### Cold load

"Fetch" is the model file from the local server into memory, so it shows this
disk, not a download. "Create" is `InferenceSession.create` from those bytes.

| File (size) | Backend | Fetch | Create session | First run, 9 / 42 labels |
|---|---|---:|---:|---|
| fp32 (1,225 MB) | WebGPU | 1.1 to 1.8 s | 3.2 to 3.3 s | 319 / 157 ms |
| fp32 | WebAssembly, 1 thread | 1.1 s | 1.4 s | 507 / 1,172 ms |
| fp32 | WebAssembly, 4 threads | 1.1 to 1.2 s | 1.4 to 1.9 s | 168 / 369 ms |
| fp16 (613 MB) | WebGPU | 0.6 to 0.7 s | 1.2 to 1.3 s | 107 / 136 ms |
| fp16 | WebAssembly, 1 thread | 0.6 s | 1.0 s | 834 / 1,518 ms |
| fp16 | WebAssembly, 4 threads | 0.6 s | 1.0 to 1.1 s | 277 / 465 ms |
| 8-bit (380 MB) | WebGPU | 0.4 s | 1.3 s | 309 / 489 ms |
| 8-bit | WebAssembly, 1 thread | 0.4 to 0.5 s | 0.9 s | 524 / 1,161 ms |
| 8-bit | WebAssembly, 4 threads | 0.4 s | 0.9 s | 170 / 341 ms |

A real first load also has to download the file once: 1,225 MB or 613 MB.
That was not measured.

### Time per window

Median over the 40 windows of each window's median of five runs, and the
worst 90th percentile of any window.

| File | Backend | 9 labels: median (worst p90) | 42 labels: median (worst p90) | Milliseconds per 100 input tokens, 9 / 42 |
|---|---|---|---|---|
| fp32 | WebGPU | 105 ms (124) | 164 ms (200) | 31 / 35 |
| fp32 | WebAssembly, 1 thread | 1,528 ms (1,606) | 2,258 ms (2,366) | 465 / 477 |
| fp32 | WebAssembly, 4 threads | 417 ms (480) | 629 ms (720) | 126 / 132 |
| fp16 | WebGPU (outputs wrong) | 75 ms (88) | 124 ms (148) | 23 / 26 |
| fp16 | WebAssembly, 1 thread | 1,873 ms (2,036) | 2,676 ms (2,849) | 578 / 566 |
| fp16 | WebAssembly, 4 threads | 523 ms (713) | 742 ms (1,037) | 163 / 156 |
| 8-bit (outputs wrong) | WebGPU | 468 ms (616) | 707 ms (854) | 148 / 150 |
| 8-bit (outputs wrong) | WebAssembly, 1 thread | 1,533 ms (1,608) | 2,258 ms (2,353) | 468 / 477 |
| 8-bit (outputs wrong) | WebAssembly, 4 threads | 412 ms (468) | 617 ms (735) | 125 / 130 |

*   **WebGPU is about 14 times faster than one WebAssembly thread and about 4
    times faster than four threads** on this machine.
*   **Four threads are about 3.6 times faster than one.**
*   **42 labels cost about 50% more time a window than 9,** for the same
    text, on every backend: the cost per input token is the same, and the
    prompt adds 145 tokens.
*   **fp16 is slower than fp32 on WebAssembly** (about 20%), and the 8-bit
    file is no faster than fp32 there. A smaller file bought no speed on
    WebAssembly. On WebGPU the 8-bit file is more than four times slower than
    fp32.

### Memory, read from outside Chrome

Sampled over Chrome's whole process tree as started by Playwright (browser,
GPU, renderer and utility processes), two ways: the summed resident memory
from `ps` every 200 ms, and macOS `footprint` over the same processes every
second. Summed resident memory counts shared pages once per process, so it
over-counts. `footprint` counts dirty and compressed memory once and leaves
out clean file-backed pages, so it can under-count. Before any load the tree
is about 645 MB resident and 330 MB footprint. The two label sets give nearly
the same memory; the higher of the two is shown. In megabytes.

| File | Backend | Footprint: load peak | Footprint: run peak | Footprint: steady while running | Resident sum: load peak | Resident sum: run peak |
|---|---|---:|---:|---:|---:|---:|
| fp32 | WebGPU | 6,664 | 7,558 | 7,009 | 4,698 | 3,468 |
| fp32 | WebAssembly, 1 thread | 4,566 | 3,456 | 3,408 | 5,842 | 4,423 |
| fp32 | WebAssembly, 4 threads | 4,545 | 3,422 | 3,384 | 5,052 | 4,109 |
| fp16 | WebGPU | 3,454 | 3,946 | 3,824 | 4,186 | 5,035 |
| fp16 | WebAssembly, 1 thread | 2,457 | 2,173 | 2,115 | 3,791 | 3,556 |
| fp16 | WebAssembly, 4 threads | 2,423 | 2,093 | 2,063 | 3,822 | 3,480 |
| 8-bit | WebGPU | 1,567 | 2,596 | 2,526 | 2,729 | 3,533 |
| 8-bit | WebAssembly, 1 thread | 1,611 | 1,386 | 1,324 | 2,603 | 2,503 |
| 8-bit | WebAssembly, 4 threads | 1,629 | 1,328 | 1,280 | 2,624 | 2,433 |

*   **Loading costs more than running.** On WebAssembly the fp32 file peaks at
    about 4.5 GB of footprint while it loads (the fetched bytes and the
    session's copy are both held) and settles at about 3.4 GB.
*   **On WebAssembly, memory follows the file size:** roughly three times the
    file while running (3.4 GB for 1.2 GB, 2.1 GB for 0.6 GB, 1.3 GB for
    0.4 GB).
*   **WebGPU holds about twice as much as WebAssembly** for fp32: 7 GB of
    footprint. The GPU process alone peaks at 1.7 GB resident.
*   The page's own figure (`measureUserAgentSpecificMemory`) answered only in
    some runs: 3,088 MB for fp32 on WebAssembly, 1,864 MB for fp16, 1,005 MB
    for 8-bit. It is given for comparison only.

### With a second heavy consumer in the tab

A Web Worker allocates and touches 300 MB before the model loads. **It is a
stand-in for the app's PDF worker holding a large document, not the app.**
Four windows each, 9 labels.

| File | Backend | Loaded and ran | Footprint peak | Resident sum peak |
|---|---|---|---:|---:|
| fp32 | WebGPU | yes | 7,057 | 4,211 |
| fp32 | WebAssembly, 1 thread | yes | 4,832 | 5,769 |
| fp32 | WebAssembly, 4 threads | yes | 4,850 | 4,638 |
| fp16 | WebGPU | yes | 2,964 | 5,105 |
| fp16 | WebAssembly, 1 thread | yes | 2,530 | 4,092 |
| fp16 | WebAssembly, 4 threads | yes | 2,931 | 4,133 |
| 8-bit | WebGPU | yes | 2,458 | 3,601 |
| 8-bit | WebAssembly, 1 thread | yes | 1,745 | 2,912 |
| 8-bit | WebAssembly, 4 threads | yes | 1,813 | 2,924 |

Every file still loaded and ran on every backend; nothing crashed. Against the
runs without it, the stand-in raised the WebAssembly footprint peaks by 70 to
510 MB.

### Loading on demand, and unloading

Added on 8 December for the owner's question of loading the model only when
it is needed. A separate short mode of the bench:
`caffeinate -dimsu node tools/ner-spike/bench/run.mjs --cycle --run-name cycle-2026-12-08`
(7 minutes). A dedicated Web Worker owns ONNX Runtime Web and the session;
the page only stores the file, starts the worker and terminates it. The file
is stored once in the browser's own storage and read back from there. Each
configuration runs three cycles of: fresh worker, read the file, create the
session, run three windows, release the session, terminate the worker. 9
labels. This machine only. Left out: the 8-bit file, fp16 on WebGPU (both give
wrong outputs), the 42-label set, and the output check.

**Storing the file.** Neither store refused the 1.2 GB file; the fresh
profile's quota was 10,240 MB. Writing fp32 took 1.4 to 1.7 s to OPFS and 1.3
to 1.5 s to Cache Storage (from the local server, so no download is in it).
Reading it back took about 420 ms from Cache Storage and 100 to 180 ms from
OPFS.

**Time for each load** (three cycles; the range over them):

| File | Backend | Read from OPFS | Create session | First run |
|---|---|---:|---:|---:|
| fp32 | WebAssembly, 4 threads | 115 to 153 ms | 1.2 to 1.5 s | 182 to 191 ms |
| fp32 | WebAssembly, 1 thread | 102 to 179 ms | 1.1 to 1.6 s | 502 to 509 ms |
| fp32 | WebGPU | 108 to 283 ms | 1.9 to 2.9 s | 236 to 319 ms |
| fp16 | WebAssembly, 4 threads | 51 to 68 ms | 0.9 to 1.0 s | 286 to 359 ms |

So a load on demand, with the file already stored, costs about 1.3 to 1.7 s
for fp32 on WebAssembly, 2.0 to 3.2 s on WebGPU and about 1.0 s for fp16 on
WebAssembly, before the first window. The second and third loads cost the
same as the first or a little less. (The run times of this mode are for three
short windows and are not comparable with "Time per window" above.)

**Memory at each stage** (macOS footprint of Chrome's process tree, MB; the
range over three cycles):

| File | Backend | Before | Peak while loading | While running | After `session.release()` | After `worker.terminate()` |
|---|---|---:|---:|---:|---:|---:|
| fp32 | WebAssembly, 4 threads | 195 to 270 | 4,549 to 4,621 | 3,352 to 3,523 | 3,347 to 3,422 | 192 to 270 |
| fp32 | WebAssembly, 1 thread | 195 to 428 | 4,532 to 4,779 | 3,337 to 3,577 | 3,325 to 3,570 | 184 to 428 |
| fp32 | WebGPU | 222 to 307 | 6,594 to 6,786 | 7,105 to 7,490 | 5,377 to 5,735 | 204 to 307 |
| fp16 | WebAssembly, 4 threads | 192 to 289 | 2,553 to 2,682 | 2,055 to 2,147 | 2,049 to 2,073 | 189 to 289 |

*   **Releasing the session gives nothing back on WebAssembly.** The footprint
    stays at the running level. On WebGPU it falls by about 1.7 GB and more
    than 5 GB stays.
*   **Terminating the worker gives everything back.** Every cycle was at the
    baseline again within about 2 s (the sampling is every 500 ms), with no
    creep over three cycles.
*   **The load peak repeats on every load,** about one file's worth above the
    running level: 4.6 GB against 3.4 GB for fp32 on WebAssembly.
*   **No way round two copies while loading was found.** Read from the
    installed package, not measured: `InferenceSession.create` takes a URL, an
    `ArrayBuffer`, a `Uint8Array` or separate weight files, and each path
    holds the whole file in one JavaScript buffer and then copies it into the
    WebAssembly memory.
*   **A second session in the same worker reuses the WebAssembly memory:**
    3,339 MB after the second create against 3,329 MB after the first (fp32,
    4 threads). So keeping the worker and releasing the session saves nothing
    and costs nothing; only terminating frees memory.
*   **On WebGPU a second session in the same worker failed to create**
    (`operation does not support unaligned accesses`). Why was not
    determined. A fresh worker for each load works.

What this says for loading only when required: it is workable on this machine
if the model lives in its own worker that is terminated after use. Each load
then costs one to three seconds and the load peak again. Not measured: a
weaker machine, a real first download, many load cycles in a long-lived tab,
and the 42-label set.

### The largest file on WebAssembly

**The largest file that loaded and ran on WebAssembly on this machine is the
fp32 file, 1,224,528,606 bytes,** on one thread and on four, with both label
sets, and again beside the 300 MB stand-in. The highest Chrome-tree peak in
those runs was 4.6 GB of footprint (4.8 GB with the stand-in) and 5.8 GB of
summed resident memory, on a machine with 18 GB. That is room to spare here.
No larger file was tried, so this is the largest tried, not a ceiling.

This machine only. It says nothing about a weaker laptop. For one, the same
run would have to be made on that laptop: its memory, what else is open, its
Chrome's per-tab and WebAssembly memory limits, and whether a 1.2 GB buffer
can be allocated at all in a tab on an 8 GB machine.

### Throttled four times

One configuration, as a rough stand-in for a weaker laptop and not proof for
one: fp16 on WebAssembly with four threads, 9 labels, with the DevTools
processor throttle at four times.

| | Busy loop on the main thread | Busy loop on a worker | Time per window |
|---|---:|---:|---:|
| Unthrottled | 460 ms | 457 ms | 266 ms |
| Throttled | 1,887 ms | 472 ms | 1,055 ms |

**The throttle reaches the main thread only.** Chrome refuses it for worker
targets ("Operation is only supported for pages, not workers"), and a busy
loop on a worker ran at the same speed throttled and not. The model run still
slowed four times, which shows that with four threads ONNX Runtime Web does
part of its work on the page's main thread and the others wait for it. So the
1,055 ms is what a throttled main thread costs, not what a processor four
times slower would give, and a product that runs the model in its own worker
would not be slowed by this throttle at all. A weaker machine has to be
measured on a weaker machine.

### Projected time for a 100-page document

A projection from measured numbers, not a measurement. Command:
`node tools/ner-spike/bench/project.mjs <results.json> <windows.jsonl>`. For
each configuration a line is fitted to time against input tokens over the 40
windows (r² 0.95 to 0.998), and every one of the set's 888 windows is priced
with it; none lies outside the fitted range. The set has 4.29 windows a page
(888 over 207 pages, mean 254 text tokens a window), so 100 pages are 429
windows. This machine only.

| File | Backend | 9 labels | 42 labels |
|---|---|---:|---:|
| fp32 | WebGPU | 39 s | 65 s |
| fp32 | WebAssembly, 4 threads | 159 s | 247 s |
| fp32 | WebAssembly, 1 thread | 582 s | 891 s |
| fp16 | WebAssembly, 4 threads | 207 s | 297 s |
| fp16 | WebAssembly, 1 thread | 731 s | 1,064 s |
| fp16 | WebGPU (outputs wrong) | 29 s | 49 s |

What the projection leaves out or bends:

*   **These are dense pages.** The set is forms and statements at about 930
    tokens a page; a page of prose or a sparse page costs less.
*   **The 9-label figure is too high.** The windows were cut for the 52-label
    prompt, so each holds at most 301 text tokens; with 9 labels a window
    could hold 473 and a page would need fewer windows.
*   **Only the model's time.** Reading the page, tokenizing, decoding and the
    one-time load are not in it.
*   **One page at a time, one window at a time.** No batching was measured in
    the browser.

## Smaller files, and memory in the tab

Added on 8 December for two questions from the owner: can fp16 be made to
work, and what does a smaller file cost. The owner's aim is a lower memory
peak in the tab, so memory is the measure here, not size on disk. Code:
`tools/ner-spike/export/variants.py`; the full table with every run named is
`gliner2-spike-tables/smaller-files.md`. This machine only; other work shared
the machine during the memory runs.

**The finding: narrow only the word-embedding table.** That table is 192
million of the model's 307 million parameters (250,112 pieces by 768). Stored
narrow, with the rest of the model left at fp32, only the rows a window
uses are widened, so nothing is computed in reduced precision and the outputs
are right on every backend.

Memory is macOS footprint of Chrome's process tree (9 labels, 5 windows,
sampled every 300 ms). "Right" means the browser's outputs match Python's for
the same file with both label sets. Accuracy is the harness on all 888
windows with the 42 trained labels, against PyTorch.

| File | Size | WebAssembly, 4 threads: load peak / running | WebGPU: load peak / running | Right on WebGPU / WebAssembly | Spans added / lost at 0.5 (of 8,634) | Person recall / precision at 0.5 | Address recall / precision at 0.5 |
|---|---:|---|---|---|---|---|---|
| fp32 | 1,225 MB | 4.6 GB / 3.4 GB | 6.9 GB / 6.5 GB | yes / yes | 0 / 0 | 0.934 / 0.796 | 0.851 / 0.669 |
| fp16, everything (existing) | 613 MB | 2.6 GB / 2.0 GB | 3.4 GB / 3.5 GB | **no** / one cell off with 42 labels | 8 / 14 | 0.934 / 0.796 | 0.851 / 0.671 |
| **Embedding table at 8 bits, rest fp32** | 649 MB | 2.6 GB / 2.0 GB | 2.5 GB / 2.7 GB | yes / yes | 59 / 53 | 0.934 / 0.797 | 0.851 / 0.667 |
| The same, with pre-packing off | 649 MB | 2.4 GB / 1.75 GB | not run | yes on WebAssembly | same file | same | same |
| **Embedding table at fp16, rest fp32** | 840 MB | 3.1 GB / 2.4 GB | 3.9 GB / 4.5 GB | yes / yes | 0 / 0 | 0.934 / 0.796 | 0.851 / 0.669 |
| All weights at fp16, computed at fp32 | 613 MB | 3.5 GB / 2.9 GB | 5.3 GB / 6.7 GB | yes / yes | 2 / 2 | not run | not run |
| All weights at 8 bits, computed at fp32 | 324 MB | not caught / 1.8 GB | 1.6 GB / 2.6 GB | **no / no** | 170 / 245 | not run | not run |
| 8-bit dynamic quantisation (existing) | 380 MB | 1.6 GB / 1.2 GB | 1.6 GB / 2.5 GB | **no / no** | 640 / 5,862 | 0.634 / 0.722 | 0.710 / 0.899 |

*   **The 8-bit embedding table gives the lowest memory with right outputs:**
    about 2.0 GB running on WebAssembly against 3.4 GB for fp32 (1.75 GB with
    pre-packing switched off), and about 2.7 GB on WebGPU against 6.5 GB.
    Speed is the same as fp32 on both backends (104 / 167 ms a window on
    WebGPU, 412 / 618 ms on four WebAssembly threads).
*   **What it costs in accuracy:** span probabilities move by up to 0.15, and
    at 0.5 on the 888 windows 59 spans are added and 53 lost out of 8,634.
    Person and address recall are unchanged at every threshold checked;
    their precision moves by at most 0.006. The largest change in any kind's
    recall or precision at any threshold is 0.019 (bank-account recall at
    0.2, 53 planted). Checked by the coordinator from the two runs' score
    files.
*   **The fp16 embedding table costs nothing measurable:** no span changes at
    0.5, the largest change in any score is 0.001. It saves less memory: 2.4
    GB running on WebAssembly, 4.5 GB on WebGPU.
*   **Storing every weight narrow and widening it at load does not help
    WebGPU at all** (6.7 GB) and helps WebAssembly only a little, as
    expected. All weights at 8 bits is wrong in the browser and, in Python,
    already 5.9 logits away from fp32: rounding the encoder's weights to 8
    bits loses too much.
*   **The existing 8-bit file loses far too much:** person recall 0.63 at 0.5
    against 0.93, and 0.89 at 0.1 against 0.98; address 0.71 against 0.85;
    dates 0.30 against 0.86. Lowering the threshold does not recover it.
*   **Why the all-fp16 file breaks on WebGPU was not fully found.** Three
    trial files, each keeping something at fp32 (the relative-position
    bucket chain; that plus every LayerNormalization; that plus everything
    outside the encoder), were all still 12 to 13 logits off. So the error is
    in the encoder's own half-precision arithmetic outside LayerNorm; matrix
    products and attention are the likeliest place, which is untested. No
    mixed-precision file that is right on WebGPU was produced.
*   **Runtime settings** (read in the installed package, then measured):
    switching off pre-packing (`session.disable_prepacking`, passed through
    `sessionOptions.extra`) saves about 260 MB running for the 8-bit-table
    file, 110 MB for the fp16-table file and nothing for fp32. Switching off
    the memory arena made no difference. A model saved in ORT format with
    optimisation off gave no clear gain. The runtime already uses the model's
    bytes directly and frees them after the session is created, so the
    setting that would point weights at those bytes was not tried.
*   The load peak moved by up to 300 MB between repeats of one configuration;
    the running level by under 100 MB.
*   **Not measured:** the browser against the fp32 model as one comparison
    (it is the browser against Python on the same file, plus that file
    against fp32 in Python); these files on one WebAssembly thread, beside
    the stand-in worker, or in the load-and-unload cycle; a weaker machine.

## B4: what shipping it would take in TypeScript

The full list is `tools/ner-spike/export/ts-work-list.md`; no TypeScript was
written. It was read from `gliner2` 2.2.0, the wheel
`gliner2-2.2.0-py3-none-any.whl` from PyPI. A wheel carries no git commit, so
the code is identified by the SHA-256 of the wheel's `RECORD` file,
`7cb466b2358fddc75e46814f2704dc5d23755552bea316b90856f2da937851be`, and the
document lists the hash of each source file it cites.

**The twelve steps**, in the order of one call: end the text with a sentence
mark; split into words; build the prompt (`( [P] entities ( [E] label ... ) )
[SEP_TEXT] words`, with no `[CLS]` or `[SEP]`); tokenize each word alone;
build the index tensors; cut windows; run the graph; apply the count gate;
sigmoid and threshold; map words back to characters; remove overlaps per
label; merge across windows. Guessed size: 550 to 650 lines if we write the
tokenizer, 350 to 450 with a tokenizer library. Every size is a guess.

**What a port must reproduce to give the same spans and scores** (seen by
running the library, not only by reading it):

*   Each word is lower-cased and tokenized on its own; the word's vector comes
    from its first piece, often a bare `▁`.
*   The tokenizer normalises with NFC, not NFKC: ligatures, mathematical
    letters, U+FFFD and a joiner inside a word become `[UNK]`.
*   Python's `\w` is not JavaScript's `\w`; zero-width and control characters
    each become a one-character word; a non-breaking space splits words.
*   Offsets count code points, not UTF-16 units, so they drift after an emoji
    or a mathematical letter unless converted.
*   The appended "." is a zero-width word at the end of the text.
*   The count head is a gate: if it predicts 0 the label set returns nothing.
*   Overlap removal is per label, in characters, greedy by score, with ties
    in start-then-width order. The library's own long-text merge uses a
    different rule (weighted interval scheduling).
*   There is no length limit in the code; a 1,041-token input ran.

**The parity test set** must hold the kinds of text that break position maps
(ligatures, characters stored as two UTF-16 units, combining accents and
precomposed forms, Indian scripts with marks and joiners, Indian names with
dots and initials, identifiers with separators, long lines, lines with no
spaces, tabs and non-breaking spaces, empty and one-character texts, U+FFFD
runs). Words, token ids and index tensors must match exactly; span
probabilities within 0.0001 for fp32.

**Can the exported graphs and bench inputs be the reference?** Only for the
tensor stage: they hold input tensors and output logits, and no text, words,
offsets or final spans. `tools/ner-spike/export/reference_dump.py` (59 lines)
adds those: for any text file it writes the words with offsets, the ids, the
index tensors and the library's final spans. It was run once on 20 edge-case
texts.

**What would not be ported:** classification, structured extraction and JSON
schemas, relation extraction, the 2.5 boundary architecture, training and
LoRA, the API client, regex validators, label descriptions and examples,
per-label thresholds, constrained decoding, flash attention and compilation,
and the library's own chunker if we cut windows ourselves. The document has a
line on each.

**Not determined:** no input made the count head predict 0, so that gate is
untested; no word was found that tokenizes to nothing; the library's fallback
record on a failed text was read but not run.

## GLiNER2 against the owner's drop rule

The rule: drop GLiNER2 if a model of similar size, fixed or open label, has a
better F1. One model's numbers cannot fire it. What this spike leaves for the
comparison, on this set, with the 42 trained labels (organisation untrained),
F1 worked out from the overlap recall and precision above:

| Type | F1 at 0.3 | F1 at 0.5 | F1 at 0.7 |
|---|---:|---:|---:|
| Person | 0.83 | 0.86 | 0.85 |
| Address | 0.69 | 0.75 | 0.80 |
| Date of birth | 0.22 | 0.26 | 0.30 |
| Organisation | 0.28 | 0.33 | 0.41 |

The next model runs through the same harness on the same windows budget and
the same plants, so its table can sit beside this one. What a challenger has
to beat is plain: recall on Indian names and boxed values, whole-address
coverage, and precision on organisations and dates of birth. A fixed-label
model with a trained organisation label is the obvious first challenger for
the last of these.

## Adding another model

One small Python file. Write `tools/ner-spike/harness/adapters/<name>.py`
with a function `load(**options)` that returns an object with `name`,
`labels` (our kind -> the model's labels for it), `description`,
`count_tokens(text)`, `prompt_tokens()` and `predict(texts, threshold)`
returning spans with character offsets and scores
(`harness/adapter.py`). Then:

```
uv run python -m harness.windows --adapter <name>
uv run python -m harness.run --adapter <name> --windows <the windows name it printed>
```

Everything else is the harness's and is the same for every model: reading the
page text, cutting windows at line ends, mapping labels to kinds, sweeping
thresholds, scoring. Nothing in `harness/` outside the two GLiNER2 adapter
files knows about GLiNER2. A fixed-label model ignores the label list and
maps its own labels in `labels`.

## What the numbers cannot show

*   **Synthetic text.** Names are composed from parts lists and addresses from
    patterns; the forms are clean, born-digital and filled by program. Real
    client files have typing habits, stamps, hand-filled boxes and layouts
    not in this set. Scores on real documents may be lower or higher.
*   **One split.** Every document is `development`. Nothing was tuned on it:
    the label wordings, the window budget and the scoring rules were fixed
    before the first run on the set, and no threshold is picked. A test split
    from another seed has not been built.
*   **One machine.** Every speed and memory number is from one Apple M3 Pro
    with 18 GB. Nothing here is a measurement of a mid-range Windows laptop.
*   **Small groups.** A name-origin group has 20 to 65 occurrences, a document
    kind often fewer than 20. Differences of a few points between small
    groups are not findings.
*   **The set's own shape drives precision.** Dense forms with many dates,
    amounts and reference numbers give the model many chances to be wrong;
    the forms' own print (public bodies, instructions) is counted against it
    except where said.
*   **No scans, no images.** Every file is a born-digital PDF.
*   **Untrained labels are one wording each.** Another wording ("employer"
    for "organization") was not tried.

## Downloads, packages and outside requests

Only what the owner approved:

*   **Model:** six files of `fastino/gliner2-privacy-filter-PII-multi` at one
    revision from `huggingface.co`, anonymously (no token), and one request to
    the Hub's file listing for that repository to read the revision and the
    publisher's hashes. The banner image and `SKILL.md` were not fetched.
    *The first fetch of the weights ended 380 MB short without an error (a
    dropped connection); the fetch script now resumes and refuses a short
    file, and the file was checked against the publisher's hash.*
*   **IRS blanks,** fetched 5 December 2026 from
    `https://www.irs.gov/pub/irs-pdf/<file>`: `fw2.pdf`, `fw9.pdf`,
    `f1040.pdf`, `f1099nec.pdf`, `f1095a.pdf`, `f1065sk1.pdf`. Addresses,
    dates and SHA-256 are in `tools/ner-spike/blanks/manifest.json`; the
    manifest holds no form.
*   **Indian blanks:** the 19 files copied from `~/Downloads`; each matches
    the SHA-256 in `synthetic-set.md` (`blanks/manifest-in.json`). No request
    was made to the Income Tax Department's site.
*   **Python packages** (`tools/ner-spike/pyproject.toml`, `uv.lock`):
    `gliner2[local]`, `torch`, `onnx`, `onnxruntime`, `pymupdf`, `pypdf`,
    `faker`. The `local` extra of `gliner2` is what local inference needs; it
    brings `transformers`, `tokenizers`, `safetensors`, `huggingface-hub`,
    `peft`, `accelerate` and `numpy`. 81 packages in all with their own
    dependencies; none was added by hand beyond the seven. `psutil` is used
    by the memory script and is present only as a dependency of another
    package. `faker` is installed but the generators do not use it.
*   **npm:** `onnxruntime-web` 1.31.1 in `tools/ner-spike/bench/` with its own
    `package.json` and lock file; the repo's root `package.json` and
    `pnpm-lock.yaml` are untouched. One of its dependencies (`protobufjs`)
    ran an install script.
*   **The repo's own tooling** was run as it stands: `pnpm build` (for the
    app-text check) and the validator's `uv` project.
*   **Not fetched:** any third-party ONNX export, any other model, the public
    export scripts.
*   No document text, name or finding was sent anywhere. The bench page's
    browser refuses every origin but the local server.

Nothing from the data folder is committed. `tools/ner-spike/.gitignore`
refuses the file kinds, and `python3 -I tools/ner-spike/check_staged.py` was
run before every commit; it fails if a PDF, a truth file, a plant list, page
text, a picture or a model file is staged.

## Shortfalls and open points

Parts that fell short, were changed, or are for the owner:

1.  **Fields not placed on some Indian forms,** listed under Track A. Form 15G
    carries only state and PIN of the address.
2.  **Templates have two layouts,** not three.
3.  **Quantising everything to 8 bits is not usable,** in Python or in the
    browser. **The all-fp16 file is wrong on WebGPU** and one cell off on
    WebAssembly, and why it breaks on WebGPU was not found. The files that
    are right on every backend are fp32 (1,225 MB), the fp16 embedding table
    (840 MB) and the 8-bit embedding table (649 MB).
4.  **The export was written from the library source,** not with the public
    scripts, because their sites were not approved. A third-party export was
    not needed and not fetched.
5.  **The processor throttle reaches the main thread only;** Chrome refuses it
    for the worker threads WebAssembly runs on. The throttled number is
    reported with that caveat. **The first full bench run was lost to the
    machine sleeping** and was run again.
6.  **Values that cross a page break:** one in the set; too few to measure
    the overlap's effect on them.
7.  **Too rare to score:** gender, government-id, UAN, PTIN. Nothing planted
    for passport, licence, payment card, IP address, credential, nationality.
8.  **The ground-truth schema has no type** for organisation, date, amount,
    designation, status, relationship or reference number. They are in the
    side file. Whether any becomes a real type is the owner's call.
9.  **Which organisations count** (banks, public bodies) is still open; they
    are scored apart.
10. **The locator cannot handle one value printed both one letter to a box
    and plainly on the same page;** the generators avoid it.
11. **Two small flaws in the made-up addresses** (", ," and "1th Floor").
12. **The first weights download was short** and was caught only by the
    publisher's hash; fixed.
13. **Not run:** a test split; any other model; static or 4-bit quantisation;
    a weaker machine; a date-of-birth-only or other label wording study.
