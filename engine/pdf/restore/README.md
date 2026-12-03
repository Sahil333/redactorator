# engine/pdf/restore

## Overview

Restore into a PDF an AI made (docs/designs/pseudonyms-and-restore.md, Technical
Plan, section 7, "A PDF"). Each stand-in of the project found whole on one line
of a page is deleted by MuPDF's redaction, which writes its record's text in its
place through patch 0006 (`vendor/mupdf/README.md`). It runs in the restore
worker only, called by `../restoreFile.ts`.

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
- `check.ts`: `failures(original, restored, placed, own)`, the stand-ins that
  fail the check, and `ownRedactions(document, page)`, the areas of the Redact
  annotations the file already held.

## Invariants

- **Only a stand-in whole on one line is restored.** Each line is matched
  alone, so a stand-in split over two lines is never found. A stand-in that
  ends its line, with only white space after it, is left when the next line in
  reading order starts with a digit (`find.ts`). Text shaped like a stand-in
  that no record has is no match.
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
  `positions` and `present`.
- `tests/e2e/patch-two-byte.spec.ts`: patch 0006's two-byte form on its own,
  judged by the outside checker.
