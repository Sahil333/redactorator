# Follow-up round: tables

All documents of the first set (106) unless a section says otherwise. Columns are thresholds; none is picked.

## Check: the shipped file `int8emb` against PyTorch fp32

Made by `uv run python -m harness.adapters.gliner2_pii_check --windows followup-b2048 --onnx int8emb --org <variant> --sample 12` (12 windows of 2,048 tokens, seed 20261205; the 42 trained labels and the variant).

| Variant | Threshold | Spans (PyTorch) | PyTorch only | int8emb only | Windows differing |
|---|---:|---:|---:|---:|---:|
| org-desc | 0.3 | 926 | 5 | 9 | 5 |
| org-desc | 0.5 | 706 | 4 | 3 | 2 |
| org-desc | 0.7 | 508 | 5 | 6 | 3 |
| org-desc | largest score difference, any threshold | 0.076 | | | |
| orgco | 0.3 | 947 | 14 | 11 | 3 |
| orgco | 0.5 | 700 | 14 | 1 | 3 |
| orgco | 0.7 | 495 | 1 | 5 | 4 |
| orgco | largest score difference, any threshold | 0.103 | | | |


## Piece 1: organisation as a custom label

Made by `uv run python -m harness.followup orgs --runs followup-none-b2048 followup-org-b2048 followup-company-b2048 followup-orgco-b2048 followup-org-desc-b2048 followup-company-desc-b2048 followup-orgname-acct-b2048 followup-institution-b2048` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=none --windows followup-b2048 --name followup-none-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=org --windows followup-b2048 --name followup-org-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company --windows followup-b2048 --name followup-company-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-b2048 --name followup-orgco-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=org-desc --windows followup-b2048 --name followup-org-desc-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company-desc --windows followup-b2048 --name followup-company-desc-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgname-acct --windows followup-b2048 --name followup-orgname-acct-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=institution --windows followup-b2048 --name followup-institution-b2048`

**Prompt tokens per variant**

| | prompt tokens | organisation labels |
|---|---:|---:|
| none-b2048 | 184 | none |
| org-b2048 | 186 | organization |
| company-b2048 | 186 | company |
| orgco-b2048 | 188 | organization, company |
| org-desc-b2048 | 215 | organization |
| company-desc-b2048 | 209 | company |
| orgname-acct-b2048 | 244 | organization name |
| institution-b2048 | 224 | business or institution |

**Organisation, all 372 planted occurrences (R recall, P precision)**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| org-b2048: overlap | 0.94 | 0.88 | 0.84 | 0.34 | 0.43 | 0.48 |
| org-b2048: exact | 0.87 | 0.83 | 0.80 | 0.31 | 0.40 | 0.46 |
| org-b2048: precision without rows on a printed public body | – | – | – | 0.37 | 0.47 | 0.54 |
| company-b2048: overlap | 0.90 | 0.88 | 0.85 | 0.42 | 0.59 | 0.70 |
| company-b2048: exact | 0.85 | 0.84 | 0.81 | 0.40 | 0.56 | 0.67 |
| company-b2048: precision without rows on a printed public body | – | – | – | 0.46 | 0.63 | 0.73 |
| orgco-b2048: overlap | 0.91 | 0.86 | 0.82 | 0.37 | 0.43 | 0.54 |
| orgco-b2048: exact | 0.85 | 0.81 | 0.78 | 0.35 | 0.41 | 0.52 |
| orgco-b2048: precision without rows on a printed public body | – | – | – | 0.41 | 0.48 | 0.61 |
| org-desc-b2048: overlap | 0.94 | 0.90 | 0.87 | 0.32 | 0.38 | 0.48 |
| org-desc-b2048: exact | 0.87 | 0.85 | 0.83 | 0.29 | 0.35 | 0.46 |
| org-desc-b2048: precision without rows on a printed public body | – | – | – | 0.35 | 0.41 | 0.54 |
| company-desc-b2048: overlap | 0.91 | 0.90 | 0.86 | 0.43 | 0.55 | 0.72 |
| company-desc-b2048: exact | 0.85 | 0.85 | 0.83 | 0.40 | 0.52 | 0.69 |
| company-desc-b2048: precision without rows on a printed public body | – | – | – | 0.45 | 0.57 | 0.73 |
| orgname-acct-b2048: overlap | 0.93 | 0.91 | 0.89 | 0.32 | 0.39 | 0.53 |
| orgname-acct-b2048: exact | 0.85 | 0.85 | 0.84 | 0.29 | 0.36 | 0.50 |
| orgname-acct-b2048: precision without rows on a printed public body | – | – | – | 0.34 | 0.42 | 0.59 |
| institution-b2048: overlap | 0.92 | 0.89 | 0.86 | 0.37 | 0.52 | 0.69 |
| institution-b2048: exact | 0.86 | 0.84 | 0.82 | 0.34 | 0.49 | 0.65 |
| institution-b2048: precision without rows on a printed public body | – | – | – | 0.39 | 0.54 | 0.70 |

**Organisation F1 (overlap), mean over 0.3, 0.5, 0.7; the rule picks the best description**

| | mean F1 | prompt tokens |
|---|---:|---:|
| org-b2048 | 0.56 | 186 |
| company-b2048 | 0.68 | 186 |
| orgco-b2048 | 0.59 | 188 |
| org-desc-b2048 | 0.54 | 215 |
| company-desc-b2048 | 0.68 | 209 |
| orgname-acct-b2048 | 0.56 | 244 |
| institution-b2048 | 0.65 | 224 |

Best description by the rule: **company-desc-b2048**.

**Organisation recall by kind of organisation**

| | overlap @0.3 | overlap @0.5 | overlap @0.7 | exact @0.3 | exact @0.5 | exact @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| org-b2048: bank (n=56) | 0.95 | 0.84 | 0.71 | 0.91 | 0.82 | 0.71 |
| org-b2048: employer-or-client (n=288) | 0.95 | 0.93 | 0.91 | 0.90 | 0.88 | 0.86 |
| org-b2048: public-body (n=28) | 0.79 | 0.43 | 0.39 | 0.57 | 0.39 | 0.36 |
| company-b2048: bank (n=56) | 0.86 | 0.82 | 0.71 | 0.82 | 0.80 | 0.71 |
| company-b2048: employer-or-client (n=288) | 0.96 | 0.95 | 0.92 | 0.90 | 0.90 | 0.88 |
| company-b2048: public-body (n=28) | 0.39 | 0.36 | 0.32 | 0.36 | 0.36 | 0.32 |
| orgco-b2048: bank (n=56) | 0.80 | 0.71 | 0.57 | 0.77 | 0.71 | 0.57 |
| orgco-b2048: employer-or-client (n=288) | 0.96 | 0.93 | 0.91 | 0.90 | 0.88 | 0.86 |
| orgco-b2048: public-body (n=28) | 0.64 | 0.39 | 0.36 | 0.50 | 0.36 | 0.36 |
| org-desc-b2048: bank (n=56) | 0.95 | 0.91 | 0.84 | 0.89 | 0.86 | 0.82 |
| org-desc-b2048: employer-or-client (n=288) | 0.96 | 0.94 | 0.92 | 0.90 | 0.89 | 0.88 |
| org-desc-b2048: public-body (n=28) | 0.75 | 0.50 | 0.39 | 0.54 | 0.39 | 0.36 |
| company-desc-b2048: bank (n=56) | 0.89 | 0.88 | 0.79 | 0.86 | 0.84 | 0.79 |
| company-desc-b2048: employer-or-client (n=288) | 0.97 | 0.95 | 0.93 | 0.90 | 0.90 | 0.89 |
| company-desc-b2048: public-body (n=28) | 0.36 | 0.36 | 0.29 | 0.36 | 0.36 | 0.29 |
| orgname-acct-b2048: bank (n=56) | 0.93 | 0.89 | 0.88 | 0.84 | 0.82 | 0.82 |
| orgname-acct-b2048: employer-or-client (n=288) | 0.97 | 0.96 | 0.94 | 0.90 | 0.90 | 0.89 |
| orgname-acct-b2048: public-body (n=28) | 0.57 | 0.43 | 0.39 | 0.39 | 0.39 | 0.36 |
| institution-b2048: bank (n=56) | 0.95 | 0.88 | 0.82 | 0.88 | 0.84 | 0.80 |
| institution-b2048: employer-or-client (n=288) | 0.96 | 0.94 | 0.92 | 0.89 | 0.88 | 0.87 |
| institution-b2048: public-body (n=28) | 0.50 | 0.39 | 0.36 | 0.46 | 0.39 | 0.36 |

**Organisation by document kind, overlap**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| org-b2048: f1040 (n=6) | 1.00 | 1.00 | 0.83 | 0.14 | 0.14 | 0.17 |
| org-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.50 | 0.50 |
| org-b2048: f1099nec (n=4) | 0.50 | 0.50 | 0.50 | 0.11 | 0.11 | 0.11 |
| org-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 0.15 | 0.22 | 0.40 |
| org-b2048: form124 (n=2) | 1.00 | 1.00 | 0.50 | 0.50 | 0.67 | 0.50 |
| org-b2048: form12bb (n=2) | 0.50 | 0.50 | 0.00 | 0.33 | 0.33 | 0.00 |
| org-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.50 |
| org-b2048: form15g (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| org-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | 0.00 | – | – |
| org-b2048: form16 (n=9) | 1.00 | 0.67 | 0.67 | 0.05 | 0.08 | 0.11 |
| org-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.10 | 0.12 | 0.14 |
| org-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.36 | 0.44 | 0.80 |
| org-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.87 | 0.87 | 0.96 |
| org-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.64 | 1.00 | 1.00 |
| org-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.25 | 0.50 | 0.50 |
| org-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.05 | 0.05 | 0.06 |
| org-b2048: form97 (n=5) | 0.80 | 0.60 | 0.40 | 0.20 | 1.00 | 1.00 |
| org-b2048: gst-registration (n=29) | 1.00 | 0.72 | 0.66 | 0.78 | 0.91 | 0.95 |
| org-b2048: in-bank-statement (n=59) | 0.92 | 0.81 | 0.78 | 0.30 | 0.37 | 0.51 |
| org-b2048: itr1 (n=20) | 1.00 | 1.00 | 0.80 | 1.00 | 1.00 | 1.00 |
| org-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.29 | 0.29 | 0.29 |
| org-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.04 | 0.05 |
| org-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| org-b2048: salary-slip (n=12) | 1.00 | 0.92 | 0.83 | 1.00 | 1.00 | 1.00 |
| org-b2048: tax-audit (n=9) | 1.00 | 0.89 | 0.67 | 0.45 | 0.53 | 0.60 |
| org-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.98 | 0.92 | 0.97 | 0.99 |
| org-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| org-b2048: us-intake-sheet (n=16) | 1.00 | 0.94 | 0.94 | 1.00 | 1.00 | 1.00 |
| org-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| org-b2048: w2 (n=6) | 0.83 | 0.50 | 0.50 | 0.09 | 0.06 | 0.06 |
| org-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.20 | 0.22 | 0.22 |
| company-b2048: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.25 | 0.50 | 1.00 |
| company-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.83 | 0.83 |
| company-b2048: f1099nec (n=4) | 0.75 | 0.75 | 0.75 | 0.21 | 0.38 | 0.75 |
| company-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-b2048: form124 (n=2) | 1.00 | 1.00 | 0.50 | 0.67 | 1.00 | 1.00 |
| company-b2048: form12bb (n=2) | 0.50 | 0.50 | 0.00 | 0.33 | 0.33 | 0.00 |
| company-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-b2048: form15g (n=2) | 1.00 | 1.00 | 0.50 | 1.00 | 1.00 | 1.00 |
| company-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | – | – | – |
| company-b2048: form16 (n=9) | 0.67 | 0.67 | 0.67 | 0.04 | 0.14 | 0.17 |
| company-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.11 | 0.15 | 0.22 |
| company-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.80 | 0.80 | 1.00 |
| company-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.87 | 0.90 | 1.00 |
| company-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.78 | 1.00 | 1.00 |
| company-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.29 | 1.00 | 1.00 |
| company-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.10 | 0.20 | 0.25 |
| company-b2048: form97 (n=5) | 0.40 | 0.40 | 0.40 | 0.20 | 1.00 | 1.00 |
| company-b2048: gst-registration (n=29) | 0.76 | 0.69 | 0.66 | 0.79 | 0.87 | 0.95 |
| company-b2048: in-bank-statement (n=59) | 0.86 | 0.85 | 0.81 | 0.34 | 0.45 | 0.59 |
| company-b2048: itr1 (n=20) | 1.00 | 0.95 | 0.80 | 1.00 | 1.00 | 1.00 |
| company-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.42 | 0.71 | 1.00 |
| company-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.05 | 0.08 | 0.11 |
| company-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| company-b2048: salary-slip (n=12) | 0.92 | 0.83 | 0.83 | 1.00 | 1.00 | 1.00 |
| company-b2048: tax-audit (n=9) | 1.00 | 0.89 | 0.56 | 0.56 | 0.53 | 0.62 |
| company-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.97 | 0.89 | 0.93 | 0.95 |
| company-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-b2048: us-intake-sheet (n=16) | 1.00 | 1.00 | 0.94 | 1.00 | 1.00 | 1.00 |
| company-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| company-b2048: w2 (n=6) | 1.00 | 0.83 | 0.83 | 0.11 | 0.10 | 0.15 |
| company-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.40 | 0.86 | 1.00 |
| orgco-b2048: f1040 (n=6) | 1.00 | 1.00 | 0.83 | 0.14 | 0.14 | 0.17 |
| orgco-b2048: f1095a (n=8) | 0.75 | 0.62 | 0.62 | 0.55 | 0.50 | 0.62 |
| orgco-b2048: f1099nec (n=4) | 0.75 | 0.75 | 0.50 | 0.16 | 0.16 | 0.14 |
| orgco-b2048: form121 (n=2) | 1.00 | 0.50 | 0.00 | 0.12 | 0.20 | 0.00 |
| orgco-b2048: form124 (n=2) | 1.00 | 1.00 | 0.00 | 0.50 | 0.67 | – |
| orgco-b2048: form12bb (n=2) | 0.50 | 0.00 | 0.00 | 0.33 | 0.00 | – |
| orgco-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.50 |
| orgco-b2048: form15g (n=2) | 1.00 | 0.50 | 0.00 | 1.00 | 1.00 | – |
| orgco-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – |
| orgco-b2048: form16 (n=9) | 0.78 | 0.67 | 0.67 | 0.09 | 0.11 | 0.16 |
| orgco-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.10 | 0.12 | 0.20 |
| orgco-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.40 | 0.67 | 1.00 |
| orgco-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.87 | 0.93 | 1.00 |
| orgco-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.88 | 1.00 | 1.00 |
| orgco-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.18 | 0.50 | 0.50 |
| orgco-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.05 | 0.06 | 0.14 |
| orgco-b2048: form97 (n=5) | 0.80 | 0.40 | 0.40 | 0.22 | 1.00 | 1.00 |
| orgco-b2048: gst-registration (n=29) | 0.90 | 0.72 | 0.69 | 0.76 | 0.81 | 1.00 |
| orgco-b2048: in-bank-statement (n=59) | 0.86 | 0.83 | 0.80 | 0.27 | 0.36 | 0.57 |
| orgco-b2048: itr1 (n=20) | 0.80 | 0.80 | 0.75 | 1.00 | 1.00 | 1.00 |
| orgco-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 0.80 | 0.29 | 0.29 | 0.33 |
| orgco-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.04 | 0.08 |
| orgco-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| orgco-b2048: salary-slip (n=12) | 0.92 | 0.83 | 0.75 | 1.00 | 1.00 | 1.00 |
| orgco-b2048: tax-audit (n=9) | 1.00 | 0.67 | 0.56 | 0.56 | 0.50 | 0.71 |
| orgco-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.97 | 0.92 | 0.94 | 0.97 |
| orgco-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| orgco-b2048: us-intake-sheet (n=16) | 1.00 | 0.94 | 0.94 | 1.00 | 1.00 | 1.00 |
| orgco-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| orgco-b2048: w2 (n=6) | 0.83 | 0.67 | 0.50 | 0.09 | 0.08 | 0.06 |
| orgco-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.21 | 0.22 | 0.24 |
| org-desc-b2048: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.14 | 0.14 | 0.20 |
| org-desc-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.50 | 0.50 |
| org-desc-b2048: f1099nec (n=4) | 0.50 | 0.50 | 0.25 | 0.11 | 0.11 | 0.08 |
| org-desc-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 0.15 | 0.25 | 0.33 |
| org-desc-b2048: form124 (n=2) | 1.00 | 1.00 | 0.50 | 0.50 | 0.50 | 0.50 |
| org-desc-b2048: form12bb (n=2) | 0.50 | 0.50 | 0.50 | 0.33 | 0.33 | 0.33 |
| org-desc-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.50 |
| org-desc-b2048: form15g (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| org-desc-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| org-desc-b2048: form16 (n=9) | 1.00 | 0.89 | 0.67 | 0.05 | 0.05 | 0.12 |
| org-desc-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.09 | 0.12 | 0.12 |
| org-desc-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.31 | 0.44 | 0.80 |
| org-desc-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.81 | 0.87 | 0.90 |
| org-desc-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.64 | 1.00 | 1.00 |
| org-desc-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.20 | 0.50 | 0.50 |
| org-desc-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.04 | 0.05 | 0.06 |
| org-desc-b2048: form97 (n=5) | 0.60 | 0.60 | 0.40 | 0.16 | 0.60 | 1.00 |
| org-desc-b2048: gst-registration (n=29) | 1.00 | 0.72 | 0.69 | 0.78 | 0.88 | 0.95 |
| org-desc-b2048: in-bank-statement (n=59) | 0.93 | 0.86 | 0.81 | 0.27 | 0.32 | 0.48 |
| org-desc-b2048: itr1 (n=20) | 1.00 | 1.00 | 1.00 | 0.80 | 1.00 | 1.00 |
| org-desc-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.29 | 0.29 | 0.31 |
| org-desc-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.03 | 0.04 |
| org-desc-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| org-desc-b2048: salary-slip (n=12) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| org-desc-b2048: tax-audit (n=9) | 1.00 | 1.00 | 0.78 | 0.36 | 0.56 | 0.58 |
| org-desc-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.97 | 0.92 | 0.98 | 0.99 |
| org-desc-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| org-desc-b2048: us-intake-sheet (n=16) | 1.00 | 0.94 | 0.94 | 1.00 | 1.00 | 1.00 |
| org-desc-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| org-desc-b2048: w2 (n=6) | 0.83 | 0.67 | 0.50 | 0.09 | 0.08 | 0.06 |
| org-desc-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.19 | 0.22 | 0.22 |
| company-desc-b2048: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.30 | 1.00 | 1.00 |
| company-desc-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.83 | 0.83 |
| company-desc-b2048: f1099nec (n=4) | 0.75 | 0.75 | 0.75 | 0.33 | 0.75 | 1.00 |
| company-desc-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: form124 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.67 | 1.00 |
| company-desc-b2048: form12bb (n=2) | 0.50 | 0.50 | 0.00 | 0.25 | 0.33 | 0.00 |
| company-desc-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: form15g (n=2) | 1.00 | 1.00 | 1.00 | 0.67 | 1.00 | 1.00 |
| company-desc-b2048: form15h (n=2) | 0.50 | 0.00 | 0.00 | 1.00 | – | – |
| company-desc-b2048: form16 (n=9) | 0.67 | 0.67 | 0.67 | 0.04 | 0.05 | 0.16 |
| company-desc-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.12 | 0.15 | 0.17 |
| company-desc-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.80 | 1.00 | 1.00 |
| company-desc-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.87 | 0.90 | 0.93 |
| company-desc-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.78 | 1.00 | 1.00 |
| company-desc-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.18 | 0.25 | 1.00 |
| company-desc-b2048: form97 (n=5) | 0.40 | 0.40 | 0.40 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: gst-registration (n=29) | 0.72 | 0.69 | 0.66 | 0.81 | 0.80 | 0.90 |
| company-desc-b2048: in-bank-statement (n=59) | 0.88 | 0.86 | 0.83 | 0.31 | 0.41 | 0.50 |
| company-desc-b2048: itr1 (n=20) | 1.00 | 1.00 | 0.95 | 0.95 | 1.00 | 1.00 |
| company-desc-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.38 | 0.71 | 1.00 |
| company-desc-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.07 | 0.11 | 0.17 |
| company-desc-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| company-desc-b2048: salary-slip (n=12) | 1.00 | 1.00 | 0.83 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: tax-audit (n=9) | 1.00 | 0.89 | 0.56 | 0.50 | 0.53 | 0.71 |
| company-desc-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.97 | 0.86 | 0.92 | 0.95 |
| company-desc-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 0.83 | 1.00 | 1.00 |
| company-desc-b2048: us-intake-sheet (n=16) | 1.00 | 1.00 | 0.94 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| company-desc-b2048: w2 (n=6) | 1.00 | 1.00 | 0.83 | 0.11 | 0.19 | 0.38 |
| company-desc-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.46 | 1.00 | 1.00 |
| orgname-acct-b2048: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.14 | 0.14 | 0.20 |
| orgname-acct-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.50 | 0.50 |
| orgname-acct-b2048: f1099nec (n=4) | 0.75 | 0.75 | 0.75 | 0.18 | 0.18 | 0.20 |
| orgname-acct-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 0.25 | 0.33 | 1.00 |
| orgname-acct-b2048: form124 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.67 |
| orgname-acct-b2048: form12bb (n=2) | 1.00 | 0.50 | 0.50 | 0.40 | 0.33 | 0.33 |
| orgname-acct-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 1.00 |
| orgname-acct-b2048: form15g (n=2) | 1.00 | 1.00 | 1.00 | 0.67 | 1.00 | 1.00 |
| orgname-acct-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – |
| orgname-acct-b2048: form16 (n=9) | 1.00 | 0.67 | 0.67 | 0.05 | 0.04 | 0.08 |
| orgname-acct-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.10 | 0.12 | 0.14 |
| orgname-acct-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.44 | 0.67 | 1.00 |
| orgname-acct-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.84 | 0.87 | 0.90 |
| orgname-acct-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.88 | 1.00 | 1.00 |
| orgname-acct-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.33 | 0.50 | 1.00 |
| orgname-acct-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.05 | 0.06 | 0.09 |
| orgname-acct-b2048: form97 (n=5) | 0.60 | 0.60 | 0.40 | 0.25 | 1.00 | 1.00 |
| orgname-acct-b2048: gst-registration (n=29) | 0.83 | 0.79 | 0.72 | 0.80 | 0.82 | 0.88 |
| orgname-acct-b2048: in-bank-statement (n=59) | 0.92 | 0.88 | 0.83 | 0.26 | 0.38 | 0.60 |
| orgname-acct-b2048: itr1 (n=20) | 1.00 | 1.00 | 1.00 | 0.74 | 1.00 | 1.00 |
| orgname-acct-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.26 | 0.33 | 0.38 |
| orgname-acct-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.03 | 0.06 |
| orgname-acct-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| orgname-acct-b2048: salary-slip (n=12) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| orgname-acct-b2048: tax-audit (n=9) | 0.89 | 0.89 | 0.78 | 0.38 | 0.53 | 0.70 |
| orgname-acct-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.98 | 0.83 | 0.89 | 0.95 |
| orgname-acct-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 0.83 | 0.83 | 1.00 |
| orgname-acct-b2048: us-intake-sheet (n=16) | 1.00 | 1.00 | 1.00 | 0.94 | 1.00 | 1.00 |
| orgname-acct-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| orgname-acct-b2048: w2 (n=6) | 1.00 | 1.00 | 0.83 | 0.11 | 0.11 | 0.09 |
| orgname-acct-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.18 | 0.21 | 0.35 |
| institution-b2048: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.25 | 0.26 | 1.00 |
| institution-b2048: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.50 | 0.71 | 0.83 |
| institution-b2048: f1099nec (n=4) | 0.75 | 0.50 | 0.50 | 0.20 | 0.20 | 1.00 |
| institution-b2048: form121 (n=2) | 1.00 | 1.00 | 1.00 | 0.25 | 1.00 | 1.00 |
| institution-b2048: form124 (n=2) | 1.00 | 1.00 | 0.50 | 0.40 | 0.67 | 1.00 |
| institution-b2048: form12bb (n=2) | 1.00 | 0.50 | 0.00 | 0.40 | 0.33 | 0.00 |
| institution-b2048: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 1.00 | 1.00 |
| institution-b2048: form15g (n=2) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| institution-b2048: form15h (n=2) | 0.00 | 0.00 | 0.00 | – | – | – |
| institution-b2048: form16 (n=9) | 0.67 | 0.67 | 0.67 | 0.04 | 0.12 | 0.15 |
| institution-b2048: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.12 | 0.17 | 0.25 |
| institution-b2048: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.44 | 1.00 | 1.00 |
| institution-b2048: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.84 | 0.87 | 0.90 |
| institution-b2048: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.88 | 1.00 | 1.00 |
| institution-b2048: form60 (n=4) | 0.50 | 0.50 | 0.50 | 0.50 | 1.00 | 1.00 |
| institution-b2048: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.05 | 0.07 | 0.12 |
| institution-b2048: form97 (n=5) | 1.00 | 0.60 | 0.40 | 0.50 | 1.00 | 1.00 |
| institution-b2048: gst-registration (n=29) | 0.79 | 0.72 | 0.66 | 0.79 | 0.88 | 0.95 |
| institution-b2048: in-bank-statement (n=59) | 0.93 | 0.85 | 0.81 | 0.25 | 0.32 | 0.51 |
| institution-b2048: itr1 (n=20) | 1.00 | 1.00 | 1.00 | 0.87 | 1.00 | 1.00 |
| institution-b2048: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.36 | 0.56 | 0.71 |
| institution-b2048: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.05 | 0.08 |
| institution-b2048: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| institution-b2048: salary-slip (n=12) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| institution-b2048: tax-audit (n=9) | 0.78 | 0.78 | 0.67 | 0.32 | 0.41 | 0.75 |
| institution-b2048: us-bank-statement (n=100) | 0.98 | 0.98 | 0.98 | 0.94 | 0.97 | 1.00 |
| institution-b2048: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| institution-b2048: us-intake-sheet (n=16) | 0.94 | 0.94 | 0.94 | 1.00 | 1.00 | 1.00 |
| institution-b2048: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 | 1.00 |
| institution-b2048: w2 (n=6) | 1.00 | 0.83 | 0.50 | 0.11 | 0.12 | 0.19 |
| institution-b2048: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.33 | 0.86 | 1.00 |

**What the organisation label does to person and address (the variant 'none' is the 42 alone)**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| none-b2048: person rows on a planted organisation | 122 | 74 | 44 | – | – | – |
| none-b2048: person, overlap | 0.95 | 0.92 | 0.88 | 0.81 | 0.88 | 0.90 |
| none-b2048: address, overlap | 0.89 | 0.85 | 0.83 | 0.81 | 0.83 | 0.84 |
| org-b2048: person rows on a planted organisation | 84 | 45 | 25 | – | – | – |
| org-b2048: person, overlap | 0.94 | 0.92 | 0.87 | 0.84 | 0.90 | 0.92 |
| org-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.84 | 0.84 |
| company-b2048: person rows on a planted organisation | 104 | 51 | 31 | – | – | – |
| company-b2048: person, overlap | 0.94 | 0.93 | 0.87 | 0.83 | 0.89 | 0.92 |
| company-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.84 | 0.84 |
| orgco-b2048: person rows on a planted organisation | 103 | 46 | 29 | – | – | – |
| orgco-b2048: person, overlap | 0.94 | 0.92 | 0.87 | 0.83 | 0.90 | 0.92 |
| orgco-b2048: address, overlap | 0.90 | 0.86 | 0.83 | 0.81 | 0.84 | 0.84 |
| org-desc-b2048: person rows on a planted organisation | 140 | 86 | 43 | – | – | – |
| org-desc-b2048: person, overlap | 0.94 | 0.92 | 0.87 | 0.82 | 0.87 | 0.91 |
| org-desc-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.83 | 0.85 |
| company-desc-b2048: person rows on a planted organisation | 143 | 93 | 42 | – | – | – |
| company-desc-b2048: person, overlap | 0.94 | 0.92 | 0.87 | 0.81 | 0.87 | 0.91 |
| company-desc-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.83 | 0.85 |
| orgname-acct-b2048: person rows on a planted organisation | 105 | 53 | 28 | – | – | – |
| orgname-acct-b2048: person, overlap | 0.94 | 0.92 | 0.86 | 0.84 | 0.89 | 0.92 |
| orgname-acct-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.83 | 0.85 |
| institution-b2048: person rows on a planted organisation | 128 | 70 | 40 | – | – | – |
| institution-b2048: person, overlap | 0.94 | 0.92 | 0.87 | 0.83 | 0.88 | 0.91 |
| institution-b2048: address, overlap | 0.89 | 0.86 | 0.83 | 0.81 | 0.83 | 0.84 |


## Piece 1: organisation as a custom label

Made by `uv run python -m harness.followup orgs --runs followup-orgco-b512 followup-company-desc-b512 --out orgs-b512` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-b512 --name followup-orgco-b512`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company-desc --windows followup-b512 --name followup-company-desc-b512`

**Prompt tokens per variant**

| | prompt tokens | organisation labels |
|---|---:|---:|
| orgco-b512 | 188 | organization, company |
| company-desc-b512 | 209 | company |

**Organisation, all 372 planted occurrences (R recall, P precision)**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| orgco-b512: overlap | 0.91 | 0.85 | 0.80 | 0.28 | 0.34 | 0.46 |
| orgco-b512: exact | 0.84 | 0.80 | 0.76 | 0.26 | 0.32 | 0.43 |
| orgco-b512: precision without rows on a printed public body | – | – | – | 0.30 | 0.38 | 0.51 |
| company-desc-b512: overlap | 0.91 | 0.89 | 0.86 | 0.40 | 0.52 | 0.67 |
| company-desc-b512: exact | 0.85 | 0.84 | 0.82 | 0.38 | 0.49 | 0.64 |
| company-desc-b512: precision without rows on a printed public body | – | – | – | 0.43 | 0.56 | 0.69 |

**Organisation F1 (overlap), mean over 0.3, 0.5, 0.7; the rule picks the best description**

| | mean F1 | prompt tokens |
|---|---:|---:|
| orgco-b512 | 0.50 | 188 |
| company-desc-b512 | 0.66 | 209 |

Best description by the rule: **company-desc-b512**.

**Organisation recall by kind of organisation**

| | overlap @0.3 | overlap @0.5 | overlap @0.7 | exact @0.3 | exact @0.5 | exact @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| orgco-b512: bank (n=56) | 0.75 | 0.61 | 0.41 | 0.73 | 0.61 | 0.41 |
| orgco-b512: employer-or-client (n=288) | 0.95 | 0.93 | 0.91 | 0.89 | 0.88 | 0.86 |
| orgco-b512: public-body (n=28) | 0.75 | 0.43 | 0.39 | 0.54 | 0.39 | 0.36 |
| company-desc-b512: bank (n=56) | 0.91 | 0.88 | 0.79 | 0.88 | 0.84 | 0.75 |
| company-desc-b512: employer-or-client (n=288) | 0.96 | 0.95 | 0.93 | 0.89 | 0.89 | 0.88 |
| company-desc-b512: public-body (n=28) | 0.43 | 0.36 | 0.32 | 0.36 | 0.36 | 0.32 |

**Organisation by document kind, overlap**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| orgco-b512: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.14 | 0.14 | 0.20 |
| orgco-b512: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.24 | 0.33 | 0.42 |
| orgco-b512: f1099nec (n=4) | 0.75 | 0.75 | 0.50 | 0.16 | 0.16 | 0.14 |
| orgco-b512: form121 (n=2) | 1.00 | 1.00 | 0.50 | 0.11 | 0.15 | 0.11 |
| orgco-b512: form124 (n=2) | 1.00 | 1.00 | 0.50 | 0.50 | 0.67 | 1.00 |
| orgco-b512: form12bb (n=2) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – |
| orgco-b512: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.50 |
| orgco-b512: form15g (n=2) | 1.00 | 0.50 | 0.00 | 1.00 | 1.00 | – |
| orgco-b512: form15h (n=2) | 0.50 | 0.00 | 0.00 | 0.04 | 0.00 | 0.00 |
| orgco-b512: form16 (n=9) | 1.00 | 0.67 | 0.67 | 0.08 | 0.08 | 0.12 |
| orgco-b512: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.12 | 0.18 | 0.25 |
| orgco-b512: form26 (n=4) | 1.00 | 1.00 | 1.00 | 0.36 | 0.40 | 1.00 |
| orgco-b512: form26as (n=26) | 1.00 | 0.92 | 0.81 | 0.67 | 0.96 | 1.00 |
| orgco-b512: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.75 | 1.00 | 1.00 |
| orgco-b512: form60 (n=4) | 1.00 | 0.50 | 0.50 | 0.15 | 0.20 | 0.40 |
| orgco-b512: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.05 | 0.06 | 0.11 |
| orgco-b512: form97 (n=5) | 0.80 | 0.60 | 0.40 | 0.13 | 0.23 | 1.00 |
| orgco-b512: gst-registration (n=29) | 0.90 | 0.72 | 0.72 | 0.68 | 0.72 | 1.00 |
| orgco-b512: in-bank-statement (n=59) | 0.80 | 0.76 | 0.75 | 0.21 | 0.25 | 0.39 |
| orgco-b512: itr1 (n=20) | 0.80 | 0.80 | 0.75 | 0.94 | 1.00 | 1.00 |
| orgco-b512: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.26 | 0.29 | 0.29 |
| orgco-b512: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.03 | 0.04 | 0.07 |
| orgco-b512: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| orgco-b512: salary-slip (n=12) | 1.00 | 0.75 | 0.58 | 1.00 | 1.00 | 1.00 |
| orgco-b512: tax-audit (n=9) | 1.00 | 0.89 | 0.44 | 0.08 | 0.09 | 0.14 |
| orgco-b512: us-bank-statement (n=100) | 0.99 | 0.99 | 0.97 | 0.90 | 0.95 | 0.99 |
| orgco-b512: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 0.71 | 0.91 | 1.00 |
| orgco-b512: us-intake-sheet (n=16) | 0.81 | 0.69 | 0.69 | 1.00 | 1.00 | 1.00 |
| orgco-b512: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 0.40 | 1.00 | 1.00 |
| orgco-b512: w2 (n=6) | 1.00 | 1.00 | 1.00 | 0.09 | 0.11 | 0.12 |
| orgco-b512: w9 (n=12) | 1.00 | 1.00 | 0.92 | 0.18 | 0.22 | 0.21 |
| company-desc-b512: f1040 (n=6) | 1.00 | 1.00 | 1.00 | 0.32 | 0.86 | 1.00 |
| company-desc-b512: f1095a (n=8) | 0.62 | 0.62 | 0.62 | 0.71 | 0.83 | 0.83 |
| company-desc-b512: f1099nec (n=4) | 0.75 | 0.75 | 0.75 | 0.60 | 1.00 | 1.00 |
| company-desc-b512: form121 (n=2) | 1.00 | 1.00 | 1.00 | 0.22 | 0.29 | 0.67 |
| company-desc-b512: form124 (n=2) | 1.00 | 1.00 | 1.00 | 0.50 | 0.50 | 0.67 |
| company-desc-b512: form12bb (n=2) | 0.50 | 0.50 | 0.00 | 0.33 | 0.33 | – |
| company-desc-b512: form131 (n=2) | 1.00 | 1.00 | 1.00 | 0.33 | 1.00 | 1.00 |
| company-desc-b512: form15g (n=2) | 1.00 | 1.00 | 1.00 | 0.67 | 1.00 | 1.00 |
| company-desc-b512: form15h (n=2) | 1.00 | 0.00 | 0.00 | 0.11 | – | – |
| company-desc-b512: form16 (n=9) | 0.78 | 0.67 | 0.67 | 0.04 | 0.05 | 0.08 |
| company-desc-b512: form16a (n=2) | 1.00 | 1.00 | 1.00 | 0.14 | 0.17 | 0.25 |
| company-desc-b512: form26 (n=4) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| company-desc-b512: form26as (n=26) | 1.00 | 1.00 | 1.00 | 0.68 | 0.90 | 0.93 |
| company-desc-b512: form3ca (n=6) | 1.00 | 1.00 | 1.00 | 0.75 | 1.00 | 1.00 |
| company-desc-b512: form60 (n=4) | 0.50 | 0.50 | 0.50 | 1.00 | 1.00 | 1.00 |
| company-desc-b512: form94 (n=2) | 1.00 | 1.00 | 1.00 | 0.22 | 0.25 | 0.67 |
| company-desc-b512: form97 (n=5) | 0.40 | 0.40 | 0.40 | 0.33 | 1.00 | 1.00 |
| company-desc-b512: gst-registration (n=29) | 0.76 | 0.69 | 0.66 | 0.79 | 0.80 | 0.90 |
| company-desc-b512: in-bank-statement (n=59) | 0.85 | 0.81 | 0.78 | 0.35 | 0.42 | 0.51 |
| company-desc-b512: itr1 (n=20) | 1.00 | 1.00 | 0.95 | 0.74 | 1.00 | 1.00 |
| company-desc-b512: k1-1065 (n=5) | 1.00 | 1.00 | 1.00 | 0.45 | 0.56 | 1.00 |
| company-desc-b512: pan-application (n=3) | 0.33 | 0.33 | 0.33 | 0.06 | 0.09 | 0.12 |
| company-desc-b512: rent-receipts (n=0) | – | – | – | 0.00 | 0.00 | 0.00 |
| company-desc-b512: salary-slip (n=12) | 1.00 | 1.00 | 0.83 | 1.00 | 1.00 | 1.00 |
| company-desc-b512: tax-audit (n=9) | 1.00 | 1.00 | 0.67 | 0.45 | 0.69 | 0.67 |
| company-desc-b512: us-bank-statement (n=100) | 0.99 | 0.98 | 0.98 | 0.88 | 0.92 | 0.99 |
| company-desc-b512: us-engagement-letter (n=10) | 1.00 | 1.00 | 1.00 | 0.91 | 0.91 | 0.91 |
| company-desc-b512: us-intake-sheet (n=16) | 1.00 | 1.00 | 0.88 | 1.00 | 1.00 | 1.00 |
| company-desc-b512: us-payroll-register (n=3) | 0.67 | 0.67 | 0.67 | 0.67 | 1.00 | 1.00 |
| company-desc-b512: w2 (n=6) | 1.00 | 1.00 | 1.00 | 0.14 | 0.14 | 0.35 |
| company-desc-b512: w9 (n=12) | 1.00 | 1.00 | 1.00 | 0.27 | 0.60 | 1.00 |

**What the organisation label does to person and address (the variant 'none' is the 42 alone)**

| | R @0.3 | R @0.5 | R @0.7 | P @0.3 | P @0.5 | P @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| orgco-b512: person rows on a planted organisation | 157 | 125 | 81 | – | – | – |
| orgco-b512: person, overlap | 0.96 | 0.92 | 0.89 | 0.73 | 0.82 | 0.86 |
| orgco-b512: address, overlap | 0.87 | 0.86 | 0.83 | 0.55 | 0.65 | 0.77 |
| company-desc-b512: person rows on a planted organisation | 196 | 148 | 111 | – | – | – |
| company-desc-b512: person, overlap | 0.95 | 0.92 | 0.88 | 0.75 | 0.81 | 0.85 |
| company-desc-b512: address, overlap | 0.88 | 0.86 | 0.82 | 0.57 | 0.67 | 0.78 |


## Piece 2: what the model adds beyond the pattern packs (106 documents, 207 pages)

Made by `uv run python -m harness.followup patterns --bare followup-orgco-b2048 --best followup-company-desc-b2048` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-b2048 --name followup-orgco-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company-desc --windows followup-b2048 --name followup-company-desc-b2048`

