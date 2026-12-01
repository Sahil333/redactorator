# Facts about MuPDF.js (slice S0b)

Six facts about the repo's MuPDF.js build that Phase 5 relies on
(`docs/designs/pseudonyms-and-restore.md`, Detailed Implementation Plan,
section 1, "S0b's six questions"). The build is MuPDF.js 1.28.6 with the five
patches in `vendor/mupdf/`. Observed on 1 December 2026.

`engine/pdf/mupdfFacts.test.ts` asserts every answer below, so `pnpm test`
fails if a new build changes one. Question 1 is also answered by a recorded run
of pdfminer and PDFium:

```
pnpm build:tools && node tools/.build/font-facts.mjs
uv run --project tests/oracle python tests/oracle/font_facts.py <the folder it printed>
```

**Three answers are bad: 1 (in part), 4 and 6.** The owner decided each on
1 December 2026; the decisions are under each answer. By the stop rule, S3
waited for question 4's decision, and S6 for those of questions 1 and 6.

| # | Question | Answer | Good or bad | Feeds |
| --- | --- | --- | --- | --- |
| 1 | Which fonts can be loaded by name, which scripts can each write, does text written with one read back exactly? | 18 names load: the 14 standard PDF fonts (the 12 text faces are the Nimbus fonts) and `zh-Hans`, `zh-Hant`, `ja`, `ko` (all four load Droid Sans Fallback). Latin with accents, Greek, Cyrillic, Chinese, Japanese and Korean have a font. **Devanagari, Arabic and Hebrew have none.** Text written with an embedded font reads back exactly: in MuPDF with every face, and in pdfminer and PDFium with the regular faces and Droid Sans Fallback, the ones they were given | **Bad in part:** three scripts have no font | S6, D9 |
| 2 | Does MuPDF.js give the fill colour of each character? | Yes, as RGB from 0 to 1, in steps of 1/255. Grey and CMYK are converted to RGB | Good | S3 |
| 3 | Does a redaction for image pixels only blank the pixels under its area, leave the rest of the image, and leave every drawing? | Yes. Every pixel the area touches, even in part, turns white; no other pixel changes; every drawing stays | Good | S3, step 7 |
| 4 | Which characters does a redaction for text only remove at a box's edge? | Covered whole: removed. Centre only: removed. Edge only: removed when the box reaches more than a tenth of the character's width or height into the character's box, kept otherwise. The ink plays no part | **Bad:** it is not the rule the design and the app's check assume | S3, steps 3 and 5, rule 4 |
| 5 | Does saving one document twice give the same page content streams and image pixels? | Yes. The two files differ only in the second string of the trailer's `/ID` | Good | S1, G3 (D19) |
| 6 | Does applying redactions on a page also apply the Redact annotations the file already held? | **Yes** | **Bad** | S6 |

## 1. Fonts inside the build

**Answer.** `new mupdf.Font(name)` loads 18 names:

- The 14 standard PDF fonts: `Helvetica`, `Helvetica-Bold`,
  `Helvetica-Oblique`, `Helvetica-BoldOblique`, `Times-Roman`, `Times-Bold`,
  `Times-Italic`, `Times-BoldItalic`, `Courier`, `Courier-Bold`,
  `Courier-Oblique`, `Courier-BoldOblique`, `Symbol` and `ZapfDingbats`. The
  12 text faces are the URW Nimbus fonts (Nimbus Sans, Nimbus Roman and
  Nimbus Mono PS), whose names the build's binary holds.
- `zh-Hans`, `zh-Hant`, `ja` and `ko`. All four load the same font, which
  MuPDF names "Droid Sans Fallback Regular".

No other name loads. `Noto Sans`, `Noto Serif`, `Charis SIL`,
`Droid Sans Fallback`, `Nimbus Sans` and `Arial` each throw "cannot find
builtin font with name".

Which scripts each font writes: a font writes a script when it has a glyph for
every character of that script's sample, a synthetic name or two (the samples
are in the test and in `tools/font-facts/write.ts`). This tests the samples, not
every character of a script.

