# Engine core

## Overview

The engine root. `createEngine` builds one engine over a function that starts
the PDF worker, one that starts detection workers, one that starts model workers, one that starts restore workers, one that starts the download worker, a project lock, the host's image codecs and its measure of text, and the first store. It holds all engine state in one dispatcher
and publishes it to the app as `EngineState`. The state holds a `revision`
counter and five parts: the worker's status, the problems still shown, the
Library (the project list, settings and the store), the model's state, and at
most one open Session (a project held open for editing). The core never names a platform API. It asks its host for a lock,
a worker channel and image codecs through `ports.ts`, and for the account's allowance of documents
through `AllowancePort` in `engine/api/facade.ts`.

## Interface

- `createEngine.ts:createEngine(start: FirstStore & { startPdfWorker: () => WorkerChannel; startDetectionWorker: () => WorkerChannel; startModelWorker: () => WorkerChannel; startRestoreWorker: () => WorkerChannel; startFetchWorker: () => WorkerChannel; startOcrWorker: () => WorkerChannel; lock: LockPort; allowance: AllowancePort; codec: ImageCodec; ruler: LoadRuler; build: string }): Engine`
  returns `{ getState, subscribe, library, session, model }` (the `Engine` facade from
  `engine/api/facade.ts`). `startModelWorker` starts the model stage's worker
  (`engine/detect-model`), which the model client starts for each model stage
  of a run (docs/designs/model-stage.md).
- `dispatcher.ts:createDispatcher(initial, reduce): Dispatcher<S, R>` with
  `getState`, `dispatch(record, ...effects)` and `subscribe(listener)`.
- `intake.ts:intake(files, preparers, budget, ocr, held, onDocument?): Promise<Intake>` returns
  `{ added: NewDocument[]; waiting: NewWaiting[]; refused: Refusal[] }`; `preparers` (`Preparers`) is
  the PDF worker's client, the host's image codec and its measure of text; `budget` is the number of
  documents the account may still add, or `"unlimited"`; `onDocument` is told the
  number of each chosen document, from 1, as intake starts on it, up to the total
  `chosenDocuments` gives. `chosenDocuments(files, budget)`: the names of the chosen
  PDFs and image files intake prepares, in its order, at most `budget` of them; it cannot know a
  file of `held` before reading it, so the count stops at the files the budget
  takes. `createEngine` reads the budget from the allowance at each intake;
  the open project's Session gives its `held`, and making a project gives none.
- `intake.ts:intakeOpened(files, password, preparers, budget, ocr, held)`: intake
  of the waiting files a password opened (docs/designs/password-protected-pdfs.md,
  section 4), in the order given: each unlocked and prepared, under its own id,
  until `budget` are accepted. An id in `held` uses none of the budget. Each
  refusal has the file's id, and each `NewDocument` reads its protected original
  again as it is written (`bytes` is a function) and has its `unlocked` copy.
- `intake.ts:prepareOriginal(bytes, format, preparers, unlocked)`: a document's original
  prepared by the PDF worker. A PDF (`format` undefined) goes to `prepare`; only
  when that is refused with `encrypted` is `unlocked` asked for the file without
  its password, which is prepared instead, with `old-revisions` among its removed
  kinds when the protected file had earlier versions. An
  image file of `format` is decoded by the host's `codec.decode` and its pixels
  are wrapped as a one-page PDF by the worker's `wrap` (docs/designs/ocr-and-images.md,
  T38). An image the host can't decode is refused with `unsupported-file`, one
  of more than one frame with `image-frames`, and one of more than 40 million
  pixels (`MOST_IMAGE_PIXELS`) with `image-too-large`. A text (`format` "text")
  is laid out with no worker (`textDocument.ts:prepareText`). Intake, the reading queue
  and preparing again for a new build all prepare an original through it.
- `textDocument.ts`: a text document's prepared files
  (docs/designs/text-documents.md). `prepareText(bytes, ruler)`: the working
  copy, which is the text itself, and its one page text; `sheetOf`: a text read
  and laid out; `readAgain(bytes, text)`: the working copy read again, undefined
  when the stored page text is not what it reads as; `sheetHandle`: the handle
  of a sheet, with the sheet in it. Why intake refuses a chosen text
  (section 5 of the design): `refusedUnread(file)`, `text-in-folder` for one in a
  folder and `text-too-long` for one of more than 1.2 MB, neither of which is read;
  `refusedText(bytes)`, `text-not-plain` for bytes that are not UTF-8 or hold a NUL,
  `text-too-long` for more than 300,000 characters (code points), which it counts
  in the error's data, and `text-empty` for one with nothing to read. A refused text
  uses none of the budget.
