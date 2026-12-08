# gliner2-pii: across label sets

All documents. Thresholds are decoded by the model's library; none is picked.

## Prompt tokens per label set

| Label set | Labels | Prompt tokens | Text tokens a 512-token window could hold | More than the windows used |
|---|---:|---:|---:|---:|
| small | 9 | 39 | 473 | 172 |
| trained42 | 42 | 184 | 328 | 27 |
| untrained | 10 | 38 | 474 | 173 |
| full | 52 | 211 | 301 | 0 |
| trained42-w12 | 42 | 184 | 328 | 27 |

Every run used the same windows (`gliner2-pii-full-b512`, cut for a prompt of 211 tokens: at most 301 text tokens each).

**Headline: person, address and date of birth from trained42; organisation from untrained (an untrained label)**

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| person (trained42, n=580) recall, overlap | 0.98 | 0.97 | 0.96 | 0.95 | 0.93 | 0.91 | 0.89 | 0.88 | 0.82 |
| person (trained42, n=580) precision, overlap | 0.56 | 0.66 | 0.73 | 0.76 | 0.80 | 0.81 | 0.82 | 0.84 | 0.86 |
| person (trained42, n=580) recall, exact | 0.81 | 0.79 | 0.78 | 0.77 | 0.75 | 0.73 | 0.71 | 0.71 | 0.66 |
| person (trained42, n=580) precision, exact | 0.15 | 0.19 | 0.22 | 0.23 | 0.25 | 0.26 | 0.28 | 0.31 | 0.36 |
| person (trained42, n=580) values found | 0.98 | 0.97 | 0.96 | 0.96 | 0.95 | 0.92 | 0.90 | 0.89 | 0.84 |
| address (trained42, n=451) recall, overlap | 0.90 | 0.89 | 0.88 | 0.86 | 0.85 | 0.84 | 0.82 | 0.80 | 0.76 |
| address (trained42, n=451) precision, overlap | 0.46 | 0.52 | 0.57 | 0.62 | 0.67 | 0.73 | 0.78 | 0.81 | 0.86 |
| address (trained42, n=451) recall, exact | 0.47 | 0.46 | 0.44 | 0.43 | 0.40 | 0.39 | 0.38 | 0.37 | 0.34 |
| address (trained42, n=451) precision, exact | 0.09 | 0.11 | 0.12 | 0.13 | 0.14 | 0.15 | 0.16 | 0.17 | 0.18 |
| address (trained42, n=451) values found | 0.90 | 0.90 | 0.89 | 0.87 | 0.85 | 0.85 | 0.83 | 0.80 | 0.76 |
| date-of-birth (trained42, n=61) recall, overlap | 0.98 | 0.97 | 0.95 | 0.95 | 0.95 | 0.95 | 0.95 | 0.93 | 0.93 |
| date-of-birth (trained42, n=61) precision, overlap | 0.10 | 0.12 | 0.13 | 0.14 | 0.15 | 0.16 | 0.18 | 0.21 | 0.27 |
| date-of-birth (trained42, n=61) recall, exact | 0.97 | 0.97 | 0.95 | 0.95 | 0.95 | 0.95 | 0.95 | 0.93 | 0.93 |
| date-of-birth (trained42, n=61) precision, exact | 0.10 | 0.12 | 0.13 | 0.14 | 0.15 | 0.16 | 0.18 | 0.21 | 0.27 |
| date-of-birth (trained42, n=61) values found | 0.98 | 0.96 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.92 | 0.92 |
| organisation (untrained, n=372) recall, overlap | 0.98 | 0.96 | 0.95 | 0.93 | 0.91 | 0.90 | 0.89 | 0.84 | 0.77 |
| organisation (untrained, n=372) precision, overlap | 0.12 | 0.14 | 0.16 | 0.18 | 0.20 | 0.23 | 0.26 | 0.31 | 0.39 |
| organisation (untrained, n=372) recall, exact | 0.89 | 0.89 | 0.88 | 0.88 | 0.87 | 0.86 | 0.85 | 0.80 | 0.75 |
| organisation (untrained, n=372) precision, exact | 0.10 | 0.13 | 0.15 | 0.17 | 0.19 | 0.22 | 0.25 | 0.30 | 0.38 |
| organisation (untrained, n=372) values found | 0.98 | 0.96 | 0.95 | 0.93 | 0.90 | 0.88 | 0.88 | 0.82 | 0.74 |

