# engine/pdf-protocol

## Overview

The message contract between the UI side and the PDF Web Worker
(`engine/pdf`). It holds the request and reply types, plus the parsers that turn
an untrusted `postMessage` payload into a typed message or `undefined`. The
code is pure, with no state.

Importers: `engine/pdf` (see [../pdf/README.md](../pdf/README.md)),
`engine/core/pdf-client/`, `engine/core/restore-client/`, and `tests/e2e/fakes.ts`. The
restore worker runs the PDF worker's script and speaks the same protocol.

## Interface

`messages.ts`:

- Branded numbers, and the guard for each: `FileNumber` / `isFileNumber`,
  `PreparationNumber` / `isPreparationNumber`, `MatchNumber` / `isMatchNumber`.
  Each guard accepts only a positive integer.
- `READER_TAG` (`"pdf-5"`): how this build prepares and reads PDFs, its MuPDF
  build included. It became `pdf-4` in phase 7's slice S1, where a working copy
  can first hold our OCR layer and a prepared reading lists its pictures to read,
  and `pdf-5` in slice S6, where preparation deletes another program's text layer
  over a picture (docs/designs/ocr-and-images.md, T41). It changes on any change to preparation, to reading, or to
  `vendor/mupdf`'s patches or `SHA256SUMS`. and on any change to how a text document is read or laid out
  (`engine/text`). The core reads it from here, so
  the core and the worker share one constant.