- `claim.ts`: the two ways a new document is claimed from the allowance.
  `keepClaimed(allowance)` is the write step's `keep`, for adding files and for
  a new project from files: it claims the written ids and keeps those granted,
  with `free-limit` for the others, or keeps none with `count-unreachable` when
  no answer came. `allowedClaimed(allowance)` is import's `allowed`: it claims
  every id with `allOrNothing` and allows the import only when all are granted;
  otherwise it answers the documents needed (the ids not granted, since a
  refused claim grants only those counted before) and the documents left, or
  `count-unreachable`.
- `ports.ts:LockPort` (`acquire(projectId)`), `LockHold` (`release()`),
  `WorkerChannel` (`post`, `onMessage`, `onMessageError`, `onError`,
  `terminate`) and `ImageCodec`: `decode(bytes, format, mostPixels)` gives a
  `DecodedImage` (`frames`, and `pixels`, the first frame
  upright by the file's orientation, in sRGB, opaque on white, eight bits a
  channel, while the file has one frame and at most `mostPixels` pixels), or
  undefined when the host can't decode it; `encodeWebp(image)` writes opaque
  pixels as a WebP file without loss, and rejects when the host can't;
  and `LoadRuler`, which gives a `TextRuler` once the host has loaded the app's
  font for the text's own characters. The account's allowance, `AllowancePort`, is a port too, but
  the app implements it, so it is in the public contract,
  [engine/api](../api/README.md) (`facade.ts`).
- `problems.ts:problems(current, change, revision)` and
  `sessionProblems(current, change, revision)`.
- Subdirectories:
  - [session](./session/README.md): the open Session, with its facade, gate, slices and effects.
  - [library](./library/README.md): the project list, settings and store, with its facade, gate, slices and effects.
  - [stored](./stored/README.md): projects, their tables of stand-ins and settings as kept in a Store.
  - [formats](./formats/README.md): versioned JSON encoders and parsers for the stored files.
  - [pdf-client](./pdf-client/README.md): the engine-side client for the PDF worker.
  - [detect-client](./detect-client/README.md): the engine-side clients for Auto mode's detection and model workers, and the page loop they share.
  - [restore-client](./restore-client/README.md): the engine-side client for the restore worker, which restores an AI's PDF.
  - [model-store](./model-store/README.md): the model's state at the root, and the client of the download worker.
  - [ocr-client](./ocr-client/README.md): the engine-side client for the OCR worker.
- `hash.ts` exports again `sha256`, which moved to `engine/storage`.

## Invariants

- One dispatch pass commits a record's new state, starts its effects in order,
  then notifies listeners once. A record dispatched during a pass waits its turn,
  and a record that changes nothing notifies no one (`dispatcher.ts:createDispatcher`).
- A Session change lands only when it comes from the Session that is open now.
  Work started by a closed Session never reaches the next one
  (`createEngine.ts:reduceSession`, `open?.session !== from`).
- `revision` goes up only when the state actually changes (`createEngine.ts:reduce`).
  `getState` returns the same published object until it does
  (`createEngine.ts:createEngine`, `publishedFrom`).
- Problems (`problems.ts:problems`, `problems.ts:sessionProblems`):
  - `storeLoaded` replaces them with the load's own problems, and
    `storeLoadFailed` replaces them with one `projects-read-failed`.
  - `problemRaised` adds one.
  - `opened`, `changeStarted` and `imported` clear them.
  - `approval-failed` is added when an approval fails, and lasts until the next
    approval starts (`planning`) or lands (`approved`), or its project closes
    (`closed`).
  - `spread-failed` is added when the other places of a new mark's value in its
    document could not be found, once however many times that happens, and lasts
    as long.
  - `stand-ins-unreadable` is raised just after `opened` when the project's
    table of stand-ins can't be read, and lasts until its project closes:
    `storeLoaded`, `storeLoadFailed`, `changeStarted` and `imported` keep it,
    and `closed` removes it (`problems.ts:untilClosed`).
  - `newer-release` is raised just after `opened` when the project's folder
    holds `.localguard/project-4.json`, a newer release's record
    (`library/effects/open.ts:notices`). It is kept as any raised problem is:
    the next `storeLoaded`, `opened`, `changeStarted` or `imported` replaces
    or clears it, and `closed` keeps it.