**Every other type: recall by the right kind, overlap** (trained labels from trained42, untrained from untrained)

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| amount n=1593 (untrained: amount) | 0.94 | 0.93 | 0.90 | 0.87 | 0.82 | 0.73 | 0.60 | 0.44 | 0.22 |
| date n=854 (trained42: date) | 0.94 | 0.91 | 0.90 | 0.88 | 0.86 | 0.84 | 0.82 | 0.78 | 0.68 |
| designation n=116 (untrained: designation) | 0.91 | 0.89 | 0.85 | 0.82 | 0.79 | 0.76 | 0.70 | 0.65 | 0.51 |
| email n=56 (trained42: email, pattern packs cover this) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| in-aadhaar n=15 (trained42: government-or-tax-id, pattern packs cover this) | 0.47 | 0.33 | 0.33 | 0.33 | 0.27 | 0.20 | 0.20 | 0.13 | 0.13 |
| in-bank-account n=24 (trained42: bank-account, pattern packs cover this) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 0.92 |
| in-gstin n=15 (trained42: government-or-tax-id, pattern packs cover this) | 1.00 | 1.00 | 1.00 | 0.87 | 0.47 | 0.47 | 0.20 | 0.20 | 0.00 |
| in-ifsc n=12 (trained42: bank-routing, pattern packs cover this) | 0.08 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| in-pan n=103 (trained42: government-or-tax-id, pattern packs cover this) | 0.80 | 0.72 | 0.68 | 0.64 | 0.62 | 0.47 | 0.34 | 0.19 | 0.03 |
| in-tan n=44 (trained42: government-or-tax-id, pattern packs cover this) | 0.57 | 0.50 | 0.39 | 0.34 | 0.27 | 0.20 | 0.16 | 0.11 | 0.00 |
| in-upi-id n=109 (trained42: account-id, pattern packs cover this) | 1.00 | 0.96 | 0.92 | 0.84 | 0.83 | 0.83 | 0.81 | 0.73 | 0.60 |
| phone n=94 (trained42: phone, pattern packs cover this) | 0.94 | 0.93 | 0.91 | 0.91 | 0.91 | 0.90 | 0.90 | 0.90 | 0.87 |
| reference-number n=376 (trained42: account-id) | 0.27 | 0.20 | 0.16 | 0.14 | 0.13 | 0.11 | 0.09 | 0.05 | 0.02 |
| relationship n=22 (untrained: relationship) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 0.95 | 0.95 | 0.73 |
| status n=126 (untrained: status) | 0.26 | 0.22 | 0.19 | 0.19 | 0.17 | 0.15 | 0.13 | 0.12 | 0.07 |
| us-bank-account n=29 (trained42: bank-account, pattern packs cover this) | 0.48 | 0.45 | 0.45 | 0.45 | 0.45 | 0.45 | 0.41 | 0.41 | 0.41 |
| us-ein n=27 (trained42: government-or-tax-id, pattern packs cover this) | 0.81 | 0.81 | 0.78 | 0.78 | 0.56 | 0.41 | 0.41 | 0.30 | 0.07 |
| us-routing-number n=14 (trained42: bank-routing, pattern packs cover this) | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 |
| us-ssn n=90 (trained42: government-or-tax-id, pattern packs cover this) | 0.64 | 0.63 | 0.62 | 0.58 | 0.53 | 0.49 | 0.42 | 0.37 | 0.17 |

