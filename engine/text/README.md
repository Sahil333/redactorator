# engine/text

## Overview

The pure parts of a text document (docs/designs/text-documents.md): a pasted
text or a `.txt` file, which stays a text and never becomes a PDF. It reads the
source into the entries the engine searches and marks, lays them out on one
sheet, writes the cleaned text from what stands outside the hidden ranges, and
checks what was written. The core reaches this code for a document whose `format`
is `"text"`.

The fallow boundary rules in `.fallowrc.json` (`{ "from": "text", "allow": ["model"] }`)
let this folder import `model` only. `core` may import it, and so may `tests`.
`tsconfig.json` extends `engine/tsconfig.base.json`, with no DOM types.

## Interface

- `source.ts`
  - `readSource(source): ReadText`: the source, its `entries` (`{ c, from, to }`,
    each with its range of the source in UTF-16 units), the `quotes` (the `>`
    marks before an entry), the `gaps` (the entries that only an invisible
    character sets apart from the entry before) and the `looks` (what is drawn for
    an entry that an invisible character changes, as the red of a heart).
  - `decodeSource(bytes)`: UTF-8 with its byte-order mark kept; undefined for
    bytes that are not UTF-8 or hold a NUL.
  - `isReadAs(read, text)`: whether a stored page text is what `read` was read
    into, so that its offsets are entries of it.
- `layout.ts`: `layOut(read, ruler): PageText`, each entry in its box on a sheet
  `textSheet.width` points wide, with `wraps`, `quotes`, `gaps`, `looks` and `size`
  (`model/document.ts:PageText`). `ruler` gives a piece of text's width
  (`model/textSheet.ts:TextRuler`).
- `write.ts`
  - `redactedPuts(marks, label)` and `pseudonymisedPuts(read, stretches,
    standInOf, label)`: what each mode hides, as ranges of entries and what is
    written in their place.
  - `cutsOf(read, puts)`: the same as ranges of the source (`SourceCut`), with the
    spaces that keep a stand-in apart from its neighbours.
  - `writeText(read, cuts)`: the cleaned text.
- `check.ts`: `checkText(source, cuts, bytes)`: what the check on the written
  file finds, `check-failed` and `text-differs` (`model/check.ts`).
- `standIns.ts`: `standInsOn(read, sheet, standIns)`: where stand-ins stand on a
  cleaned text's sheet, found in the text itself.

## Invariants

- **The output is built only from what lies outside the hidden ranges**
  (`write.ts:writeText`), so nothing hidden is ever copied, and everything else
  comes out as it came in. The one addition is the space beside a stand-in.
- Reading (`source.ts:readSource`):
  - LF, CRLF, CR, U+2028 and U+2029 are each one `"\n"` entry. The `>` marks of
    the line it starts belong to it: the run of `>` and spaces up to the last `>`,
    and one space after it. The first line's stand before every entry.
  - A character with the accents after it (`\p{M}`) is one entry, composed. An
    accent after a space or at a line's start is an entry of its own.
  - An invisible character (`\p{Default_Ignorable_Code_Point}`) is no entry, and
    neither is one drawn around a sign, as a keycap's (`\p{Me}`). It
    lies inside an entry's range only between two parts of one, and inside a mark
    that runs over it. A gap is noted only between two entries that are no
    space, as elsewhere a word ends there anyway.
- Layout (`layout.ts:layOut`):
  - A quoted line that wraps goes on under its own text, beside its `>` marks.
  - An entry is measured as it is drawn, by its look.
  - A wrap adds nothing to the text: `wraps` names the entry that starts the
    line. No box passes the margins, but for a single letter wider than the sheet.
  - Boxes are rounded to a hundredth of a point, as they are stored, so a sheet
    read back is the one laid out.
  - A word is measured in pieces of 32 letters at most, so a text with no space
    takes no longer than another.
- Writing (`write.ts`):
  - Redacted: ranges that share a character are one, as they were marked, signs
    included, with one label: the type with the most characters
    (`model/stretches.ts:typeIn`).
  - Pseudonymised: the stretches of `model/stretches.ts`, less what a removal
    covers. A stretch's stand-in is written once, at its first part with a
    letter or a digit; one that removals cover whole has none.
  - One space goes between a stand-in and a digit or underscore after it, or a
    letter, digit, accent or underscore before it, the character that picks an
    emoji's look counted as an accent: `model/restore.ts` reads no stand-in
    past those.
  - Ranges that overlap or run out of the text throw, so nothing is written.
- The check reads the written bytes back, and shares the writer's cuts, so it
  finds a fault in the writing and none in the ranges. The outside checker
  judges those (`tests/oracle`, `text-exact` and `text-absent`).

## Side Effects

- None.

## Verification

- Run: `pnpm exec vitest run engine/text`. `readings.test.ts` checks how values
  are found in a text's two readings, whose code is in `model/pageText.ts`.
- `tests/e2e/text-documents.spec.ts` adds and writes every text of
  `tests/oracle/leak-vectors.json` in the app, and the outside checker judges it.
