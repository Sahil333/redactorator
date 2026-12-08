# synth/world

The made-up people, addresses, organisations and identifiers every document
generator draws from. Import from the package:

```python
from synth import world as W
from synth.common import rng_for
rng = rng_for(seed, doc_id)
```

Every call takes a `random.Random` first and uses nothing else: no global
random state, no clock, no network, no files. One seed gives the same values.
Callers assign link ids (`person:1`, `address:2`, `org:1`); nothing here does.
Names are composed from given-name and surname parts written here
(`names.py`), so a full name that matches a real person is chance. Banks and
public bodies are real institutions, as a real statement carries them.

Self-test, from `tools/ner-spike`: `uv run python -m synth.world.selftest`.

## People

```python
p = W.us_person(rng, origin="us-hispanic", gender="f", age=(30, 60))
q = W.in_person(rng, origin="in-tamil")
r = W.person(rng, "in-telugu")                 # either country, by the origin's prefix
s = W.spouse_of(rng, p); c = W.child_of(rng, p, age=(3, 16))
W.huf_name(rng, q)                             # "Rajesh Kumar Sharma HUF", "M/s ... (HUF)"
```

`origin` is the tag a person plant needs. The groups:

- `W.US_ORIGINS`: `us-anglo`, `us-hispanic` (two surnames, particles such as
  de la Cruz), `us-african-american`, `us-east-asian` (Chinese, Vietnamese,
  Korean shapes; some with a Western given name; some Vietnamese surname
  first), `us-south-asian`, `us-arabic`, `us-eastern-european`,
  `us-west-african`. Across groups: middle names and initials, hyphenated
  surnames, Jr./Sr./II/III/IV, O'Brien, Van Der Berg, St. James.
