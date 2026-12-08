# The harness

Measures a named-entity model on the synthetic set: the page text of each document, cut into
windows, run at thresholds 0.1 to 0.9, scored against the plants. Everything it writes goes to
the data folder (`REDACTORATOR_DATA`, default `~/redactorator-data/phase-6/`), never to the
repository. Run every command from `tools/ner-spike`.

## Files

| File | What it does |
|---|---|
| `adapter.py` | The contract a model meets (`load(**options)` gives an adapter with `labels`, `count_tokens`, `prompt_tokens`, `predict`). |
| `kinds.py` | Our kinds (person, address, tax id, organisation, amount, ...), the plant types each counts for, and the identifier types the app's pattern packs already find. |
| `windows.py` | Cuts every page into windows of whole lines under a token budget, once, for every run. |
| `run.py` | Runs one adapter over the windows at every threshold, writes `predictions.jsonl` and `run.json`, then scores. |
| `score.py` | `scores.json` and `tables.md` for one run. Its docstring defines row, true row, recall, precision and the rest. |
| `report.py` | Tables across the label sets: the headline, every other type, the cost of more labels, width 12, timing. |
| `time_labels.py` | Time per window for each label set, on CPU and MPS. Run when the machine is quiet. |
| `carry.py` | Compares runs over windows with 0, 3 and 10 lines carried from the page before. |
| `followup.py` | The follow-up round's tables: organisation variants, the pattern-stage filter, the address join, passports and licences. |
| `selftest.py` | Seven small documents for testing the harness in a scratch data folder. |
| `adapters/gliner2_pii.py` | GLiNER2-PII through the authors' `gliner2` library. |
| `adapters/gliner2_pii_check.py` | Checks for that adapter: its two library paths agree, batch size and CPU against MPS change no span, width 12 loads every weight. |

## GLiNER2-PII on the set

```
# 1. Windows, cut once, sized for the largest label set (52 labels, 211 prompt tokens).
uv run python -m harness.windows --adapter gliner2_pii --option labels=full
# 2. Checks on 40 windows of the set (about 5 minutes).
uv run python -m harness.adapters.gliner2_pii_check --windows gliner2-pii-full-b512
# 3. The runs. Each writes runs/<name>/ and prints the headline curve.
for set in small trained42 untrained full; do
  uv run python -m harness.run --option labels=$set --option device=mps --windows gliner2-pii-full-b512
done
uv run python -m harness.run --option labels=trained42 --option max_width=12 --option device=mps --windows gliner2-pii-full-b512
# 4. Across the runs: runs/report-gliner2-pii.md
uv run python -m harness.report
# 5. When the machine is quiet: runs/timing/
uv run python -m harness.time_labels --windows gliner2-pii-full-b512 --sample 20 --repeats 5
uv run python -m harness.report
```

Pages read with carried lines (the product reads the last lines of page N in front of page N+1):

```
uv run python -m harness.windows --adapter gliner2_pii --option labels=full --carry-lines 3
uv run python -m harness.windows --adapter gliner2_pii --option labels=full --carry-lines 10
uv run python -m harness.run --option labels=full --option device=mps --windows gliner2-pii-full-b512-carry3 --name gliner2-pii-full-carry3
uv run python -m harness.run --option labels=full --option device=mps --windows gliner2-pii-full-b512-carry10 --name gliner2-pii-full-carry10
uv run python -m harness.carry --runs gliner2-pii-full gliner2-pii-full-carry3 gliner2-pii-full-carry10
```

The label sets (`adapters/gliner2_pii.py`): `small` (person, full_name, address, street_address,
city, postal_code, date_of_birth, organization, company), `trained42` (the 42 labels of the model
card), `untrained` (organization, company, job title, relative name, money amount, gender,
nationality, status, relationship, reference number), `full` (both). Trained and untrained
labels are reported in separate tables.

## Choices, and why

- **Budget: 512 tokens per window, prompt included.** The encoder (mDeBERTa-v3-base) has
  `max_position_embeddings` 512; it uses relative positions only, so the library does not stop a
  longer input, but 512 is the length it was trained to. The library's own long-text helper
  (`extract_long`) splits at 384 *words* with 64 overlap; a word there is any letter-digit run or
  single punctuation mark, and tax forms run to well over one token per word, so 384 words can
  pass 512 tokens. We count tokens instead, with the library's own record builder, exactly as the
  encoder gets them.
