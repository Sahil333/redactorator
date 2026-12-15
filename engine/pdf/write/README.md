# engine/pdf/write

## Overview

The PDF write path. It turns the user's edits into MuPDF redactions on a fresh
copy of the document's working copy, which preparation made from the user's
file ([../prepare/README.md](../prepare/README.md)), deletes the text, image pixels and wholly
covered vector paths under each removal, draws the boxes (and optional labels),
strips metadata, saves the file as a single revision without encryption, then
re-opens the result and checks it (the gate). In a pseudonymised file each
stretch's text is deleted too, and MuPDF writes its stand-in, such as
`PERSON_1`, inside the content stream where the value was (patch 0006,
[../../../vendor/mupdf/README.md](../../../vendor/mupdf/README.md)); no box is drawn for it
(docs/designs/pseudonyms-and-restore.md, Technical Plan, section 6). The writer never
learns the mode: the edits say what replaces each mark. When it refuses the file it
throws `WriteRefused`, with a code and where it applies, never document text.
Other errors propagate as plain errors. Either way no output is returned.

On a scan, the working copy holds our OCR layer: invisible text the OCR worker wrote over the
picture (docs/designs/ocr-and-images.md, T21). A text edit on its words deletes them by their own
letters and blanks the picture around them (T26), and the whole layer is taken out of every page
that has it before the file is checked (T34). When the original had another program's layer,
which preparation deleted (`hadLayer`), our layer stays instead, without the marked words (T33).
Which letters are the layer's is told by the ranges the stored page text gives (T23), never by
their font.

The only caller is `engine/pdf/apply.ts` (see [../README.md](../README.md)). A document with
no edits, and no OCR layer or one that stays, never reaches this folder: `apply.ts` checks the
working copy's structure and posts it unchanged.

## Interface

Public entry (`index.ts`):

- `writeAndCheck(original: mupdf.PDFDocument, bytes: Uint8Array, edits: readonly Edit[], appearance: Appearance, ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>, hadLayer: boolean): { bytes: Uint8Array<ArrayBuffer>; output: mupdf.PDFDocument; written: WrittenStandIn[] }`
  writes the cleaned file and checks it. `ocr` gives, by page, the ranges of
  our OCR layer's words in the working copy's text. On success the caller owns `output`
  and must `destroy()` it. `original` is the open working copy, `bytes` its
  bytes. `written` lists each stand-in the file holds: its page, the box it is
  drawn in, and its text.
- `WriteRefused` (class, extends `Error`, from `common.ts`): `code`, a
  `WriterErrorCode` (`engine/model/errors.ts`), and `data?: { page?: PageIndex; boxes?: readonly Box[] }`
  (`RefusalData`). The app words each code (`app/errors.ts`).
- `openPdf(bytes)`, re-exported from `common.ts`: opens `bytes.slice(0)` as a
  `PDFDocument`, or throws `WriteRefused("apply-failed")` when they don't open
  as one. It opens the written output, the input bytes (`redact.ts:redact`)
  and, in `apply.ts`, the copy of a working copy downloaded unchanged.

Used inside the folder:

- `common.ts`: `Redaction { box, textArea, printed }`; `StretchLines { standIn,
  lineBoxes, inkBands, place? }`, one stretch on one page, with `place: StandInPlace
  { at, line, room, box }` on the page of its widest run only; `OcrRemoval {
  letters, slices, quad, printed }`, a text edit's letters on one word of our
  OCR layer (T26); `PageEdits { redactions, stretches, ocr, layer }` (D19), `layer`
  the boxes of every character of our layer on the page. `paddedRegion(quad)`:
  a word's padded region and its slices (T26). `inQuad`, `quadOverlaps`: a point
  in, and a box over, a four-cornered area. `layerLetters(text, ranges)`: whether
  a letter, by its character and box as this build reads them, is one of our
  layer's.
- `redact.ts`: `editsByPage(original, edits, ocr, hadLayer): Map<PageIndex, PageEdits>`, which
  lists a page when it has a removal, a part of a `standIn` edit, or our OCR layer;
  `redact(bytes, byPage, appearance): { bytes, written }`.
