# Why a Pseudonymise is still refused on scanned text

A measurement after phase 7's slice S7 (pull request 163), 16 December 2026. Nothing in the product
was changed; this branch is not for merging.

## In short

- **S7's 33 refusals reproduce exactly**: 2, 8, 11 and 12 values on the level, 2°, 5° and phone
  sets, every one `stand-in-missing`; Redact refused none; per document 5.3%, 15.8%, 23.7% and 21.1%.
- **All 33 have one cause.** The value was written as **two or more stand-ins**, and the letters of
  one stand-in reach the box of another. The rule that fires is always **"other ink"**, and every
  letter it names is a letter of one of **our own stand-ins**. "No letter left" and "stray letter"
  fire on none of them.
- **None protects anything real.** In all 33 the stand-ins were written, the same value in Redact
  was written, the page holds no letter but the stand-ins, and the outside checker finds none of
  the value's words in the written file. They are false alarms as far as the value is concerned.
  In 9 of them the two stand-ins' letters truly touch or overlap, so the stand-ins are hard to read;
  in the other 24 only the boxes overlap and the letters stand clear of each other.
- **Why a value gets two stand-ins.** OCR reads the value's pieces apart: in its reading order
  another word comes between them (a label of the next column, an account number beside the
  address). Each piece then gets its own stand-in, written on its own line. A value written as one
  stand-in was **never** refused (2,609 values); one written as two or more was refused **33 times
  in 112** (29%).
- **Why the stand-ins meet.** A stand-in on a scan is written at the height of OCR's word box
  (T36), and its box is as tall as that word box. PaddleOCR's word boxes are about as tall as the
  distance from one line to the next (the line pitch is 0.54 to 0.97 of the size, median 0.85).
  So the box of a stand-in on one line overlaps the box of the stand-in on the next, and the
  capitals of the lower stand-in reach into the strip the upper box keeps below its baseline for
  its underscore.
- **When the app writes a whole document,** stand-ins of different values on adjacent lines meet
  in the same way. Written all at once, a page's values refuse 7.9%, 18.4%, 34.2% and 34.2% of
  documents, more than the 5.3 to 23.7% of the measure that writes each value alone. Every one of
  those refusals is also "other ink" on another stand-in's letters.
- **The change I would look at first:** let "other ink" leave out the letters of the page's other
  stand-ins, which the check already tells apart (`writtenLetters`). It clears all 33, and every
  refusal of the whole-page measure, and it cannot let a letter of a value stay. What it lets
  through is stand-ins that touch each other. If touching stand-ins should still refuse, a stricter
  form clears the 24 whose letters stand clear and keeps the 9 refused. **The second:** write a
  stand-in on a scan a little smaller than the word box; that changes how it looks and would clear
  about 27 of the 33 by itself.

## How it was measured

- **The same run as S7's measure.** `tests/parity/refusal-causes.test.ts` (this branch) is
  `tests/parity/refusals.test.ts` with recording added: the same four sets, the same pages (every
  third document, 67/67/67/66 pages), the same 681/681/681/678 values, each value written alone in
  Redact and in Pseudonymise through the PDF worker's handler (`prepare`, the OCR layer step with
  the probes' PaddleOCR words, `open`, `apply`), each piece of a value (its marked words joined
  where only white space lies between them) given a stand-in of its own, as S7's measure does.
- **What the check saw: logged from the check itself.** On this branch `engine/pdf/write/check.ts`
  has a listener, `setStandInProbe`, called just before `missingStandIn`. It gets a list built with
  the very tests `missingStandIn` uses (the same `inStandIn`, `reachesStandIn`, `writtenLetters`,
  `oneOf`, `layer`), but it notes every letter each of the three clauses would fire on, in every
  stretch, instead of stopping at the first. It also gets what `missingStandIn` returned; in all
  2,721 values the two agree (a refused value has findings, a written one has none). From that the
  test records the stand-ins' leaning boxes, line boxes and removal areas, each stand-in letter's
  box and ink box, and for each named letter how far it reaches into the box, and draws the page
  before and after writing.
- **Pictures** were drawn from those drawings and the recorded geometry
  (`phase-7-research/pseudonymise-refusals/pictures.py`).
