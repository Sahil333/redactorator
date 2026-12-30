# engine/pdf

## Overview

The PDF engine runs inside a Web Worker. It answers requests from the UI (see
[../pdf-protocol/README.md](../pdf-protocol/README.md)) using the vendored
`mupdf` package (`vendor/mupdf`, third-party), and does the following:

- prepares a file before it is added, making its working copy (see
  [./prepare/README.md](./prepare/README.md)), and first wraps an image file's
  decoded pixels as a one-page PDF;
- searches documents' text for keys;
- opens one working copy at a time;
- renders pages of the working copy or the cleaned output;
- reads a page's text;
- applies the user's edits through the write path in [./write/README.md](./write/README.md),
  and writes an image file's cleaned page as a PNG or a JPEG;
- restores an AI's PDF, in the restore worker only (see [./restore/README.md](./restore/README.md)),
  keeping each restored PDF open so its pages can be drawn.

`engine/host-browser/workerChannel.ts` starts the worker from `worker.ts`, and from the same
script a second one, the restore worker, at the first restore into a PDF. Only the restore worker
is asked `restore`, `restorePage` and `restoreClose`.

## Interface

- `worker.ts`: the Web Worker entry. It wires `setSend` to `postMessage`,
  routes every `message` event to `handle`, and posts
  `{ type: "ready", readerTag: READER_TAG }`.
  It is built separately by `tsconfig.worker.json` (lib `WebWorker`). The main
  `tsconfig.json` excludes it and `*.test.ts`.
- `handler.ts`: `handle(data: unknown): void`. It parses the request with
  `parsePdfRequest` and dispatches to the handler for that request type.
- `messages.ts`: `setSend(fn)`, `post(message, transfer?)`,
  `fail(file, code, message?, data?)`. A code with no message has the app's
  own sentence; slice 3's refusals pass none.
- `state.ts`: `open(file, bytes, ocr)`, `current(file)`,
  `sourceDocument(file, source)`. The held document is the working copy, with
  the ranges of our OCR layer's words by page (`ocr`, the pages that have any);
  `Source` `"original"` names it. And the restore worker's restored PDFs by number:
  `keepRestored(file, document)`, `restoredDocument(file)`, `closeRestored(file)`.
- `restoreFile.ts`: `restoreFile(file, bytes, records)`, the entry to `restore/`: it
  keeps the restored PDF open under `file` and posts `restored` (its bytes transferred, its
  pages and its count), or the refusal (`encrypted` or `open-failed` with the reader's sentence,
  or `restore-failed`).
- `apply.ts`: `apply(file, edits, appearance, hadLayer)`, and `show(file, bytes)`,
  which opens a file `apply` made earlier as the open document's output
  again and posts `shown`, writing and checking nothing.