- `check.ts`: `check(original, output, byPage, appearance, ocr, hadLayer): void` (RED-3, and
  rules 4 and 7 of section 6). It reads glyphs with `../glyphs.ts:glyphsOf` and
  `READING_OPTIONS`. The stand-in boxes it judges are `place.box`, the same
  boxes `written` lists.

`Edit` and `Appearance` come from `engine/model/document.ts`. `Box` and
`PageIndex` come from `engine/model/geometry.ts`.

## Invariants

- **Delete, then cover.** For each page, `redact.ts:redact` first applies
  Redact annotations over each `textArea` with `REDACT_TEXT_REMOVE`. It then
  applies them over each `box` with `REDACT_IMAGE_PIXELS` and
  `REDACT_LINE_ART_REMOVE_IF_COVERED`, deletes the empty `/Annots` array the
  applied annotations leave, and only then `drawBoxes` paints the filled boxes.
- **Line art is removed only when wholly covered, and a partial cover is
  refused.** MuPDF removes each part of a path (each move step) whose bounds
  a box contains. Its bounds for a stroke include the miter allowance, up to
  the miter limit times half the line width, so a box must reach that far past
  a stroked line to cover it. The gate refuses with `partly-covered-drawing` a
  part a box overlaps unless it is a single axis-aligned rectangle (move, three
  lines, close) or a single straight line (move, line), and any part still
  wholly under a box other than our own boxes (`check.ts:partlyCoveredDrawing`).
- **Text area is the ink band, not the font box.** A text edit's `textArea`,
  and a stretch's ink band, is the letters' band from the baseline to 0.7 × the
  font size, from `readText(...).ink`. MuPDF removes a letter when an area
  overlaps its box made smaller by a tenth on each side, its advance by the
  font's full height; ink plays no part (the design's appendix, answer 4). A
  band lower than the full height keeps the area from reaching the letters'
  boxes of closely set neighbouring lines (`common.ts:Redaction.textArea`,
  `redact.ts:textAreas`).
- **A text mark's box stops at the next line's letters.** Its box starts as the
  letters' full font height, which on lines set closer than that reaches the
  letters of the line above or below. Before writing, each such box is trimmed
  clear of the letters no mark removes (read with `READING_OPTIONS`), never
  into its own `textArea`, so it hides nothing the file keeps
  (`redact.ts:trimmed`; `tight-lines.pdf`).
- **The guard: marks must match the text.** If a text edit runs past the
  page's characters, its letters there (`rangeText`) are not its `text`, it
  covers no line boxes, or its line boxes and ink bands differ in count,
  `textAreas` throws `WriteRefused("mark-lost", { page })`. Each part of a
  `standIn` edit passes the same guard. If an edit names a page past
  `countPages()`, `editsByPage` throws `WriteRefused("apply-failed")`. In both cases the
  write stops.
- **Every write starts from the bytes given.** `openPdf` opens
  `bytes.slice(0)`, and `redact` works on its own document, which it destroys
  in `finally`. The `original` document is only read
  (`editsByPage`, `check`).
