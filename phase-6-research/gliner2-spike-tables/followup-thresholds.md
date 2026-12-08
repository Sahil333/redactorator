# Per-kind thresholds

Made by `uv run python -m harness.followup thresholds --run followup-company-b2048 --identity followup-identity-orgco-b2048` from `uv run python -m harness.run --adapter gliner2_pii_onnx --option file=int8emb --option org=company --windows followup-b2048 --name followup-company-b2048`; filter A; J1 for address.

**Check: rows decoded at t against rows decoded at 0.1 with score >= t (per label, the 106 documents)**

| | decoded at t | 0.1 and score >= t | only at t | only from 0.1 | score differs | scores equal to t at 0.1 |
|---|---:|---:|---:|---:|---:|---:|
| 0.2 | 9312 | 9312 | 0 | 0 | 0 | 0 |
| 0.3 | 7694 | 7694 | 0 | 0 | 0 | 0 |
| 0.4 | 6657 | 6657 | 0 | 0 | 0 | 0 |
| 0.5 | 5772 | 5772 | 0 | 0 | 0 | 0 |
| 0.6 | 5096 | 5096 | 0 | 0 | 0 | 0 |
| 0.7 | 4415 | 4415 | 0 | 0 | 0 | 0 |
| 0.8 | 3799 | 3799 | 0 | 0 | 0 | 0 |
| 0.9 | 3064 | 3064 | 0 | 0 | 0 | 0 |

Ties: 479 of 12332 rows at 0.1 share their score with another row.