- **Same windows for every label set**, cut for the `full` prompt (211 tokens, 301 text tokens a
  window). `report.py` says how many more text tokens a smaller prompt could have had.
- **Overlap of at most 64 text tokens** of whole lines, as the library's helper; each window owns
  half of the shared lines, and a span is kept only from the window that owns its first character
  (`windows.py`). No span is merged or rescored.
- **Thresholds.** One encoder pass per window, then the library's own `batch_extract` with those
  encoder states at each threshold (`predict_thresholds`). The check shows it gives the same spans
  and scores as calling `batch_extract` per threshold. The decoding and its per-label overlap rule
  are the library's.
- **Width 12.** The span head's weights do not depend on the width, so the checkpoint's config is
  loaded, `max_width` set to 12 in memory, and the weights loaded with the library's strict
  `load_state_dict`; no file changes. The model was trained at 8.
- **Device.** MPS: the check found the same spans as CPU at every threshold, scores within
  3e-5 on the self-test windows. Run the check on the set's windows before the runs.

## Another model

Write `adapters/<name>.py` with `load(**options)` returning an object with:

- `name`: names the run folder; include the options that change results.
- `labels`: our kind (a key of `kinds.KINDS`) -> the model's labels for it.
- `description`: model, revision, versions, device, dtype; put the labels it was not trained on in
  `description["untrained_labels"]`.
- `count_tokens(text)` and `prompt_tokens()`: so windows fit.
- `predict(texts, threshold)` -> one list of `Span(start, end, label, score)` per text, decoded by
  the model's own code. Optionally `predict_thresholds(texts, thresholds)` -> {threshold: lists},
  and `hash_files()` -> {file: sha256}.

Then `uv run python -m harness.windows --adapter <name> ...` (or reuse a windows file if it has
the same tokenizer) and `uv run python -m harness.run --adapter <name> --windows <windows>`.
Nothing model-specific lives outside its adapter.

## Testing the harness

```
export REDACTORATOR_DATA=/private/tmp/<scratch>/data
uv run python -m harness.selftest
```

then the commands above against that folder. `selftest.py` refuses to write into the real data
folder.

## Follow-up round (8 December 2026)

Everything in this section was fixed in code (`adapters/gliner2_pii.py`, `kinds.py`,
`followup.py`) before any follow-up score was seen.

**Configuration.** The shipped file `int8emb` through `adapters/gliner2_pii_onnx.py`; the 42
trained labels always, plus the organisation labels of a variant, after them
(`load(org=<variant>)`). Windows of 2,048 tokens, prompt included, cut once for the largest
prompt of the variants (`orgname-acct`, 244 tokens), and the same at 512 for `orgco` and the best
description. The first set's 106 documents (`synth.build.FIRST_SET`). Thresholds 0.1 to 0.9 are
run (one model pass gives all nine); the tables show 0.3, 0.5 and 0.7.

**Organisation variants** (`ORG_VARIANTS`):

| Variant | Labels after the 42 | Description | Prompt tokens |
|---|---|---|---:|
| `none` | – | – | 184 |
| `org` | organization | – | 186 |
| `company` | company | – | 186 |
| `orgco` | organization, company | – | 188 |
| `org-desc` | organization | the name of a company, business, bank, firm, government department or other institution, not a person's name | 215 |
| `company-desc` | company | the name of a company, business, firm or bank, not a person's name | 209 |
| `orgname-acct` | organization name | the name of an employer, client business, bank, accounting or law firm, trust, or government body as printed on a tax form, payslip, bank statement or payroll register; not a person's name and not an address | 244 |
| `institution` | business or institution | a named business, employer, bank, partnership, society, trust or government department or office; never a person's name | 224 |