**Every other kind: precision and rows per page**

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| email (trained42) precision, overlap | 0.23 | 0.26 | 0.29 | 0.30 | 0.32 | 0.34 | 0.35 | 0.36 | 0.40 |
| email (trained42) rows per page | 1.15 | 1.03 | 0.95 | 0.90 | 0.85 | 0.80 | 0.77 | 0.75 | 0.68 |
| phone (trained42) precision, overlap | 0.33 | 0.42 | 0.46 | 0.53 | 0.56 | 0.60 | 0.67 | 0.72 | 0.75 |
| phone (trained42) rows per page | 1.28 | 0.99 | 0.89 | 0.78 | 0.73 | 0.68 | 0.61 | 0.57 | 0.53 |
| government-or-tax-id (trained42) precision, overlap | 0.17 | 0.25 | 0.30 | 0.35 | 0.37 | 0.39 | 0.40 | 0.37 | 0.18 |
| government-or-tax-id (trained42) rows per page | 6.64 | 4.10 | 3.12 | 2.47 | 1.99 | 1.52 | 1.18 | 0.92 | 0.58 |
| passport (trained42) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| passport (trained42) rows per page | 0.29 | 0.18 | 0.13 | 0.09 | 0.06 | 0.04 | 0.03 | 0.02 | 0.01 |
| licence (trained42) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – | – | – |
| licence (trained42) rows per page | 0.47 | 0.27 | 0.16 | 0.10 | 0.05 | 0.02 | 0.00 | 0.00 | 0.00 |
| bank-account (trained42) precision, overlap | 0.04 | 0.05 | 0.06 | 0.08 | 0.09 | 0.10 | 0.11 | 0.15 | 0.17 |
| bank-account (trained42) rows per page | 4.54 | 3.36 | 2.78 | 2.36 | 2.07 | 1.87 | 1.54 | 1.17 | 0.96 |
| bank-routing (trained42) precision, overlap | 0.19 | 0.25 | 0.31 | 0.33 | 0.33 | 0.35 | 0.38 | 0.47 | 0.47 |
| bank-routing (trained42) rows per page | 0.23 | 0.15 | 0.13 | 0.12 | 0.12 | 0.11 | 0.10 | 0.08 | 0.08 |
| payment-card (trained42) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| payment-card (trained42) rows per page | 1.98 | 1.37 | 1.08 | 0.92 | 0.82 | 0.68 | 0.56 | 0.46 | 0.34 |
| account-id (trained42) precision, overlap | 0.36 | 0.47 | 0.52 | 0.58 | 0.62 | 0.69 | 0.75 | 0.76 | 0.78 |
| account-id (trained42) rows per page | 3.89 | 2.38 | 1.86 | 1.44 | 1.26 | 1.03 | 0.82 | 0.64 | 0.45 |
| ip-address (trained42) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| ip-address (trained42) rows per page | 0.85 | 0.64 | 0.53 | 0.42 | 0.37 | 0.29 | 0.24 | 0.18 | 0.09 |
| credential (trained42) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – | – | – |
| credential (trained42) rows per page | 0.18 | 0.08 | 0.06 | 0.04 | 0.01 | 0.00 | 0.00 | 0.00 | 0.00 |
| date (trained42) precision, overlap | 0.67 | 0.70 | 0.74 | 0.77 | 0.80 | 0.83 | 0.87 | 0.89 | 0.90 |
| date (trained42) rows per page | 5.83 | 5.37 | 5.01 | 4.74 | 4.43 | 4.15 | 3.86 | 3.59 | 3.10 |
| designation (untrained) precision, overlap | 0.06 | 0.09 | 0.12 | 0.14 | 0.17 | 0.19 | 0.21 | 0.24 | 0.37 |
| designation (untrained) rows per page | 8.63 | 5.51 | 4.05 | 3.19 | 2.64 | 2.24 | 1.86 | 1.46 | 0.76 |
| relative-name (untrained) precision, overlap | 0.12 | 0.13 | 0.13 | 0.15 | 0.27 | 0.19 | 0.23 | 0.25 | – |
| relative-name (untrained) rows per page | 2.57 | 1.53 | 0.99 | 0.64 | 0.29 | 0.15 | 0.06 | 0.02 | 0.00 |
| amount (untrained) precision, overlap | 0.40 | 0.53 | 0.64 | 0.71 | 0.78 | 0.82 | 0.85 | 0.88 | 0.89 |
| amount (untrained) rows per page | 18.61 | 13.69 | 10.82 | 9.40 | 7.99 | 6.83 | 5.37 | 3.79 | 1.86 |
| gender (untrained) precision, overlap | 0.01 | 0.02 | 0.04 | 0.06 | 0.10 | 0.14 | 0.17 | 0.21 | 0.28 |
| gender (untrained) rows per page | 2.30 | 1.16 | 0.67 | 0.39 | 0.25 | 0.17 | 0.14 | 0.12 | 0.09 |
| nationality (untrained) precision, overlap | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| nationality (untrained) rows per page | 1.95 | 1.43 | 1.11 | 0.89 | 0.73 | 0.62 | 0.57 | 0.55 | 0.49 |
| status (untrained) precision, overlap | 0.02 | 0.03 | 0.03 | 0.04 | 0.04 | 0.06 | 0.08 | 0.09 | 0.20 |
| status (untrained) rows per page | 10.68 | 6.08 | 3.96 | 2.82 | 2.26 | 1.52 | 1.01 | 0.78 | 0.22 |
| relationship (untrained) precision, overlap | 0.02 | 0.03 | 0.03 | 0.03 | 0.04 | 0.05 | 0.05 | 0.06 | 0.08 |
| relationship (untrained) rows per page | 4.69 | 3.58 | 3.10 | 2.66 | 2.32 | 2.01 | 1.71 | 1.35 | 0.78 |
| reference-number (untrained) precision, overlap | 0.11 | 0.15 | 0.19 | 0.23 | 0.30 | 0.37 | 0.48 | 0.60 | 0.75 |
| reference-number (untrained) rows per page | 13.47 | 9.59 | 7.36 | 5.58 | 4.16 | 3.13 | 2.17 | 1.56 | 0.80 |

