# engine/pdf/prepare

## Overview

Preparation makes a document's **working copy** from the file the user picked,
once, when the file is added and again only when the reader tag changes
(docs/designs/pdf-leak-suite.md, part 1). The app shows, reads, marks and
writes from the working copy; the user's file is never changed. The working
copy keeps what a reader sees on screen or in print, and nothing else.

## Interface

- `index.ts`: `prepareDocument(bytes)` returns `{ preparedBytes, reading,
  removed }` or `{ code, message?, refused? }`. `removed` lists the kinds removed
  (`RemovalKind`), sorted, with no repeats, never what or how much. A
  `prepare-failed` carries `refused` (`refusal.ts`, below). It runs
  the nine steps, with another program's text layer deleted between 6 and 7:
  1. open and refuse: an encrypted file that needs a password, one with no
     pages, and a form only XFA draws, with no widget on any page
     (`unsupported-form`; a hybrid form is flattened); record `old-revisions`;
  2. to 4. `annotations.ts`: `flattenAnnotations(document, removed)`;
  5. and 6. `page.ts`: `cleanContent(document, removed)` and
     `removeOutside(document, removed)`;
  - `foreign.ts`: `deleteForeignLayers(document, removed)` (below);
  7. `../allowlist.ts:stripToAllowlist`;
  8. the save with `garbage=4,compress,encrypt=none`;
  9. `check.ts`: `checkPrepared(original, working, foreign)`, which returns
     where the working copy fails, or undefined.

  The reading it gives is the working copy's: each page's text, its placed
  images, and each page's pictures for OCR to read (`images.ts:drawnPictures`;
  docs/designs/ocr-and-images.md, T9).
- `foreign.ts`: `deleteForeignLayers(document, removed)`, T30 and T31 of
  docs/designs/ocr-and-images.md, whether OCR is on or off. On each page that
  draws a picture it finds the letters, white space left out, whose boxes
  overlap a picture and that do not show: text in render mode 3, which MuPDF
  passes to `ignoreText`, and other text that `../visible.ts:visibleLetters`
  judges by four drawings of the area its letters cover. A letter whose box a
  letter on another line overlaps is judged instead by its own line's ink
  (`../visible.ts:ownLinesShow`), as the area's drawings count the other line's
  ink as its own; T30's test stands for one whose line inks nothing in its box.
  Text used only as a clip is left out. On a page where it finds any, a first
  pass takes text in render mode 3 or filled with no opacity over each
  picture's area ("text method 2"); a second takes every found letter still
  there, one area a letter. Each area is the letter's box cut above and below
  clear of the letters that stay, as far as it still reaches the letter, by
  MuPDF's own rule: text removal takes a letter whose box, made smaller by a
  tenth on each side, the area meets. A letter beside a found one, which no cut
  clears, goes with it. Neither pass takes pictures or drawings. It records `foreign-text-layer`, and `text-over-foreign-layer` when
  a letter that was not found went too. Around the passes it judges that no
  picture changed (`pictures.ts`, below), and refuses the file when one did. It
  returns, by page, the letters found, the other letters an area meets by
  that rule, and each picture's place, for step 9. A failure on a page is
  thrown as `PageFailed`, with the page. Whether a document had such a layer is read from
  `removed` (`model/document.ts:hadForeignLayer`), not stored apart. `less`
  takes one letter for each letter given at its place.
- `pictures.ts`: T31's "no picture changed", judged where only text is
  deleted: `picturesOn(document, page)` before the passes and
  `samePictures(document, page, before)` after them, in the same document.
  Each picture the page draws is recorded in order with its place (matrix and
  size) and what it draws: its image object, or, for a picture with no stream
  of its own, a digest of its pixels and its mask's. A drawn image is told to
  be an object's by MuPDF's own identity: every image object the page's
  resources reach is loaded first, and MuPDF gives the page that same image.
  After the passes every such object must be unchanged, by a digest of it and
  every object it reaches (`../digest.ts:objectDigest`, as the OCR layer step
  checks its streams); then a picture drawn from the same object is the same
  picture, and only any other is decoded, on both sides, and compared.
  `placesOf(page)` gives the places alone, without decoding, for step 9.
- `layers.ts`: `layersOf(document)`, whether optional content is off in the
  default configuration, by ISO 32000-2 8.11.2: an OCG by `/OFF`, `/ON` and
  `/BaseState`, an OCMD by its `/P` rule. A `/VE` expression throws.
- `reopen.ts`: `reopen(document, options)` saves, frees and opens the result;
  `open(bytes)` opens bytes as a PDF.