- **Two things were not read from the check** and are worked out from the recorded geometry
  (`phase-7-research/pseudonymise-refusals/analyse.py`): whether two stand-ins' letters truly touch,
  from the glyph boxes of Helvetica (the font stand-ins are written in), and how many refusals each
  possible change would clear. The geometric model agrees with the check on all 33 refused values
  and on 78 of the 79 written values that have two or more stand-ins (on the 79th it fires by
  0.26 pt where the check did not). Counts from it are marked "about".
- **The outside checker** (`tests/oracle`) judged the 33 written files, saved before the check
  refused them, with `absent` (each piece of the value and each of its words of three or more
  letters or digits), `metadata` and `structure`: all 33 pass. Given the input instead, `absent`
  fails on all 33, so it does see the value when it is there. The date of birth (table row 19) is
  judged by its piece "5 0 2" only: its other pieces are one or two digits, which the stand-ins
  themselves and the picture's bytes hold by chance.
- **Data.** As S7 did, through a scratch folder of links, `~/redactorator-scratch/pseudonymise-refusals/data`
  (`ocr/probe7`, `ocr/probe8`, `ocr/sets` linked to `~/redactorator-data/phase-7`), with its own
  `runs/`. Nothing was written into the owner's data folder. S7's measure itself, unchanged, was run once
  too (started before the recording was added), into that folder: 2, 8, 11 and 12 refused, the
  same document shares.

## What the check saw: the 33

Every value below: the first rule to fire is "other ink", and no other rule fires; every letter
named is a letter of another stand-in of the same value (none is a letter of our OCR layer, and
none is a letter the page had before); every stand-in was written; the same value in Redact was
written. Columns:

- **Stand-ins:** how many pieces, so how many stand-ins, the value was written as.
- **Tilt:** the line's lean, from OCR's box of the value's first word.
- **Next word before / after:** along the line, to the nearest other word on the same OCR line;
  "–" for none. In none of the 33 does the stand-in run into a word beside it.
- **Line pitch ÷ size:** the distance between the two stand-ins' baselines over the stand-in's
  size (the word box's height). Below about 0.84 the capitals of the lower one reach as low as the
  upper one's underscore, even on a level line.
- **Letters named:** how many letters "other ink" named.
- **Reach into the other box:** how far, in points, the deepest named letter's ink box (as the rule
  reads it: from the baseline up to 0.7 of the size, as an upright box) reaches into the other
  stand-in's leaning box.
- **Ink gap:** the least gap between the two stand-ins' true letters (Helvetica's glyph boxes), in
  points; below zero they overlap.
- **Cause:** see the next section.