- Intake (`intake.ts:intake`) skips hidden files (names starting with `.`) and
  reads the rest sorted by path. Once as many files are accepted as the budget
  allows, every later document is refused with `free-limit`; a file refused for any
  other reason uses none of the budget. A file whose SHA-256 is in `held`, the
  project's removed files, takes its old id and uses none of the budget, so it
  is taken with none left; each held id goes to the first such file, and a
  second copy is a new document (docs/designs/ocr-and-images.md, T43). While
  `held` has an id no file has taken, each chosen document is read and fingerprinted
  before the budget is applied. A PDF that needs a password goes to `waiting`,
  under a held id or a new one, with its hash and size and without its bytes,
  and uses none of the budget; past the budget each PDF is read, and the worker
  asked only that (`tryPassword`), so a file's name does not decide whether it
  is listed (docs/designs/password-protected-pdfs.md, section 3). A file may be a document by its type or name: a
  PDF by `application/pdf` or a `.pdf` name (`model/document.ts:isPdfFile`), an
  image file by `image/png`, `image/jpeg` or `image/webp` or a `.png`, `.jpg`,
  `.jpeg` or `.webp` name (`model/document.ts:isImageFile`). Once read, its
  first bytes decide (`model/document.ts:imageFormatOf`): a PNG, JPEG or WebP
  file is prepared as an image file of that format, whatever its name; any
  other is prepared as a PDF when its type or name says PDF. A `.txt` file is a
  text by its name alone (`model/document.ts:isTextFile`). A file that is
  neither is refused with `unsupported-file`, one that cannot be read with
  `unreadable-file`, and one the decoder or the worker's preparation refuses
  with its code (`prepareOriginal`). Every other added file gets a new
  `newDocumentId()`, its SHA-256 (`storage/hash.ts:sha256`), what preparation
  made of it, and for an image file its `format`; intake stores nothing. A file is to be read (`toRead`) when the setting `ocr` is on and
  preparation listed pictures to read (docs/designs/ocr-and-images.md, T5).
- `.fallowrc.json`: the `core` zone may import only `model`, `text`, `storage`, `api`,
  `pdf-protocol`, `detect-protocol`, `model-protocol`, `fetch-protocol` and
  `ocr-protocol`.
- The model's download starts by itself, with no question, once the stored
  settings have been read and whenever they, the open project's own choice or the model's state change, when
  the model is absent, the user has agreed, and one of them asks for the model
  with at least one kind on (`createEngine.ts`,
  `model-store/slice.ts:startsByItself`).

## Side Effects

- Builds the PDF-worker client over `start.startPdfWorker`
  (`createEngine.ts`, `pdfClient(start.startPdfWorker)`). The client starts
  the worker when a Session opens, or at its first request, such as intake's
  of files chosen on the projects page; until then the worker's status is
  `unstarted`. Worker status changes are dispatched as `workerChanged`.
- Gives the host's `start.codec` to intake and to every Session, which decode
  image files with it and write a WebP output with it (`createEngine.ts`).
- Builds the detection client over `start.startDetectionWorker` and gives it
  to every Session (`createEngine.ts`). It starts no worker until a run.
- Builds the model client over `start.startModelWorker` and gives it to every
  Session, with `checkModel`, which asks the model-store client to check the
  stored pieces after a model stage found the stored model at fault
  (`createEngine.ts`). It starts a worker for each model stage only.
- Builds the model-store client over `start.startFetchWorker`, which starts the
  download worker at once and asks it whether the model is stored
  (`createEngine.ts`, `modelStoreClient`).
- Builds the OCR client over `start.startOcrWorker` and gives it to every
  Session, whose reading queue starts its worker for a reading or a layer step
  and ends it when the queue is empty or the Session closes. It tells the open
  Session each time the setting `ocr` changes (`OpenSession.ocrSettingChanged`).
- Builds the restore client over `start.startRestoreWorker` and gives it to every
  Session (`createEngine.ts`). It starts no worker until a PDF is restored, and its
  worker's status is not the engine's `worker`.
- Reads the bytes of chosen files, and hashes them with `crypto.subtle.digest`
  (`storage/hash.ts:sha256`).
- Store I/O, project locks and worker requests happen in the subdirectories'
  effects. No file in this folder makes a network request: the download
  worker does, and the core sends it a step's name only.

## Verification

- Run: `pnpm test`