**How a description enters the prompt** (`gliner2/processor.py`, `_transform_schema`, read in the
installed 2.2.0). The entity task's prompt is the token list `( [P] <prompt string> ( [E] label1
[E] label2 ... ) )`. With no description the prompt string is `entities`. Each description
appends ` [DESCRIPTION] <label>: <description>` to that string, in the order the labels were
given, so the descriptions come before the label list, inside the `[P]` segment; the label itself
is then repeated after its `[E]` marker as usual. `[DESCRIPTION]` is a special token of the
tokenizer (id 250111). The string is cut into words and each word tokenized alone like any text,
so a description costs one token for `[DESCRIPTION]` plus the tokens of the label name, the colon
and the description: 29 tokens for `org-desc` against `org`, 58 for `orgname-acct`. At inference
the library uses descriptions whenever the schema has any (`example_mode="descriptions"`). Porting
this is a string concatenation before tokenization; the encoder sees nothing else new.

**Kinds shown** (`kinds.SHOWN`): person, address, organisation, and the identifier groups bank
account (`bank_account`, `account_number`), tax id (`tax_id`, `tax_number`), government id
(`government_id`, `national_id_number`), passport (`passport_number`), licence
(`drivers_license_number`, `license_number`). With `org=` set, `iban` is a kind of its own and is
not shown. A tax id or a government id row is true on any type of `kinds.GOVERNMENT_IDS`; a bank
account row on any bank account type or IBAN; as before.

**Rules** (`followup.py`'s docstring has them in full): filter A leaves out a model row at the
same place as a pattern finding or inside one; filter B also leaves out a row of a kind that
counts for the finding's type when it overlaps the finding at all. "Found by the packs": a
finding of any type overlaps the plant. Join J1: address rows that follow each other with only
spaces, commas and at most one line end between them, or that overlap, become one row from the
first start to the furthest end, scored with the highest score of its parts; a block end (two
line ends) is never crossed. J2: J1, and also - – . / ; : # ( ) between. Wrong joins: a joined row
over address plants of two `link_id`s, and a joined row over a letter or digit that is in no
address plant. Passports and licences (the six identity documents): "label beside the value"
when the value's own line holds text before it ("Passport No. K1234567"); otherwise the value
is alone on its line (a table column, or a document-type cell such as "U.S. Passport" on the
line before). The best description: among the four with a description, the highest mean
organisation F1 (overlap) over 0.3, 0.5 and 0.7; a tie goes to the fewer prompt tokens.

**Commands** (`caffeinate -ims` in front of each long one; wait while `bench/run.mjs` runs):

```
D=$(uv run python -c "from synth.build import doc_ids, FIRST_SET; print(' '.join(doc_ids(FIRST_SET)))")
uv run python -m harness.windows --adapter gliner2_pii_onnx --option file=int8emb --option org=orgname-acct --budget 2048 --name followup-b2048 --docs $D
uv run python -m harness.windows --adapter gliner2_pii_onnx --option file=int8emb --option org=orgname-acct --budget 512 --name followup-b512 --docs $D
uv run python -m harness.adapters.gliner2_pii_check --windows followup-b2048 --onnx int8emb --org org-desc --sample 12
for v in none org company orgco org-desc company-desc orgname-acct institution; do
  uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=$v --windows followup-b2048 --name followup-$v-b2048
done
uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --option max_width=12 --windows followup-b2048 --name followup-orgco-b2048-w12
uv run python -m harness.followup orgs --runs followup-{none,org,company,orgco,org-desc,company-desc,orgname-acct,institution}-b2048
# 512-token windows for the bare names and the best description (company-desc by the rule)
for v in orgco company-desc; do
  uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=$v --windows followup-b512 --name followup-$v-b512
