# The GLiNER2 spike: follow-up round

Run on 8 December 2026, on branch `claude/phase-6-ner-spike-80c085`, after the
owner's decisions D26 to D37. The first report is `gliner2-spike.md`; this file
adds to it and changes nothing in it. Tables with every number are in
`gliner2-spike-tables/followup-*.md`.

Every number comes from a command that was run; the command is named beside
it. One machine (Apple M3 Pro, 18 GB), synthetic text, one split.

## What was measured, and with what

The owner's decisions fix the configuration:

*   **File:** `gliner2-pii.int8emb.onnx`, 649 MB: the word-embedding table at 8
    bits, the rest at full precision.
*   **Labels:** always the 42 trained labels and the organisation label
    together. Only the kinds shown become rows.
*   **Windows:** up to 2,048 tokens, prompt included. The 512-token figure is
    given beside it where it was cheap.
*   **Shown kinds:** person, address, organisation, and the trained labels
    `bank_account`, `account_number`, `tax_id`, `tax_number`, `government_id`,
    `national_id_number`, `passport_number`, `drivers_license_number`,
    `license_number`.
*   **Documents:** the first set's 106, unchanged (each PDF still has the hash
    in its truth file), so these numbers compare with the first report. Six
    new documents carry passports and driving licences and are scored apart.
*   **Thresholds:** 0.3, 0.5 and 0.7. None is picked.

Every wording, mapping, filter and join rule was written into code and
`tools/ner-spike/harness/README.md` before any score was looked at. One
exception: the rule that says whether a passport or licence number has a
label beside it was fixed after reading the six new documents' text, before
scoring them.

**The shipped file against PyTorch at 2,048 tokens.** On 12 windows of 2,048
tokens the 649 MB file is not identical to the full model: about 1 to 2% of
spans differ either way at each threshold, and the largest change in a score
is 0.10 (`harness.adapters.gliner2_pii_check --onnx int8emb`). On the full set
in the first round its scores were within 0.006 for person and address.

## Summary

| Question | Answer |
|---|---|
| Organisation as a custom label | The bare name `company`, or `company` with a description, is best: recall 0.88 to 0.90 and precision 0.55 to 0.59 at 0.5. A description did not help beyond the bare name. The bare `organization` is worse (precision 0.43). |
| What the model adds beyond the packs | For tax ids, 27 SSNs at 0.5 that the packs missed, with 42% of the model's remaining tax-id rows true. For bank accounts, 7 values, with 7% of remaining rows true. For government-id labels, 10 values, with 12% true. For passports and licences, nothing: the packs found all 60. |
| The address join | Whole addresses covered by one row go from 2% to 33% at 0.5 (34% with the looser rule). The join cannot pass 34%, because that is all the model's address rows cover between them. Wrong joins are rare. |
| 2,048-token windows in Chrome | Correct on every backend. On WebAssembly memory stays at 2.0 to 2.5 GB and 100 pages are projected at 196 s on four threads. **On WebGPU memory reached 18.7 GB on this 18 GB machine.** |
| Passports and licences | Passport recall 1.00, precision 0.97 at 0.5. Licence recall 0.97, precision 1.00. |

**The WebGPU memory blow-up has a cause** (section 6). In every encoder layer
our exported graph builds the model's relative-position index as a 64-bit
integer table of heads x tokens x tokens, twice. The WebGPU backend does not
run 64-bit integer operators, so those 24 tables are made on the CPU and
uploaded on every run: 9.3 GiB for one 2,048-token window. Chrome keeps the
upload memory mapped after it is destroyed. A rewrite of 24 nodes in our graph,
exact in its outputs, cuts the 2,048-token peak from 17.3 to 9.8 GiB and the
time per window from 4.8 to 2.7 s on WebGPU. No setting that can ship today
brings WebGPU under about 4 GiB at 2,048 tokens; a window cap of about 600
tokens does.

## 1. Organisation as a custom label

**How a description enters the prompt.** Read from the installed `gliner2`
2.2.0: the description is appended to the prompt's task string as
` [DESCRIPTION] label: text`, before the list of labels. Nothing else
changes. It costs prompt tokens in every window: 23 to 58 more for the
wordings tried. In TypeScript it is a string concatenation, so the work
list's "descriptions: not ported" would be a small addition.

**The variants,** each asked together with the 42 trained labels, on the 649
MB file with 2,048-token windows (`uv run python -m harness.run --adapter
gliner2_pii_onnx --option file=int8emb --option org=<variant> --windows
followup-b2048`, then `uv run python -m harness.followup orgs`):

| Variant | Label | Description | Prompt tokens |
|---|---|---|---:|
| none | no organisation label (the baseline) | | 184 |
| org | `organization` | | 186 |
| company | `company` | | 186 |
| orgco | `organization` and `company` (the set of the first report) | | 188 |
| org-desc | `organization` | a general description | 215 |
| company-desc | `company` | a general description | 209 |
| orgname-acct | `organization name` | written for accountants' documents | 244 |
| institution | `business or institution` | a third wording | 224 |

The exact description texts are in `harness/adapters/gliner2_pii.py`.

**Organisation, all 372 planted occurrences, overlap** (recall / precision):

| Variant | 0.3 | 0.5 | 0.7 | Precision at 0.5 without rows on a printed public body |
|---|---|---|---|---:|
| org | 0.94 / 0.34 | 0.88 / 0.43 | 0.84 / 0.48 | 0.47 |
| company | 0.90 / 0.42 | 0.88 / 0.59 | 0.85 / 0.70 | 0.63 |
| orgco | 0.91 / 0.37 | 0.86 / 0.43 | 0.82 / 0.54 | 0.48 |
| org-desc | 0.94 / 0.32 | 0.90 / 0.38 | 0.87 / 0.48 | 0.41 |
| company-desc | 0.91 / 0.43 | 0.90 / 0.55 | 0.86 / 0.72 | 0.57 |
| orgname-acct | 0.93 / 0.32 | 0.91 / 0.39 | 0.89 / 0.53 | 0.42 |
| institution | 0.92 / 0.37 | 0.89 / 0.52 | 0.86 / 0.69 | 0.54 |

Exact-span recall at 0.5 is 0.81 to 0.85 for every variant.

*   **The word matters more than the description.** `company` beats
    `organization` on precision by 16 points at 0.5, with or without a
    description. A description adds two points of recall to `company` and
    takes four points of precision away. The rule fixed beforehand (best mean
    F1 over the three thresholds among the described variants) picks
    `company-desc`; bare `company` has the same mean F1, 0.68, with 23 fewer
    prompt tokens.
*   **Asking both names together is worse than `company` alone** (precision
    0.43 against 0.59 at 0.5).
*   **Against the first report:** the bare names asked alone at 512 tokens gave
    precision 0.20 at 0.5. Asked with the 42 trained labels at 2,048 tokens
    the same two names give 0.43, and `company` alone 0.59. Most of the gain
    is from the company the label keeps and from the bigger window.

**By kind of organisation** (recall, overlap, at 0.3 / 0.5 / 0.7):

| Variant | Employer or client business (288) | Bank (56) | Public body (28) |
|---|---|---|---|
| company | 0.96 / 0.95 / 0.92 | 0.86 / 0.82 / 0.71 | 0.39 / 0.36 / 0.32 |
| company-desc | 0.97 / 0.95 / 0.93 | 0.89 / 0.88 / 0.79 | 0.36 / 0.36 / 0.29 |
| org | 0.95 / 0.93 / 0.91 | 0.95 / 0.84 / 0.71 | 0.79 / 0.43 / 0.39 |
| orgname-acct | 0.97 / 0.96 / 0.94 | 0.93 / 0.89 / 0.88 | 0.57 / 0.43 / 0.39 |