Pattern findings: 513 (2.48 per page).

**No filter (reference), by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 53 | 28 | 7 | 1.25 | 0.13 |
| bank-account @0.5 | 53 | 28 | 7 | 0.90 | 0.18 |
| bank-account @0.7 | 53 | 28 | 7 | 0.65 | 0.25 |
| tax-id @0.3 | 309 | 217 | 32 | 0.87 | 0.53 |
| tax-id @0.5 | 309 | 217 | 27 | 0.53 | 0.61 |
| tax-id @0.7 | 309 | 217 | 22 | 0.27 | 0.77 |
| government-id @0.3 | 309 | 217 | 20 | 1.67 | 0.36 |
| government-id @0.5 | 309 | 217 | 10 | 1.21 | 0.36 |
| government-id @0.7 | 309 | 217 | 4 | 0.77 | 0.27 |
| passport @0.3 | 0 | 0 | 0 | 0.06 | 0.00 |
| passport @0.5 | 0 | 0 | 0 | 0.05 | 0.00 |
| passport @0.7 | 0 | 0 | 0 | 0.04 | 0.00 |
| licence @0.3 | 0 | 0 | 0 | 0.10 | 0.00 |
| licence @0.5 | 0 | 0 | 0 | 0.06 | 0.00 |
| licence @0.7 | 0 | 0 | 0 | 0.02 | 0.00 |