| Script | Helvetica, Times, Courier (all 12 faces) | Droid Sans Fallback | Symbol, ZapfDingbats |
| --- | --- | --- | --- |
| Latin with accents | yes | yes | no |
| Greek | yes | yes | no |
| Cyrillic | yes | yes | no |
| Chinese (simplified) | no | yes | no |
| Chinese (traditional) | no | yes | no |
| Japanese | no | yes | no |
| Korean | no | yes | no |
| Devanagari | no | no | no |
| Arabic | no | no | no |
| Hebrew | no | no | no |

**Covered:** Latin with accents, Greek, Cyrillic, Chinese (simplified and
traditional), Japanese, Korean. **Not covered:** Devanagari, Arabic, Hebrew.
No font of the build has a glyph for them.

**Font names for D9**, one font of the build for each covered script, with the
plain sans font for Latin. Helvetica (Nimbus Sans) is the build's plain sans
font and writes Latin, Greek and Cyrillic, so it is named for all three. Droid
Sans Fallback writes those three too, and is the only font that writes Chinese,
Japanese and Korean.

| Script | Name to load | What MuPDF calls it |
| --- | --- | --- |
| Latin with accents | `Helvetica` | Helvetica (Nimbus Sans) |
| Greek | `Helvetica` | Helvetica (Nimbus Sans) |
| Cyrillic | `Helvetica` | Helvetica (Nimbus Sans) |
| Chinese (simplified) | `zh-Hans` | Droid Sans Fallback Regular |
| Chinese (traditional) | `zh-Hant` | Droid Sans Fallback Regular |
| Japanese | `ja` | Droid Sans Fallback Regular |
| Korean | `ko` | Droid Sans Fallback Regular |
| Devanagari, Arabic, Hebrew | none | — |

**Reading back.** Two ways of writing were tried.

- **Embedded:** the font added with `document.addFont(font)`, which writes a
  Type0 font with `Identity-H` encoding and a ToUnicode map; the string is the
  glyph numbers from `font.encodeCharacter`, two bytes each; then
  `document.subsetFonts()`. Every font and script it covers reads back exactly
  in MuPDF. Helvetica, Times-Roman, Courier and Droid Sans Fallback, the faces
  pdfminer and PDFium were given, read back exactly in both too; the bold and
  italic faces were not given to them. A file holds 8.9 to 12.6 KB.
- **CJK, not embedded:** the font added with `document.addCJKFont(font, lang)`,
  which names a font the reader must supply and a UTF-16 CMap of one CJK
  ordering; the string is UTF-16. Each of Chinese (simplified and traditional),
  Japanese and Korean, written with its own language, reads back exactly in
  pdfminer and PDFium. MuPDF read it back exactly too while exploring; no test
  records that. A file holds about 1 KB. Only the text read back was checked,
  not how a reader draws a font it must supply.

**How it was observed.** `mupdfFacts.test.ts`, "1. Fonts inside the build":
each name loads and writes exactly the scripts in the table above; the other
names throw; no font writes Devanagari, Arabic or Hebrew; and every font and
script it covers, written embedded as above, saved and opened again, reads back
exactly in MuPDF (64 cases). `tools/font-facts/write.ts` wrote one file for each
regular face and script, embedded, and one for each CJK script, not embedded,
with other synthetic samples. `tests/oracle/font_facts.py` read them with
pdfminer.six 20260107 and pypdfium2 5.15.2. Its output:

| Font name | MuPDF loads | Script | Method | Bytes | pdfminer | PDFium |
| --- | --- | --- | --- | --- | --- | --- |
| Helvetica | Helvetica | latin | embedded | 11736 | exact | exact |
| Helvetica | Helvetica | greek | embedded | 10937 | exact | exact |
| Helvetica | Helvetica | cyrillic | embedded | 11354 | exact | exact |
| Times-Roman | Times-Roman | latin | embedded | 12533 | exact | exact |
| Times-Roman | Times-Roman | greek | embedded | 11490 | exact | exact |
| Times-Roman | Times-Roman | cyrillic | embedded | 11860 | exact | exact |
| Courier | Courier | latin | embedded | 9815 | exact | exact |
| Courier | Courier | greek | embedded | 8884 | exact | exact |
| Courier | Courier | cyrillic | embedded | 9327 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | latin | embedded | 9780 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | greek | embedded | 9237 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | cyrillic | embedded | 9311 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | chinese-simplified | embedded | 9256 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | chinese-traditional | embedded | 9540 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | japanese | embedded | 9508 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | korean | embedded | 9175 | exact | exact |
| zh-Hans | Droid Sans Fallback Regular | chinese-simplified | cjk | 1078 | exact | exact |
| zh-Hant | Droid Sans Fallback Regular | chinese-traditional | cjk | 1088 | exact | exact |
| ja | Droid Sans Fallback Regular | japanese | cjk | 1107 | exact | exact |
| ko | Droid Sans Fallback Regular | korean | cjk | 1095 | exact | exact |