**1. Every kind, at one threshold for all, after filter A (address with J1)**

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| person (n=580) recall (model) | 0.98 | 0.96 | 0.94 | 0.93 | 0.93 | 0.91 | 0.87 | 0.84 | 0.75 |
| person (n=580) share true | 0.68 | 0.78 | 0.84 | 0.88 | 0.91 | 0.92 | 0.92 | 0.95 | 0.96 |
| person (n=580) rows per page | 11.46 | 9.10 | 7.87 | 7.10 | 6.47 | 5.92 | 5.18 | 4.55 | 3.57 |
| date-of-birth (n=61) recall (model) | 0.75 | 0.74 | 0.74 | 0.74 | 0.74 | 0.74 | 0.72 | 0.72 | 0.70 |
| date-of-birth (n=61) recall (packs or model) | 0.98 | 0.97 | 0.97 | 0.97 | 0.97 | 0.97 | 0.95 | 0.95 | 0.93 |
| date-of-birth (n=61) share true | 0.13 | 0.16 | 0.19 | 0.21 | 0.25 | 0.32 | 0.43 | 0.57 | 0.70 |
| date-of-birth (n=61) rows per page | 1.72 | 1.32 | 1.15 | 1.03 | 0.87 | 0.69 | 0.50 | 0.37 | 0.29 |
| date-of-birth recall (packs alone) | 0.23 | – | – | – | – | – | – | – | – |
| email (n=56) recall (model) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| email (n=56) recall (packs or model) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| email (n=56) share true | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – | – | – |
| email (n=56) rows per page | 0.22 | 0.15 | 0.08 | 0.04 | 0.02 | 0.01 | 0.00 | 0.00 | 0.00 |
| email recall (packs alone) | 1.00 | – | – | – | – | – | – | – | – |
| phone (n=94) recall (model) | 0.48 | 0.48 | 0.48 | 0.48 | 0.48 | 0.48 | 0.48 | 0.48 | 0.46 |
| phone (n=94) recall (packs or model) | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.94 | 0.93 |
| phone (n=94) share true | 0.47 | 0.54 | 0.57 | 0.62 | 0.66 | 0.71 | 0.75 | 0.77 | 0.81 |
| phone (n=94) rows per page | 0.45 | 0.40 | 0.37 | 0.34 | 0.32 | 0.30 | 0.28 | 0.28 | 0.26 |
| phone recall (packs alone) | 0.55 | – | – | – | – | – | – | – | – |
| address (n=451) recall (model) | 0.92 | 0.90 | 0.89 | 0.87 | 0.86 | 0.85 | 0.83 | 0.80 | 0.76 |
| address (n=451) share true | 0.55 | 0.64 | 0.69 | 0.72 | 0.74 | 0.75 | 0.75 | 0.77 | 0.79 |
| address (n=451) rows per page | 4.44 | 3.70 | 3.39 | 3.22 | 3.10 | 3.02 | 2.87 | 2.68 | 2.41 |
| government-id (n=309) recall (model) | 0.17 | 0.14 | 0.11 | 0.08 | 0.06 | 0.04 | 0.03 | 0.02 | 0.01 |
| government-id (n=309) recall (packs or model) | 0.80 | 0.77 | 0.75 | 0.73 | 0.72 | 0.71 | 0.70 | 0.70 | 0.70 |
| government-id (n=309) share true | 0.11 | 0.14 | 0.13 | 0.11 | 0.11 | 0.08 | 0.06 | 0.07 | 0.06 |
| government-id (n=309) rows per page | 2.26 | 1.50 | 1.22 | 1.05 | 0.88 | 0.75 | 0.60 | 0.44 | 0.24 |
| government-id recall (packs alone) | 0.69 | – | – | – | – | – | – | – | – |
| tax-id (n=309) recall (model) | 0.17 | 0.14 | 0.13 | 0.12 | 0.10 | 0.08 | 0.07 | 0.06 | 0.05 |
| tax-id (n=309) recall (packs or model) | 0.81 | 0.80 | 0.79 | 0.79 | 0.78 | 0.77 | 0.76 | 0.75 | 0.73 |
| tax-id (n=309) share true | 0.15 | 0.23 | 0.33 | 0.40 | 0.41 | 0.47 | 0.65 | 0.76 | 1.00 |
| tax-id (n=309) rows per page | 1.64 | 0.91 | 0.57 | 0.46 | 0.34 | 0.27 | 0.16 | 0.12 | 0.07 |
| tax-id recall (packs alone) | 0.69 | – | – | – | – | – | – | – | – |
| passport (n=0) recall (model) | – | – | – | – | – | – | – | – | – |
| passport (n=0) share true | 0.00 | 0.00 | – | – | – | – | – | – | – |
| passport (n=0) rows per page | 0.02 | 0.02 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| licence (n=0) recall (model) | – | – | – | – | – | – | – | – | – |
| licence (n=0) share true | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | – |
| licence (n=0) rows per page | 0.22 | 0.06 | 0.03 | 0.02 | 0.01 | 0.01 | 0.01 | 0.00 | 0.00 |
| bank-account (n=53) recall (model) | 0.21 | 0.15 | 0.13 | 0.13 | 0.13 | 0.13 | 0.13 | 0.13 | 0.11 |
| bank-account (n=53) recall (packs or model) | 0.66 | 0.60 | 0.58 | 0.58 | 0.58 | 0.58 | 0.58 | 0.58 | 0.57 |
| bank-account (n=53) share true | 0.03 | 0.04 | 0.04 | 0.05 | 0.07 | 0.09 | 0.11 | 0.14 | 0.15 |
| bank-account (n=53) rows per page | 1.77 | 1.03 | 0.78 | 0.65 | 0.50 | 0.40 | 0.32 | 0.24 | 0.19 |
| bank-account recall (packs alone) | 0.45 | – | – | – | – | – | – | – | – |
| bank-routing (n=26) recall (model) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| bank-routing (n=26) recall (packs or model) | 0.77 | 0.77 | 0.77 | 0.77 | 0.77 | 0.77 | 0.77 | 0.77 | 0.77 |
| bank-routing (n=26) share true | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| bank-routing (n=26) rows per page | 0.10 | 0.07 | 0.07 | 0.06 | 0.06 | 0.06 | 0.06 | 0.05 | 0.03 |
| bank-routing recall (packs alone) | 0.77 | – | – | – | – | – | – | – | – |
| account-id (n=489) recall (model) | 0.17 | 0.12 | 0.11 | 0.10 | 0.10 | 0.10 | 0.09 | 0.07 | 0.03 |
| account-id (n=489) recall (packs or model) | 0.40 | 0.35 | 0.34 | 0.33 | 0.33 | 0.33 | 0.32 | 0.30 | 0.27 |
| account-id (n=489) share true | 0.28 | 0.31 | 0.36 | 0.45 | 0.55 | 0.64 | 0.74 | 0.75 | 0.68 |
| account-id (n=489) rows per page | 1.52 | 0.93 | 0.71 | 0.54 | 0.43 | 0.35 | 0.28 | 0.21 | 0.12 |
| account-id recall (packs alone) | 0.23 | – | – | – | – | – | – | – | – |
| date (n=854) recall (model) | 0.95 | 0.93 | 0.91 | 0.89 | 0.87 | 0.85 | 0.82 | 0.78 | 0.69 |
| date (n=854) share true | 0.74 | 0.80 | 0.85 | 0.88 | 0.89 | 0.91 | 0.96 | 0.98 | 0.99 |
| date (n=854) rows per page | 5.30 | 4.76 | 4.41 | 4.16 | 4.00 | 3.79 | 3.52 | 3.27 | 2.83 |
| company (n=372) recall (model) | 0.94 | 0.91 | 0.90 | 0.90 | 0.88 | 0.86 | 0.85 | 0.81 | 0.77 |
| company (n=372) share true | 0.32 | 0.37 | 0.43 | 0.51 | 0.59 | 0.64 | 0.70 | 0.79 | 0.88 |
| company (n=372) rows per page | 5.35 | 4.43 | 3.84 | 3.18 | 2.70 | 2.41 | 2.17 | 1.86 | 1.57 |