**No filter (reference): the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | in-bank-account 2, us-bank-account 5 | nothing planted 92, reference-number 50, in-upi-id 38, in-pan 18, amount 7, in-tan 5 |
| bank-account @0.5 | in-bank-account 2, us-bank-account 5 | nothing planted 51, reference-number 40, in-upi-id 30, in-pan 15, in-tan 5, amount 4 |
| bank-account @0.7 | in-bank-account 2, us-bank-account 5 | reference-number 27, nothing planted 26, in-upi-id 23, in-pan 11, in-tan 5, in-aadhaar 3 |
| tax-id @0.3 | government-id 1, us-ssn 31 | amount 38, reference-number 22, nothing planted 15, date 7, in-bank-account 2, status 2 |
| tax-id @0.5 | us-ssn 27 | amount 17, reference-number 15, date 4, nothing planted 4, in-bank-account 2, organisation 1 |
| tax-id @0.7 | us-ssn 22 | reference-number 6, date 2, in-bank-account 2, in-ifsc 1, amount 1, nothing planted 1 |
| government-id @0.3 | government-id 1, us-ssn 19 | reference-number 148, nothing planted 61, amount 7, status 3, phone 2, in-ifsc 1 |
| government-id @0.5 | government-id 1, us-ssn 9 | reference-number 127, nothing planted 26, amount 5, in-ifsc 1, status 1, phone 1 |
| government-id @0.7 | us-ssn 4 | reference-number 110, nothing planted 3, phone 1, amount 1, address 1 |
| passport @0.3 | – | in-pan 6, us-ptin 6, in-tan 1 |
| passport @0.5 | – | us-ptin 6, in-pan 3, in-tan 1 |
| passport @0.7 | – | us-ptin 6, in-tan 1, in-pan 1 |
| licence @0.3 | – | in-pan 6, us-ptin 6, nothing planted 5, in-ifsc 1, in-tan 1, reference-number 1 |
| licence @0.5 | – | us-ptin 6, nothing planted 3, in-pan 2, in-ifsc 1, in-tan 1 |
| licence @0.7 | – | nothing planted 2, in-pan 2, us-ptin 1 |

