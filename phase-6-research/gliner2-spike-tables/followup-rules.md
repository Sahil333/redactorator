# The owner's rules on the stored predictions

Made by `uv run python -m harness.followup rules --run followup-company-b2048 --identity followup-identity-orgco-b2048` from `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company --windows followup-b2048 --name followup-company-b2048` and the stored pattern findings.

**Order check: the four default kinds after every rule, in other orders**

| | rows/page | share true | person R | address R | company R | tax id R | tax id R (packs or model) |
|---|---:|---:|---:|---:|---:|---:|---:|
| the order fixed: pattern-A > pattern-owned > nested > join > country | 8.01 | 0.81 | 0.93 | 0.84 | 0.85 | 0.06 | 0.75 |
| pattern-A > pattern-owned > join > nested > country | 8.01 | 0.81 | 0.93 | 0.84 | 0.85 | 0.06 | 0.75 |
| nested > pattern-A > pattern-owned > join > country | 8.01 | 0.81 | 0.93 | 0.84 | 0.85 | 0.06 | 0.75 |
| join > pattern-A > pattern-owned > nested > country | 8.01 | 0.81 | 0.93 | 0.84 | 0.85 | 0.06 | 0.75 |
| pattern-A > pattern-owned > nested > country > join | 8.01 | 0.81 | 0.93 | 0.84 | 0.85 | 0.06 | 0.75 |

**Items 1 to 4: person 0.5, address 0.5, company 0.7, tax id 0.8; each rule added in turn**

| | rows/page | share true | recall | packs or model |
|---|---:|---:|---:|---:|
| 1. baseline: thresholds, filter A, join: person | 6.47 | 0.91 | 0.93 | – |
| 1. baseline: thresholds, filter A, join: address | 3.10 | 0.74 | 0.86 | – |
| 1. baseline: thresholds, filter A, join: company | 2.17 | 0.70 | 0.85 | – |
| 1. baseline: thresholds, filter A, join: tax-id | 0.12 | 0.76 | 0.06 | 0.75 |
| 1. baseline: thresholds, filter A, join: the four together | 11.86 | 0.82 | – | – |
| 2. + country rule: person | 6.47 | 0.91 | 0.93 | – |
| 2. + country rule: address | 2.58 | 0.88 | 0.84 | – |
| 2. + country rule: company | 2.17 | 0.70 | 0.85 | – |
| 2. + country rule: tax-id | 0.12 | 0.76 | 0.06 | 0.75 |
| 2. + country rule: the four together | 11.34 | 0.86 | – | – |
| 3. + nested rule: person | 3.14 | 0.83 | 0.93 | – |
| 3. + nested rule: address | 2.58 | 0.88 | 0.84 | – |
| 3. + nested rule: company | 2.17 | 0.70 | 0.85 | – |
| 3. + nested rule: tax-id | 0.12 | 0.76 | 0.06 | 0.75 |
| 3. + nested rule: the four together | 8.01 | 0.81 | – | – |
| 4. + pattern owns the value: person | 3.14 | 0.83 | 0.93 | – |
| 4. + pattern owns the value: address | 2.58 | 0.88 | 0.84 | – |
| 4. + pattern owns the value: company | 2.17 | 0.70 | 0.85 | – |
| 4. + pattern owns the value: tax-id | 0.12 | 0.76 | 0.06 | 0.75 |
| 4. + pattern owns the value: the four together | 8.01 | 0.81 | – | – |

**Item 2: the country rule on address (178 whole addresses)**

| | address rows | rows/page | share true | recall | whole addresses covered by one row |
|---|---:|---:|---:|---:|---:|
| without the country rule | 641 | 3.10 | 0.74 | 0.86 | 0.34 |
| with the country rule | 534 | 2.58 | 0.88 | 0.84 | 0.34 |

**Item 3: the nested-row rule (after the thresholds and filter A, before the join)**

| | rows/page before | rows/page removed | plant occurrences that lose their only row | nested pairs | pairs where the inner row scores higher | share true (keep longer) | recall (keep longer) | rows/page (keep higher) | share true (keep higher) | recall (keep higher) | occurrences losing their only row (keep higher) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| person | 6.47 | 3.32 | 0 | 688 | 35 | 0.83 | 0.93 | 3.17 | 0.83 | 0.93 | 0 |
| address | 5.05 | 0.11 | 0 | 22 | 21 | 0.83 | 0.86 | 5.02 | 0.84 | 0.86 | 0 |
| company | 2.17 | 0.00 | 0 | 0 | 0 | 0.70 | 0.85 | 2.17 | 0.70 | 0.85 | 0 |
| tax-id | 0.12 | 0.00 | 0 | 0 | 0 | 0.76 | 0.06 | 0.12 | 0.76 | 0.06 | 0 |

**Item 4: rows the wider rule removes beyond filter A**

| | rows removed | per page | true finds at places the packs did not find | of those, covered by marking the value's repeats at approval | of those, not covered (the user loses them) |
|---|---:|---:|---:|---:|---:|
| person | 0 | 0.00 | 0 | 0 | 0 |
| address | 0 | 0.00 | 0 | 0 | 0 |
| company | 0 | 0.00 | 0 | 0 | 0 |
| tax-id | 0 | 0.00 | 0 | 0 | 0 |

**Item 5: all rules (thresholds, filter A, pattern owns the value, nested rule, join, country rule)**

| | rows/page | share true | recall | packs or model |
|---|---:|---:|---:|---:|
| all rules: person | 3.14 | 0.83 | 0.93 | – |
| all rules: address | 2.58 | 0.88 | 0.84 | – |
| all rules: company | 2.17 | 0.70 | 0.85 | – |
| all rules: tax-id | 0.12 | 0.76 | 0.06 | 0.75 |
| all rules: the four together | 8.01 | 0.81 | – | – |