**1b. Passport and licence on the six identity documents, from `followup-identity-orgco-b2048` (asked with organization AND company, not company alone), after filter A**

| | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| passport (n=28) recall (model) | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| passport (n=28) recall (packs or model) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| passport (n=28) share true | – | – | – | – | – | – | – | – | – |
| passport (n=28) rows per page | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| licence (n=32) recall (model) | 0.06 | 0.06 | 0.06 | 0.06 | 0.06 | 0.06 | 0.00 | 0.00 | 0.00 |
| licence (n=32) recall (packs or model) | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| licence (n=32) share true | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | – | – | – |
| licence (n=32) rows per page | 0.29 | 0.29 | 0.29 | 0.29 | 0.29 | 0.29 | 0.00 | 0.00 | 0.00 |
| passport recall (packs alone) | 1.00 | – | – | – | – | – | – | – | – |
| licence recall (packs alone) | 1.00 | – | – | – | – | – | – | – | – |

**2. Threshold per kind by the rule (* : the floor was never reached; 0.9 is used)**

| | person | date-of-birth | email | phone | address | government-id | tax-id | passport | licence | bank-account | bank-routing | account-id | date | company |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| floor 0.6 | 0.1 | 0.9 | 0.9* | 0.4 | 0.2 | 0.9* | 0.7 | 0.9* | 0.9* | 0.9* | 0.9* | 0.6 | 0.1 | 0.6 |
| floor 0.7 | 0.2 | 0.9 | 0.9* | 0.6 | 0.4 | 0.9* | 0.8 | 0.9* | 0.9* | 0.9* | 0.9* | 0.7 | 0.1 | 0.7 |
| floor 0.8 | 0.3 | 0.9* | 0.9* | 0.9 | 0.9* | 0.9* | 0.9 | 0.9* | 0.9* | 0.9* | 0.9* | 0.9* | 0.2 | 0.9 |

**2b. The four default kinds together (person, address with J1, company, tax id)**

| | rows/page | share true | person R | address R | company R | tax id R | tax id R (packs or model) |
|---|---:|---:|---:|---:|---:|---:|---:|
| one threshold, 0.5 | 12.60 | 0.78 | 0.93 | 0.86 | 0.88 | 0.10 | 0.78 |
| floor 0.6: person 0.1, address 0.2, company 0.6, tax-id 0.7 | 17.73 | 0.67 | 0.98 | 0.90 | 0.86 | 0.07 | 0.76 |
| floor 0.7: person 0.2, address 0.4, company 0.7, tax-id 0.8 | 14.60 | 0.76 | 0.96 | 0.87 | 0.85 | 0.06 | 0.75 |
| floor 0.8: person 0.3, address 0.9, company 0.9, tax-id 0.9 | 11.92 | 0.84 | 0.94 | 0.76 | 0.77 | 0.05 | 0.73 |