| # | Set | Page | Value | Text (one piece a stand-in) | Stand-ins | Tilt (°) | Next word before / after on the line (pt) | Line pitch ÷ size | Letters named | Reach into the other box (pt) | Ink gap (pt) | Cause |
| --: | --- | --- | --- | --- | --: | --: | --- | --: | --: | --: | --: | --- |
| 1 | level | `in-form124-01-p0` | 2 (name) | Shri Pawan / Dhawan | 2 | 0.54 | – / – | 0.82 | 8 | 0.86 | 0.49 | A1 |
| 2 | level | `in-form26-01-p3` | 6 (name) | Chintalapudi / Rama Krishna | 2 | 0 | – / – | 0.83 | 8 | 0.99 | 0.67 | A1 |
| 3 | 2° | `in-form124-01-p0` | 0 (address) | Shop No. 9, Phase II, / Dehradun, / 248095 | 3 | 3.12 | – / – | 0.74 | 13 | 1.94 | -1.29 | A2 |
| 4 | 2° | `in-form12bb-02-p0` | 4 (address) | #87, RAJHANS NIWAS, SECTOR / 33, FARIDABAD, 121-022 | 2 | -2.01 | – / – | 0.94 | 8 | 0.27 | 0.83 | A1 |
| 5 | 2° | `in-form12bb-02-p0` | 6 (address) | PLOT NO. 103, 7TH BLOCK, / GURUGRAM-122-038 | 2 | -1.45 | – / – | 0.86 | 8 | 0.61 | 0.54 | A1 |
| 6 | 2° | `in-form12bb-02-p1` | 0 (name) | FATIMA CHAUDHARY / .....ter | 2 | 2.29 | – / – | 0.72 | 14 | 2.12 | -1.18 | A2 |
| 7 | 2° | `in-form15h-02-p2` | 1 (address) | B-409, VIJAY EXTENSION, THRISSUR, / KERALA - 680-069 | 2 | -1.51 | – / – | 0.8 | 8 | 0.86 | 0.49 | A1 |
| 8 | 2° | `in-form26-01-p3` | 6 (name) | Chintalapudi / Rama Krishna | 2 | 2.26 | – / – | 0.78 | 7 | 1.58 | -0.42 | A2 |
| 9 | 2° | `in-form26as-02-p1` | 0 (name) | LOPAMUDRA / JENA | 2 | 2.26 | – / – | 0.92 | 7 | 0.27 | 1.14 | A1 |
| 10 | 2° | `in-form3ca-01-p0` | 2 (address) | H.No. 2-2-469/8/G, Swastik Bhavan, Rajiv Gandhi Salai, Shivaji Park, / Hyderabad-500058, Telangana | 2 | -2.03 | – / – | 0.76 | 8 | 1.5 | 0.49 | A1 |
| 11 | 5° | `in-bank-statement-01-p0` | 1 (address) | No. 66, Om Residency, Shivaji Enclave, / Tirupati-517 008, Andhra Pradesh | 2 | -4.73 | – / – | 0.92 | 8 | 0.96 | 0.64 | A1 |
| 12 | 5° | `in-bank-statement-04-p0` | 1 (address) | E-1402, Ashirwad Arcade, Anna Colony, / Tiruchirappalli 620087, Tamil Nadu | 2 | -4.41 | – / – | 0.97 | 8 | 0.74 | 1.67 | A1 |
| 13 | 5° | `in-form12bb-02-p0` | 4 (address) | #87, RAJHANS NIWAS, SECTOR / 33, FARIDABAD, 121-022 | 2 | -4.73 | – / – | 0.87 | 8 | 0.98 | 0.42 | A1 |
| 14 | 5° | `in-form12bb-02-p0` | 6 (address) | PLOT NO. 103, 7TH BLOCK, / GURUGRAM-122-038 | 2 | -4.9 | – / – | 0.83 | 8 | 1.11 | 0.45 | A1 |
| 15 | 5° | `in-form15h-02-p2` | 1 (address) | B-409, VIJAY EXTENSION, THRISSUR, / KERALA - 680-069 | 2 | 5.15 | – / – | 0.85 | 8 | 1.19 | 0.37 | A1 |
| 16 | 5° | `in-form26-01-p3` | 6 (name) | Chintalapudi / Rama Krishna | 2 | -4.4 | – / – | 0.75 | 13 | 1.86 | -0.53 | A2 |
| 17 | 5° | `in-form3ca-01-p0` | 1 (name) | Shri Kolli Naga Raju. / S. | 2 | -4.97 | – / – | 0.13 | 1 | 0.63 | -8.71 | B1 |
| 18 | 5° | `in-form3ca-01-p0` | 2 (address) | H.No. 2-2-469/8/G, Swastik Bhavan, Rajiv Gandhi Salai, Shivaji Park, / Hyderabad-500058, Telangana | 2 | -4.88 | – / – | 0.92 | 8 | 0.68 | 1.52 | A1 |
| 19 | 5° | `in-form60-02-p0` | 6 (date-of-birth) | 2 / 0 2 / 1 9 / 5 0 2 | 4 | 23.2 | – / – | 0.02 | 1 | 1.76 | 0.93 | B2 |
| 20 | 5° | `in-gst-registration-01-p0` | 2 (address) | #85, Silver Oak Kunj, Opp. Jama Masjid, Krishna Nagar, / Mangaluru - 575001, Karnataka | 2 | -4.43 | – / – | 0.94 | 3 | 0.08 | 2.04 | A1 |
| 21 | 5° | `us-w2-03-p0` | 5 (address) | 14072 HILL DR / ALBUQUERQUE, NM 87129-2707 | 2 | -5.37 | – / – | 0.95 | 6 | 0.23 | 1.56 | A1 |
| 22 | phone | `in-bank-statement-01-p0` | 3 (address) | D.No. 4-110-1842/A, Shiv Kripa Co-op Housing Society, / Beside Old Bus Depot, / Tirupati-517 501, Andhra Pradesh | 3 | 2 | – / – | 0.91 | 8 | 0.38 | 1.17 | A1 |
| 23 | phone | `in-form124-01-p0` | 0 (address) | Shop No. 9, / Phase II, / Dehradun, 2418095 | 3 | -0.59 | – / – | 0.54 | 17 | 1.31 | -1.51 | A2 |
| 24 | phone | `in-form124-01-p0` | 2 (name) | Shri Pawan / Dhawan | 2 | 0 | – / – | 0.75 | 16 | 1.66 | -0.99 | A2 |
| 25 | phone | `in-form124-01-p0` | 6 (address) | *8, Kamla Nagar, Dehradun, / Uttarakhand - 248 040 | 2 | -0.63 | – / – | 0.89 | 8 | 0.53 | 0.91 | A1 |
| 26 | phone | `in-form124-01-p0` | 9 (address) | Village Sultanabad, District / Dehradun-248093, Uttarakhand | 2 | -0.86 | – / – | 0.87 | 8 | 0.52 | 0.4 | A1 |
| 27 | phone | `in-form12bb-02-p0` | 6 (address) | PLOT NO. 103, 7TH BLOCK. / GURUGRAM-122-038 | 2 | -1.27 | – / – | 0.77 | 8 | 1.21 | -0.05 | A2 |
| 28 | phone | `in-form15h-02-p2` | 1 (address) | B-409, VIJAY EXTENSION, THRISSUR, / KERALA - 680-069 | 2 | -0.28 | – / – | 0.83 | 8 | 0.21 | 0.91 | A1 |
| 29 | phone | `in-form26-01-p3` | 6 (name) | Chintalapudi / Rama Krishna | 2 | 1.79 | – / – | 0.71 | 8 | 1.55 | -0.52 | A2 |
| 30 | phone | `in-form26as-02-p1` | 0 (name) | LOPAMUDRA / JENA | 2 | -3.52 | – / – | 0.95 | 8 | 1.21 | 0.18 | A1 |
| 31 | phone | `in-form3ca-01-p0` | 2 (address) | H.No. 2-2-469/8/G, Swastik Bhavan, Rajiv Gandhi Salai, Shivaji Park, / Hyderabad-500058, Telangana | 2 | 1.52 | – / – | 0.83 | 8 | 1.58 | 1.19 | A1 |
| 32 | phone | `us-w2-03-p0` | 1 (address) | 18083 PLEASANT DR / AMES, IA 50007 | 2 | 3.92 | – / – | 0.96 | 7 | 0.25 | 1.08 | A1 |
| 33 | phone | `us-w2-03-p0` | 5 (address) | 14072 HILL DR / ALBUQUERQUE, NM 87129-2707 | 2 | 3.84 | – / – | 0.96 | 6 | 0.17 | 1.21 | A1 |