- **Stand-ins (steps 2 to 5 and 7 of section 6).** A page with no stretch goes
  through today's steps only and is written exactly as before
  (`tests/e2e/redact-unchanged.spec.ts`). For a page with one:
  - Each part's line boxes are trimmed as a text mark's box is. Its letters
    count as kept when boxes are trimmed, as its stand-in is written on its line.
  - **Runs** (`redact.ts:runsOf`): a stretch's letters on one line that no
    removal's box covers (overlaps their ink band or holds their centre), white
    space at their ends left out; two runs on one baseline (0.05 pt) with nothing
    between them are one.
  - **Where the stand-in goes** (`redact.ts:placesOf`): once, at the start of the
    widest run of all the stretch's parts, both pages measured first for a stretch
    over a page break. Its room (`../replace.ts:room`, D5) runs to one word space
    (0.278 × the font size) before the first thing ahead on its line: a kept
    letter whose ink band is level with the run's, a removal's box, or the next
    stand-in's run; with none, to one font size before the page's edge. It is
    never narrower than the run. The size is the font size along the line without
    horizontal scaling (`../text.ts:CharPlace.size`), as the patch writes the
    stand-in unscaled unless it squeezes it. A stretch with no run gets no
    stand-in.
  - A stretch whose widest run has no line box to write in refuses the file
    with `stand-in-missing`; it never leaves without its stand-in.
  - **Refused before writing (D21):** a run whose line is turned off a quarter
    turn by more than half a degree, or whose first letter has no origin, throws
    `WriteRefused("stand-in-missing", { page, boxes: [line box] })`.
  - **The text pass:** one Redact annotation over each removal's text area and
    over each ink band of each stretch, in one `REDACT_TEXT_REMOVE` pass. The
    annotation over the widest run's line carries the patch's four keys
    (`../replace.ts:putReplacement`): the stand-in, one Helvetica font
    dictionary for the document, not embedded, with `/Widths` from
    `HELVETICA_WIDTHS` (D8), the run's first letter's origin, and the room.
  - The removals' boxes pass runs only when the page has a removal, and boxes
    are drawn only then: nothing is added at the end of a page for a stand-in.
  - **Images under a stretch:** each line box over an image is blanked with
    `REDACT_IMAGE_PIXELS`, `REDACT_LINE_ART_NONE` and `REDACT_TEXT_NONE`, so
    no drawing or text, the stand-ins included, changes.
  - The box a stand-in is drawn in starts at the run's start, is as wide as the
    stand-in is written (its Helvetica width, or the room when squeezed), and as
    tall as the run's line box.
- **Text edits on our OCR layer (T26).** A text edit is split by the stored
  ranges: its runs of other letters are written as above, and for each word of
  the layer it touches, an `OcrRemoval`:
  - **Text:** one area a marked letter, its ink band (`redact.ts:ocrRemovalsOf`),
    removed in the text pass with the other areas. A leaning word's letters are
    each taken by a small upright area, so a neighbour's letters stay (probe 9).
  - **Pixels:** the word's padded region, its stored quad grown by a quarter of
    its height at each end along its line and a tenth on each side across it, cut
    into the fewest slices of equal length no longer than half its height
    (`common.ts:paddedRegion`). Each slice's upright box is blanked with
    `REDACT_IMAGE_PIXELS`, `REDACT_LINE_ART_NONE` and `REDACT_TEXT_NONE`: a
    pixel-only region (T29). The rule is written again, on purpose, in
    `tests/oracle/make_fixtures.py` (`slices`).
  - **Box:** the padded region itself, a filled four-cornered path that leans
    with the line, drawn with the other boxes (`redact.ts:quadPath`). With
    labels on, its type is printed along the line, centred in it, at the size
    `typePlace` gives an upright box as long and as high as the word
    (`redact.ts:leaningType`); none where another box, upright or leaning, lies
    over its letters (`redact.ts:wordTypesInTheClear`), and an upright box
    prints none where a leaning one lies over its type (`typesInTheClear`).
  - The half-degree rule (D21) still applies to a stretch on our layer: slice
    S7 lifts it with the leaning stand-in.
  - The guard runs over the whole edit before it is split.
- **Our layer is taken out (T34; Q10, way 3)**, unless `hadLayer`, when
  `PageEdits.layer` is empty and the layer stays without the marked words (T33).
  On every page with our layer,
  after the text, pixel and stretch passes and before the boxes are drawn, one
  Redact annotation holds a quad point for each character of the layer, each
  word's letters and the space the layer writes after it, and is applied with
  MuPDF's text removal that takes only text not drawn (text method 2), no image
  and no line art. Our layer is drawn in render mode 3; a stand-in that patch
  0006 writes inside it is drawn in mode 0, and so is a typed stamp over the
  scan, so both stay. `engine/pdf/mupdfFacts.test.ts` (section 7) holds the
  facts: a named mark round the layer and a form of its own each lose the
  stand-in, which the patch writes inside them.