**2c. Each default kind at its threshold**

| | rows/page | share true | recall (model) |
|---|---:|---:|---:|
| 0.5: person | 6.47 | 0.91 | 0.93 |
| 0.5: address | 3.10 | 0.74 | 0.86 |
| 0.5: company | 2.70 | 0.59 | 0.88 |
| 0.5: tax-id | 0.34 | 0.41 | 0.10 |
| floor 0.6: person | 11.46 | 0.68 | 0.98 |
| floor 0.6: address | 3.70 | 0.64 | 0.90 |
| floor 0.6: company | 2.41 | 0.64 | 0.86 |
| floor 0.6: tax-id | 0.16 | 0.65 | 0.07 |
| floor 0.7: person | 9.10 | 0.78 | 0.96 |
| floor 0.7: address | 3.22 | 0.72 | 0.87 |
| floor 0.7: company | 2.17 | 0.70 | 0.85 |
| floor 0.7: tax-id | 0.12 | 0.76 | 0.06 |
| floor 0.8: person | 7.87 | 0.84 | 0.94 |
| floor 0.8: address | 2.41 | 0.79 | 0.76 |
| floor 0.8: company | 1.57 | 0.88 | 0.77 |
| floor 0.8: tax-id | 0.07 | 1.00 | 0.05 |

**3. Per label at 0.5, after filter A, before the join**

| | rows | share true | rows per page |
|---|---:|---:|---:|
| person: person | 181 | 1.00 | 0.87 |
| person: full_name | 478 | 0.88 | 2.31 |
| person: first_name | 336 | 0.93 | 1.62 |
| person: middle_name | 178 | 0.98 | 0.86 |
| person: last_name | 366 | 0.88 | 1.77 |
| date-of-birth: date_of_birth | 180 | 0.25 | 0.87 |
| email: email | 5 | 0.00 | 0.02 |
| phone: phone_number | 67 | 0.66 | 0.32 |
| address: address | 5 | 1.00 | 0.02 |
| address: street_address | 188 | 1.00 | 0.91 |
| address: city | 297 | 0.95 | 1.43 |
| address: state_or_region | 203 | 0.96 | 0.98 |
| address: postal_code | 257 | 0.81 | 1.24 |
| address: country | 111 | 0.08 | 0.54 |
| government-id: government_id | 98 | 0.20 | 0.47 |
| government-id: national_id_number | 139 | 0.06 | 0.67 |
| tax-id: tax_id | 68 | 0.43 | 0.33 |
| tax-id: tax_number | 44 | 0.45 | 0.21 |
| passport: passport_number | 0 | – | 0.00 |
| licence: drivers_license_number | 3 | 0.00 | 0.01 |
| licence: license_number | 2 | 0.00 | 0.01 |
| bank-account: bank_account | 8 | 0.12 | 0.04 |
| bank-account: account_number | 100 | 0.07 | 0.48 |
| iban: iban | 87 | 0.00 | 0.42 |
| bank-routing: routing_number | 13 | 0.00 | 0.06 |
| payment-card: payment_card | 3 | 0.00 | 0.01 |
| payment-card: card_number | 26 | 0.00 | 0.13 |
| payment-card: card_expiry | 62 | 0.00 | 0.30 |
| payment-card: card_cvv | 38 | 0.00 | 0.18 |
| account-id: username | 35 | 0.23 | 0.17 |
| account-id: account_id | 58 | 0.84 | 0.28 |
| account-id: sensitive_account_id | 30 | 0.73 | 0.14 |
| ip-address: ip_address | 0 | – | 0.00 |
| credential: password | 0 | – | 0.00 |
| credential: secret | 2 | 0.00 | 0.01 |
| credential: api_key | 0 | – | 0.00 |
| credential: access_token | 0 | – | 0.00 |
| credential: recovery_code | 0 | – | 0.00 |
| date: sensitive_date | 37 | 1.00 | 0.18 |
| date: document_date | 139 | 0.42 | 0.67 |
| date: expiration_date | 94 | 1.00 | 0.45 |
| date: transaction_date | 696 | 0.99 | 3.36 |
| company: company | 558 | 0.59 | 2.70 |