**Item 5b: rows of the four default kinds per document**

| | median | lowest | highest |
|---|---:|---:|---:|
| rows per document | 12.00 | 3 | 72 |
| rows per page, per document | 6.67 | 1.75 | 48.00 |
| pages per document | 2.00 | 1 | 5 |

**Item 6: share true by score, after all rules**

| | rows | share true |
|---|---:|---:|
| person 0.5–0.6 | 52 | 0.54 |
| person 0.6–0.7 | 53 | 0.70 |
| person 0.7–0.8 | 56 | 0.46 |
| person 0.8–0.9 | 71 | 0.73 |
| person 0.9–1.0 | 419 | 0.95 |
| address 0.5–0.6 | 25 | 0.64 |
| address 0.6–0.7 | 34 | 0.71 |
| address 0.7–0.8 | 37 | 0.59 |
| address 0.8–0.9 | 53 | 0.72 |
| address 0.9–1.0 | 385 | 0.96 |
| company 0.7–0.8 | 63 | 0.19 |
| company 0.8–0.9 | 60 | 0.25 |
| company 0.9–1.0 | 326 | 0.88 |
| tax-id 0.8–0.9 | 11 | 0.45 |
| tax-id 0.9–1.0 | 14 | 1.00 |

**Item 6b: evidence bands (strong >= strong cut; weak < weak cut)**

| | strong cut | weak cut | strong: rows | strong: true | medium: rows | medium: true | weak: rows | weak: true | note |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| person | 0.95 | 0.50 | 0.56 | 0.98 | 0.44 | 0.64 | 0.00 | – | weak empty |
| address | 0.90 | 0.50 | 0.72 | 0.96 | 0.28 | 0.67 | 0.00 | – | weak empty |
| company | – | 0.85 | 0.00 | – | 0.78 | 0.85 | 0.22 | 0.19 | no strong cut; strong empty |
| tax-id | 0.90 | 0.85 | 0.56 | 1.00 | 0.16 | 0.50 | 0.28 | 0.43 | medium too small; weak too small |

**Item 7: off-by-default kinds, under every rule (* : 70% never reached; 0.9)**

| | threshold | planted | rows/page | share true | recall (model) | recall (packs or model) |
|---|---:|---:|---:|---:|---:|---:|
| government-id * | 0.90 | 309 | 0.24 | 0.06 | 0.01 | 0.70 |
| passport * | 0.90 | 0 | 0.00 | – | – | – |
| licence * | 0.90 | 0 | 0.00 | – | – | – |
| financial-account * | 0.90 | 79 | 0.41 | 0.07 | 0.08 | 0.63 |
| payment-card * | 0.90 | 0 | 0.17 | 0.00 | – | – |
| date-of-birth | 0.90 | 61 | 0.29 | 0.70 | 0.70 | 0.93 |
| email * | 0.90 | 56 | 0.00 | – | 0.00 | 1.00 |
| phone | 0.60 | 94 | 0.30 | 0.71 | 0.48 | 0.94 |
| ip-address * | 0.90 | 0 | 0.00 | – | – | – |
| account-id | 0.70 | 489 | 0.28 | 0.74 | 0.09 | 0.32 |

**Item 7b: passport and licence on the six identity documents, from `followup-identity-orgco-b2048` (asked with organization AND company)**

| | threshold | planted | rows/page | share true | recall (model) | recall (packs or model) |
|---|---:|---:|---:|---:|---:|---:|
| passport * | 0.90 | 28 | 0.00 | – | 0.00 | 1.00 |
| licence | 0.50 | 32 | 0.29 | 1.00 | 0.06 | 1.00 |

**Item 8: band cut points on one half read on the other (53 documents each; not a test split: same kinds of document from the same generator)**

| | strong cut | weak cut | strong: rows | strong: true | medium: rows | medium: true | weak: rows | weak: true |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| person: cuts full / odd / even | 0.95 / 0.95 / 0.9 | 0.5 / 0.5 / 0.5 | – | – | – | – | – | – |
| person: cut on odd, read on even | – | – | 0.55 | 1.00 | 0.45 | 0.65 | 0.00 | – |
| person: cut on even, read on odd | – | – | 0.65 | 0.93 | 0.35 | 0.61 | 0.00 | – |
| address: cuts full / odd / even | 0.9 / 0.85 / 0.9 | 0.5 / 0.5 / 0.5 | – | – | – | – | – | – |
| address: cut on odd, read on even | – | – | 0.76 | 0.93 | 0.24 | 0.69 | 0.00 | – |
| address: cut on even, read on odd | – | – | 0.73 | 0.96 | 0.27 | 0.68 | 0.00 | – |
| company: cuts full / odd / even | None / None / None | 0.85 / 0.85 / 0.85 | – | – | – | – | – | – |
| company: cut on odd, read on even | – | – | 0.00 | – | 0.77 | 0.86 | 0.23 | 0.15 |
| company: cut on even, read on odd | – | – | 0.00 | – | 0.78 | 0.84 | 0.22 | 0.23 |
| tax-id: cuts full / odd / even | 0.9 / None / 0.9 | 0.85 / None / 0.85 | – | – | – | – | – | – |
| tax-id: cut on odd, read on even | – | – | 0.00 | – | 0.00 | – | 1.00 | 0.79 |
| tax-id: cut on even, read on odd | – | – | 0.17 | 1.00 | 0.33 | 0.50 | 0.50 | 0.67 |