- **Labels are sanitised.** `printed` is `[` + the label in upper case + `]`,
  with each character outside WinAnsi (Latin-1 printable) replaced by `?`
  (`redact.ts:inWinAnsi`). The label is written as a PDF hex string
  (`pdfString`) in Helvetica/WinAnsiEncoding under the resource name
  `/RedactLabel`. The font is added only when `appearance.label` is on.
- **How boxes and labels are drawn.** `drawBoxes` fills each box with
  `appearance.colour`. The label ink is black when the fill's luminance is
  above 140, white otherwise. The label's font size is the smaller of
  0.7 × box height and the size at which its Helvetica AFM widths
  (`redact.ts:HELVETICA_WIDTHS`, 600 for other characters) fill 0.9 × box
  width; it is centred in the box (`redact.ts:typePlace`).
- **Marks may overlap, and a label is never printed under another box.** A
  redaction whose label's letters would lie under another redaction's box
  prints none: its `printed` is empty (`redact.ts:typesInTheClear`). The
  letters are taken as the label's width, from 0.74 × its font size above the
  baseline to 0.2 × below it, the reach of Helvetica's brackets. The check
  reads a printed letter at the centre of its font box, which MuPDF puts
  0.39 × the font size above the baseline, inside that reach. So nested marks
  both print nothing, a wide box whose middle is clear still prints, and
  boxes that only touch, or overlap along an edge as closely set lines do,
  print as before. Every box is still drawn, and everything under it removed
  (`tests/e2e/overlapping-marks.spec.ts`).
- **Existing page content is isolated.** `drawBoxes` wraps the page's existing
  `Contents` in `q`/`Q`, so a graphics state it leaves set cannot move the
  boxes. The boxes are drawn through the inverse of the page transform.
- **Metadata removed.** `redact` deletes the trailer `Info`, `Root/Metadata`,
  and every page's `Metadata`. It saves with
  `"garbage=4,compress,encrypt=none"`: a full rewrite, one revision, objects
  nothing refers to are dropped, and there is no encryption. Patch 0005 keeps
  a stream's data through that save even when its dictionary is held
  elsewhere (`vendor/mupdf/README.md`).
- **Checks before return (fail closed).** `check.ts:check` throws
  `WriteRefused` in any of these cases, in this order:
  - `check-failed`: the output fails the shared structural check
    (`../structure.ts:checkStructure`: one unencrypted revision, no
    annotations, no form, no key outside the allowlist);
  - on each redacted page, comparing the working copy's letters with the
    output's (`../glyphs.ts`):
    - `extra-text-removed`, with the boxes of the letters: a non-whitespace
      letter no `textArea` touches is gone from its baseline
      (`missingGlyphs`). A letter counts as touched when a `textArea`, or an
      `OcrRemoval`'s letter area, overlaps its `body` or contains its centre.
      Our OCR layer's letters are not judged here (T27, T34): every one goes,
      or with `hadLayer` a letter of it that is gone is let be, as a neighbour's
      that an upright letter area took (T27);
    - `text-moved`: such a letter is only elsewhere on its baseline
      (`movedGlyphs`);
    - `check-failed`, with the page and the boxes: a letter of our OCR layer,
      by the stored ranges, is still where it was (`check.ts:layerLeft`); with
      `hadLayer`, only a letter of a marked word, one centred in its `word` box. Every
      page with our layer is judged so far, and for the two rules above;
  - `check-failed`, with the page: a non-whitespace glyph overlaps a box with
    its `body` and its centre is not inside any box, or the glyphs centred in
    a box, without whitespace, differ from its label (or from nothing when
    labels are off or the box prints none) (`textUnderBoxes`), the leaning
    boxes over words of our layer judged by their four corners, a letter
    centred in one being one whose centre lies inside it. A letter of our layer
    still where it was, whose ink reaches a box it is not centred in, is let be
    here and in rule 4's "other ink" clause (T27); without `hadLayer` none is
    left by then (the rule above refuses first). Or an image or image mask under a box
    or a pixel-only region is not one uniform value across the pixels the box overlaps
    (`imagesUnderBoxes`, `blankUnder`). The `body` runs only from the
    baseline up to 0.7 × font size (`geometry.ts:bodyOf`);
  - `stand-in-missing`, with the page and the stretch's line box (rule 4):
    the letters centred in a stand-in's box do not spell it
    (`../replace.ts:readsBack`), another letter's ink reaches that box, the box
    for each of the stand-in's letters, fewer than half the pixels it inks when
    the stand-in is drawn alone, unclipped (on white and on black), change by 32
    levels between the page drawn with the stand-in and without it, at four
    pixels a point; the stand-in is told from other text by its glyphs starting
    in its box
    (`../visible.ts:shows`, which preparation's test of a foreign layer shares:
    a stand-in under a picture or shape drawn after it, wholly
    or mostly, or in the colour behind it, fails), or a letter other than a
    stand-in's is centred in, or has ink in, a stretch's line box outside the
    removals' boxes;
  - `partly-covered-drawing`, with the page and the box: the drawing rule
    above (rule 6), the pixel-only regions judged as boxes, and our leaning
    boxes, by their four corners, left out as our own;
  - `drawing-under-value`, with the page and the line box (rule 7): a drawing
    other than a single rectangle or straight line touches a stretch's line
    box, by its bounds as rule 6 judges them; our own boxes are left out.
    Clipping paths count as drawings here, as a shading or fill drawn through
    one takes its shape, and so do a shading, by its bounds, and an area filled
    with a tiling pattern (`../paths.ts:drawnParts` with `clips`).

  The letter tests of `extra-text-removed` and `text-moved` treat the
  stretches' ink bands as deleted areas too, and the image test judges the
  stretches' line boxes as well as the removals' boxes (rule 5). The check
  does not judge the reading order: the outside checker's `order` check does,
  on every pseudonymised file the tests make (D20).

  An error raised while judging an image or a path inside MuPDF's device
  counts as a failure (`check-failed`).