**No filter (reference), by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 53 | 28 | 7 | 1.19 | 0.14 |
| account_number @0.5 | 53 | 28 | 7 | 0.88 | 0.18 |
| account_number @0.7 | 53 | 28 | 7 | 0.65 | 0.25 |
| bank_account @0.3 | 53 | 28 | 3 | 0.30 | 0.37 |
| bank_account @0.5 | 53 | 28 | 1 | 0.12 | 0.60 |
| bank_account @0.7 | 53 | 28 | 0 | 0.05 | 0.90 |
| drivers_license_number @0.3 | 0 | 0 | 0 | 0.04 | 0.00 |
| drivers_license_number @0.5 | 0 | 0 | 0 | 0.02 | 0.00 |
| drivers_license_number @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |
| government_id @0.3 | 309 | 217 | 20 | 1.36 | 0.43 |
| government_id @0.5 | 309 | 217 | 10 | 0.80 | 0.50 |
| government_id @0.7 | 309 | 217 | 4 | 0.33 | 0.49 |
| license_number @0.3 | 0 | 0 | 0 | 0.09 | 0.00 |
| license_number @0.5 | 0 | 0 | 0 | 0.06 | 0.00 |
| license_number @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |
| national_id_number @0.3 | 309 | 217 | 9 | 1.11 | 0.33 |
| national_id_number @0.5 | 309 | 217 | 3 | 0.88 | 0.29 |
| national_id_number @0.7 | 309 | 217 | 1 | 0.64 | 0.17 |
| passport_number @0.3 | 0 | 0 | 0 | 0.06 | 0.00 |
| passport_number @0.5 | 0 | 0 | 0 | 0.05 | 0.00 |
| passport_number @0.7 | 0 | 0 | 0 | 0.04 | 0.00 |
| tax_id @0.3 | 309 | 217 | 32 | 0.81 | 0.51 |
| tax_id @0.5 | 309 | 217 | 27 | 0.47 | 0.58 |
| tax_id @0.7 | 309 | 217 | 22 | 0.24 | 0.78 |
| tax_number @0.3 | 309 | 217 | 24 | 0.63 | 0.57 |
| tax_number @0.5 | 309 | 217 | 19 | 0.36 | 0.67 |
| tax_number @0.7 | 309 | 217 | 14 | 0.16 | 0.79 |