The texts are of the program-made forms the probes used (`docs/designs/model-stage.md`'s synthetic
documents). Every value's pieces lie on lines one above the other except rows 17 and 19.

## The causes

Every one of the 33 starts the same way: OCR reads a value's pieces apart, with another word between
them in its reading order, so the value is written as two or more stand-ins. Which stand-ins then
meet, and how, sorts them into four groups.

| Cause | Level | 2° | 5° | Phone | All | Protects something real? |
| --- | --: | --: | --: | --: | --: | --- |
| **A1.** Stand-ins on lines one above the other; only their boxes overlap, the letters stand clear | 2 | 5 | 8 | 8 | **23** | No: false alarm, the file is clean and both stand-ins read |
| **A2.** Stand-ins on lines one above the other; their letters truly touch or overlap | 0 | 3 | 1 | 4 | **8** | No leak; the two stand-ins touch and are harder to read |
| **B1.** OCR read the same ink twice, so a second stand-in is written on top of the first | 0 | 0 | 1 | 0 | **1** | No leak; the second stand-in is squeezed to a smudge over the first |
| **B2.** A one-digit OCR word leans 23°, so its stand-in runs off the line into the next stand-in's box | 0 | 0 | 1 | 0 | **1** | No leak; the letters stand clear, but the stand-in runs askew across the form |
| | **2** | **8** | **11** | **12** | **33** | |