**4. Thresholds: full set / chosen on odd half / chosen on even half (53 documents each; not a test split: same kinds of document from the same generator)**

| | person | address | company | tax-id |
|---|---:|---:|---:|---:|
| floor 0.6 | person 0.1 / 0.1 / 0.1 | address 0.2 / 0.2 / 0.2 | company 0.6 / 0.6 / 0.6 | tax-id 0.7 / 0.8 / 0.7 |
| floor 0.7 | person 0.2 / 0.2 / 0.2 | address 0.4 / 0.4 / 0.4 | company 0.7 / 0.7 / 0.8 | tax-id 0.8 / 0.9 / 0.7 |
| floor 0.8 | person 0.3 / 0.3 / 0.3 | address 0.9 / 0.9 / 0.9 | company 0.9 / 0.9 / 0.9 | tax-id 0.9 / 0.9 / 0.9 |

**4b. The four default kinds on one half with thresholds chosen on the other**

| | rows/page | share true | person R | address R | company R | tax id R | tax id R (packs or model) |
|---|---:|---:|---:|---:|---:|---:|---:|
| floor 0.6: chosen on odd, reported on even | 17.43 | 0.66 | 0.98 | 0.91 | 0.86 | 0.09 | 0.75 |
| floor 0.6: full-set thresholds, reported on even | 17.48 | 0.66 | 0.98 | 0.91 | 0.86 | 0.11 | 0.77 |
| floor 0.6: chosen on even, reported on odd | 18.00 | 0.67 | 0.99 | 0.90 | 0.86 | 0.03 | 0.76 |
| floor 0.6: full-set thresholds, reported on odd | 18.00 | 0.67 | 0.99 | 0.90 | 0.86 | 0.03 | 0.76 |
| floor 0.7: chosen on odd, reported on even | 14.30 | 0.76 | 0.96 | 0.87 | 0.84 | 0.08 | 0.73 |
| floor 0.7: full-set thresholds, reported on even | 14.36 | 0.75 | 0.96 | 0.87 | 0.84 | 0.09 | 0.75 |
| floor 0.7: chosen on even, reported on odd | 14.61 | 0.77 | 0.96 | 0.88 | 0.83 | 0.03 | 0.76 |
| floor 0.7: full-set thresholds, reported on odd | 14.85 | 0.76 | 0.96 | 0.88 | 0.86 | 0.03 | 0.76 |
| floor 0.8: chosen on odd, reported on even | 11.70 | 0.84 | 0.94 | 0.76 | 0.78 | 0.08 | 0.73 |
| floor 0.8: full-set thresholds, reported on even | 11.70 | 0.84 | 0.94 | 0.76 | 0.78 | 0.08 | 0.73 |
| floor 0.8: chosen on even, reported on odd | 12.15 | 0.84 | 0.94 | 0.76 | 0.77 | 0.01 | 0.73 |
| floor 0.8: full-set thresholds, reported on odd | 12.15 | 0.84 | 0.94 | 0.76 | 0.77 | 0.01 | 0.73 |

**5. Where a per-kind threshold goes.** The check above finds 0 exception(s): the rows the library decodes at t are its rows at 0.1 with score >= t, per label, because its overlap removal is per label and greedy by score. So the threshold can be applied after the library's decoding (decode once at the lowest threshold of any kind, then drop each row below its kind's threshold), and it does not matter whether the labels of one kind share a threshold, since no label's removal looks at another label. The threshold must come before the address join: the join gives a joined row the highest score of its parts, so joining first would let parts below the address threshold ride on one part above it.