**Filter A: rows at or inside a pattern finding left out, by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 53 | 28 | 7 | 0.79 | 0.04 |
| bank-account @0.5 | 53 | 28 | 7 | 0.51 | 0.07 |
| bank-account @0.7 | 53 | 28 | 7 | 0.31 | 0.11 |
| tax-id @0.3 | 309 | 217 | 32 | 0.59 | 0.33 |
| tax-id @0.5 | 309 | 217 | 27 | 0.35 | 0.42 |
| tax-id @0.7 | 309 | 217 | 22 | 0.16 | 0.65 |
| government-id @0.3 | 309 | 217 | 20 | 1.23 | 0.14 |
| government-id @0.5 | 309 | 217 | 10 | 0.87 | 0.12 |
| government-id @0.7 | 309 | 217 | 4 | 0.60 | 0.07 |
| passport @0.3 | 0 | 0 | 0 | 0.00 | – |
| passport @0.5 | 0 | 0 | 0 | 0.00 | – |
| passport @0.7 | 0 | 0 | 0 | 0.00 | – |
| licence @0.3 | 0 | 0 | 0 | 0.03 | 0.00 |
| licence @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| licence @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |

**Filter A: rows at or inside a pattern finding left out: the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | in-bank-account 2, us-bank-account 5 | nothing planted 92, reference-number 50, amount 7, organisation 3, phone 2, address 1 |
| bank-account @0.5 | in-bank-account 2, us-bank-account 5 | nothing planted 51, reference-number 40, amount 4, phone 2, us-routing-number 1 |
| bank-account @0.7 | in-bank-account 2, us-bank-account 5 | reference-number 27, nothing planted 26, phone 2, amount 2 |
| tax-id @0.3 | government-id 1, us-ssn 31 | amount 38, reference-number 21, nothing planted 15, date 7, in-bank-account 2, status 2 |
| tax-id @0.5 | us-ssn 27 | amount 17, reference-number 15, date 4, nothing planted 4, in-bank-account 2, organisation 1 |
| tax-id @0.7 | us-ssn 22 | reference-number 6, date 2, in-bank-account 2, amount 1, nothing planted 1 |
| government-id @0.3 | government-id 1, us-ssn 19 | reference-number 148, nothing planted 61, amount 7, status 3, phone 2, address 1 |
| government-id @0.5 | government-id 1, us-ssn 9 | reference-number 127, nothing planted 26, amount 5, status 1, phone 1, address 1 |
| government-id @0.7 | us-ssn 4 | reference-number 110, nothing planted 3, phone 1, amount 1, address 1 |
| passport @0.3 | – | – |
| passport @0.5 | – | – |
| passport @0.7 | – | – |
| licence @0.3 | – | nothing planted 5, reference-number 1 |
| licence @0.5 | – | nothing planted 3 |
| licence @0.7 | – | nothing planted 2 |