Pictures of all 33 are in `~/redactorator-scratch/pseudonymise-refusals/pictures/`, one file a
value, named `<set>__<page>__v<value>.png`. Each has the scan on the left, with OCR's word boxes
(grey, the value's in blue), the padded regions (orange), each stand-in's leaning box (green, a
second one teal) and the letters the rule named (their box in red, the ink box the rule reads
filled in pink); on the right the written file before the check refused it, with the same boxes.

### A. Two stand-ins on lines one above the other (31)

Typical picture: `s1-t5__in-bank-statement-01-p0__v1.png` (row 11). The address "No. 66, Om
Residency, Shivaji Enclave, / Tirupati-517 008, Andhra Pradesh" is two lines on the scan. In OCR's
reading order the account number "66647951843" comes between them, so the address is written as
PERSON_1 on its first line and PERSON_2 on its second. The second stand-in's capitals, read as
upright boxes from the baseline up to 0.7 of the size, reach 0.96 pt into the bottom strip of
PERSON_1's box, so all 8 of PERSON_2's letters count as "other ink" for PERSON_1. On the written
side the two stand-ins sit close but apart: their letters are 0.64 pt clear of each other.

Why they meet:

- **A stand-in on a scan is as tall as OCR's word box.** T36 writes it at the word box's height,
  and the check reads it in a box from 0.25 of that size below its baseline to 0.75 above. The
  original type is smaller than the word box, so the stand-in is written larger than the letters
  it replaces.
- **Word boxes are about as tall as the line pitch.** For these 31 the distance between the two
  baselines is 0.54 to 0.97 of the size (median 0.85). So the two stand-ins' boxes overlap or
  touch before any letter is drawn.
- **The lower stand-in's capitals reach into the upper box's lowest quarter.** The upper box keeps
  0.25 of the size below its baseline, for its underscore, which really reaches 0.125. The lower
  stand-in's capitals reach 0.72 of the size above their baseline. With the baselines 0.85 of the
  size apart, the capitals end 0.13 below the upper baseline, inside the box, and just clear of
  the underscore.
- **The tilt adds a little.** The rule reads a letter's ink as an upright box, which on a tilted
  line is larger than the letter. Read leaning with its line instead, 5 of the 31 would be clear.
  The tilt is not the main cause: two of the 31 are on lines with no tilt at all.

**A1 (23): only the boxes overlap.** The letters are 0.18 to 2.04 pt apart (median 0.83). The
written file is clean and both stand-ins can be read. A false alarm.

**A2 (8): the letters touch.** Where the baselines are less than about 0.84 of the size apart, the
lower stand-in's capitals reach the upper one's underscore or round letters. Typical picture:
`s2-phone__in-form124-01-p0__v2.png` (row 24): "Shri Pawan / Dhawan" written as PERSON_1 over
PERSON_2, 0.75 of the size apart; the tops of PERSON_2's capitals meet the bottoms of PERSON_1's
letters, overlapping by up to 0.99 pt. Nothing of the value is left (the outside checker agrees),
but the stand-ins are harder to read. Not a leak.

### B. Two stand-ins on one line (2)

**B1 (1): OCR read the same ink twice.** `s1-t5__in-form3ca-01-p0__v1.png` (row 17). OCR read
"Shri Kolli Naga Raju." and, a second time, the "S" of "Shri" as a word of its own on another
line of its reading order, its box lying over "Shri". The value covers both, so PERSON_2 is
written at that second "S", squeezed into its 6.6 pt, on top of the start of PERSON_1. The inks
overlap by 8.7 pt. Nothing of the value is left; PERSON_2 cannot be read.

**B2 (1): a one-digit word that leans 23°.** `s1-t5__in-form60-02-p0__v6.png` (row 19). A date of
birth in a row of boxes, one digit a box; OCR read each digit as a word, and gave one "2" a box
that leans 23°, where the page leans 5°. The piece that starts with that digit takes its
stand-in along the 23° line, as T36 writes any OCR run along its own word's lean. PERSON_4 runs
down across the boxes and its "O" reaches PERSON_2's box. The inks stand 0.9 pt apart. Nothing of
the value is left, but the stand-in runs askew across the form.

### The causes the brief named that did not occur

None of the 33 is any of these, and the record shows why:

- **A neighbouring word's ink reaches the stand-in:** the pages hold no text but our OCR layer,
  which the writer takes out whole before the check (T34). The check sees no neighbour's letter at
  all: on every one of the 2,721 values, the only letters left on the page are the stand-ins.
- **The stand-in is longer than the name and runs into the next word:** same reason; and the room
  stops one word space before the next kept letter, removal or stand-in.
- **OCR's box for the value was too small, so a letter of the value lies outside it:** a letter
  left behind would be a letter of our layer, judged by its own rule (`layerLeft`, `check-failed`)
  before the stand-in's, and none was; "no letter left" fired on none; the outside checker finds
  none of the values' words.
- **A letter of our own layer that a relaxation should have covered:** no letter named is one of
  our layer's.
- **The tilt on an upright box:** it adds to cause A, but alone it would clear 5 of the 33.

## How near the written values came

- **Values written as one stand-in (2,609)** cannot meet "other ink" or "stray letter" here: the
  page holds no other letter. Each stand-in letter's centre lies inside its own box by at least
  0.34 pt; 70 of the 22,864 stand-in letters are within 1 pt of their box's edge, all at its end
  along the line.
- **Values written as two or more stand-ins (112)**, by set: 22, 21, 37 and 32; refused 2, 8, 11 and
  12 of them (9%, 38%, 30%, 38%). Of the 79 written, about 15 came within 0.5 pt of firing, by the
  geometric model; the nearest stayed about 0.01 pt clear. The tilted and phone sets refuse more mainly because OCR splits more values
  there (37 and 32, against 22 on level pages).
- **"No letter left"** found no letter the page had before on any value: the only letters after
  writing are the stand-ins.

## When every value of a page is written at once

The measure above writes each value alone. The app writes all of a document's values in one file,
so stand-ins of different values on adjacent lines can meet too. The same pages were written with
all their values marked at once, one stand-in a piece (pieces of different values with only white
space between them are joined, which the app would keep as two stand-ins: a small difference).

| Set | Pages refused, Pseudonymise | Documents refused | Values alone (S7), documents | Redact, pages refused |
| --- | --: | --: | --: | --: |
| Level | 3 of 67 | 3 of 38 (7.9%) | 5.3% | 0 |
| 2° | 8 of 67 | 7 of 38 (18.4%) | 15.8% | 0 |
| 5° | 14 of 67 | 13 of 38 (34.2%) | 23.7% | 0 |
| Phone | 13 of 66 | 13 of 38 (34.2%) | 21.1% | 0 |

Every refusal here, too, is "other ink" fired on letters of another of our stand-ins, and no other
rule.

## What could be done

Counts are of the 33, and of the 38 pages refused when written all at once. "About" marks a count
from the geometric model rather than from the check's own record. None of these was built.

| # | Change | Rule it touches | What it could let through | Clears of the 33 | Whole-page refusals cleared | Safe? |
| --- | --- | --- | --- | --: | --: | --- |
| 1 | **"Other ink" leaves out the letters of the page's other stand-ins**, told as the check already tells a stand-in's own letters (`writtenLetters`: the run that starts at the origin the writer gave it and spells it) | "Other ink" | Stand-ins that touch or lie over each other (9 of the 33: A2 and B1) and one that runs askew over another (B2). No letter of a value: the letters left out are the ones the writer placed, found where it placed them spelling what it wrote; "no letter left" still looks inside every stand-in's box and the value's removal areas, and our layer's letters keep their own rule | **33** (exact) | **38 of 38** (exact) | Safe |
| 1b | As 1, but only where the two stand-ins' letters do not truly overlap, judged by Helvetica's glyph boxes (we write the font, so its boxes are known) | "Other ink" | Stand-ins whose boxes overlap but whose letters stand clear | about **24** (A1 and B2); A2 and B1 stay refused | not measured | Safe |
| 2 | Read a letter's ink as a box that leans with its line, not an upright one | "Other ink", "stray letter" (its ink test) | Ink that only the upright box's corners reached | about **5** | not measured | Safe for the value; small gain |
| 3 | The stand-in's leaning box reaches 0.15 of the size below its baseline, not 0.25 (the underscore reaches 0.125); with 2 as well | All three: each reads this box | A letter centred in the strip 0.15 to 0.25 below a stand-in's baseline would no longer count as inside the box for "no letter left". I could not make a value's letter stay through it: on a scan the value's letters are our layer's, judged by their own rule, and a typed letter of the value is still caught in its own removal area. But it narrows the rule T35 kept on purpose, and I would take it only with a fixture that tries | about **15**; with 2, about **20** | not measured | Not unsafe as far as I can see; narrows "no letter left" |
| 4 | Write a stand-in on a scan smaller than the word box, for example at 0.8 of its height, about the same baseline | None in the check; the writer (T36) | Nothing new for the check. It changes how stand-ins look, their room and when they are squeezed; a change to the writer needs a leak fixture (AGENTS.md) | about **27** | not measured | Safe |
| 5 | Take a one-letter OCR word's lean from its line (its neighbours), not from its own box | The writer's choice of direction | Nothing new for the check | **1** (B2) | not measured | Safe |
| 6 | Write one stand-in a value even when OCR splits it, the other pieces deleted with nothing in their place | How marks become stretches | In the app, OCR-split pieces are separate marks, and stand-ins of different values meet the same way (the whole-page table), so it would not clear the general case | 31 in this measure | few | Safe, but does not fit the app |

What I would look at first:

1. **Change 1**, or **1b** if stand-ins that touch should still be refused. It is the only change
   that clears the refusals of a whole document as the app writes it, it is exact rather than
   estimated, and it leaves the rule's real work, a letter that is not ours reaching a stand-in,
   untouched. It does not stop stand-ins from touching; that is a matter of how they look, which
   T35 already lets be for a stand-in that is squeezed or hidden.
2. **Change 4**, for how stand-ins look on scans: they are now written larger than the letters they
   replace, which is what makes adjacent ones meet. With 1, it would also make the 9 that touch
   readable.

## Limits

- The pages hold no text but our OCR layer. On a scan with typed text over it (a stamp, a form
  filled in by a program over a scanned page), "other ink" also guards the neighbours' letters, and
  other causes could appear that this measure cannot show. Change 1 leaves that work alone: it
  leaves out only our stand-ins' letters.
- Each piece is written as `PERSON_n` whatever the value's kind, as S7's measure does; the app's
  stand-ins for addresses and dates have other names and lengths.
- The pixels: the check's picture rule, which runs before the stand-in's, passed on all 33 (the
  padded regions are blank), and the regions are the ones Redact uses, which was written for every
  value. The outside checker's `ink` was not run.
- The true-ink gaps use Helvetica's glyph bounding boxes, not the drawn pixels.

## Where things are

- Branch `claude/affectionate-sammet-11cba6`: this report; the recording in
  `engine/pdf/write/check.ts` (`setStandInProbe`) and `tests/parity/refusal-causes.test.ts` (with
  `vitest.config.ts` including it); the scripts in `phase-7-research/pseudonymise-refusals/`
  (`analyse.py`, `pictures.py`, `oracle_specs.py`, `brief.py`). Run with
  `REDACTORATOR_DATA=<scratch>/data PARITY=1 CAUSES_OUT=<folder> pnpm exec vitest run tests/parity/refusal-causes.test.ts`
  (`CAUSES_SETS`, `CAUSES_STEMS`, `CAUSES_SAVE`, `CAUSES_PAGE` narrow or extend it).
- Outside the repository, `~/redactorator-scratch/pseudonymise-refusals/`:
  - `pictures/`: the 33 pictures;
  - `out/full/<set>.jsonl`: every value's record (what each clause saw, the stand-ins' geometry);
    `out/page/page-<set>.jsonl`: the whole-page measure; `out/refused-full.json`: the 33 with the
    model's numbers; `out/saved/`: the 33 written files and their inputs; `out/specs/` and
    `out/oracle.txt`: the outside checker's specs and verdicts;
  - `data/`: the links to the probes' data, and `runs/parity-refusals/measures.json` from S7's
    unchanged measure.
