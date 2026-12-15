# Engine core

## Overview

The engine root. `createEngine` builds one engine over a PDF-worker channel, a
function that starts detection workers, one that starts model workers, one that starts restore workers, one that starts the download worker, a project lock and the first store. It holds all engine state in one dispatcher
and publishes it to the app as `EngineState`. The state holds a `revision`
counter and five parts: the worker's status, the problems still shown, the
Library (the project list, settings and the store), the model's state, and at
most one open Session (a project held open for editing). The core never names a platform API. It asks its host for a lock,
a worker channel through `ports.ts`, and for the account's allowance of documents
through `AllowancePort` in `engine/api/facade.ts`.

## Interface

- `createEngine.ts:createEngine(start: FirstStore & { worker: WorkerChannel; startDetectionWorker: () => WorkerChannel; startModelWorker: () => WorkerChannel; startRestoreWorker: () => WorkerChannel; startFetchWorker: () => WorkerChannel; startOcrWorker: () => WorkerChannel; lock: LockPort; allowance: AllowancePort }): Engine`
  returns `{ getState, subscribe, library, session, model }` (the `Engine` facade from
  `engine/api/facade.ts`). `startModelWorker` starts the model stage's worker
  (`engine/detect-model`), which the model client starts for each model stage
  of a run (docs/designs/model-stage.md).
- `dispatcher.ts:createDispatcher(initial, reduce): Dispatcher<S, R>` with
  `getState`, `dispatch(record, ...effects)` and `subscribe(listener)`.
- `intake.ts:intake(files, client, budget, ocr, held, onPdf?): Promise<Intake>` returns
  `{ added: NewDocument[]; refused: Refusal[] }`; `budget` is the number of
  documents the account may still add, or `"unlimited"`; `onPdf` is told the
  number of each chosen PDF, from 1, as intake starts on it, up to the total
  `chosenPdfs` gives. `chosenPdfs(files, budget)`: the names of the chosen PDFs
  intake prepares, in its order, at most `budget` of them; it cannot know a
  file of `held` before reading it, so the count stops at the files the budget
  takes. `createEngine` reads the budget from the allowance at each intake;
  the open project's Session gives its `held`, and making a project gives none.
- `claim.ts`: the two ways a new document is claimed from the allowance.
  `keepClaimed(allowance)` is the write step's `keep`, for adding files and for
  a new project from files: it claims the written ids and keeps those granted,
  with `free-limit` for the others, or keeps none with `count-unreachable` when
  no answer came. `allowedClaimed(allowance)` is import's `allowed`: it claims
  every id with `allOrNothing` and allows the import only when all are granted;
  otherwise it answers the documents needed (the ids not granted, since a
  refused claim grants only those counted before) and the documents left, or
  `count-unreachable`.
- `ports.ts:LockPort` (`acquire(projectId)`), `LockHold` (`release()`) and
  `WorkerChannel` (`post`, `onMessage`, `onMessageError`, `onError`,
  `terminate`). The account's allowance, `AllowancePort`, is a port too, but
  the app implements it, so it is in the public contract,
  [engine/api](../api/README.md) (`facade.ts`).
- `problems.ts:problems(current, change, revision)` and
  `approvalProblems(current, change, revision)`.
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
- Problems (`problems.ts:problems`, `problems.ts:approvalProblems`):
  - `storeLoaded` replaces them with the load's own problems, and
    `storeLoadFailed` replaces them with one `projects-read-failed`.
  - `problemRaised` adds one.
  - `opened`, `changeStarted` and `imported` clear them.
  - `approval-failed` is added when an approval fails, and lasts until the next
    approval starts (`planning`) or its project closes (`closed`).
  - `stand-ins-unreadable` is raised just after `opened` when the project's
    table of stand-ins can't be read, and lasts until its project closes:
    `storeLoaded`, `storeLoadFailed`, `changeStarted` and `imported` keep it,
    and `closed` removes it (`problems.ts:untilClosed`).
- Intake (`intake.ts:intake`) skips hidden files (names starting with `.`) and
  reads the rest sorted by path. Once as many files are accepted as the budget
  allows, every later PDF is refused with `free-limit`; a file refused for any
  other reason uses none of the budget. A file whose SHA-256 is in `held`, the
  project's removed files, takes its old id and uses none of the budget, so it
  is taken with none left; each held id goes to the first such file, and a
  second copy is a new document (docs/designs/ocr-and-images.md, T43). While
  `held` has an id no file has taken, each PDF is read and fingerprinted
  before the budget is applied; with `held` empty, a PDF past the budget is
  neither read nor prepared. A file counts as a PDF by its type
  `application/pdf` or a `.pdf` name (`model/document.ts:isPdfFile`). A file that is not a
  PDF is refused with `not-pdf`, one that cannot be read with
  `unreadable-file`, and one the worker's preparation refuses with the
  worker's own error. Every other added file gets a new `newDocumentId()`, its
  SHA-256 (`storage/hash.ts:sha256`) and what preparation made of it; intake stores
  nothing. A file is to be read (`toRead`) when the setting `ocr` is on and
  preparation listed pictures to read (docs/designs/ocr-and-images.md, T5).
- `.fallowrc.json`: the `core` zone may import only `model`, `storage`, `api`,
  `pdf-protocol`, `detect-protocol`, `model-protocol`, `fetch-protocol` and
  `ocr-protocol`.
- The model's download starts by itself, with no question, once the stored
  settings have been read and whenever they or the model's state change, when
  the model is absent, the user has agreed, and `auto` asks for the model
  with at least one kind on (`createEngine.ts`,
  `model-store/slice.ts:startsByItself`).

## Side Effects

- Starts the PDF-worker client over the host's `WorkerChannel`
  (`createEngine.ts`, `pdfClient(start.worker)`). Worker status changes are
  dispatched as `workerChanged`.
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