**Filter A: rows at or inside a pattern finding left out, by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 53 | 28 | 7 | 0.73 | 0.05 |
| account_number @0.5 | 53 | 28 | 7 | 0.49 | 0.07 |
| account_number @0.7 | 53 | 28 | 7 | 0.31 | 0.11 |
| bank_account @0.3 | 53 | 28 | 3 | 0.12 | 0.12 |
| bank_account @0.5 | 53 | 28 | 1 | 0.04 | 0.11 |
| bank_account @0.7 | 53 | 28 | 0 | 0.00 | 0.00 |
| drivers_license_number @0.3 | 0 | 0 | 0 | 0.02 | 0.00 |
| drivers_license_number @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| drivers_license_number @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |
| government_id @0.3 | 309 | 217 | 20 | 0.94 | 0.18 |
| government_id @0.5 | 309 | 217 | 10 | 0.50 | 0.20 |
| government_id @0.7 | 309 | 217 | 4 | 0.21 | 0.20 |
| license_number @0.3 | 0 | 0 | 0 | 0.02 | 0.00 |
| license_number @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| license_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| national_id_number @0.3 | 309 | 217 | 9 | 0.81 | 0.09 |
| national_id_number @0.5 | 309 | 217 | 3 | 0.66 | 0.06 |
| national_id_number @0.7 | 309 | 217 | 1 | 0.56 | 0.05 |
| passport_number @0.3 | 0 | 0 | 0 | 0.00 | – |
| passport_number @0.5 | 0 | 0 | 0 | 0.00 | – |
| passport_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| tax_id @0.3 | 309 | 217 | 32 | 0.58 | 0.33 |
| tax_id @0.5 | 309 | 217 | 27 | 0.34 | 0.44 |
| tax_id @0.7 | 309 | 217 | 22 | 0.15 | 0.69 |
| tax_number @0.3 | 309 | 217 | 24 | 0.39 | 0.33 |
| tax_number @0.5 | 309 | 217 | 19 | 0.21 | 0.45 |
| tax_number @0.7 | 309 | 217 | 14 | 0.10 | 0.67 |

**Filter B: A, and rows of a kind both stages find that overlap a finding, by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 53 | 28 | 7 | 0.79 | 0.04 |
| bank-account @0.5 | 53 | 28 | 7 | 0.51 | 0.07 |
| bank-account @0.7 | 53 | 28 | 7 | 0.31 | 0.11 |
| tax-id @0.3 | 309 | 217 | 32 | 0.56 | 0.28 |
| tax-id @0.5 | 309 | 217 | 26 | 0.33 | 0.38 |
| tax-id @0.7 | 309 | 217 | 22 | 0.16 | 0.65 |
| government-id @0.3 | 309 | 217 | 20 | 1.15 | 0.08 |
| government-id @0.5 | 309 | 217 | 10 | 0.82 | 0.06 |
| government-id @0.7 | 309 | 217 | 4 | 0.58 | 0.03 |
| passport @0.3 | 0 | 0 | 0 | 0.00 | – |
| passport @0.5 | 0 | 0 | 0 | 0.00 | – |
| passport @0.7 | 0 | 0 | 0 | 0.00 | – |
| licence @0.3 | 0 | 0 | 0 | 0.03 | 0.00 |
| licence @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| licence @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |

**Filter B: A, and rows of a kind both stages find that overlap a finding: the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | in-bank-account 2, us-bank-account 5 | nothing planted 92, reference-number 50, amount 7, organisation 3, phone 2, address 1 |
| bank-account @0.5 | in-bank-account 2, us-bank-account 5 | nothing planted 51, reference-number 40, amount 4, phone 2, us-routing-number 1 |
| bank-account @0.7 | in-bank-account 2, us-bank-account 5 | reference-number 27, nothing planted 26, phone 2, amount 2 |
| tax-id @0.3 | government-id 1, us-ssn 31 | amount 38, reference-number 21, nothing planted 15, date 7, in-bank-account 2, status 2 |
| tax-id @0.5 | us-ssn 26 | amount 17, reference-number 15, date 4, nothing planted 4, in-bank-account 2, organisation 1 |
| tax-id @0.7 | us-ssn 22 | reference-number 6, date 2, in-bank-account 2, amount 1, nothing planted 1 |
| government-id @0.3 | government-id 1, us-ssn 19 | reference-number 148, nothing planted 61, amount 7, status 3, phone 2, address 1 |
| government-id @0.5 | government-id 1, us-ssn 9 | reference-number 127, nothing planted 26, amount 5, status 1, phone 1, address 1 |
| government-id @0.7 | us-ssn 4 | reference-number 110, nothing planted 3, phone 1, amount 1, address 1 |
| passport @0.3 | – | – |
| passport @0.5 | – | – |
| passport @0.7 | – | – |
| licence @0.3 | – | nothing planted 5, reference-number 1 |
| licence @0.5 | – | nothing planted 3 |
| licence @0.7 | – | nothing planted 2 |

**Filter B: A, and rows of a kind both stages find that overlap a finding, by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 53 | 28 | 7 | 0.73 | 0.05 |
| account_number @0.5 | 53 | 28 | 7 | 0.49 | 0.07 |
| account_number @0.7 | 53 | 28 | 7 | 0.31 | 0.11 |
| bank_account @0.3 | 53 | 28 | 3 | 0.12 | 0.12 |
| bank_account @0.5 | 53 | 28 | 1 | 0.04 | 0.11 |
| bank_account @0.7 | 53 | 28 | 0 | 0.00 | 0.00 |
| drivers_license_number @0.3 | 0 | 0 | 0 | 0.02 | 0.00 |
| drivers_license_number @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| drivers_license_number @0.7 | 0 | 0 | 0 | 0.01 | 0.00 |
| government_id @0.3 | 309 | 217 | 20 | 0.86 | 0.11 |
| government_id @0.5 | 309 | 217 | 10 | 0.44 | 0.11 |
| government_id @0.7 | 309 | 217 | 4 | 0.19 | 0.10 |
| license_number @0.3 | 0 | 0 | 0 | 0.02 | 0.00 |
| license_number @0.5 | 0 | 0 | 0 | 0.01 | 0.00 |
| license_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| national_id_number @0.3 | 309 | 217 | 9 | 0.78 | 0.06 |
| national_id_number @0.5 | 309 | 217 | 3 | 0.64 | 0.02 |
| national_id_number @0.7 | 309 | 217 | 1 | 0.54 | 0.01 |
| passport_number @0.3 | 0 | 0 | 0 | 0.00 | – |
| passport_number @0.5 | 0 | 0 | 0 | 0.00 | – |
| passport_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| tax_id @0.3 | 309 | 217 | 31 | 0.54 | 0.28 |
| tax_id @0.5 | 309 | 217 | 26 | 0.32 | 0.39 |
| tax_id @0.7 | 309 | 217 | 22 | 0.15 | 0.69 |
| tax_number @0.3 | 309 | 217 | 24 | 0.38 | 0.31 |
| tax_number @0.5 | 309 | 217 | 19 | 0.21 | 0.44 |
| tax_number @0.7 | 309 | 217 | 14 | 0.10 | 0.67 |

**The whole shown set (person, address, organisation, five identifier groups): rows a user faces**