- `W.IN_ORIGINS`: `in-hindi-belt` (Hindi, Punjabi, Sikh: Kumar/Kumari, Devi,
  Singh/Kaur), `in-gujarati-marathi` (given + father's given + surname),
  `in-tamil` (initials + given name, no surname; `expanded` writes it out),
  `in-telugu` (family name first, often as an initial), `in-kannada-malayalam`
  (place or house name as a word or initial), `in-bengali-odia-assamese`
  (`alt` is the same name with the surname's other spelling),
  `in-muslim-christian-parsi`.
- `p.subgroup` is finer (`sikh`, `vietnamese`, `parsi`, ...); `in_person(rng,
  subgroup="sikh")` asks for one.

Picking groups evenly, so every group gets enough people for its own recall:

```python
W.spread(rng, W.IN_ORIGINS, 20)        # 20 tags, each group 2 or 3 times, shuffled
it = W.origin_cycle(rng, W.US_ORIGINS, start=copy_number); next(it)
```

A `Person` (frozen) and the spellings documents print:

| Attribute | Example | Use |
|---|---|---|
| `full` | `Maria T. Okafor`, `K. Senthil`, `Gudipati Ravi Teja` | the natural form |
| `upper` | `MARIA T. OKAFOR` | tax records, registers |
| `first`, `middle`, `last`, `suffix` | `Maria`, `T`, `Okafor`, `` | split boxes (ITR: first, middle, last) |
| `first_mi`, `last_suffix` | `Maria T`, `Okafor Jr.` | the 1040's two name boxes |
| `first_middle` | `Sunil Kumar` | |
| `last_first(upper=True)` | `OKAFOR, MARIA T` | payroll registers |
| `surname_first` | `Patel Jignesh Rameshbhai` | Indian official records |
| `initials_form` | `M. T. Okafor`, `S. K. Yadav` | |
| `expanded` | `Senthil Karuppiah` | PAN records of initial-only names |
| `alt` | `Sourav Bandyopadhyay` | the other spelling of the surname |
| `honorific`, `titled` | `Smt`, `Smt Kavita Devi Sharma`; `Dr.`, `Dr. Emily Hartwell` | India: Shri, Smt, Kum, Dr, CA |
| `father` | `Ramesh Chand Sharma` | India's father's-name field; US `""` |
| `relation`, `relation_name`, `relation_line` | `S/o`, `Ramesh Chand Sharma`, `S/o Ramesh Chand Sharma` | S/o, D/o, W/o |
| `care_of` | `C/o Ramesh Chand Sharma` | an address's first line |
| `dob` | `datetime.date` | |
| `dob_us`, `dob_in_slash`, `dob_in_dash`, `dob_in_mon` | `03/14/1981`, `14/03/1981`, `14-03-1981`, `14-Mar-1981` | |
| `age` | `44` | on 1 Apr 2026, never the clock |
| `spellings()` | dict of the non-empty forms above | a generator that picks one |

Plant each printed spelling as `person` with the same `link_id` and the
person's `origin`. A date of birth is a `date-of-birth` plant; the pattern
pack finds one only with a label before it ("Date of birth", "DOB", "Born").

## Addresses

```python
a = W.us_address(rng)                      # kind: "street" (most), "po-box", "rural-route", "military"
a = W.us_address(rng, kind="military", state="TX")
a.street, a.unit, a.city, a.state, a.zip   # "4417 N Cedar Ridge Dr", "Apt 12B", "Dayton", "OH", "45402-1187"
a.line1                                    # street and unit on one line
a.city_state_zip                           # "Dayton, OH 45402-1187"
a.one_line                                 # "4417 N Cedar Ridge Dr Apt 12B, Dayton, OH 45402-1187"
a.lines(unit_own_line=False)               # ["4417 N Cedar Ridge Dr Apt 12B", "Dayton, OH 45402-1187"]
a.parts()                                  # {"street", "unit", "city", "state", "zip", "city-state-zip"}
a.words                                    # words in one_line
```

Printed as lines, the plant value is `" ".join(a.lines(...))` (the locator
matches words across line ends); printed on one line, it is `a.one_line`.

Military: `street` is `PSC 3012, Box 4471`, city `APO`/`FPO`/`DPO`, state
`AE`/`AP`/`AA`. PO box: `PO Box 1234`. Rural: `RR 2 Box 145`. `unit` is `""`
when there is none.

```python
b = W.in_address(rng)                              # length: None (mixed), "short" (<= 8 words), "long" (> 12 words)
b = W.in_address(rng, length="long", rural=True, origin="in-tamil")   # a city of the group's region
b = W.in_address(rng, state="Maharashtra")
b.fields()      # the seven tax-form fields, empty ones included:
                # {"flat": "Flat No. 302, B Wing", "premises": "Sai Krupa CHS", "road": "Near Hanuman Mandir, S.V. Road",
                #  "area": "Shastri Nagar", "town": "Pune", "state": "Maharashtra", "pin": "411038"}
b.pin, b.pin_printed     # "411038", "411 038" (the style one_line and lines use: none, space or dash)
b.one_line               # every part, ", "-joined
b.lines(n=None)          # 3 to 5 lines (n picks; fewer if there are fewer parts), split at part
                         # boundaries; every line but the last ends with ",", so " ".join(lines) == one_line
b.words                  # words in one_line
b.district, b.rural, b.chunks, b.country   # "Pune", False, the parts one_line joins, "India"
```

State, city and PIN go together (a PIN begins with the city's three digits).
`fields()["pin"]` is the plain six digits; a form that prints the PIN one
digit to a box plants it `spaced`. An empty field is not printed and not
planted. A landmark (Near, Opp., Behind, Beside) is put in `road`. Rural addresses
put the village in `premises`, the post office (when there is one) in `road`,
the tehsil, taluk or mandal (when there is one) in `area` and the district in
`town`; one_line prints the district as `Dist. Raipur` or `District Raipur`,
so plant the printed text, not `fields()["town"]`, for a whole address.

Plant a whole address as one `address` plant (role `full`) when it is one run
of text, even over several lines; plant each box (`part:flat`, ... or
`part:street`, `part:unit`, `part:city-state-zip`, `part:city`, `part:state`,
`part:zip`) when a form splits it.

## Organisations

An `Org` (frozen): `name`, `org_kind` (`employer-or-client`, `bank`,
`public-body`), `country`, `kind` (finer: US `llc`, `corporation`,
`business`, `cpa-firm`, `law-firm`; India `company`, `llp`, `firm`,
`proprietorship`, `ca-firm`, `huf`; `bank`; public bodies by their kind),
`dba` (`""` or a trade name), `named_after` (the `Person`s whose names are in
it; plant only what is printed), `domain` (for `W.email(org=...)`), and for
Indian banks `code` (the IFSC bank code) and `account_digits`. Properties: `upper`, `ms`
(`M/s Sharma Traders`), `dba_line` (`Summit Logistics LLC dba Summit Freight`).

```python
W.us_business(rng)            # "Cedar Creek Landscaping LLC", "Okafor & Sons Construction, Inc."
W.us_firm(rng)                # CPA and law firms named after people: "Hartwell, Nguyen & Diaz LLP"
W.in_business(rng)            # "Shree Balaji Textiles Pvt. Ltd.", "Kaveri Agro Industries LLP"
W.in_proprietorship(rng, owner=None)   # "Rakesh Traders", "Jignesh Patel Enterprises"
W.in_ca_firm(rng)             # "K. R. Iyer & Co.", "Mehta Shah & Associates"
W.in_huf(rng, karta=None)     # an Org of kind huf: "Karan Chawla (HUF)"
W.bank(rng, "US"|"IN")        # real banks; India's carry `code` ("SBIN") and `account_digits`
W.public_body(rng, "US"|"IN", kind=None)   # US kinds: tax, marketplace, agency; IN: tax, cit-tds, gst, agency, municipal
W.organisation(rng, "US"|"IN", org_kind=None)   # any of the above
```

Firms named after people are on purpose: plant the firm as `organisation`.
When a firm's name is exactly a person's name printed on the same page as a
person, both plants need a `rect`. "Chartered Accountants", "CPAs" printed
on their own line under a firm's name are a description, not part of `name`.
The `dba` name and the legal name are two plants with one `link_id`.

## Identifiers

Each call returns an `Ident`: `type` (the ground-truth type), `value` (the
default printed form), `forms` (dict of print styles), `str(ident) ==
ident.value`, `ident.form(style)`. Every form passes the pattern and the
validator of the rule in `engine/detect/packs/src/*.yaml`, ported in
`checks.py` (`W.check(type, printed) -> bool`).

| Call | `type` | Forms | Example | Found without a label? |
|---|---|---|---|---|
| `W.ssn(rng)` | `us-ssn` | dashed, plain, spaced | `412-55-0187` | **no**: needs "SSN", "Social Security Number", "TIN", ... within 40 characters before |
| `W.itin(rng)` | `us-itin` | dashed, plain | `912-78-3341` | **no**: "ITIN", "TIN", "SSN", ... before |
| `W.ein(rng)` | `us-ein` | dashed, plain | `47-3381902` | yes (its prefix is on the IRS list) |
| `W.ptin(rng)` | `us-ptin` | plain | `P01234567` | yes |
| `W.routing(rng)` | `us-routing-number` | plain | `021000322` | yes (ABA check digit) |
| `W.us_account(rng)` | `us-bank-account` | plain | `4471203398` | **no**: "Bank Account Number", "Checking Account", ... before |
| `W.us_phone(rng)` | `phone` | paren, dashed, dotted, intl, plain | `(415) 555-0137` | paren and intl: yes; dashed, dotted, plain: **no**, need "Phone", "Tel", ... before |
| `W.pan(rng, holder="P", name="Sharma")` | `in-pan` | plain | `ABCPS1234K` | yes |
| `W.tan(rng, name="Sharma Traders", city="MUM")` | `in-tan` | plain | `MUMS12345K` | yes |
| `W.gstin(rng, pan, state="Maharashtra")` | `in-gstin` | plain | `27ABCPS1234K1Z5` | yes (check character) |
| `W.aadhaar(rng)` | `in-aadhaar` | spaced, plain, dashed | `2345 6789 0124` | yes (Verhoeff) |
| `W.ifsc(rng, bank)` | `in-ifsc` | plain | `SBIN0004512` | yes (bank code is on the list) |
| `W.in_account(rng, bank)` | `in-bank-account` | plain | `30412298871` | **no**: "Account No", "A/c No", ... before, or an IFSC within 40 characters |
| `W.upi(rng, person=None)` | `in-upi-id` | plain | `ravi.teja88@okaxis` | yes |
| `W.uan(rng)` | `in-uan` | plain, spaced | `100934512276` | **no**: "UAN", "UAN No", "Universal Account Number" before |
| `W.in_phone(rng, landline=False)` | `phone` | mobile: plain, split (default), intl, intl_dash; landline: std_paren (default), std_dash | `98765 43210`, `(022) 2345 6789` | intl and std_paren: yes; others **no**, need a label before |
| `W.email(rng, person=None, org=None, country="US")` | `email` | plain | `m.okafor@outlook.com` | yes |

Arguments:

- `pan`: `holder` is the PAN's fourth letter: `P` person, `C` company, `H`
  HUF, `F` firm or LLP, `A` AOP, `T` trust, `B` BOI, `L` local authority, `J`
  artificial juridical person, `G` government. `name` gives the fifth letter:
  for `P` the surname (`person.last`), for others the entity's name. Pass
  `W.pan_for(rng, person_or_org)` to have both chosen for you.
- `tan`: `city` is the three-letter code (`W.TAN_CITIES`), `name` the
  deductor's name, whose first letter is the fourth character.
- `gstin`: `pan` an `Ident` or string, `state` an Indian state name
  (`W.GST_STATE_CODES`); `entity` the 13th character (default `1`).
- `ifsc`, `in_account`: `bank` is an `Org` from `W.bank(rng, "IN")`.
- `email`: from a person's name (`person=`), or an organisation's domain
  (`org=`), else random.

Rules that bind a caller as much as the value:

- **Nine bare digits read as an EIN.** The EIN rule's prefix list counts as
  checked evidence, so any unlabelled nine-digit number whose first two
  digits are an IRS prefix (most are) is found as `us-ein`. An SSN's `plain`
  form will also be an EIN hit; prefer `dashed` unless the form prints it
  plain. Accounts and reference numbers made here are never nine digits.
- **A value must not touch a letter or digit** on either side (every rule's
  `notNextTo`): print `SSN: 412-55-0187`, never `SSN412-55-0187`.
- **Labels count only before the value, within 40 characters and in the same
  block** (a block ends at a blank line). In a table, the column header is
  usually too far or in another block: the pattern stage will not find an
  unlabelled SSN, bank account, UAN or plain phone there, which is the point
  of measuring the model on them, not an error.
- The separators the packs accept inside a value are a space, a hyphen, a dot
  and the dashes; never a line break.

### Passports and driving licences (follow-up round)

| Call | `type` | Forms | Example | Pack rule and what it needs |
|---|---|---|---|---|
| `W.us_passport(rng)` | `us-passport` | plain | `C03178246`, `412839057` | `us-passport` (us.yaml): a letter or digit then 8 digits; **needs a label** ("Passport Number", "Passport No", "Passport #", "Passport", "US Passport", ...) before it, within 40 characters, same block |
| `W.us_drivers_license(rng, state)` | `us-drivers-license` | plain (the state's own) | `T0929003` (CA), `632 503 905` (NY) | `us-drivers-license` (us.yaml): one pattern for all states (letters and digits, 4 or more, hyphens, separators between digits); **needs a label** ("Driver's License", "Driver's License Number", "Drivers License", "DL", "DLN", "License Number", "License No", "License", ...) before it, within 40 characters |
| `W.in_passport(rng, epassport=None)` | `in-passport` | plain, spaced (`M48 23196`, letter-and-7 only) | `F3714289`, `MV683337` (ePassport) | `in-passport` (in.yaml): a letter and 7 digits, or 2 letters and 6 digits; **needs a label** ("Passport No", "Passport Number", "Passport") before it, within 40 characters |
| `W.in_driving_licence(rng, state=None, year=None)` | `in-driving-licence` | spaced (`MH14 20110062821`), plain, grouped (`MH14 2011 0062821`), dashed (`MH-14-2011-0062821`) | `KL40 20040236203` | `in-driving-licence` (in.yaml): state letters, 2-digit RTO, 4-digit year, 7 digits; **found without a label** (`needs: format`) |

None of the four rules has a validator, so `checks.py` ports only the patterns; the selftest
confirms each ported pattern is the pack's own text, that the packs' examples pass and their near
misses fail, and that every generated form passes.

US driver's licence formats differ by state, but the pack has no rule per state: one pattern
takes every state's shape. `us_drivers_license` prints the state's own published format for the
states in `W.US_DL_STATES`: CA (letter + 7 digits), NY (`ddd ddd ddd`), TX (8 digits), FL
(`L123-456-78-901-2`), IL (`L123-4567-8901`), PA (`dd ddd ddd`), OH (2 letters + 6 digits), NJ
(`L1234 56789 01234`), MI (`L123 456 789 012`), WA (`WDL` + 9 letters or digits), GA (9 digits),
VA (`L12-34-5678`), AZ (letter + 8 digits), NC (12 digits). Any other state raises: give the
person an address in a covered state. These shapes are the states' published formats as commonly
documented, not read from a state's own page in this round. `W.IN_DL_STATES` maps an Indian state
to its licence code and the highest RTO number used here.

## Everything else a document prints (`values.py`)

Every made-up value printed is planted. The plant type for each generator is
below: a ground-truth schema type, or a side kind of `synth.common.SIDE_KINDS`
with the `role` shown (choose a more exact role where the document knows it,
e.g. `wages`, `joining`). Calls that return a `Value` give `value`, `forms`,
`form(style)`, `type` and a suggested `role`; words come back as plain `str`.

| Call | Plant type, role | Forms / example |
|---|---|---|
| `W.amount(rng, lo, hi, country="US", cents=True)` | `amount`, role what it is (`wages`, `tds`, `balance`) | US: `plain` `1,234.56`, `dollar` `$1,234.56`, `bare` `1234.56`; IN: `plain` `1,23,456.00`, `rs` `Rs. 1,23,456.00`, `rs_bare` `Rs 1,23,456`, `inr` `INR 1,23,456.00`, `slash` `1,23,456/-`, `bare` `123456.00`, `rupee` `₹1,23,456.00` |
| `W.money(cents, country)` | as above | formats a number you computed (a total), in the same forms |
| `W.date(rng, start, end, country)` / `W.when(d, country)` | `date`, role (`joining`, `issue`, `signing`, `transaction`, `statement`, ...) | every form, whatever the country; `value` is `us` for US, `in_slash` for IN: `us` `03/14/2026`, `us_long` `March 14, 2026`, `us_short` `Mar 14, 2026`, `in_slash` `14/03/2026`, `in_dash` `14-03-2026`, `in_mon` `14-Mar-2026`, `in_dot` `14.03.2026`, `in_long` `14 March 2026` |
| `W.period(start, end, country)` | `date`, role `period` (whole range printed as one run); or plant `.start`/`.end` (date `Value`s) as role `period-start`/`period-end` | `us` `01/01/2025 - 12/31/2025`, `us_to` `01/01/2025 to 12/31/2025`, `in_to` `01-04-2025 to 31-03-2026` (IN default), `in_slash` `01/04/2025 - 31/03/2026`, `in_mon` `Apr 2025 - Mar 2026`, `in_mon_to` `Apr-2025 to Mar-2026` |
| `W.tax_year(2025, country="US")` | `date`, role `tax-year` | `us` `2025`; `fy` `2025-26`, `fy_label` `FY 2025-26`, `fy_long` `2025-2026`, `ay` `2026-27`, `ay_label` `AY 2026-27`, `ay_dots` `A.Y. 2026-27` (2025 means FY 2025-26) |
| `W.designation(rng, country, kind="job")` | `designation` | kind `job` (US job titles; IN `Accounts Manager`, `Sr. Executive`), `capacity` (`Director`, `Partner`, `Proprietor`, `Karta`, `Authorised Signatory`, `Trustee`), `occupation` (`Teacher`, `Retired`, `Salaried`) |
| `W.gender_word(person, style="word")` | `gender` | `word` `Male`, `letter` `M`, `upper` `MALE` |
| `W.nationality(country, style="adjective")` | `nationality` | styles `adjective` (`American`, `Indian`), `country` (`United States`, `India`), `citizen` (`U.S. citizen`, `Citizen of India`), `short` (`USA`, `IND`) |
| `W.status(rng, country, kind)` | `status`, role = `kind` | `residential` (`Resident`, `Non-Resident`, `RNOR`, ...), `marital`, `filing` (US `Married filing jointly`, ...; IN `Original`, `Revised`, `Belated`, `Updated`), `entity` (`Individual`, `HUF`, `S Corporation`, `LLP`, ...) |
| `W.relationship(rng, rel=None)` | `relationship` | `Spouse`, `Son`, `Daughter`, `Father`, `Mother`, `Husband`, `Wife`, `Dependent` |
| `W.ref(rng, role, **kw)` | `reference-number`, role = `role` | see below |
| `W.card(rng, brand=None)` | `payment-card` | `spaced` `4532 0151 1283 0366`, `plain`, `dashed`; Amex 4-6-5. Passes `payment-card` (Luhn) with no label |

`W.ref` roles (`W.REF_ROLES`), all with form `plain` (the default):
`employee-number` (`E10482`, `EMP3301`, `XN-3269`), `w2-control-number`
(`63269`, `A1B2 00347`), `state-employer-id` (`963-6194-5`, `12-345678`),
`marketplace-policy-number` (`state=` two letters, else random: `CA9096241074`),
`certificate-number` (Form 16, seven letters), `cin`
(`U72200MH2009PTC123456`; `state=` an Indian state name), `din` (8 digits),
`membership-number` (ICAI, 6 digits), `firm-registration-number`
(`046786S`), `udin` (18 characters; `membership=`, `year=`), `bsr-code` (7
digits), `challan-serial` (5 digits), `pf-member-id` (`plain`
`MHBAN00123450000001234`, also `slashed` `MH/BAN/0012345/000/0001234`),
`customer-id` (8 or 11 digits), `transaction-reference` (`kind=` `neft`
`HDFCN26616246429`, `upi` or `imps` 12 digits, `ach` 15 digits; `bank_code=`),
`cheque-number` (6 digits), `invoice-number` (`INV-2025-00123`,
`GST/25-26/0042`; `year=`). Every form is kept clear of the packs: none
fully matches a rule that would take it without a label (routing, EIN, PTIN,
IFSC, Aadhaar, PAN, TAN, GSTIN, UPI, email, phone, card), so the pattern
stage does not mislabel it. Print a narration such as `UPI/412345678901/...`
around the value yourself.

Fonts: `₹` (`rupee` form) prints only in a font that has it. The PDF base
fonts (Helvetica, Times, Courier) do not; with them use `rs`, `inr` or
`plain`.

## Files

`names.py` (name parts), `people.py`, `places.py` (address parts),
`addresses.py`, `orgs.py`, `ids.py`, `checks.py` (the ported pack checks),
`values.py` (amounts, dates, words, reference numbers, cards), `selftest.py`.