Two things seen while exploring, not recorded by a test or the run above: the
not-embedded way loses characters outside its ordering in pdfminer (Latin
accents and Greek accents written as `zh-Hans`, Korean written as `zh-Hans`);
and Droid Sans Fallback embedded without `subsetFonts()` makes a file of about
1.7 MB.

**Bad in part.** Devanagari, Arabic and Hebrew have no font in the build. The
design's table already says what follows: a script with no font is not restored
in a PDF, its stand-ins stay, and that is accepted (P8).

**Owner's decision** (1 December 2026): "Acceptable". A value in Devanagari,
Arabic or Hebrew is not restored into a PDF and stays as its stand-in, as
proposal P8 of the design says; restore of text is not affected.

## 2. The colour of each character

**Answer.** Yes. The structured-text walk's `onChar` gives each character's
colour as RGB, each channel from 0 to 1 in steps of 1/255:

- filled text gives its fill colour: `1 0 0 rg` gives (255, 0, 0) in 8 bits,
  `0 0.5 0 rg` gives (0, 128, 0);
- grey and CMYK fills are converted to RGB through colour management, so they
  do not come back as the numbers written: `0.5 g` gives (127, 128, 127), and
  `0 1 1 0 k` gives (237, 28, 36);
- text that is filled and stroked (`2 Tr`) gives its fill colour;
- text that is only stroked (`1 Tr`) gives its stroke colour;
- text that is not drawn (`3 Tr`, and `7 Tr`, clip only) gives black, whatever
  its fill.

**How it was observed.** `mupdfFacts.test.ts`, "2. The colour of each
character": one line written in each of these ways, read with
`toStructuredText("preserve-whitespace")`.

## 3. A redaction applied for image pixels only

**Answer.** Yes, with `applyRedactions(false, REDACT_IMAGE_PIXELS,
REDACT_LINE_ART_NONE, REDACT_TEXT_NONE)`:

- every pixel the area touches turns white, also a pixel the area covers only
  in part;
- no other pixel of the image changes;
- the image is copied for this one placement: the same image drawn elsewhere
  on the page, outside the area, keeps its own pixels;
- every drawing stays, also a filled square and a curve that lie wholly inside
  the area.

**How it was observed.** `mupdfFacts.test.ts`, "3. A redaction applied for
image pixels only": a 10 × 10 grey image drawn twice, 100 points square, with a
square and a curve drawn over the first; an area over the first image's top
row and part of its second, its first five columns and part of its sixth, with
the square and the curve wholly inside it. The test
reads each image's decoded pixels and the page's content after.

## 4. A redaction applied to text only, at a character's edge

**Answer.** With `applyRedactions(false, REDACT_IMAGE_NONE,
REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE)`, MuPDF removes a character when the
area overlaps the character's box made smaller by a tenth of its width at the
left and at the right, and by a tenth of its height at the top and at the
bottom. The character's box is the one structured text gives: its advance
width, and the font's full height. Its ink plays no part.

- A box that covers it whole: removed.
- A box that covers its centre only: removed, on its ink or off it (a box
  inside the hole of an O).
- A box that covers an edge only: removed when it reaches more than a tenth
  into the character's box, also where there is no ink (the blank beside an I);
  kept when it reaches less, also where there is ink (the end of an
  underscore).