| | rows/page @0.3 | true @0.3 | rows/page @0.5 | true @0.5 | rows/page @0.7 | true @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| bare names, filter none, no join | 22.14 | 0.64 | 17.95 | 0.70 | 14.31 | 0.75 |
| bare names, filter none, J1 | 19.79 | 0.60 | 15.99 | 0.66 | 12.57 | 0.72 |
| bare names, filter A, no join | 20.66 | 0.65 | 16.85 | 0.71 | 13.60 | 0.76 |
| bare names, filter A, J1 | 18.32 | 0.60 | 14.89 | 0.67 | 11.86 | 0.73 |
| bare names, filter B, no join | 20.54 | 0.65 | 16.77 | 0.71 | 13.57 | 0.76 |
| bare names, filter B, J1 | 18.21 | 0.60 | 14.82 | 0.67 | 11.84 | 0.73 |
| best description, filter none, no join | 21.51 | 0.65 | 17.33 | 0.72 | 13.53 | 0.79 |
| best description, filter none, J1 | 19.21 | 0.61 | 15.41 | 0.69 | 11.80 | 0.76 |
| best description, filter A, no join | 20.00 | 0.66 | 16.24 | 0.73 | 12.84 | 0.80 |
| best description, filter A, J1 | 17.71 | 0.62 | 14.33 | 0.70 | 11.11 | 0.77 |
| best description, filter B, no join | 19.89 | 0.66 | 16.18 | 0.73 | 12.82 | 0.80 |
| best description, filter B, J1 | 17.60 | 0.62 | 14.27 | 0.69 | 11.09 | 0.77 |


## Piece 3: the address join (178 whole addresses)

Made by `uv run python -m harness.followup join --runs followup-orgco-b2048 followup-orgco-b2048-w12` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-b2048 --name followup-orgco-b2048`
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --option max_width=12 --windows followup-b2048 --name followup-orgco-b2048-w12`

**Whole planted addresses fully covered (letters and digits), by one row and by the union of rows**

| | one row @0.3 | union @0.3 | one row @0.5 | union @0.5 | one row @0.7 | union @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| width 8, before | 0.08 | 0.39 | 0.02 | 0.34 | 0.01 | 0.32 |
| width 8, J1 | 0.37 | 0.39 | 0.33 | 0.34 | 0.31 | 0.32 |
| width 8, J2 | 0.39 | 0.39 | 0.34 | 0.34 | 0.32 | 0.32 |
| width 12, before | 0.15 | 0.43 | 0.04 | 0.38 | 0.01 | 0.34 |
| width 12, J1 | 0.40 | 0.43 | 0.37 | 0.38 | 0.33 | 0.34 |
| width 12, J2 | 0.43 | 0.43 | 0.38 | 0.38 | 0.34 | 0.34 |

**Address rows: recall and precision (overlap, exact) and rows per page**

| | R ov @0.3 | P ov @0.3 | R ex @0.3 | P ex @0.3 | rows/page @0.3 | R ov @0.5 | P ov @0.5 | R ex @0.5 | P ex @0.5 | rows/page @0.5 | R ov @0.7 | P ov @0.7 | R ex @0.7 | P ex @0.7 | rows/page @0.7 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| width 8, before | 0.90 | 0.81 | 0.44 | 0.17 | 5.80 | 0.86 | 0.84 | 0.40 | 0.17 | 5.08 | 0.83 | 0.84 | 0.38 | 0.18 | 4.61 |
| width 8, J1 | 0.90 | 0.69 | 0.41 | 0.26 | 3.45 | 0.86 | 0.74 | 0.39 | 0.28 | 3.12 | 0.83 | 0.76 | 0.38 | 0.29 | 2.87 |
| width 8, J2 | 0.90 | 0.66 | 0.42 | 0.29 | 3.20 | 0.86 | 0.72 | 0.40 | 0.30 | 2.87 | 0.83 | 0.73 | 0.39 | 0.32 | 2.62 |
| width 12, before | 0.90 | 0.81 | 0.47 | 0.17 | 5.92 | 0.86 | 0.84 | 0.41 | 0.17 | 5.15 | 0.84 | 0.85 | 0.38 | 0.18 | 4.66 |
| width 12, J1 | 0.90 | 0.68 | 0.42 | 0.26 | 3.43 | 0.86 | 0.74 | 0.41 | 0.28 | 3.13 | 0.84 | 0.76 | 0.39 | 0.29 | 2.88 |
| width 12, J2 | 0.90 | 0.66 | 0.43 | 0.29 | 3.18 | 0.86 | 0.72 | 0.41 | 0.31 | 2.87 | 0.84 | 0.73 | 0.39 | 0.33 | 2.63 |

**Wrong joins: joined rows (all rows for 'before'), rows over two planted addresses, rows over a letter or digit of no planted address**

| | rows @0.3 | two addresses @0.3 | non-address text @0.3 | rows @0.5 | two addresses @0.5 | non-address text @0.5 | rows @0.7 | two addresses @0.7 | non-address text @0.7 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| width 8, before | 1200 | 0 | 245 | 1052 | 0 | 182 | 955 | 0 | 153 |
| width 8, J1 | 229 | 1 | 11 | 204 | 0 | 5 | 192 | 0 | 4 |
| width 8, J2 | 224 | 1 | 11 | 204 | 0 | 5 | 193 | 0 | 4 |
| width 12, before | 1225 | 0 | 249 | 1066 | 0 | 183 | 964 | 0 | 154 |
| width 12, J1 | 234 | 1 | 12 | 210 | 0 | 5 | 197 | 0 | 4 |
| width 12, J2 | 228 | 1 | 12 | 209 | 0 | 5 | 197 | 0 | 4 |


## Piece 4: passports and driving licences (6 documents, 7 pages)