- `refusal.ts`: where preparation refused a file (owner, 19 December 2026),
  for whoever reads the engine's answer, such as the engine on the command
  line: the step (`PrepareStep`) and, where one page refused it, the page. It
  holds nothing from the file. The worker posts the refusal as it is, and the
  app reads its code alone.

## Invariants

- **Any failure refuses.** Any exception, an unplaced object in the
  allowlist, or a failed step 9 returns `prepare-failed`, with the step it
  failed at. Nothing is kept in part.
- **Hidden annotations go before flattening.** Step 2 deletes annotations and
  widgets with the Hidden flag, with NoView and not Print, or on a layer that
  is off, and every Redact and Popup annotation, since flattening would show
  them. MuPDF lists no link among a page's annotations: links stay until step
  7 deletes the page's `Annots`, and step 2 records `links` from the page's
  own `Annots`.
- **Flattening is checked.** MuPDF's `bake` hides its own failures, so after
  step 4 a page with any annotation or widget left refuses the document.
- **Saved bytes are copied.** `saveToBuffer(...).asUint8Array()` is a view
  into MuPDF's memory, which moves as it grows, so every save is copied
  (`.slice()`) before it is opened again.
- **Step 8 saves the document step 7 resolved.** Stock MuPDF 1.28.6's garbage
  collection writes a stream as a bare dictionary, without its data, when its
  dictionary holds a reference and anything else holds that dictionary;
  MuPDF.js keeps every `PDFObject` it resolves for good, and step 7 resolves
  every object. Patch 0005 fixes it (`vendor/mupdf/README.md`), so step 8
  saves without reopening first. Its `compress` compresses the streams step 7
  wrote again from their decoded bytes, which MuPDF holds until that save.
- **Kinds the filter removes are found before it runs.** One device pass in
  `page.ts:contentKinds` records `hidden-layers` (a layer that is off is used,
  by `beginLayer`, or named in `/OC` by a resource), `marked-content` (the
  resources hold properties other than layers, or a content stream the filter
  rewrites names `/ActualText`, `/Alt` or `/E`: the page's own, a form's, a
  tiling pattern's, a soft mask's group or a Type 3 glyph's, read as the PDF
  lexer reads names, `#xx` escapes and NUL included) and `unshown-image-pixels`
  (an image drawn while a clip is in force, or reaching past the page).
- **Step 6 keeps what crosses the edge.** Its four areas run from the visible
  page's edges outwards and never overlap it, so text and drawing parts wholly
  outside go, and those that cross the edge stay.
- **Step 9 compares drawn letters.** Every letter the original shows inside
  its visible page must be in the working copy at the same place, read with
  `READING_OPTIONS`; letters flattening added are not compared. On a page where
  a foreign layer was deleted (T31's last check): every letter found is gone,
  no other letter is gone but those an area touched, and every picture is drawn
  where it was, with the same matrix and size. Then `checkStructure` runs.
- **No picture's pixels change under T31's passes.** It is judged at the
  passes, not on the saved working copy: steps 7 and 8 rewrite a picture's
  stored bytes (a JPEG's metadata cut, lossless data written again and
  compressed, objects renumbered), so its bytes can't be compared there, and
  decoding every picture twice was most of the time a layer added to a long
  scan (docs/designs/ocr-and-images.md, Q5).
  So nothing checks that steps 7 and 8 keep a picture's pixels on a page with
  a foreign layer, as on every other page (owner, 15 Dec 2026). An image
  object the passes changed refuses the file, as its pixels before are gone.
- **A letter is told from another only by character and place.** A found letter
  and a visible one of the same character at the same place are told apart by
  count: what is left beyond the letters that stay is what was found.
- **Boundaries** (`.fallowrc.json`): zone `pdf-prepare` may import `model`
  and `pdf` only, so it answers with model codes (`ReaderErrorCode`).

## Side Effects

- Allocates MuPDF (WebAssembly) memory, freed before `prepareDocument`
  returns. No network, storage or DOM access.

## Verification

- `refusal.test.ts`: the step a refused fixture names, and the page the check
  names.
- `pictures.test.ts`: untouched pictures pass without a decode; an image
  object whose bytes or dictionary changed, or a picture drawn elsewhere,
  fails; a picture written inside the content is compared by its pixels.
- `tests/e2e/foreign-layer.spec.ts`: CUJ 9 and 17, a cleaned file added again,
  and what preparation deletes and keeps around another program's layer.
- `engine/pdf/mupdfFacts.test.ts`, section 8: what text method 2 takes, over what
  area, and that a four-corner area is taken by its upright rectangle.
- `tests/e2e/leak-suite.spec.ts` adds each leak vector's fixture and has the
  outside checker judge the working copy it stores, or the export of its
  mark. `pnpm test` runs it.