**How it was observed.** `mupdfFacts.test.ts`, "4. A redaction applied to text
only, at a character's edge": one 100 pt Helvetica letter per page, an area
given as fractions of the letter's box, and the page read after. Before each
case the test draws the letter at four pixels a point and counts the dark
pixels under the area, so "on its ink" and "off its ink" are measured, not
assumed. A second test puts the edge of an area at 0.09 and at 0.11 of the box
from each of the four sides for I, O and W: kept at 0.09, removed at 0.11. While
exploring, a search for the edge found it at 0.100 of the box on every side for
I and g in Helvetica, M in Courier and W in Times-Roman.

**Why it is bad.** The design's writer counts a character as under a removal's
box "if a removal's box overlaps its ink or holds the centre of its box", the
test the app's own check uses (Technical Plan section 6, step 3; check rule 2
uses the same test through `touched` in `engine/pdf/glyphs.ts`, with the
letter's band from baseline to cap height as its ink). The comment on
`PageGlyph.body` in `engine/pdf/glyphs.ts` and the write path's README say
"MuPDF removes a glyph a redaction overlaps at all, judged on the glyph's ink".
MuPDF's rule differs from that in both directions:

- an area that overlaps a character's ink within the outer tenth of its box
  does not remove it;
- an area that reaches past the outer tenth removes the character although it
  touches no ink.

What follows from the rule, reasoned and not tested here: a deleted area that
reaches more than a tenth into a kept neighbour's box removes the neighbour.
That can happen on lines set closer than about 0.88 of the font size in Helvetica (an ink
band reaching up into the box of the line above) and where letters overlap
through negative spacing. Where the app's test says the neighbour was not
touched, the check refuses the file; where it says it was touched, the
neighbour is gone without a refusal.

This slice changes no code and no comment; `glyphs.ts` and the write path's
README are left as they are for the owner to decide.

**Owner's decision** (1 December 2026): "Leave as is." The writer keeps the
design's rules, and it is an accepted risk that a kept character next to a value
can be removed with no refusal, for example on very closely set lines or where a
comma is tucked under the letter before it. The comments in `engine/pdf/glyphs.ts`
and the write path's README that say MuPDF judges by ink are corrected in slice
S3, which changes that code, not in this slice.

## 5. Saving one document twice

**Answer.** Yes. The same input, written twice through the writer's steps of
today and saved with `garbage=4,compress,encrypt=none`, gives the same page
content streams and the same decoded image pixels, for an image under the area
and one outside it. The two files differ only in the second string of the
trailer's `/ID`, which MuPDF makes new on each save; the first string is the
same in both (while exploring it was the input's own first string).
An input with no `/ID` gives no `/ID`, and the two files are then the same byte
for byte (seen while exploring, not recorded by a test).

**How it was observed.** `mupdfFacts.test.ts`, "5. Saving one document twice":
a page with text, a line and an image drawn twice, saved with an `/ID`; then,
twice from the same bytes: text removed under one area, pixels blanked and
covered line art removed under another, the empty `/Annots` deleted, a box
drawn on top, Info deleted, and a full save. The test compares the page's
content, each image's pixels, the two `/ID` strings, and the two files with the
`/ID` taken out.

## 6. Applying redactions on a page

**Answer.** Yes. `page.applyRedactions(...)` applies every Redact annotation on
the page, also those the file already held, not only the one just added. After
it the page's `/Annots` holds none of them.

**How it was observed.** `mupdfFacts.test.ts`, "6. Applying redactions on a
page": a page of two lines, with a Redact annotation over the first saved into
the file. After the file is opened again, one Redact annotation is added over
the second line and applied with text removal: both lines are gone.

**Why it is bad.** Restore into an AI's PDF (S6) deletes each stand-in with
MuPDF's redaction. On a page whose file holds Redact annotations, applying it
would also delete what those annotations cover, which restore must keep. The
Redact path is not affected: preparation deletes Redact annotations from the
working copy (`engine/pdf/prepare/annotations.ts`). The design's table gives
the plain choice: leave such a page unrestored.

**Owner's decision** (1 December 2026): "Do nothing special". Restore into a
PDF applies the redactions as MuPDF does, so the Redact annotations the AI's PDF
already held are carried out too, and no page is left out for this reason.