- **Which errors are `WriteRefused`.** Any other throw propagates as a plain
  `Error`: from `withPage`, `glyphsOf` or `page.run`, or "A box is not a
  finite size" from `geometry.ts:around`, and from MuPDF during `redact`.
  `apply.ts` reports these as `apply-failed`. Both stop the write.
- **Scope of the check.** `check` judges letters, images, drawings and
  stand-ins only on pages present in `byPage`, which holds every page with our
  OCR layer; the structural check covers the whole file.
- **The output is destroyed on failure.** `writeAndCheck` destroys `output` if
  `check` throws, then re-throws.
- **Boundary.** `.fallowrc.json` zone `pdf-write` may import only `model` and
  `pdf`. Within `engine/pdf`, only `apply.ts` (zone `pdf-apply`) may import this
  folder.
- Any change to how this code writes output needs a leak fixture judged by the
  outside checker in `tests/oracle/` (AGENTS.md).

## Side Effects

- Allocates MuPDF (WebAssembly) documents, pages, pixmaps, structured text
  and devices, and frees each one in `finally`. The exception is the `output`
  returned on success. The `PDFAnnotation`s from
  `page.createAnnotation("Redact")` and the `PDFObject`s created or fetched in
  `drawBoxes`, `redact` and `check` are never destroyed explicitly.
- Mutates only the private copy opened in `redact`. It adds Redact
  annotations, the content streams, the `/RedactLabel` font and, if missing,
  `Resources`/`Font` dictionaries, and deletes the empty `/Annots`. Patch 0006
  adds the stand-ins' font to the resources of the page or form it writes in,
  under a name of its own (`Rpl1`, …).
- No network, storage or DOM access.

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/pdf`, the
  `fallow architecture --boundaries` check, and the Python oracle in
  `tests/oracle/`). The refusals are judged in `tests/e2e/preview.spec.ts`.
  Pseudonymised files: the leak suite in both modes
  (`tests/e2e/leak-suite.spec.ts`), `tests/e2e/pseudonymise.spec.ts` and
  `tests/e2e/overlap-stand-ins.spec.ts`, each file judged by the outside checker
  with `order`; rule 4 by `check.test.ts`.