Businesses are found by every wording. Public bodies (a tax office, a state
Marketplace) are mostly not found as a `company`, which may be what the owner
wants or not; that is still an open choice.

**By document kind** the picture of the first report holds: precision is high
where organisations sit in running rows (bank statements, Form 26AS, ITR-1,
the GST certificate) and low on forms whose own print names bodies (Form 16,
the 1040, the PAN forms). The per-kind table for every variant is in
`gliner2-spike-tables/followup-accuracy.md`.

**What the label does to person and address** (overlap; "none" is the 42
labels alone):

| Variant | Person recall / precision at 0.3, 0.5, 0.7 | Address at 0.5 | Person rows on a planted organisation at 0.3 / 0.5 / 0.7 |
|---|---|---|---|
| none | 0.95 / 0.81, 0.92 / 0.88, 0.88 / 0.90 | 0.85 / 0.83 | 122 / 74 / 44 |
| company | 0.94 / 0.83, 0.93 / 0.89, 0.87 / 0.92 | 0.86 / 0.84 | 104 / 51 / 31 |
| orgco | 0.94 / 0.83, 0.92 / 0.90, 0.87 / 0.92 | 0.86 / 0.84 | 103 / 46 / 29 |
| company-desc | 0.94 / 0.81, 0.92 / 0.87, 0.87 / 0.91 | 0.86 / 0.83 | 143 / 93 / 42 |

*   **A bare organisation label helps person precision a little** (0.88 to
    0.89 or 0.90 at 0.5) and takes about a third of the person rows off
    organisations (74 to 51).
*   **A description undoes that:** with `company-desc`, more person rows land
    on organisations (93) than with no organisation label at all (74).
*   **Address is unchanged** by any variant, to within a point.

**At 512-token windows** (two variants): `orgco` recall / precision 0.85 /
0.34 at 0.5, `company-desc` 0.89 / 0.52. Person precision at 0.5 is 0.82 and
0.81 against about 0.90 and 0.87 at 2,048 tokens, and address 0.65 and 0.67
against 0.84 and 0.83, which repeats the first report's finding that bigger
windows raise precision.

## 2. What the model adds beyond the pattern packs

**The pattern stage.** The app's own pattern recognizer, validators and
resolver were run in Node over each document's page text, with the compiled
packs, without changing any app or engine file
(`node tools/ner-spike/patterns/run.mjs`). The Playwright route was not
needed. Two workarounds sit in the script, not in the engine: a resolve hook
that adds `.ts` to the engine's imports, and reading the compiled pack JSON
directly with the engine's own parsers.

**Packs loaded:** universal, us, in and finance, on every document. The app
has no default profile; a user ticks countries and industries on first run. A
US accountant who ticks United States and Finance gets universal, us and
finance; an Indian one gets universal, in and finance. Legal, medical, uk, ca
and au were left out. The choice matters at the edges: without the finance
pack all six PTINs are found (with it two are typed as CUSIPs), and with all
four packs some US statement account numbers are typed as Indian bank
accounts.

**What the packs find on the first set** (513 findings, 2.48 a page;
`uv run python patterns/score.py`):

| Type | Planted | Found | False finds |
|---|---:|---:|---|
| PAN, TAN, GSTIN, IFSC, UPI ID, UAN, email | 343 | 343 | 0 |
| Indian bank account | 24 | 20 | 4, on US account numbers |
| Aadhaar | 15 | 13 | 0 |
| EIN | 27 | 24 | 4 (2 on MICR codes, 2 on SSNs) |
| PTIN | 6 | 4 | 0 (the two misses were typed CUSIP) |
| Phone | 94 | 52 | 0 |
| US routing number | 14 | 8 | 0 |
| **SSN** | **90** | **6** | 0 |
| US bank account | 29 | 4 | 2, on MICR codes |
| Date of birth | 61 | 14 | 12, on the 1040's own print |

