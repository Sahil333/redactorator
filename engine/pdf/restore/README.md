# engine/pdf/restore

## Overview

Restore into a PDF an AI made (docs/designs/pseudonyms-and-restore.md, Technical
Plan, section 7, "A PDF"). Each stand-in of the project found whole on one line
of a page is deleted by MuPDF's redaction, which writes its record's text in its
place through patch 0006 (`vendor/mupdf/README.md`). It runs in the restore
worker only, called by `../restoreFile.ts`.

Then the stand-ins in the values of its text fields and in the addresses of
its links are restored too (decision 57).

The AI's file is not the project's: none of the writer's cleaning and none of
its structure check runs. Its tags, links, form fields, layers, scripts and
actions stay.

## Interface

- `index.ts`: `restorePdf(bytes, records)` returns `{ document, bytes, pages,
  count }`, the restored file kept open for its pages to be drawn, or `{ code,
  message? }`: `encrypted` or `open-failed` with the reader's own sentence
  (`../read.ts:load`), or `restore-failed`.
- `find.ts`: `standInsOn(text, records)`, the stand-ins of a page, matched one
  line at a time with `engine/model/restore.ts:findStandIns`, as offsets into the
  page's text (`../text.ts:readText`).
- `place.ts`: `placeOf(found, page, reading, bounds, font)`, where a value goes
  (`Placed`): its origin, its room, the stand-in's ink as the area to remove, and
  the box it is drawn in; `level(a, b, direction)`.
- `font.ts`: `fontNameFor(value)`, the font of the build a value is written in;
  `advanceIn(name)`, its characters' advances; `codesOf(name, value)`, the value in that font's two-byte codes; and
  `embedded(document, name, values)`, the font embedded as a `ReplacementFont`
  (`../replace.ts`) holding only the values' glyphs.
- `fields.ts`: `fieldsIn(document, records)`, the text fields to restore
  (`FieldValue`: full name, the value it was read with, restored value,
  count); `writeFields(document, fields)`, which sets each value and makes
  the appearance again of each widget still holding the value read, with
  MuPDF; `fieldFailures(restored, fields)`, the fields that fail the
  check.
- `links.ts`: `linksIn(document, records)`, the links to restore
  (`LinkAddress`: page, which URI link of the page, new address, count);
  `writeLinks(document, links)`; `linkFailures(restored, links)`.
- `check.ts`: `failures(original, restored, placed, own)`, the stand-ins that
  fail the check, and `ownRedactions(document, page)`, the areas of the Redact
  annotations the file already held.

## Invariants

- **Only a stand-in whole on one line is restored.** Each line is matched
  alone, so a stand-in split over two lines is never found. One whole on its
  line is restored whatever the next line starts with (`find.ts`, decision
  58). Text shaped like a stand-in that no record has is no match.
- **One font for each script** (D9): Helvetica for Latin, Greek and Cyrillic,
  Droid Sans Fallback for Chinese, Japanese and Korean (Han, kana and Hangul
  count as one script). A value of digits and punctuation alone is written in
  Helvetica. A value with characters of two scripts, of a script with no font
  (Devanagari, Arabic, Hebrew and others), or one its font lacks is not
  restored: its stand-in stays and the count leaves it out (`font.ts`).
- **The font is ours, and small.** Each font is embedded with its map back to
  Unicode, subset in a scratch document to the values' glyphs and copied in, so
  nothing of the AI's own fonts is touched. The value goes to the patch as
  `/ReplaceCodes`, two bytes for each glyph, beside the keys of
  `../replace.ts:putReplacement`.
- **Where a value goes** (section 7): at the stand-in's first character's
  origin, with room up to one word space before the next character whose ink is
  level with the stand-in's, or to one font size before the page's edge, never
  narrower than the stand-in was. A wider value is squeezed by the patch.
- **Redaction of text only, then the annotations put back.** A page with a
  stand-in is redacted for text only. The file's own Redact annotations on that
  page are carried out too (decision 43). MuPDF's redaction deletes a link or a
  comment it touches, so the page's annotations other than Redact ones are put
  back as they were.
- **Text fields** (`fields.ts`): a text field that is not rich text, comb,
  password or file-select has each stand-in in its value restored whose
  value `fontNameFor` accepts, found with `findStandIns`. A field whose new
  value is longer than its `MaxLen` is left. MuPDF makes the appearance
  again in a font it chooses; a CJK one is not embedded. Choice fields,
  buttons and signatures are left, and so are a field's name, tooltip and
  default value.
- **Link addresses** (`links.ts`): a link annotation with a URI action to a
  `mailto:`, `http:` or `https:` address has each stand-in restored, but
  for one in the scheme or a web address's host. A value is written as
  UTF-8 with each byte that is not a letter, a digit, `-`, `.`, `_`, `~` or
  `@` as `%` and two hex digits. Links are told apart by their order among
  the page's link annotations, which writing keeps.
- **Fields and links are written after the page's redaction,** on each page
  loaded again, so the annotations put back are the ones edited.
- **Saved whole**, with `garbage=1,compress`, so no earlier revision keeps a
  stand-in and nothing the file refers to is dropped.
- **The check** (`check.ts`): each value reads back where it was drawn
  (`../replace.ts:readsBack`), and no letter of the original that neither a
  stand-in's area nor a Redact annotation of the file's own touches is gone or
  moved (`../glyphs.ts:missingGlyphs`, `movedGlyphs`). A letter that is gone or
  moved fails each stand-in whose ink is level with it, or every stand-in of its
  page when none is. When any fail, the file is written once more from the
  original without every one that failed; if that fails too, or anything throws,
  the refusal is `restore-failed`. One failing stand-in does not fail the file.
  A field fails when, on some widget, its value or the text its appearance
  draws (MuPDF's reading, white space aside) is not the restored value, so
  a value a one-line field clips keeps its stand-in. A link fails when its
  address does not read back as written. Failed fields and links are left
  out of the second attempt with the stand-ins.
- **The count** is the page's stand-ins restored plus each stand-in
  restored in a field or an address.
- **No document text leaves as an error.** A refusal carries a code, and for
  `encrypted` or `open-failed` the reader's fixed sentence.

## Side Effects

- Allocates MuPDF (WebAssembly) memory: the original and each written file are
  destroyed before `restorePdf` returns, but for the restored file it returns
  open, which `../state.ts` holds until `restoreClose`.
- No network, storage or DOM access.

## Verification

- `tests/e2e/restore-pdf.spec.ts`: CUJ 8 on each AI-style fixture
  (`fixtures/ai-*.pdf`), judged by the outside checker with `reads-as`,
  `positions`, `present`, `field` and `link`.
- `tests/e2e/patch-two-byte.spec.ts`: patch 0006's two-byte form on its own,
  judged by the outside checker.