- `prepareFile.ts`: `prepareFile(preparation, bytes)`, which posts `prepared`
  (the working copy's bytes transferred) or `refused`.
- `wrap.ts`: `wrap(image)`, an image file's pixels as a one-page PDF of its
  width and height in points, one point a pixel, which draws the image over
  the whole page; only the colour of the opaque pixels is kept
  (docs/designs/ocr-and-images.md, T38). `handler.ts:wrapImage` answers the
  request `wrap` with it: preparation then takes the wrapped PDF as it takes
  any file, and a picture MuPDF can't take is refused with `prepare-failed`.
  `handler.ts:cutProfile` answers `cutProfile` with `imageData.ts:cutWebpProfile`,
  posting `cut`, or `apply-failed` when the file's chunks can't be walked.
- `visible.ts`: whether letters show on a page as it is drawn, by four drawings
  (whole; without some text; that text alone on white and on black) at four
  pixels a point, or fewer so one drawing holds at most 16 million pixels:
  `visibleLetters(page, area, letters)`, preparation's test of every letter over a
  picture, with the page's whole text (docs/designs/ocr-and-images.md, T30), and
  `ownLinesShow(page, letters, glyphs)`, the same test of a letter with its own
  line's glyphs alone, four drawings for each set of lines whose letters' boxes
  meet none of each other's, the other sets' lines taken out of every drawing.
  The writer no longer asks whether a stand-in shows (T35).
- `readingOptions.ts`: `READING_OPTIONS`, how every reading of text runs:
  `"preserve-whitespace,ignore-actualtext"`. It imports nothing.
- `openLocked.ts`: `openLocked(bytes, password)`, which opens a PDF and says what the
  password came to (`opens`, `wrong`), or that it needs one or none. It tries the
  spellings of `passwordForms.ts` in order; any answer of MuPDF but 0 opens the
  file, so its password for changing it does too.
- `tryPassword.ts`: `tryPassword(bytes, password)`, what `openLocked` answers,
  reading none of the file's pages; anything thrown is `unreadable`
  (docs/designs/password-protected-pdfs.md, section 8).
- `unlock.ts`: `unlock(bytes, password)`, the file saved with `encrypt=none`, or
  `unlock-failed`. The result is opened and compared with the protected file: its
  pages, their sizes, and each letter's place. Pictures are not compared.
- `reopen.ts`: `reopen(document, options)` saves, frees and opens the result;
  `open(bytes)` opens bytes as a PDF.
- `match.ts`: `match(number, keys, documents)`, which uses
  `engine/model/match.ts:findAll`.
- `render.ts`: `render(file, source, index, scale)`, and `renderRestored(file, index, scale)`
  for a page of a restored PDF, answered as `rendered` with the source `"output"`.
  `encodeOutput(file, format)` draws the open document's output, an image
  file's one page, at one pixel a point, and posts `encoded`: the pixels, the
  file as a PNG, or as a JPEG at quality 95 (`JPEG_QUALITY`), and for a JPEG
  `before`, the working copy drawn the same way; a WebP gets the pixels alone,
  which the app writes (T39). An output or working copy of other than one page,
  or any throw, posts `apply-failed`.
- `text.ts`: `readText(page)` (returns `{ text, ink, places }`, read with
  `READING_OPTIONS`; `places` gives each character's origin, its size along its
  line without horizontal scaling, and its line's direction, at the same
  offsets), `pageText(page)`, `withPage(document, index, use)` and `withPdfPage` (the same for a PDF, giving its `PDFPage`), `pagesOf(document)` (its page indexes), and
  `text(file, index)`.
- `replace.ts`: what the writer and restore share to write a
  new text where MuPDF's redaction removes a character (patch 0006, D7):
  `naturalWidth`, `room` (D5), `putReplacement` (the four keys on a Redact
  annotation, `/ReplaceAt` in the page's unrotated user space), `readsBack`, and
  `writtenLetters` (the letters a new text was written as: the run that starts at
  its origin and spells it), by which the writer tells the stand-ins it wrote and
  its check tells a stand-in's own letters from letters left in its box.
  The caller brings the font as a font dictionary and its advances. A change
  here is a change to the write path and needs a leak fixture.
- `read.ts`: `load(bytes)` (returns a document and its model, or an
  `encrypted` or `open-failed` refusal with its sentence; `encrypted` also says
  whether the file `hadVersions`, which only the protected file can tell), and
  `documentModel(document)`.
- `images.ts`: `placedImages(page, index): PlacedImage[]`;
  `drawnPictures(page, index): Picture[]`, the pictures OCR reads (T9:
  `isPictureToRead`, drawn at least 18 points high and wide and at least 32
  pixels on the shorter side), each with P3's key; and `eachDrawnImage(page,
  visit)`, the page walk both share.
- `geometry.ts`: `quadCorners`, `transform`, `around`, `bodyOf`.
- `glyphs.ts`: `PageGlyph` (with `origin`, where its baseline starts),
  `glyphsOf(page, options)`, `shownGlyphs(page)`, the letters in a page's visible
  area, `centre`, `inside`, `overlap`, `missingGlyphs` and `movedGlyphs`.
- `clips.ts`: `clipRooms(page, places)`, how far along its line a text written
  at each place can be seen before a clipping path cuts it.
- `paths.ts`: `drawnParts(page, use, { clips })`, the parts of every path a
  page draws, one from each move step, with their steps and points in page
  space, how far a stroke reaches past its points, and `reach`, the bounds
  MuPDF's redaction judges the part by; the writer's drawing check and
  preparation's step 6 split paths with it.
- `allowlist.ts`: `stripToAllowlist(document)` (preparation's step 7) and
  `keyOutsideAllowlist(document)` (its check mode). Both walk every object
  reachable from the trailer and give each a role, one of the Arlington PDF
  Model's types, by the key and parent that lead to it and the values that
  tell its candidates apart (docs/designs/pdf-leak-suite.md, Appendix A.1).
- `allowlistRoles.generated.ts`: the role table, written by
  `tools/arlington/generate.py` from `vendor/arlington` and our decisions in
  `allowlist-decisions.json`. Edit the decisions, never the table.
- `digest.ts`: `digest(bytes)`, a 32-bit FNV-1a digest, and
  `objectDigest(reference)`, of an indirect object as written: its dictionary
  or value, and a stream's stored bytes. Preparation's picture check and the
  OCR worker's layer step compare streams with it.
- `imageData.ts`: `cutJpeg` and `cutJpx`, which cut metadata from an image's
  encoded bytes without decoding it (Appendix A.2). `cutWebpProfile(bytes)`:
  a WebP file as Chrome's encoder writes it, with its colour-profile (`ICCP`)
  chunk cut and the `VP8X` flag that names it cleared; the other chunks stay,
  and bytes after the RIFF's end go. Undefined when its chunks can't be walked
  (T39).
- `structure.ts`: `checkStructure(document)`, the structural check that
  preparation and the writer's check share: one unencrypted revision, no
  annotations or form, and no key outside the allowlist.
- `objects.ts`: `nameAt` and `objectAt`, lookups by path that stop at the
  first missing object, which MuPDF.js would otherwise throw on.
- Subdirectory: [prepare/](./prepare/README.md). Preparation,
  `prepareDocument`.
- Subdirectory: [write/](./write/README.md). The PDF write path,
  `writeAndCheck`, `WriteRefused` and `openPdf`.
- Subdirectory: [restore/](./restore/README.md). Restore into an AI's PDF, `restorePdf`.

## Invariants

- **One worker entry.** `worker.ts` is the only file here that knows it runs in
  a worker. The other files reach the UI only through `messages.ts:post`.
- **Replies keep request order.** `handle` is synchronous, so replies leave in
  the order requests came. A request that fails to parse gets an `error` with
  code `bad-message` and `file: undefined`.
- **One open document.** `state.ts:open` destroys the previous working copy
  and output before loading a new file. `current(file)` returns nothing when `file`
  is not the open file, so stale requests fail. The opened `bytes` are a copy,
  and each `apply` starts again from them. `text.ts:text` adds the page's
  ranges of our OCR layer's words, as `open` gave them, to the page text it
  reads, so the viewer selects them whole (docs/designs/ocr-and-images.md,
  T25).
- **Password-protected files are refused.** If `needsPassword()` is true,
  `read.ts:load` returns `encrypted` and never processes the file in part
  (DOC-4). A file with no pages, or one that fails to open, is refused with
  `open-failed`. `documentModel` requires every page to have a positive, finite
  size.
- **Apply gives out a written file with its warnings, and fails closed on
  anything else** (docs/designs/warn-never-refuse.md). `apply.ts:apply` destroys
  the previous output first. With edits, it posts `applied` (with the bytes
  transferred, the stand-ins written, and `warnings`, what the check found)
  once `writeAndCheck` has written the file, no rule of the check refused it
  under `checkRules`, and the output has pages; a file with no pages is refused
  with `check-failed`, as it can be neither shown nor described. A document
  with our OCR layer on a page goes through `writeAndCheck` with no edits too,
  which takes the layer out (T34), unless `hadLayer` says the original had
  another program's layer, when ours stays (T33). With no edits and no layer
  to take out, the working copy is the cleaned file: it posts a copy of the
  working bytes, with a `check-failed` finding of the whole file when
  `checkStructure` fails on the working copy, and keeps a fresh open of that
  copy as the output (review answer 6). Any throw destroys the output and
  posts the `WriteRefused`'s code and data, with no message, or
  `apply-failed` for anything else; the app words each code.
- **Error text is fixed.** Every message posted through `fail` or `refused` is
  a fixed string, at most with a page number added. Refusals from
  preparation and from the writer, and the check's findings, carry a code and,
  from the writer, where it applies (a page, and boxes), never document text. Messages from other caught exceptions are dropped
  (`apply.ts`, `render.ts`, `text.ts`, `prepare/index.ts`, `read.ts`).
- **Preparation keeps nothing.** `prepareDocument` destroys every document it
  opened. `prepareFile` posts either `prepared` (the working copy, each page's
  text and its placed images, and the removed kinds) or `refused`.
- **The allowlist deletes, never keeps.** A key its role does not allow is
  deleted and its kind recorded. An object two roles disagree on, or one with
  no role, refuses the document. The trailer's `Encrypt` stays, unwalked,
  until step 8's save drops it, as MuPDF still encrypts what it writes before
  then. Appendix A.1 of the design holds the full rules.
- **Stream data is cut or written again.** JPEG and JPEG 2000 images lose
  their metadata, behind any lossless filters, which are undone; every other
  stream whose filters are all lossless is written again from its decoded
  bytes, so nothing after its end of data stays (Appendix A.2). A one-channel
  grey soft mask becomes `DeviceGray`.
- **What counts as a placed image.** `images.ts:placedImages` collects
  images drawn through `fillImage` and `fillImageMask` only, not
  `clipImageMask`. An image's fingerprint comes from its colour, or from its
  soft mask when the colour alone is plain (`images.ts:fingerprintOfImage`).
  It skips the following:
  - images smaller than `MIN_IMAGE_SIDE`;
  - images covering less than 1 pt² of the page or more than half of it;
  - images with no fingerprint;
  - images that throw while being read.
- **Line breaks read as spaces.** In `text.ts:readText`, a `"\n"` glyph reads
  as `" "` but keeps its box. Lines and blocks end with a `LINE_END` that has
  no box.
- **Boundaries** (`.fallowrc.json`):
  - zone `pdf` may import `model`, `pdf-protocol`, `pdf-apply`,
    `pdf-prepare-file` and `pdf-restore-file`;
  - `pdf-prepare-file` (`prepareFile.ts`) may import `model`, `pdf-protocol`,
    `pdf` and `pdf-prepare`; `pdf-prepare` (`prepare/`) may import `model`
    and `pdf`, so preparation answers with model codes alone;
  - `pdf-apply` (`apply.ts`) may import `model`, `pdf-protocol`, `pdf` and
    `pdf-write`;
  - `pdf-restore-file` (`restoreFile.ts`) may import `model`, `pdf`, `pdf-protocol`
    and `pdf-restore`; `pdf-restore` (`restore/`) may import `model` and `pdf`, never
    `pdf-write`: restore uses none of the writer's cleaning or checks;
  - so `apply.ts` is the only way into `write/`, and `restoreFile.ts` into `restore/`.

## Side Effects

- Sends replies to the UI thread with `postMessage`. The `applied`,
  `prepared` and `cut` bytes, the `rendered` pixel buffers, and the `encoded`
  pixels and bytes are transferred, not copied
  (`apply.ts`, `prepareFile.ts`, `render.ts`, `handler.ts`).
- Module-level state: the `send` function (`messages.ts`), the single
  `opened` document and, in the restore worker, the restored PDFs (`state.ts`), and
  restore's fonts of the build, loaded once (`restore/font.ts`).
- Allocates MuPDF (WebAssembly) memory. It is freed in `finally` blocks, apart
  from the held working copy and output. Both are destroyed on the next `open`,
  and the held output is also destroyed at the start of the next `apply` or `show`. A restored PDF is
  held until `restoreClose`, or until the restore worker ends.
- No network, storage or DOM access (the code only calls `postMessage` and
  `addEventListener`).

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/pdf`,
  `tsc -p engine/pdf/tsconfig.worker.json`, the
  `fallow architecture --boundaries` check, and the oracle in `tests/oracle/`).
- Two unit tests guard the vendored MuPDF build (`vendor/mupdf`) rather than code here (D20 in
  `docs/designs/pseudonyms-and-restore.md`); a new build is taken only when they and the other
  tests `vendor/mupdf/README.md` lists pass:
  - `mupdfPatch.test.ts`: patch 0006 on its own. Each case builds a page, puts the patch's
    keys on Redact annotations and redacts text only. Where the patch must write, the
    replacement reads in its sentence in content-stream order and once; every other glyph
    keeps its place, font and mode; no four characters of the value are left in any string of
    the saved file, nor a font only the value used; nothing drawn away from the value changes;
    and the replacement starts at `/ReplaceAt`, in the value's size and direction, inside
    `/ReplaceWidth`, and shows. Where it must not write, the content is the same as with no
    keys. With no keys, every case gives the content snapshotted from the build before patch
    0006 (`__snapshots__/`); a new case's snapshot is recorded from that build, never from the
    vendored one.
  - `mupdfFacts.test.ts`: the six facts about MuPDF.js that the writer rests on (fonts in the
    build, each character's colour, pixel-only redaction, the edge rule of text redaction, saving
    twice, the file's own Redact annotations).