Too rare to score (under 10 occurrences): gender (5), government-id (5), in-uan (4), us-ptin (6).

**Cost of more labels: the headline kinds with each label set**

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| person, small: recall / precision (overlap) | 0.96 / 0.27 | 0.94 / 0.38 | 0.93 / 0.46 | 0.90 / 0.53 | 0.89 / 0.60 | 0.86 / 0.68 | 0.82 / 0.74 | 0.78 / 0.82 | 0.70 / 0.88 |
| person, trained42: recall / precision (overlap) | 0.98 / 0.56 | 0.97 / 0.66 | 0.96 / 0.73 | 0.95 / 0.76 | 0.93 / 0.80 | 0.91 / 0.81 | 0.89 / 0.82 | 0.88 / 0.84 | 0.82 / 0.86 |
| person, full: recall / precision (overlap) | 0.98 / 0.54 | 0.97 / 0.66 | 0.96 / 0.73 | 0.95 / 0.78 | 0.93 / 0.82 | 0.93 / 0.85 | 0.90 / 0.86 | 0.88 / 0.88 | 0.78 / 0.91 |
| address, small: recall / precision (overlap) | 0.87 / 0.24 | 0.85 / 0.28 | 0.83 / 0.31 | 0.81 / 0.35 | 0.80 / 0.38 | 0.78 / 0.42 | 0.75 / 0.46 | 0.72 / 0.54 | 0.67 / 0.68 |
| address, trained42: recall / precision (overlap) | 0.90 / 0.46 | 0.89 / 0.52 | 0.88 / 0.57 | 0.86 / 0.62 | 0.85 / 0.67 | 0.84 / 0.73 | 0.82 / 0.78 | 0.80 / 0.81 | 0.76 / 0.86 |
| address, full: recall / precision (overlap) | 0.90 / 0.48 | 0.89 / 0.56 | 0.88 / 0.61 | 0.87 / 0.66 | 0.86 / 0.72 | 0.85 / 0.77 | 0.84 / 0.81 | 0.81 / 0.84 | 0.78 / 0.87 |
| date-of-birth, small: recall / precision (overlap) | 0.98 / 0.08 | 0.97 / 0.08 | 0.95 / 0.09 | 0.95 / 0.10 | 0.95 / 0.10 | 0.95 / 0.11 | 0.95 / 0.12 | 0.95 / 0.14 | 0.95 / 0.17 |
| date-of-birth, trained42: recall / precision (overlap) | 0.98 / 0.10 | 0.97 / 0.12 | 0.95 / 0.13 | 0.95 / 0.14 | 0.95 / 0.15 | 0.95 / 0.16 | 0.95 / 0.18 | 0.93 / 0.21 | 0.93 / 0.27 |
| date-of-birth, full: recall / precision (overlap) | 0.98 / 0.10 | 0.95 / 0.10 | 0.95 / 0.11 | 0.95 / 0.12 | 0.95 / 0.13 | 0.95 / 0.14 | 0.95 / 0.16 | 0.95 / 0.18 | 0.93 / 0.22 |
| organisation, small: recall / precision (overlap) | 0.99 / 0.12 | 0.97 / 0.15 | 0.97 / 0.17 | 0.96 / 0.20 | 0.95 / 0.22 | 0.93 / 0.25 | 0.90 / 0.28 | 0.86 / 0.34 | 0.77 / 0.43 |
| organisation, untrained: recall / precision (overlap) | 0.98 / 0.12 | 0.96 / 0.14 | 0.95 / 0.16 | 0.93 / 0.18 | 0.91 / 0.20 | 0.90 / 0.23 | 0.89 / 0.26 | 0.84 / 0.31 | 0.77 / 0.39 |
| organisation, full: recall / precision (overlap) | 0.97 / 0.19 | 0.94 / 0.24 | 0.90 / 0.29 | 0.88 / 0.32 | 0.85 / 0.35 | 0.84 / 0.38 | 0.81 / 0.44 | 0.77 / 0.54 | 0.71 / 0.67 |