done
uv run python -m harness.followup orgs --runs followup-orgco-b512 followup-company-desc-b512 --out orgs-b512
uv run python -m harness.followup patterns --bare followup-orgco-b2048 --best followup-company-desc-b2048
uv run python -m harness.followup join --runs followup-orgco-b2048 followup-orgco-b2048-w12
# the six identity documents, when they exist
I=$(uv run python -c "from synth.build import doc_ids; print(' '.join(doc_ids(('followup',))))")
uv run python -m harness.windows --adapter gliner2_pii_onnx --option file=int8emb --option org=orgname-acct --budget 2048 --name followup-identity-b2048 --docs $I
uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-identity-b2048 --name followup-identity-orgco-b2048
uv run python -m harness.followup identity --run followup-identity-orgco-b2048
uv run python -m harness.followup patterns --bare followup-identity-orgco-b2048 --docs followup --out identity-patterns
uv run python -m harness.followup summary
```

## Per-kind thresholds (9 December 2026)

Fixed in code (`followup.py thresholds`) and here before any result was printed. From stored
predictions only; no new model run.

- **Configuration** (D38 to D41): run `followup-company-b2048`: int8emb, the 42 trained labels
  and bare `company`, 2,048-token windows, the 106 documents.
- **Check first:** per label, are the rows the library decoded at threshold t the rows decoded at
  0.1 with score at least t? If yes, every kind's rows are taken from the 0.1 rows by score.
- **Order:** the kind's threshold, then filter A, then join J1 for address. A joined row's score is
  the highest of its parts; the join runs after thresholding, so every part has passed the
  address threshold.
- **Share true:** a kind's rows that overlap a plant the kind counts for. **Recall (model):** plant
  occurrences of the kind overlapped by a kept row of the kind. **Packs:** occurrences overlapped
  by a pattern finding of the plant's own type. **Packs or model:** either.
- **The rule:** per kind, the lowest threshold of 0.1 to 0.9 whose share true is at least the
  floor; a threshold with no rows does not reach it; if none does, 0.9, marked. Floors 0.6, 0.7,
  0.8. Default kinds: person, address (J1), company, tax id.
- **Halves:** the 106 ids sorted; 1-based positions 1, 3, 5, ... form one half, the rest the
  other. Thresholds chosen on one half are reported on the other. Not a test split: both halves
  are the same kinds of document from the same generator.
- **Passport and licence:** nothing planted in the 106; their scores come from
  `followup-identity-orgco-b2048`, which asked both `organization` and `company`.

```
uv run python -m harness.followup thresholds --run followup-company-b2048 --identity followup-identity-orgco-b2048
```

Where the threshold goes (from the check: 0 exceptions over 8 thresholds): after the library's
decoding, since its overlap removal is per label and greedy by score, so decoding once at the
lowest threshold and dropping rows below their kind's threshold gives the same rows; and before
the address join, since a joined row takes the highest score of its parts.

## Rules of D42 to D71 (9 December 2026)

Fixed in code (`rules.py`, run as `followup.py rules`) and here before any result was printed.
From stored predictions only (`followup-company-b2048` and the stored pattern findings).

- **Label map (D65):** person (5 labels); address (6); company; tax id (`tax_id`, `tax_number`);
  government id (`government_id`, `national_id_number`); passport; licence (2); bank account
  (`bank_account`, `account_number`, `iban`, `routing_number`), true on any bank account type,
  IBAN or routing number; payment card (4); date of birth; email; phone; IP address; account id
  (`username`, `account_id`, `sensitive_account_id`). Secrets and the four other date labels make
  no row.
- **Order:** kinds on; each kind's threshold (person 0.5, address 0.5, company 0.7, tax id 0.8;
  a row's score is the best of its labels, and its labels are those at or above the threshold);
  pattern rules (filter A, then "the pattern stage owns the value"); the nested-row rule; the join
  J1 (inside one page: rows are grouped by page, and a page's text holds only its own characters);
  the `country` rule; bands. The pattern rules and the nested rule sit between the threshold and
  the join; other orders are run and any count that changes is reported.
- **The same value (D46)** mirrors `engine/model/match.ts` (`keyOf`, `findAll`): case and NFKC
  folded, spaces collapsed, joiners between the digit groups of a number dropped, ends trimmed to
  a letter or digit (a bracket stays when its partner is inside), matched on word boundaries inside
  one page. A model row is left out when its text's key equals the key of the text of any pattern
  finding in the same document.
- **Nested rule (D61):** a row inside a longer row of the same kind on the same page is left out,
  whatever the scores; the effect of keeping the higher-scoring row instead is reported.
- **Country rule (D43):** an address row made of one part whose only label is `country` is left
  out.
- **Bands (D69):** on a 0.05 grid from the kind's threshold: strong cut = lowest score where at
  least 95% of the rows at or above it are true, with at least 10 such rows; weak cut = the same
  at 80%. Strong >= strong cut; weak < weak cut; medium between. A missing cut means no such band;
  a band of fewer than 10 rows is called too small. A joined address row carries the highest
  score of its parts.
- **Off-by-default thresholds:** the lowest of 0.5 to 0.9 with at least 70% of the kind's rows
  true after every rule, else 0.9, marked.
- **Halves:** sorted ids, odd and even 1-based positions, 53 each; not a test split.

```
uv run python -m harness.followup rules --run followup-company-b2048 --identity followup-identity-orgco-b2048
```