- `PdfRequest`: one of `prepare` (`preparation`, `bytes`), `wrap`
  (`preparation`, `image`: an image file's pixels as the browser decoded them,
  wrapped as a one-page PDF, one point a pixel, and prepared as `prepare`
  prepares a file, with the same answer; docs/designs/ocr-and-images.md, T38), `tryPassword`
  (`attempt`, `bytes`, `password`?: whether the password opens the file, or with none whether it needs
  one), `unlock` (`attempt`, `bytes`, `password`: the file without its password), `match` (`match`,
  `keys`, `documents` as each page's characters), `open` (`file`, `bytes`,
  `ocr`: each page's `OcrRange`s, as the stored page text has them, empty for
  a page with none),
  `render` (`file`, `source`, `page`, `scale`), `text` (`file`, `page`),
  `apply` (`file`, `edits`, `appearance`, `hadLayer`: the original had another
  program's text layer, so our layer stays without the marked words, T33), `show` (`file`, `bytes`: a file
  `apply` made earlier for the open document, opened again as its output),
  `encode` (`file`, `format`: the output `apply` made, an image file's one
  page, drawn at one pixel a point and written as a PNG or a JPEG; for a WebP
  the pixels alone, T39), `cutProfile` (`file`, `bytes`: a WebP the app wrote,
  whose colour profile Chrome's encoder added is cut),
  or, for the restore worker only,
  `restore` (`file`, `bytes`, and `records`, each a stand-in and the text it stood
  for), `restorePage` (`file`, `page`, `scale`) or `restoreClose` (`file`). There
  `file` numbers each PDF restored.
- `PdfReply`: one of `ready` (`readerTag`), `prepared` (`preparation`,
  `preparedBytes`, `reading`, with each page's pictures to read, `removed`), `tried` (`attempt`, `answer`,
  one of `triedAnswers`), `unlocked` (`attempt`, `bytes`) or `not-unlocked` (`attempt`, `error`), `matched`, `refused`, `opened`,
  `rendered`, `text`, `applied` (`bytes`, `output`, `written`, each stand-in
  the file holds with its page and box, and `warnings`, the `CheckReport` of what
  the check on the file found, `engine/model/check.ts`), `shown` (`file`), `encoded` (`file`,
  `image`, the page as drawn; `bytes`, the PNG or JPEG file, absent for a
  WebP; `before`, for a JPEG only, the working copy drawn the same way, so the
  app's check knows what the cleaned page changed), `cut` (`file`, `bytes`),
  `restored` (`file`, `bytes`, `pages`,
  `count`), or `error` (`file: FileNumber | undefined`). `restorePage` is
  answered with `rendered`, its `source` `"output"`.
- `engineErrorCodes`: `open-failed`, `encrypted`, `render-failed`,
  `text-failed`, `apply-failed`, `check-failed`, `unsupported-form`,
  `prepare-failed`, `image-too-large`, `image-frames`, `mark-lost`, `extra-text-removed`, `text-moved`,
  `drawing-under-value`, `stand-in-missing`,
  `partly-covered-drawing`, `restore-failed`, `bad-message`.
- `PdfError { code, message?, data?, hadVersions? }` (`hadVersions` with `encrypted` only), where `data` is a `CheckPlace`,
  `{ page?, boxes? }`, from `engine/model/check.ts`. `DocumentFound` extends `Found` with `document` and
  `page`.

`parse.ts`:

- `parsePdfRequest(data: unknown): PdfRequest | undefined`
- `parsePdfReply(data: unknown): PdfReply | undefined`

## Invariants

- **Parsers fail closed.** A payload with an unknown `type`, or any field that
  fails its guard, parses to `undefined`. Nested values are parsed with
  `parseAll`, which drops the whole message when one element fails
  (`parse.ts`).
- **What each message must carry.**
  - `prepare`, `wrap`, `tryPassword`, `unlock` and `match` carry no `file`. Every other request needs a valid
    `FileNumber` (`parsePdfRequest`).
  - The `bytes` of `prepare`, `tryPassword`, `unlock`, `unlocked`, `open`, `show`, `cutProfile`, `applied`, `cut`,
    `restore` and `restored`, and `prepared`'s `preparedBytes`, must be an
    `ArrayBuffer`; `encoded.bytes` is absent or an `ArrayBuffer`.
  - `encode.format` must be one of `imageFormats` (`png`, `jpeg`, `webp`).
  - Each of `restore`'s `records` needs a stand-in of the right form (`isStandIn`)
    and a string; `restored.count` is a whole number.
  - `render.scale` and `restorePage.scale` must be positive numbers. `source` must be `"original"`
    or `"output"` (`isSource`).
- **Reply shape.**
  - `rendered.image`, `wrap.image`, and `encoded.image` and `before` need
    positive integer `width`/`height` and a
    `Uint8ClampedArray` backed by an `ArrayBuffer` whose length is
    `width * height * 4` (`parsePixels`).
  - Each `matched.found` entry needs `start < end` (`parseFound`).
  - An error's `code` must be one of `engineErrorCodes`, its `message` absent
    or a string, and its `data` absent or holding only a `page` and `boxes`,
    so no document text can ride along (`parseEngineError`, with
    `engine/model/check.ts:parsePlace`).
  - `applied.warnings` must be a report of at most 20 findings, each holding
    only a check code, a `page` and `boxes`, and a whole `more`
    (`engine/model/check.ts:parseCheckReport`).
  - `ready` must carry a reader tag; the client stops a worker whose tag is
    not `READER_TAG`.
  - Each `prepared.removed` entry must be a `RemovalKind`.
  - `error.file` is either `undefined` (the worker could not read the request)
    or a valid `FileNumber`.
- The worker echoes `file` in every file reply, so the UI can drop a reply
  about a file the user has since replaced (comment in `messages.ts`).
- The worker sends `applied` for a file it wrote, with what the check found in
  `warnings`, unless a rule whose switch is `"refuse"` refused it
  (docs/designs/warn-never-refuse.md). Otherwise it sends `error` with a writer
  refusal's code and data, or `apply-failed` (comment in `messages.ts:PdfReply`;
  enforced in `engine/pdf/apply.ts`).
- `engineErrorCodes` is every `ReaderErrorCode`, `WriterErrorCode` and
  `RestoreErrorCode`, from the model's `readerErrorCodes`, `writerErrorCodes` and
  `restoreErrorCodes`, and `bad-message`.
- **Boundary.** `.fallowrc.json` zone `pdf-protocol` may import only `model`.

## Side Effects

- None. These are types and pure parsers.

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/pdf-protocol` and the
  `fallow architecture --boundaries` check).