**The 8-word limit: width 8 against width 12 (trained42)** (config.json loaded with GLiNER2.config_class.from_pretrained; span_head.max_width and max_width set to 12 in memory; weights loaded by the library's strict load_state_dict)

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| trained42: address recall, overlap | 0.90 | 0.89 | 0.88 | 0.86 | 0.85 | 0.84 | 0.82 | 0.80 | 0.76 |
| trained42: address recall, exact | 0.47 | 0.46 | 0.44 | 0.43 | 0.40 | 0.39 | 0.38 | 0.37 | 0.34 |
| trained42: address precision, overlap | 0.46 | 0.52 | 0.57 | 0.62 | 0.67 | 0.73 | 0.78 | 0.81 | 0.86 |
| trained42: all addresses fully covered | 0.68 | 0.65 | 0.61 | 0.59 | 0.57 | 0.55 | 0.54 | 0.53 | 0.49 |
| trained42: all addresses, mean share covered | 0.84 | 0.81 | 0.79 | 0.76 | 0.73 | 0.71 | 0.69 | 0.66 | 0.61 |
| trained42: full addresses fully covered | 0.50 | 0.46 | 0.40 | 0.38 | 0.35 | 0.33 | 0.33 | 0.33 | 0.31 |
| trained42: full addresses, mean share covered | 0.87 | 0.83 | 0.79 | 0.76 | 0.72 | 0.69 | 0.67 | 0.64 | 0.59 |
| trained42: person recall, overlap | 0.98 | 0.97 | 0.96 | 0.95 | 0.93 | 0.91 | 0.89 | 0.88 | 0.82 |
| trained42: person precision, overlap | 0.56 | 0.66 | 0.73 | 0.76 | 0.80 | 0.81 | 0.82 | 0.84 | 0.86 |
| trained42-w12: address recall, overlap | 0.90 | 0.89 | 0.88 | 0.86 | 0.85 | 0.85 | 0.83 | 0.80 | 0.77 |
| trained42-w12: address recall, exact | 0.53 | 0.49 | 0.47 | 0.44 | 0.41 | 0.40 | 0.38 | 0.37 | 0.34 |
| trained42-w12: address precision, overlap | 0.47 | 0.53 | 0.58 | 0.62 | 0.67 | 0.74 | 0.78 | 0.81 | 0.86 |
| trained42-w12: all addresses fully covered | 0.70 | 0.67 | 0.63 | 0.61 | 0.58 | 0.56 | 0.55 | 0.53 | 0.50 |
| trained42-w12: all addresses, mean share covered | 0.85 | 0.82 | 0.80 | 0.77 | 0.74 | 0.72 | 0.70 | 0.67 | 0.62 |
| trained42-w12: full addresses fully covered | 0.54 | 0.50 | 0.44 | 0.41 | 0.38 | 0.35 | 0.35 | 0.34 | 0.32 |
| trained42-w12: full addresses, mean share covered | 0.89 | 0.85 | 0.81 | 0.78 | 0.74 | 0.71 | 0.69 | 0.65 | 0.60 |
| trained42-w12: person recall, overlap | 0.98 | 0.97 | 0.96 | 0.95 | 0.94 | 0.92 | 0.89 | 0.88 | 0.82 |
| trained42-w12: person precision, overlap | 0.55 | 0.65 | 0.72 | 0.75 | 0.79 | 0.80 | 0.81 | 0.83 | 0.86 |

## Time per window in Python

Not measured yet: run `python -m harness.time_labels`.

## Kinds and the plant types they count for

- person: person
- relative-name: person (roles father, guardian, husband, mother, relative, spouse, wife)
- address: address
- date-of-birth: date-of-birth
- date: date
- email: email
- phone: phone
- government-or-tax-id: au-abn, au-acn, au-medicare-number, au-tfn, ca-bc-phn, ca-business-number, ca-sin, government-id, in-aadhaar, in-aadhaar-vid, in-abha-number, in-gstin, in-pan, in-tan, in-uan, in-voter-id, lei, uk-nhs-number, uk-nino, uk-utr, uk-vat-number, us-dea-number, us-ein, us-itin, us-mbi, us-npi, us-provider-tax-id, us-ptin, us-ssn
- passport: au-passport, ca-passport, in-passport, uk-passport, us-passport
- licence: au-drivers-licence, ca-drivers-licence, in-driving-licence, uk-driving-licence, us-drivers-license
- bank-account: au-bank-account, ca-bank-account, financial-account, iban, in-bank-account, uk-sort-code-account, us-bank-account
- bank-routing: bic, in-ifsc, us-routing-number
- payment-card: payment-card
- account-id: credential, health-insurance-member-id, in-uan, in-upi-id, insurance-claim-number, reference-number
- ip-address: ip-address
- credential: credential
- organisation: organisation
- designation: designation
- amount: amount
- gender: gender
- nationality: nationality
- status: status
- relationship: relationship
- reference-number: reference-number