Made by `uv run python -m harness.followup identity --run followup-identity-orgco-b2048` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-identity-b2048 --name followup-identity-orgco-b2048`

Planted: passport 28 (in-passport, us-passport), licence 32 (in-driving-licence, us-drivers-license).

Plant roles of these: -.

**Passports and licences (R recall, P precision; overlap and exact)**

| | R ov @0.3 | P ov @0.3 | R ex @0.3 | P ex @0.3 | R ov @0.5 | P ov @0.5 | R ex @0.5 | P ex @0.5 | R ov @0.7 | P ov @0.7 | R ex @0.7 | P ex @0.7 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| passport, all (n=28) | 1.00 | 0.93 | 1.00 | 0.93 | 1.00 | 0.97 | 1.00 | 0.97 | 1.00 | 0.97 | 1.00 | 0.97 |
| passport, US (n=12) | 1.00 | 0.86 | 1.00 | 0.86 | 1.00 | 0.92 | 1.00 | 0.92 | 1.00 | 0.92 | 1.00 | 0.92 |
| passport, IN (n=16) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| passport, label beside the value (n=10), recall only | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – |
| passport, value alone on its line (n=18), recall only | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – |
| licence, all (n=32) | 1.00 | 0.94 | 0.97 | 0.89 | 0.97 | 1.00 | 0.91 | 0.94 | 0.88 | 1.00 | 0.88 | 1.00 |
| licence, US (n=16) | 1.00 | 0.94 | 0.94 | 0.83 | 0.94 | 1.00 | 0.81 | 0.87 | 0.75 | 1.00 | 0.75 | 1.00 |
| licence, IN (n=16) | 1.00 | 0.94 | 1.00 | 0.94 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| licence, label beside the value (n=16), recall only | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – | 1.00 | – |
| licence, value alone on its line (n=16), recall only | 1.00 | – | 0.94 | – | 0.94 | – | 0.81 | – | 0.75 | – | 0.75 | – |
| label passport_number | 1.00 | 0.93 | 1.00 | 0.93 | 1.00 | 0.97 | 1.00 | 0.97 | 1.00 | 0.97 | 1.00 | 0.97 |
| label drivers_license_number | 1.00 | 1.00 | 0.94 | 0.94 | 0.97 | 1.00 | 0.91 | 0.94 | 0.88 | 1.00 | 0.88 | 1.00 |
| label license_number | 1.00 | 0.94 | 0.97 | 0.91 | 0.88 | 1.00 | 0.88 | 1.00 | 0.84 | 1.00 | 0.84 | 1.00 |


## Piece 2: what the model adds beyond the pattern packs (6 documents, 7 pages)

Made by `uv run python -m harness.followup patterns --bare followup-identity-orgco-b2048 --docs followup --out identity-patterns` from the runs:
- `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=orgco --windows followup-identity-b2048 --name followup-identity-orgco-b2048`

Pattern findings: 132 (18.86 per page).

**No filter (reference), by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.7 | 0 | 0 | 0 | 0.00 | – |
| tax-id @0.3 | 28 | 28 | 0 | 0.86 | 0.67 |
| tax-id @0.5 | 28 | 28 | 0 | 0.57 | 1.00 |
| tax-id @0.7 | 28 | 28 | 0 | 0.57 | 1.00 |
| government-id @0.3 | 28 | 28 | 0 | 2.00 | 0.93 |
| government-id @0.5 | 28 | 28 | 0 | 1.71 | 1.00 |
| government-id @0.7 | 28 | 28 | 0 | 0.71 | 1.00 |
| passport @0.3 | 28 | 28 | 0 | 4.29 | 0.93 |
| passport @0.5 | 28 | 28 | 0 | 4.14 | 0.97 |
| passport @0.7 | 28 | 28 | 0 | 4.14 | 0.97 |
| licence @0.3 | 32 | 32 | 0 | 5.00 | 0.94 |
| licence @0.5 | 32 | 32 | 0 | 4.43 | 1.00 |
| licence @0.7 | 32 | 32 | 0 | 4.00 | 1.00 |

**No filter (reference): the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | – | – |
| bank-account @0.5 | – | – |
| bank-account @0.7 | – | – |
| tax-id @0.3 | – | date 2 |
| tax-id @0.5 | – | – |
| tax-id @0.7 | – | – |
| government-id @0.3 | – | date 1 |
| government-id @0.5 | – | – |
| government-id @0.7 | – | – |
| passport @0.3 | – | us-ptin 2 |
| passport @0.5 | – | us-ptin 1 |
| passport @0.7 | – | us-ptin 1 |
| licence @0.3 | – | in-pan 1, us-ptin 1 |
| licence @0.5 | – | – |
| licence @0.7 | – | – |

**No filter (reference), by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.5 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.7 | 0 | 0 | 0 | 0.00 | – |
| drivers_license_number @0.3 | 32 | 32 | 0 | 4.57 | 1.00 |
| drivers_license_number @0.5 | 32 | 32 | 0 | 4.43 | 1.00 |
| drivers_license_number @0.7 | 32 | 32 | 0 | 4.00 | 1.00 |
| government_id @0.3 | 28 | 28 | 0 | 1.29 | 1.00 |
| government_id @0.5 | 28 | 28 | 0 | 0.00 | – |
| government_id @0.7 | 28 | 28 | 0 | 0.00 | – |
| license_number @0.3 | 32 | 32 | 0 | 4.86 | 0.94 |
| license_number @0.5 | 32 | 32 | 0 | 4.00 | 1.00 |
| license_number @0.7 | 32 | 32 | 0 | 3.86 | 1.00 |
| national_id_number @0.3 | 28 | 28 | 0 | 2.00 | 0.93 |
| national_id_number @0.5 | 28 | 28 | 0 | 1.71 | 1.00 |
| national_id_number @0.7 | 28 | 28 | 0 | 0.71 | 1.00 |
| passport_number @0.3 | 28 | 28 | 0 | 4.29 | 0.93 |
| passport_number @0.5 | 28 | 28 | 0 | 4.14 | 0.97 |
| passport_number @0.7 | 28 | 28 | 0 | 4.14 | 0.97 |
| tax_id @0.3 | 28 | 28 | 0 | 0.86 | 0.67 |
| tax_id @0.5 | 28 | 28 | 0 | 0.57 | 1.00 |
| tax_id @0.7 | 28 | 28 | 0 | 0.57 | 1.00 |
| tax_number @0.3 | 28 | 28 | 0 | 0.43 | 1.00 |
| tax_number @0.5 | 28 | 28 | 0 | 0.14 | 1.00 |
| tax_number @0.7 | 28 | 28 | 0 | 0.00 | – |

**Filter A: rows at or inside a pattern finding left out, by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.7 | 0 | 0 | 0 | 0.00 | – |
| tax-id @0.3 | 28 | 28 | 0 | 0.29 | 0.00 |
| tax-id @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax-id @0.7 | 28 | 28 | 0 | 0.00 | – |
| government-id @0.3 | 28 | 28 | 0 | 0.14 | 0.00 |
| government-id @0.5 | 28 | 28 | 0 | 0.00 | – |
| government-id @0.7 | 28 | 28 | 0 | 0.00 | – |
| passport @0.3 | 28 | 28 | 0 | 0.00 | – |
| passport @0.5 | 28 | 28 | 0 | 0.00 | – |
| passport @0.7 | 28 | 28 | 0 | 0.00 | – |
| licence @0.3 | 32 | 32 | 0 | 0.29 | 1.00 |
| licence @0.5 | 32 | 32 | 0 | 0.29 | 1.00 |
| licence @0.7 | 32 | 32 | 0 | 0.00 | – |

**Filter A: rows at or inside a pattern finding left out: the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | – | – |
| bank-account @0.5 | – | – |
| bank-account @0.7 | – | – |
| tax-id @0.3 | – | date 2 |
| tax-id @0.5 | – | – |
| tax-id @0.7 | – | – |
| government-id @0.3 | – | date 1 |
| government-id @0.5 | – | – |
| government-id @0.7 | – | – |
| passport @0.3 | – | – |
| passport @0.5 | – | – |
| passport @0.7 | – | – |
| licence @0.3 | – | – |
| licence @0.5 | – | – |
| licence @0.7 | – | – |

**Filter A: rows at or inside a pattern finding left out, by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.5 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.7 | 0 | 0 | 0 | 0.00 | – |
| drivers_license_number @0.3 | 32 | 32 | 0 | 0.29 | 1.00 |
| drivers_license_number @0.5 | 32 | 32 | 0 | 0.29 | 1.00 |
| drivers_license_number @0.7 | 32 | 32 | 0 | 0.00 | – |
| government_id @0.3 | 28 | 28 | 0 | 0.00 | – |
| government_id @0.5 | 28 | 28 | 0 | 0.00 | – |
| government_id @0.7 | 28 | 28 | 0 | 0.00 | – |
| license_number @0.3 | 32 | 32 | 0 | 0.14 | 1.00 |
| license_number @0.5 | 32 | 32 | 0 | 0.00 | – |
| license_number @0.7 | 32 | 32 | 0 | 0.00 | – |
| national_id_number @0.3 | 28 | 28 | 0 | 0.14 | 0.00 |
| national_id_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| national_id_number @0.7 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.3 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.7 | 28 | 28 | 0 | 0.00 | – |
| tax_id @0.3 | 28 | 28 | 0 | 0.29 | 0.00 |
| tax_id @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax_id @0.7 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.3 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.7 | 28 | 28 | 0 | 0.00 | – |

**Filter B: A, and rows of a kind both stages find that overlap a finding, by identifier group**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| bank-account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank-account @0.7 | 0 | 0 | 0 | 0.00 | – |
| tax-id @0.3 | 28 | 28 | 0 | 0.29 | 0.00 |
| tax-id @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax-id @0.7 | 28 | 28 | 0 | 0.00 | – |
| government-id @0.3 | 28 | 28 | 0 | 0.14 | 0.00 |
| government-id @0.5 | 28 | 28 | 0 | 0.00 | – |
| government-id @0.7 | 28 | 28 | 0 | 0.00 | – |
| passport @0.3 | 28 | 28 | 0 | 0.00 | – |
| passport @0.5 | 28 | 28 | 0 | 0.00 | – |
| passport @0.7 | 28 | 28 | 0 | 0.00 | – |
| licence @0.3 | 32 | 32 | 0 | 0.00 | – |
| licence @0.5 | 32 | 32 | 0 | 0.00 | – |
| licence @0.7 | 32 | 32 | 0 | 0.00 | – |

**Filter B: A, and rows of a kind both stages find that overlap a finding: the gain by planted type, and what false rows fall on**

| | gain by type | false rows fall on (top 6) |
|---|---:|---:|
| bank-account @0.3 | – | – |
| bank-account @0.5 | – | – |
| bank-account @0.7 | – | – |
| tax-id @0.3 | – | date 2 |
| tax-id @0.5 | – | – |
| tax-id @0.7 | – | – |
| government-id @0.3 | – | date 1 |
| government-id @0.5 | – | – |
| government-id @0.7 | – | – |
| passport @0.3 | – | – |
| passport @0.5 | – | – |
| passport @0.7 | – | – |
| licence @0.3 | – | – |
| licence @0.5 | – | – |
| licence @0.7 | – | – |

**Filter B: A, and rows of a kind both stages find that overlap a finding, by label**

| | planted | packs found | gain (model, packs missed) | rows per page | share true |
|---|---:|---:|---:|---:|---:|
| account_number @0.3 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.5 | 0 | 0 | 0 | 0.00 | – |
| account_number @0.7 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.3 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.5 | 0 | 0 | 0 | 0.00 | – |
| bank_account @0.7 | 0 | 0 | 0 | 0.00 | – |
| drivers_license_number @0.3 | 32 | 32 | 0 | 0.00 | – |
| drivers_license_number @0.5 | 32 | 32 | 0 | 0.00 | – |
| drivers_license_number @0.7 | 32 | 32 | 0 | 0.00 | – |
| government_id @0.3 | 28 | 28 | 0 | 0.00 | – |
| government_id @0.5 | 28 | 28 | 0 | 0.00 | – |
| government_id @0.7 | 28 | 28 | 0 | 0.00 | – |
| license_number @0.3 | 32 | 32 | 0 | 0.00 | – |
| license_number @0.5 | 32 | 32 | 0 | 0.00 | – |
| license_number @0.7 | 32 | 32 | 0 | 0.00 | – |
| national_id_number @0.3 | 28 | 28 | 0 | 0.14 | 0.00 |
| national_id_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| national_id_number @0.7 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.3 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| passport_number @0.7 | 28 | 28 | 0 | 0.00 | – |
| tax_id @0.3 | 28 | 28 | 0 | 0.29 | 0.00 |
| tax_id @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax_id @0.7 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.3 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.5 | 28 | 28 | 0 | 0.00 | – |
| tax_number @0.7 | 28 | 28 | 0 | 0.00 | – |

**The whole shown set (person, address, organisation, five identifier groups): rows a user faces**

| | rows/page @0.3 | true @0.3 | rows/page @0.5 | true @0.5 | rows/page @0.7 | true @0.7 |
|---|---:|---:|---:|---:|---:|---:|
| bare names, filter none, no join | 59.00 | 0.92 | 53.14 | 0.97 | 46.86 | 0.98 |
| bare names, filter none, J1 | 53.71 | 0.91 | 48.14 | 0.96 | 42.14 | 0.97 |
| bare names, filter A, no join | 47.57 | 0.91 | 42.57 | 0.96 | 37.43 | 0.97 |
| bare names, filter A, J1 | 42.29 | 0.90 | 37.57 | 0.96 | 32.71 | 0.97 |
| bare names, filter B, no join | 47.29 | 0.91 | 42.29 | 0.96 | 37.43 | 0.97 |
| bare names, filter B, J1 | 42.00 | 0.90 | 37.29 | 0.96 | 32.71 | 0.97 |