The packs are complete on Indian identifiers and weak on US forms. Reasons
read from the misses: most rules need a label within 40 characters in the
same block of text, and on forms and tables the label is in another block or
a column header (SSNs on the W-2, 1099-NEC, 1095-A, K-1 and payroll register;
most dates of birth; Indian mobiles after a country-code label); values
written one digit to a box (the 1040's SSNs, routing and account numbers, the
W-9's EIN); and four-digit "account ending" values, which are never found.
This is a finding about the packs on forms, apart from the model.

**The two filters.** Filter A, the owner's rule: a model row at the same
place as a pattern finding, or inside one, is left out. Filter B: also left
out is a model row of a kind both stages find that overlaps a pattern finding
at all.

**Identifier groups.** Bank account is `bank_account` and `account_number`;
tax id is `tax_id` and `tax_number`; government id is `government_id` and
`national_id_number`; passport is `passport_number`; licence is
`drivers_license_number` and `license_number`. A tax-id or government-id row
is true on an SSN, EIN, ITIN, PTIN, PAN, TAN, GSTIN or Aadhaar; a
bank-account row on a US or Indian bank account. "Gain" is planted values
the packs missed that a model row of the group found.

Shipped configuration with the bare names (`orgco`), 106 documents, 207
pages (`uv run python -m harness.followup patterns`):

| Group | Planted | Packs found | Gain at 0.3 / 0.5 / 0.7 | Filter A: rows left a page at 0.3 / 0.5 / 0.7 | Filter A: share of them true | Filter B: share true |
|---|---:|---:|---|---|---|---|
| Tax id | 309 | 217 | 32 / 27 / 22 | 0.59 / 0.35 / 0.16 | 0.33 / 0.42 / 0.65 | 0.28 / 0.38 / 0.65 |
| Government id | 309 | 217 | 20 / 10 / 4 | 1.23 / 0.87 / 0.60 | 0.14 / 0.12 / 0.07 | 0.08 / 0.06 / 0.03 |
| Bank account | 53 | 28 | 7 / 7 / 7 | 0.79 / 0.51 / 0.31 | 0.04 / 0.07 / 0.11 | 0.04 / 0.07 / 0.11 |
| Passport | 0 | 0 | none planted | 0.00 | – | – |
| Licence | 0 | 0 | none planted | 0.03 / 0.01 / 0.01 | 0.00 | 0.00 |

*   **The gain is SSNs.** Of the 92 tax and government ids the packs missed,
    84 are SSNs. The tax-id labels find 27 of them at 0.5 and the
    government-id labels 10. The two groups count the same planted values, so
    their gains overlap and must not be added.
*   **Tax-id rows are worth showing:** after filter A, 42% of them are true
    at 0.5 and 65% at 0.7, at about one row every three pages.
*   **Government-id rows are mostly wrong:** 12% true at 0.5. Their false rows
    fall on reference numbers (127 at 0.5: certificate, challan and
    transaction numbers).
*   **Bank-account rows are mostly wrong:** 7% true at 0.5, for a gain of 7
    values (5 US, 2 Indian). False rows fall on text that is nothing planted
    (51) and on reference numbers (40).
*   **Filter B changes little** and loses one tax-id value at 0.5.
*   **Without any filter** the same groups are 61%, 36% and 18% true at 0.5,
    because rows that repeat a pattern finding are true rows; the filter
    removes mostly true rows, as intended.

**The whole shown set after filtering** (person, address, organisation and
the five identifier groups; rows a user would face a page, and the share
true):

| | 0.3 | 0.5 | 0.7 |
|---|---|---|---|
| Bare names, no filter, no join | 22.1 rows, 64% | 18.0, 70% | 14.3, 75% |
| Bare names, filter A, no join | 20.7, 65% | 16.9, 71% | 13.6, 76% |
| Bare names, filter A, with the address join | 18.3, 60% | 14.9, 67% | 11.9, 73% |
| `company-desc`, filter A, no join | 20.0, 66% | 16.2, 73% | 12.8, 80% |
| `company-desc`, filter A, with the address join | 17.7, 62% | 14.3, 70% | 11.1, 77% |

So at 0.5 with the owner's rules a user faces about 15 model rows a page on
these dense documents, two thirds of them true. The join lowers the share
true because it merges many true address rows into one and leaves the false
ones as they were; it does not make any row wrong.

## 3. The address join

**Rule J1:** rows of the address family (`address`, `street_address`, `city`,
`state_or_region`, `postal_code`, `country`) that follow each other inside
one block of text, with nothing but spaces, commas or one line end between
them, become one row from the first's start to the last's end. A block end is
not crossed. Overlapping and nested address rows count as following each
other. **Rule J2,** the looser variant fixed before scoring: as J1, and a
hyphen, a full stop or a slash may also lie between parts. The joined row's
score and the exact separator sets are in `harness/followup.py`.

Shipped configuration with the bare names, 178 whole planted addresses
(`uv run python -m harness.followup join`):

**Whole addresses fully covered** (every letter and digit), by one row, at 0.3
/ 0.5 / 0.7; and by all address rows together, which is the ceiling a join
can reach:

| | Before | J1 | J2 | Union of all address rows |
|---|---|---|---|---|
| Width 8 | 0.08 / 0.02 / 0.01 | 0.37 / 0.33 / 0.31 | 0.39 / 0.34 / 0.32 | 0.39 / 0.34 / 0.32 |
| Width 12 | 0.15 / 0.04 / 0.01 | 0.40 / 0.37 / 0.33 | 0.43 / 0.38 / 0.34 | 0.43 / 0.38 / 0.34 |

**Address rows** at 0.5:

| | Rows a page | Recall, overlap | Precision, overlap | Recall, exact | Precision, exact |
|---|---:|---:|---:|---:|---:|
| Width 8, before | 5.08 | 0.86 | 0.84 | 0.40 | 0.17 |
| Width 8, J1 | 3.12 | 0.86 | 0.74 | 0.39 | 0.28 |
| Width 8, J2 | 2.87 | 0.86 | 0.72 | 0.40 | 0.30 |
| Width 12, J1 | 3.13 | 0.86 | 0.74 | 0.41 | 0.28 |
| Width 12, J2 | 2.87 | 0.86 | 0.72 | 0.41 | 0.31 |

**Wrong joins** at 0.3 / 0.5 / 0.7, of 229 / 204 / 192 joined rows (width 8,
J1): a joined row over two different planted addresses 1 / 0 / 0; a joined
row over a letter or digit that is no planted address 11 / 5 / 4. J2 and
width 12 are the same to within one row.

*   **The join does what it is for:** a whole address as one row goes from 2%
    to 33% at 0.5, and address rows a page fall from 5.1 to 3.1.
*   **It reaches its ceiling.** J2 covers exactly what the union of rows
    covers: every address the model's rows cover between them is joined into
    one row. The other two thirds are not a joining problem: the model does
    not mark some of their words at all, mostly Indian premises and landmark
    words.
*   **J2 over J1** adds one or two points of coverage and costs two points of
    precision.
*   **Span width 12 instead of 8** adds three to four points of coverage (38%
    against 34% at 0.5) and changes nothing else.
*   **Wrong joins are rare:** at most one row over two addresses, and 5 rows
    at 0.5 that take in text that is not an address.
*   **Overlap precision falls** from 0.84 to 0.74 at 0.5 because several true
    rows become one; the count of false rows does not grow.

## 4. 2,048-token windows in Chrome, with the 649 MB file

Command: `caffeinate -dimsu bash tools/ner-spike/bench/followup.sh` (about 30
minutes). The 649 MB file with 44 labels (the 42 and the two bare
organisation names, 188 prompt tokens), inputs cut from the first set at 512,
1,024 and 2,048 tokens: 12, 10 and 8 windows from short to the longest the
size allows; 5, 4 and 3 timed repeats (2 for one thread at 2,048). The
machine was checked for other jobs at the start of each step, not during it.
**This machine only: Apple M3 Pro, 18 GB, Chrome 158, ONNX Runtime Web
1.31.1.**

| Window | Backend | Time for the longest window | Footprint: load peak | Footprint: run peak / steady | Outputs match Python |
|---|---|---:|---:|---|---|
| 512 | WebGPU | 0.18 s | 2.6 GB | 3.6 GB / 3.4 GB | yes |
| 512 | WebAssembly, 4 threads | 0.72 s | 2.6 GB | 2.1 GB / 2.0 GB | yes |
| 512 | WebAssembly, 1 thread | 2.5 s | 2.4 GB | 2.1 GB / 2.0 GB | yes |
| 1,024 | WebGPU | 0.87 s | 2.8 GB | 8.4 GB / 6.4 GB | yes |
| 1,024 | WebAssembly, 4 threads | 1.7 s | 2.6 GB | 2.0 GB / 2.0 GB | yes |
| 1,024 | WebAssembly, 1 thread | 5.7 s | 2.4 GB | 2.1 GB / 2.1 GB | yes |
| 2,048 | WebGPU | 4.6 s | 2.9 GB | **18.7 GB / 11.4 GB** | yes |
| 2,048 | WebAssembly, 4 threads | 4.5 s | 2.4 GB | 2.4 GB / 2.0 GB | yes |
| 2,048 | WebAssembly, 1 thread | 14.5 s | 2.4 GB | 2.5 GB / 2.0 GB | yes |
| 2,048 | WebAssembly, 4 threads, pre-packing off | 4.6 s | 2.4 GB | 2.2 GB / 1.8 GB | yes |

*   **Correct at every size on every backend:** the largest difference from
    Python in any span logit is 0.006.
*   **WebAssembly memory does not grow with the window:** 2.0 to 2.5 GB.
*   **WebGPU memory grows steeply:** 3.6 GB at 512 tokens, 8.4 GB at 1,024,
    18.7 GB at 2,048, on a machine with 18 GB. At 2,048 tokens WebGPU is also
    no faster than four WebAssembly threads. Section 6 has the cause and what
    was tried against it.
*   **A full 2,048-token window costs** 4.5 s on four WebAssembly threads and
    14.5 s on one.

**Projected time for 100 pages of this set** (a projection from the fits, not
a measurement; the windows are the ones the 106 documents really cut into at
each size, with a quadratic fit of time against tokens):

| Backend | 512 tokens (3.89 windows a page) | 1,024 (1.58) | 2,048 (1.12) |
|---|---:|---:|---:|
| WebGPU | 64 s | 93 s | 132 s |
| WebAssembly, 4 threads | 249 s | 199 s | 196 s |
| WebAssembly, 1 thread | 876 s | 675 s | 679 s |

On WebAssembly the bigger windows cost less in total, because the 188-token
prompt is paid once a window and there are fewer windows; 1,024 and 2,048 are
the same to within the error of the fit. On WebGPU the 512-token windows are
cheapest. Most pages of this set are well under 2,048 tokens, so the big
windows are few.

**Beside the 300 MB stand-in worker** (512-token inputs; a stand-in for the
app's PDF worker, not the app): the file loaded and ran on all three
backends, no crash. Footprint peak while running: WebGPU 3.6 GB, WebAssembly
2.3 GB (four threads) and 2.4 GB (one).

**Load-and-unload cycle** for this file (`--cycle`, three cycles each on
WebAssembly with four threads and on WebGPU): storing the file was not
refused (0.8 s to OPFS). Reading it back takes about 60 ms; creating the
session about 1.0 s on WebAssembly and 1.4 s on WebGPU. Load peak 2.4 to 2.8
GB; running 2.0 GB on WebAssembly and 3.2 GB on WebGPU. Releasing the session
keeps the WebAssembly memory and gives back about 1.1 GB on WebGPU;
terminating the worker returns to the baseline within about 2 s, with no
creep. A second session in the same worker reused the memory and, this time,
also worked on WebGPU.

## 5. Passports and driving licences

Six new documents, their own part of the set (`followup`): three US identity
sheets (two of the kind a tax preparer keeps for e-filing, one I-9-style log
of documents an employer examined) and three Indian KYC sheets (a firm's
partners or a family). Each number is printed once beside a label ("Passport
No.", "Driver's License #") and once in a table under a column header.
Planted: **12 US passport numbers, 16 US driver's license numbers, 16 Indian
passport numbers, 16 Indian driving licence numbers.** The 106 documents of
the first set are unchanged.

Formats follow the pattern packs' own rules, which were ported and checked
(`uv run python -m synth.world.selftest`, 4,137 numbers). None of the four has
a checksum in the packs. The US driver's license formats, for 14 states, come
from general knowledge and were not checked against each state's own page.

Shipped configuration on the six documents
(`uv run python -m harness.followup identity`), recall / precision, overlap:

| | 0.3 | 0.5 | 0.7 |
|---|---|---|---|
| Passport, all 28 | 1.00 / 0.93 | 1.00 / 0.97 | 1.00 / 0.97 |
| Passport, US (12) | 1.00 / 0.86 | 1.00 / 0.92 | 1.00 / 0.92 |
| Passport, India (16) | 1.00 / 1.00 | 1.00 / 1.00 | 1.00 / 1.00 |
| Licence, all 32 | 1.00 / 0.94 | 0.97 / 1.00 | 0.88 / 1.00 |
| Licence, US (16) | 1.00 / 0.94 | 0.94 / 1.00 | 0.75 / 1.00 |
| Licence, India (16) | 1.00 / 0.94 | 1.00 / 1.00 | 1.00 / 1.00 |

Exact-span scores are the same for passports and within six points for
licences. A number alone in a table cell is found as often as one beside a
label for passports (18 of 18); for licences recall in table cells is 0.94 at
0.5 and 0.75 at 0.7 against 1.00 beside a label.

**Against the packs:** the pattern stage found all 28 passport numbers and all
32 licence numbers on these sheets (with 8 false licence finds on dates). So
under the owner's rule every model passport and licence row here is hidden
behind a pattern finding, and the model adds nothing for these two kinds on
these documents. On the 106 documents of the first set, where none is
planted, the passport and licence labels gave 0.05 and 0.06 rows a page at
0.5, all false; after filter A, 0.00 and 0.01.

These six sheets print the numbers plainly. A passport number on a form with
the label far away, where the packs would miss it, was not built.

## 6. The WebGPU memory blow-up

Asked for by the owner on 8 December: a root-cause analysis of the 18.7 GB
peak. The full write-up, with each hypothesis and its evidence, is
`gliner2-spike-tables/followup-webgpu-memory-rca.md`; its tables are in
`followup-webgpu-memory-rca-tables.md`. Code: `tools/ner-spike/bench/rca.mjs`,
`rca_shapes.py`, `rca_graph.py`, `page/gpu-instrument.mjs`. Every 2,048-token
experiment ran with no accuracy job alive. Sizes here are in GiB (1 GiB is
1.07 GB). This machine only.

**A correction first.** The coordinator's first explanation, given to the owner
before this analysis, was read from `gpu-data-manager.ts` in the installed
package (a pool of freed buffers by size, released late). That file is not on
our path. The bench loads `ort.webgpu.min.mjs`, which runs ONNX Runtime's
native WebGPU provider compiled into WebAssembly, not the JavaScript backend
that file belongs to (the pool's table name appears 0 times in the bundle we
load and 4 times in the other bundles). The explanation was wrong for this
setup.

**How it was measured.**

*   **Tensor accounting from the graph:** a run at 2,048 tokens makes 39.8 GiB
    of intermediate results in all (3.7 GiB at 512 tokens); 156 of them are
    over 160 MiB.
*   **GPU buffers counted from inside the page,** by wrapping the browser's
    create and destroy calls before the runtime loads: for one 2,048-token
    run the runtime created 47.2 GiB of buffers and destroyed them as it went.
    Live GPU buffers peaked at only 2.5 GiB, weights included.
*   **Where each operator ran,** from the runtime's own log: 986 nodes on
    WebGPU and 933 on the CPU.
*   **Footprint for each Chrome process,** not only the tree.

**What was ruled out.**

*   **The runtime holding everything until a run ends:** no. Live GPU buffers
    peaked at 2.5 GiB against the 39.8 GiB that would need.
*   **A pool left by earlier, smaller windows:** minor. One 2,048-token window
    alone in a fresh session peaks at 13.4 GiB; five in a row at 12.8;
    ascending sizes 13.6; descending 10.6. The runtime's own pool keeps about
    2.1 GiB after the runs.

**The cause.**

1.  **The graph.** DeBERTa's attention uses a relative-position index. Our
    export builds it, for each of the two gathers in each of the 12 layers, as
    a 64-bit integer table of 12 heads x n x n (`Expand` before
    `GatherElements`). At 2,048 tokens each table is 384 MiB.
2.  **The backend.** ONNX Runtime's WebGPU provider does not take 64-bit
    integer operators by default, so those 24 tables are computed on the CPU
    side and uploaded to the GPU on every run. The runtime's log shows a copy
    from the CPU after `Expand_2` and `Expand_3` of all 12 layers. One
    2,048-token run uploads **9.3 GiB**; at 512 tokens 0.6 GiB, which matches
    24 tables of 24 MiB. The size grows with the square of the window.
3.  **The browser.** Each upload goes through a staging buffer. Chrome keeps
    that memory mapped in both the renderer and the GPU process after the
    buffer is destroyed: 5.4 GiB at the peak, and still 5.7 GiB after the
    runs. Chrome's GPU process also holds destroyed intermediate buffers until
    the GPU has finished with them: 4.7 GiB at the peak.

WebAssembly has none of this: everything stays in one memory of about 2 GB.

**The accounting** of a default run (the reproduction: 16.9 GiB peak, 10.7
GiB after the runs):

| Part | At the peak | After the runs |
|---|---:|---:|
| Weights on the GPU | 0.46 | 0.46 |
| The runtime's live intermediates and its pool | 3.81 | 2.13 |
| GPU process beyond live buffers (destroyed, not yet freed) | 4.70 | 0.22 |
| Shared between renderer and GPU process (upload staging) | 5.39 | 5.72 |
| Renderer's own (WebAssembly memory 1.93, and the rest) | 2.43 | 2.10 |
| Other Chrome processes | 0.07 | 0.07 |
| **Total** | **16.86** | **10.70** |

Closing the page returns everything (0.16 GiB).

**Not explained:** why Chrome keeps the staging memory after `destroy()`
(whether its GPU layer, the graphics driver or its shared-memory handling);
that part is inferred from the split between processes and the page's own
counters, not read from Chrome's code. About 0.2 GiB is sampling noise.

**Mitigations, tested** at up to 2,048 tokens (footprint of the Chrome tree in
GiB; time is for a 2,048-token window):

| Mitigation | Can it ship as is? | Peak | After the runs | 2,048-token window | Outputs match Python |
|---|---|---:|---:|---:|---|
| None | | 17.29 | 11.54 | 4.8 s | yes |
| **Rewrite the 24 gathers in our graph** to a flat index (`gliner2-pii.int8embgather.onnx`) | yes: our own file | **9.77** | 4.63 | **2.65 s** | yes; identical to the 649 MB file in Python on 30 windows |
| Let the GPU run 64-bit integers (`enableInt64`) | no: the option exists in the runtime but JavaScript does not pass it; needs a patched runtime | 6.27 | 4.77 | 3.25 s | yes |
| Rewrite and `enableInt64` together | no, as above | **5.89** | 4.50 | 2.87 s | yes |
| Runtime cache mode `lazyRelease` | yes | 15.2 | 9.9 | 4.0 to 5.1 s | not checked |
| Runtime cache mode `simple` | yes | 18.5 | 16.9 | 3.3 to 4.3 s | not checked |
| Runtime cache mode `disabled` | no: it fails on the first run ("Buffer used in submit while destroyed") | – | – | – | – |
| Release and recreate the session before each long window | yes | 14.0 | 8.6 | 4.3 to 4.8 s, plus about 2 s for each create | not checked |
| Cap WebGPU windows at about 616 tokens, default file | yes | 3.63 | | 0.35 s for a 616-token window | |
| Cap at 1,197 tokens, with rewrite and `enableInt64` | no | 3.80 | | 1.0 s | |
| Send long windows to WebAssembly, four threads | yes | 2.4 | 2.0 | 4.5 s | yes |

*   **The graph rewrite is the fix we own.** It replaces `GatherElements` over
    an expanded index with a reshape and a plain gather over a flat index, 24
    nodes, with identical outputs. It halves the WebGPU peak and nearly halves
    the time. It is about a third slower on WebAssembly at 2,048 tokens (6.0 s
    against 4.5 s), so the two backends would want different files, or one
    chosen by backend.
*   **Even with the rewrite, WebGPU at 2,048 tokens peaks at 9.8 GiB.** Nothing
    that can ship today brings it near WebAssembly's 2.4 GiB.
*   **`enableInt64` would help most** (5.9 GiB with the rewrite), but it needs
    either a runtime release that exposes the option or a patched runtime. A
    patched copy was used here only to prove the cause; it is in a scratch
    folder and is not committed.
*   **A window cap works with no change:** up to about 616 tokens stays under
    4 GiB on WebGPU. That means about 3.9 windows a page instead of 1.1, and
    the precision of smaller windows.
*   **Releasing the session between windows does not help much,** because the
    peak is inside one run.

What this leaves for the owner: 2,048-token windows are sound on WebAssembly
on this machine and not on WebGPU as things stand. The choices measured are a
smaller window on WebGPU, long windows on WebAssembly, the rewritten file on
WebGPU with a peak near 10 GiB, or waiting on the runtime for `enableInt64`.

## 7. A threshold per kind

Added on 8 December after the owner's decisions D38 to D41: the model runs on
WebAssembly only, windows up to 2,048 tokens; the kinds on by default are
person, address, company and tax id; government id and bank account are off by
default; the organisation label is bare `company`; the model is always asked
for the 42 trained labels and `company`. The owner asked for a threshold for
each kind, chosen from the runs already made.

**No new model run was made.** Everything here is worked out from the stored
predictions of the run `followup-company-b2048` (the 649 MB file, 42 labels
and `company`, 2,048-token windows, the 106 documents), with filter A (a model
row at the same place as a pattern finding, or inside one, is left out) and
the strict address join J1. Command:
`uv run python -m harness.followup thresholds --run followup-company-b2048 --identity followup-identity-orgco-b2048`.
The rule, the order of steps and the half split were fixed in
`harness/followup.py` and `harness/README.md` before any result was printed.
Full tables: `gliner2-spike-tables/followup-thresholds.md`.

**The check the analysis rests on.** For every label, the rows the library
decoded at a threshold t are exactly its rows at 0.1 with a score of at least
t: 0 exceptions over 12,332 rows at 0.1 and all eight higher thresholds. No
stored score sits exactly on a threshold. So a kind's rows at any threshold
are the 0.1 rows cut by score.

### Every kind at every threshold

After filter A, and for address after the join. "Share true" is of the rows
that remain. Where the packs find values of a kind, the recall the user gets
is "packs or model".

| Kind (planted) | | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Person (580) | recall | 0.98 | 0.96 | 0.94 | 0.93 | 0.93 | 0.91 | 0.87 | 0.84 | 0.75 |
| | share true | 0.68 | 0.78 | 0.84 | 0.88 | 0.91 | 0.92 | 0.92 | 0.95 | 0.96 |
| | rows a page | 11.5 | 9.1 | 7.9 | 7.1 | 6.5 | 5.9 | 5.2 | 4.6 | 3.6 |
| Address (451), joined | recall | 0.92 | 0.90 | 0.89 | 0.87 | 0.86 | 0.85 | 0.83 | 0.80 | 0.76 |
| | share true | 0.55 | 0.64 | 0.69 | 0.72 | 0.74 | 0.75 | 0.75 | 0.77 | 0.79 |
| | rows a page | 4.4 | 3.7 | 3.4 | 3.2 | 3.1 | 3.0 | 2.9 | 2.7 | 2.4 |
| Company (372) | recall | 0.94 | 0.91 | 0.90 | 0.90 | 0.88 | 0.86 | 0.85 | 0.81 | 0.77 |
| | share true | 0.32 | 0.37 | 0.43 | 0.51 | 0.59 | 0.64 | 0.70 | 0.79 | 0.88 |
| | rows a page | 5.4 | 4.4 | 3.8 | 3.2 | 2.7 | 2.4 | 2.2 | 1.9 | 1.6 |
| Tax id (309; packs alone 0.69) | recall, model's remaining rows | 0.17 | 0.14 | 0.13 | 0.12 | 0.10 | 0.08 | 0.07 | 0.06 | 0.05 |
| | recall, packs or model | 0.81 | 0.80 | 0.79 | 0.79 | 0.78 | 0.77 | 0.76 | 0.75 | 0.73 |
| | share true | 0.15 | 0.23 | 0.33 | 0.40 | 0.41 | 0.47 | 0.65 | 0.76 | 1.00 |
| | rows a page | 1.64 | 0.91 | 0.57 | 0.46 | 0.34 | 0.27 | 0.16 | 0.12 | 0.07 |
| Government id (309; packs alone 0.69) | recall, packs or model | 0.80 | 0.77 | 0.75 | 0.73 | 0.72 | 0.71 | 0.70 | 0.70 | 0.70 |
| | share true | 0.11 | 0.14 | 0.13 | 0.11 | 0.11 | 0.08 | 0.06 | 0.07 | 0.06 |
| | rows a page | 2.26 | 1.50 | 1.22 | 1.05 | 0.88 | 0.75 | 0.60 | 0.44 | 0.24 |
| Bank account (53; packs alone 0.45) | recall, packs or model | 0.66 | 0.60 | 0.58 | 0.58 | 0.58 | 0.58 | 0.58 | 0.58 | 0.57 |
| | share true | 0.03 | 0.04 | 0.04 | 0.05 | 0.07 | 0.09 | 0.11 | 0.14 | 0.15 |
| | rows a page | 1.77 | 1.03 | 0.78 | 0.65 | 0.50 | 0.40 | 0.32 | 0.24 | 0.19 |
| Date of birth (61; packs alone 0.23) | recall, packs or model | 0.98 | 0.97 | 0.97 | 0.97 | 0.97 | 0.97 | 0.95 | 0.95 | 0.93 |
| | share true | 0.13 | 0.16 | 0.19 | 0.21 | 0.25 | 0.32 | 0.43 | 0.57 | 0.70 |
| | rows a page | 1.72 | 1.32 | 1.15 | 1.03 | 0.87 | 0.69 | 0.50 | 0.37 | 0.29 |
| Other dates (854) | recall | 0.95 | 0.93 | 0.91 | 0.89 | 0.87 | 0.85 | 0.82 | 0.78 | 0.69 |
| | share true | 0.74 | 0.80 | 0.85 | 0.88 | 0.89 | 0.91 | 0.96 | 0.98 | 0.99 |
| | rows a page | 5.3 | 4.8 | 4.4 | 4.2 | 4.0 | 3.8 | 3.5 | 3.3 | 2.8 |
| Phone (94; packs alone 0.55) | recall, packs or model | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.93 |
| | share true | 0.47 | 0.54 | 0.57 | 0.62 | 0.66 | 0.71 | 0.75 | 0.77 | 0.81 |
| | rows a page | 0.45 | 0.40 | 0.37 | 0.34 | 0.32 | 0.30 | 0.28 | 0.28 | 0.26 |
| Account id (489; packs alone 0.23) | recall, packs or model | 0.40 | 0.35 | 0.34 | 0.33 | 0.33 | 0.33 | 0.32 | 0.30 | 0.27 |
| | share true | 0.28 | 0.31 | 0.36 | 0.45 | 0.55 | 0.64 | 0.74 | 0.75 | 0.68 |
| | rows a page | 1.52 | 0.93 | 0.71 | 0.54 | 0.43 | 0.35 | 0.28 | 0.21 | 0.12 |

*   **Email:** the packs find all 56; every model email row is hidden by the
    filter or false (0.02 rows a page at 0.5). **Routing number:** the packs
    find 77%; the model adds none.
*   **Tax id's own recall looks small** because the filter hides the model's
    rows wherever the packs already have the value. What the user gets is 0.78
    at 0.5 against 0.69 from the packs alone.
*   **Passport and licence:** nothing is planted in the 106. There the labels
    leave 0.00 and 0.01 rows a page at 0.5, all false. On the six identity
    documents the packs find all 60 numbers, so the filter hides every
    passport row and leaves two licence rows over the six documents, both true. That
    existing run asked for both `organization` and `company`, not `company`
    alone.

### Thresholds under the rule

**The rule,** fixed beforehand: for each kind, the lowest threshold from 0.1
to 0.9 at which at least a floor share of its remaining rows are true; if no
threshold reaches the floor, 0.9. A star marks a floor never reached.

| Floor | Person | Address | Company | Tax id | Government id | Bank account | Date of birth | Other dates | Phone | Account id |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.6 | 0.1 | 0.2 | 0.6 | 0.7 | 0.9* | 0.9* | 0.9 | 0.1 | 0.4 | 0.6 |
| 0.7 | 0.2 | 0.4 | 0.7 | 0.8 | 0.9* | 0.9* | 0.9 | 0.1 | 0.6 | 0.7 |
| 0.8 | 0.3 | 0.9* | 0.9 | 0.9 | 0.9* | 0.9* | 0.9* | 0.2 | 0.9 | 0.9* |

Email, routing number, passport and licence never reach any floor on the
106 documents (0.9*).

**The four kinds on by default together** (person, address after the join,
company, tax id, all after the filter):

| Setting | Person | Address | Company | Tax id | Rows a page | Share true | Person recall | Address recall | Company recall | Tax id recall: packs or model |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| One threshold, 0.5 | 0.5 | 0.5 | 0.5 | 0.5 | 12.6 | 78% | 0.93 | 0.86 | 0.88 | 0.78 |
| Floor 0.6 | 0.1 | 0.2 | 0.6 | 0.7 | 17.7 | 67% | 0.98 | 0.90 | 0.86 | 0.76 |
| Floor 0.7 | 0.2 | 0.4 | 0.7 | 0.8 | 14.6 | 76% | 0.96 | 0.87 | 0.85 | 0.75 |
| Floor 0.8 | 0.3 | 0.9* | 0.9 | 0.9 | 11.9 | 84% | 0.94 | 0.76 | 0.77 | 0.73 |

What the rule does, and what the owner may not expect from it:

*   **It lowers the threshold for kinds that are already mostly right.** Person
    rows are 91% true at 0.5, so "the lowest threshold that meets the floor"
    is 0.1 to 0.3 for person. That buys recall (0.94 to 0.98) and adds rows.
    With a floor of 0.6 the user faces more rows than at a single 0.5 (17.7
    against 12.6 a page), and a smaller share of them true.
*   **It raises the threshold for company and tax id,** as the owner intended:
    company to 0.6, 0.7 or 0.9, tax id to 0.7, 0.8 or 0.9.
*   **A floor of 0.8 costs recall:** address never reaches 80% true (its best
    is 79% at 0.9), so it falls back to 0.9 and its recall drops from 0.86 to
    0.76; company drops from 0.88 to 0.77.
*   **A floor of 0.7 is close to a single 0.5 in rows and share true** (14.6
    rows at 76% against 12.6 at 78%) with more person recall (0.96 against
    0.93) and a little less company recall (0.85 against 0.88).
*   **Government id and bank account never reach 0.6** at any threshold (at
    most 14% and 15% true), which agrees with keeping them off by default.

A rule that only ever raises a threshold above a base of 0.5, which is nearer
the owner's words, is one line different from this one; its results can be
read from the first table (person and address stay at 0.5).

### Per model label inside a kind, at 0.5

For information: the share of each label's rows that are true, after the
filter and before the join. Recall is only meaningful for a kind.

| Kind | Label | Rows a page | Share true |
|---|---|---:|---:|
| Person | `person` | 0.87 | 100% |
| | `full_name` | 2.31 | 88% |
| | `first_name` | 1.62 | 93% |
| | `middle_name` | 0.86 | 98% |
| | `last_name` | 1.77 | 88% |
| Address | `street_address` | 0.91 | 100% |
| | `city` | 1.43 | 95% |
| | `state_or_region` | 0.98 | 96% |
| | `postal_code` | 1.24 | 81% |
| | `country` | 0.54 | **8%** |
| | `address` | 0.02 | 100% |
| Company | `company` | 2.70 | 59% |
| Tax id | `tax_id` | 0.33 | 43% |
| | `tax_number` | 0.21 | 45% |
| Government id | `government_id` | 0.47 | 20% |
| | `national_id_number` | 0.67 | 6% |
| Bank account | `bank_account` | 0.04 | 12% |
| | `account_number` | 0.48 | 7% |
| Other dates | `transaction_date` | 3.36 | 99% |
| | `expiration_date` | 0.45 | 100% |
| | `sensitive_date` | 0.18 | 100% |
| | `document_date` | 0.67 | 42% |
| Date of birth | `date_of_birth` | 0.87 | 25% |

*   **Address hides one weak label: `country`,** 8% true at half a row a page.
    Most of the address kind's false rows before the join are `country` rows.
    Leaving `country` out of the shown address rows would raise the kind's
    share true without touching the other labels; that variant was not
    computed here.
*   **Person has no weak label.** The government-id kind's weaker half is
    `national_id_number`.
*   Labels that are asked and not shown still return rows: `iban` 0.42 a page
    and the four card labels 0.62 a page together at 0.5, all false. They are
    not rows, since only shown kinds become rows.

### How stable the pick is

A rough check with no new run, and **not a test split:** the 106 documents in
id order were split into the 53 in odd positions and the 53 in even ones.
Both halves are the same kinds of document from the same generator.

Thresholds chosen on the full set / on the odd half / on the even half:

| Floor | Person | Address | Company | Tax id |
|---|---|---|---|---|
| 0.6 | 0.1 / 0.1 / 0.1 | 0.2 / 0.2 / 0.2 | 0.6 / 0.6 / 0.6 | 0.7 / 0.8 / 0.7 |
| 0.7 | 0.2 / 0.2 / 0.2 | 0.4 / 0.4 / 0.4 | 0.7 / 0.7 / 0.8 | 0.8 / 0.9 / 0.7 |
| 0.8 | 0.3 / 0.3 / 0.3 | 0.9 / 0.9 / 0.9 | 0.9 / 0.9 / 0.9 | 0.9 / 0.9 / 0.9 |

*   **Person and address get the same threshold on either half** at every
    floor. Company differs once (0.8 against 0.7 at floor 0.7 on the even
    half). Tax id moves by one step either way, which is expected of a kind
    with about a third of a row a page.
*   **Scores on one half with thresholds chosen on the other** differ from the
    scores with the full-set thresholds by at most 0.24 rows a page, one
    point of share true and three points of recall (company recall 0.83
    against 0.86 at floor 0.7 on the odd half).
*   So the pick is not fragile within this set. Whether it holds on real
    documents is not shown by this.

### Where the threshold goes in the adapter

*   **After the library's decoding, as a cut by score.** The library removes
    overlaps per label, greedily from the highest score, so decoding once at
    the lowest threshold of any shown kind and then dropping each row below
    its kind's threshold gives exactly the rows that decoding at that
    threshold would (checked above, 0 exceptions). This holds even if two
    labels of one kind had different thresholds. So the library's per-label
    threshold feature still need not be ported.
*   **Before the address join.** A joined row takes the highest score of its
    parts. Joining first would let parts below the address threshold ride on
    one part above it.
*   **The pattern filter does not depend on the threshold,** so its place
    relative to the cut changes nothing.

## 8. The rules as settled

Added on 8 December after the owner's decisions D44 to D71. **No new model
run:** everything is worked out from the stored predictions of
`followup-company-b2048` (the 649 MB file, the 42 trained labels and bare
`company`, 2,048-token windows, the 106 documents) and the stored pattern
findings. Command:
`uv run python -m harness.followup rules --run followup-company-b2048 --identity followup-identity-orgco-b2048`.
Every rule, the order of the rules, the band rule and the half split were
fixed in `harness/rules.py` and `harness/README.md` before any result was
printed. Full tables: `gliner2-spike-tables/followup-rules.md`.

**The rules, in the order applied:**

1.  Which kinds are on. Kinds follow the owner's label map: person; address
    (six labels); company; tax id; and the kinds off by default.
2.  Each kind's threshold, as a cut by score: person 0.5, address 0.5,
    company 0.7, tax id 0.8.
3.  The pattern stage's rows: a model row at the same place as a pattern
    finding, or inside one, is left out (filter A); then a model row whose
    value the packs found anywhere in the document is left out at every
    place.
4.  The nested-row rule: a row inside a longer row of the same kind is left
    out.
5.  The strict address join.
6.  The `country` rule: a `country` row not joined to another address part is
    not a row.

Four other orders were run (the join first, the nested rule first, the
`country` rule before the join, the nested rule after the join): **no count
changed.** The join works inside one block of one page, so no joined row
crosses a page break; nothing is carried from the page before.

**How "the same value" is matched** for rule 3 mirrors the app's own rule for
a value's other places (`engine/model/match.ts`): case and Unicode
compatibility forms folded, runs of spaces collapsed, dashes, dots and spaces
between groups of digits on one line dropped, the ends trimmed to a letter or
digit, matched on word boundaries inside one page.

### Each rule added in turn

Rows a page, share of rows true, recall by overlap. For tax id "packs or
model" is what the user gets.

| | Person | Address | Company | Tax id | The four together |
|---|---|---|---|---|---|
| 1. Baseline: thresholds, filter A, join | 6.47 rows, 91%, recall 0.93 | 3.10, 74%, 0.86 | 2.17, 70%, 0.85 | 0.12, 76%, packs or model 0.75 | **11.86 rows, 82% true** |
| 2. With the `country` rule | same | 2.58, 88%, 0.84 | same | same | 11.34, 86% |
| 3. With the nested-row rule | 3.14, 83%, 0.93 | same | same | same | 8.01, 81% |
| 4. With "the pattern stage owns the value" | same | same | same | same | 8.01, 81% |

The baseline is the hand estimate of about 11.9 rows and 83% true, as the
harness counts it: 11.86 and 82%.

**The `country` rule** removes 107 address rows (641 to 534), half a row a
page. The share of address rows that are true rises from 74% to 88%. Address
recall falls from 0.86 to 0.84: a country alone in its own box on a form no
longer has a row. The share of the 178 whole addresses covered by one row is
unchanged at 34%.

**The nested-row rule** removes 3.32 person rows a page, more than half of
them, and 0.11 address rows a page before the join; none for company or tax
id.

*   **No planted value loses its only row,** so recall does not move.
*   **The share of person rows that are true falls from 91% to 83%.** That is
    not the rule making anything wrong: the rows it removes (`first_name`,
    `last_name` inside a `full_name`) were mostly true, and the false rows
    stay. False person rows are about the same before and after, a little
    over half a row a page; they are now a larger share of fewer rows.
*   **Keeping the longer row or the higher-scoring one:** the inner row scores
    higher in 35 of 688 person pairs and in 21 of 22 address pairs. Keeping
    the higher-scoring row instead leaves 3.17 person rows a page against
    3.14, the same share true and the same recall. The choice makes no
    difference that matters.

**"The pattern stage owns the value"** removes no row beyond filter A, for any
of the four kinds. On its own it would remove 558 model rows, and filter A
already removes every one of them. So on this set no model find is lost at a
place the packs did not find, and nothing needs covering by marking the
value's repeats at approval. In these documents a value the packs find at one
place is one they find at its other places too; a document that prints the
same number once with a label and once without would be the case where the
wider rule bites, and the set has none that the model also found.

### All rules together

| Kind | Rows a page | Share true | Recall | Packs or model |
|---|---:|---:|---:|---:|
| Person | 3.14 | 83% | 0.93 | |
| Address | 2.58 | 88% | 0.84 | |
| Company | 2.17 | 70% | 0.85 | |
| Tax id | 0.12 | 76% | 0.06 | 0.75 |
| **The four together** | **8.01** | **81%** | | |

A document of typical size in the set has 2 pages (1 to 5) and **12 model
rows** (3 to 72 over the 106 documents); the median document has 6.7 rows a
page (1.75 to 48). These are dense forms and statements.

### Evidence bands

**Share of rows true by score,** after all the rules:

| Score | Person: rows, true | Address: rows, true | Company: rows, true | Tax id: rows, true |
|---|---|---|---|---|
| 0.5 to 0.6 | 52, 54% | 25, 64% | below its threshold | below its threshold |
| 0.6 to 0.7 | 53, 70% | 34, 71% | | |
| 0.7 to 0.8 | 56, 46% | 37, 59% | 63, 19% | |
| 0.8 to 0.9 | 71, 73% | 53, 72% | 60, 25% | 11, 45% |
| 0.9 to 1.0 | 419, 95% | 385, 96% | 326, 88% | 14, 100% |

**The band rule,** fixed first: strong is the lowest score, on a grid of 0.05,
at which at least 95% of the rows at or above it are true; weak is every row
below the lowest score at which at least 80% of the rows at or above it are
true; medium is between.

| Kind | Strong from | Weak below | Strong: share of rows, true | Medium | Weak |
|---|---:|---:|---|---|---|
| Person | 0.95 | 0.50 | 56% of rows, 98% true | 44%, 64% true | none |
| Address | 0.90 | 0.50 | 72%, 96% true | 28%, 67% true | none |
| Company | never | 0.85 | none | 78%, 85% true | 22%, 19% true |
| Tax id | 0.90 | 0.85 | 56%, 100% true | 16%, 50% true | 28%, 43% true |

**No kind supports three bands under this rule.**

*   **Person and address** have no weak band: every row at or above their
    threshold of 0.5 already belongs to a group that is at least 80% true.
    Two bands fit them: strong (0.95 and up for person, 0.90 and up for
    address) and the rest.
*   **Company** has no strong band: it never reaches 95% true at any score.
    Two bands fit it: 0.85 and up (85% true) and below (19% true).
*   **Tax id** has about 25 rows in all, too few to split with any
    confidence.
*   **The share true does not rise steadily with the score.** Person and
    address dip between 0.7 and 0.8 (46% and 59%), below the step under it.
    Nearly all the signal is in one place: at or above 0.9 against below it.
    A simpler rule the numbers would bear is two bands for every kind, cut at
    0.9.
*   **A joined address row carries the highest score of its parts,** so a weak
    part rides in a strong row. That suits a band poorly; the lowest score of
    the parts, or a band for the row worked out from all of them, was not
    computed.

**Half against half** (cut points chosen on the 53 odd-position documents and
read on the other 53, and the reverse; not a test split, since both halves
are the same kinds of document from the same generator): the strong cut moves
by at most 0.05 (person 0.95 or 0.90, address 0.85 or 0.90); the weak cut
does not move; company's cut is 0.85 on both halves. Read on the other half,
the strong bands are 93% to 100% true and the medium bands 61% to 69% for
person and address; company's bands 84% to 86% and 15% to 23%. Tax id gets no
cut at all on one half: too few rows.

### Thresholds for the kinds that are off by default

The rule: the lowest threshold from 0.5 up at which at least 70% of the kind's
remaining rows are true, else 0.9 (starred where 70% is never reached). Under
all the rules above.

| Kind | Threshold | Planted | Rows a page | Share true | Recall: model's remaining rows | Recall: packs or model |
|---|---:|---:|---:|---:|---:|---:|
| Government id | 0.9* | 309 | 0.24 | 6% | 0.01 | 0.70 |
| Bank account (with `iban` and `routing_number`) | 0.9* | 79 | 0.41 | 7% | 0.08 | 0.63 |
| Payment card | 0.9* | none | 0.17 | 0% | | |
| Date of birth | 0.9 | 61 | 0.29 | 70% | 0.70 | 0.93 |
| Email | 0.9* | 56 | 0.00 | | 0.00 | 1.00 |
| Phone | 0.6 | 94 | 0.30 | 71% | 0.48 | 0.94 |
| IP address | 0.9* | none | 0.00 | | | |
| Account id | 0.7 | 489 | 0.28 | 74% | 0.09 | 0.32 |
| Passport, in the 106 | 0.9* | none | 0.00 | | | |
| Licence, in the 106 | 0.9* | none | 0.00 | | | |

On the six identity documents (the existing run, which asked both
`organization` and `company`): passport has no model row left and the packs
find all 28; licence gets threshold 0.5, 0.29 rows a page, all true, and the
packs find all 32.

*   **Three kinds earn a threshold below 0.9:** phone at 0.6, account id at
    0.7 and date of birth at 0.9. For phone and date of birth the model adds
    a good deal to the packs (0.94 against 0.55, and 0.93 against 0.23).
*   **Government id, bank account and payment card stay mostly wrong** at any
    threshold: 6%, 7% and 0% of their rows are true at 0.9. Switched on, they
    would show false rows and almost nothing the packs miss.
*   **Email and IP address** leave no row at all.

### What stands out

*   **The nested-row rule halves the person rows and lowers their share
    true** (91% to 83%), for the reason given above. The count of false
    person rows is what the user feels, and that does not change.
*   **Company rows scored 0.7 to 0.9 are about 22% true** (123 rows); at 0.9
    and above they are 88% true (326 rows). With the threshold at 0.7 a fifth
    of the company rows shown are in that weak stretch. A threshold of 0.9
    was measured in section 7: 1.57 rows a page, 88% true, recall 0.77
    against 0.85.
*   **The wider pattern rule changes nothing on this set.**
*   **The `country` rule is the cheapest gain:** address rows go from 74% to
    88% true for two points of recall.

## Not run, and what fell short

*   **Nothing in the round was left unrun.** What fell short or was limited:
*   **Organisation wordings:** eight variants, one description text each. The
    best described variant is no better than its bare name; other
    descriptions might be. Public bodies are found only about a third of the
    time as a `company`.
*   **The shipped file is not identical to the full model at 2,048 tokens:**
    1 to 2% of spans differ on 12 windows. Its accuracy at 2,048 tokens was
    not compared with PyTorch's on the full set in this round; every accuracy
    number here is the shipped file's own.
*   **Passports and licences** are scored on six plain sheets where the packs
    find every one. A case where the packs miss one, which is where the model
    could add something, was not built. US driver's license formats are from
    general knowledge.
*   **The gain over the packs depends on the packs loaded** (universal, us,
    in, finance on every document). A per-country profile would change a few
    counts.
*   **The join's ceiling** is the model's own coverage; no join rule can lift
    whole-address coverage past 34 to 38% on this set.
*   **The bench at three sizes** used 12, 10 and 8 windows, and the machine's
    quiet was checked only at the start of each step.
*   **WebGPU memory:** why Chrome keeps upload memory after it is destroyed is
    not determined. `enableInt64` was tested only in a patched copy of the
    runtime. The rewritten file's accuracy was checked as identical outputs to
    the 649 MB file on 30 windows in Python, not by a full accuracy run. It
    was not run beside the stand-in worker or through the load-and-unload
    cycle.
*   **The first explanation of the WebGPU memory given to the owner was
    wrong** for this setup, as section 6 says.
*   **One machine, synthetic text, one split,** as in the first report.
    Nothing here was tuned on the set; the comparisons were all fixed before
    scoring, but they are comparisons on the documents the first report
    already looked at.

## Files and commands

*   `tools/ner-spike/harness/followup.py` and `harness/README.md`
    ("Follow-up round"): the organisation variants, the pattern filters, the
    join and the identity scoring.
*   `tools/ner-spike/patterns/`: the app's pattern stage in Node, and its
    score against the plants.
*   `tools/ner-spike/synth/identity/` and additions to `synth/world/`: the six
    new documents and the four identifier generators.
*   `tools/ner-spike/bench/followup.sh`, `followup-summary.mjs`, and the
    extended `--cycle` and `project.mjs`.
*   `tools/ner-spike/bench/rca.mjs`, `rca_shapes.py`, `rca_graph.py`,
    `page/gpu-instrument.mjs`: the WebGPU memory analysis and the graph
    rewrite.
*   Tables: `gliner2-spike-tables/followup-accuracy.md`,
    `followup-patterns.md`, `followup-bench-2048.md`,
    `followup-bench-cycle.md`, `followup-webgpu-memory-rca.md`,
    `followup-webgpu-memory-rca-tables.md`, `followup-thresholds.md`,
    `followup-rules.md`.

No download was made and no package added in this round. No app or engine
file was changed. Data stays in `~/redactorator-data/phase-6/`.
