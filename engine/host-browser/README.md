# engine/host-browser

## Overview

The browser host. It puts the engine together for a web page by filling the
ports of `engine/core` (`WorkerChannel`, `LockPort`, `ImageCodec`, `LoadRuler`) and the storage port
`Store` with browser APIs:

- a module Web Worker that runs MuPDF, started when the core first needs it;
- module Web Workers from the same script, the restore workers, started on demand;
- module Web Workers that run Auto mode's detection, started on demand;
- the module Web Worker that downloads the model's pieces, started once;
- Web Locks;
- the browser's image codecs: `ImageDecoder`, `createImageBitmap` and
  `OffscreenCanvas`, which decode PNG, JPEG and WebP files and write WebP;
- the app's font, through `document.fonts`, and a canvas that measures text in it;
- the File System Access API, which covers both the site's private storage and a
  folder the user picked, through `engine/browser-store`.

The app imports it from `app/App.tsx`, `app/useProjectsFolder.ts`,
`app/download.ts` and `app/account/`.

The fallow boundary rules in `.fallowrc.json` limit this folder to importing
`model`, `storage`, `pdf-protocol`, `api`, `core` and `browser-store`. The one
exception is `workerChannel.ts`, which names the worker entries
`../pdf/worker.ts`, `../detect/detectWorker.ts`,
`../detect-model/modelWorker.ts`, `../fetch/fetchWorker.ts` and
`../ocr/ocrWorker.ts`, each under a
`fallow-ignore-next-line boundary-violation` comment. The folder has no
`tsconfig.json` of its own. The root `tsconfig.json` includes it and compiles it
with the DOM libraries.

## Interface

- `createBrowserEngine(first: FirstStore, allowance: AllowancePort, build: string): Engine` (`createBrowserEngine.ts`)
  calls `createEngine` from `engine/core` with one object: the fields of the
  first store the app worked out, plus `startPdfWorker`,
  `startDetectionWorker`, `startModelWorker`, `startRestoreWorker`,
  `startFetchWorker`, `startOcrWorker`,
  `lock: webLocks`, `codec: browserImageCodec`, `ruler: browserRuler`, the account's `allowance`, which the app implements
  (`app/account/allowance.ts`), and the build's name, which each version records: `VITE_BUILD`,
  the commit id `deploy/release` hands the build, or "development" (`app/App.tsx`)
  (`createBrowserEngine.ts:createBrowserEngine`). It returns the
  `Engine` from [engine/api](../api/README.md).
- `visitorFolder.ts` (docs/designs/try-before-sign-in.md, section 5), used with
  no engine running: the folder `visitor/` of a person who has not signed in,
  and `visitor.json` beside it, which only this file reads and writes.
  `visitorFolder()` says whose the folder is: nobody's yet, which an empty file
  means too, an account's, being deleted, or unreadable. `listVisitor(demo)` lists its
  projects, but for `demo`, the id of the tour's demo project, if one was left
  there. `takeOver(owner, shown, demo)` and `deleteVisitor(shown, demo)` answer for the
  projects the person was shown; `finishDeletion()` ends a deletion a closed tab
  cut short; `clearVisitor(demo)` removes the demo and the settings of a visitor who
  left no project of their own.
- `webLocks: LockPort` (`locks.ts`) holds a lock per open project.
- `browserImageCodec: ImageCodec` (`imageCodec.ts`, docs/designs/ocr-and-images.md,
  T38, T39). `decode` counts the file's frames with `ImageDecoder`, then
  decodes it with `createImageBitmap`, which applies the file's orientation
  (`imageOrientation: "from-image"`) and converts its colours to sRGB by its
  profile; it draws the first frame on white in an sRGB `OffscreenCanvas`, so
  transparency is flattened and the pixels are eight bits a channel. It gives
  no pixels for a file of more than one frame or more pixels than asked, and
  undefined for a file it can't decode. `encodeWebp` puts the pixels on a
  canvas and writes a WebP at quality 1, which Chrome writes without loss; it
  rejects when the browser writes another type.
- `browserRuler: LoadRuler` (`textRuler.ts`, docs/designs/text-documents.md,
  section 4): loads the app's font for the text's own characters, then measures
  with a canvas. The font files are the app's own; what the font lacks is
  measured in the computer's. `appFont`, `hasFontFor` and `loadFontFor` are that font, and
  its loading, for the app's drawing of the sheet.
- `folderStore(root)` and `writeWhole(file, data)`
  (`stores.ts`): exported again from
  [engine/browser-store](../browser-store/README.md), where they moved so the
  workers can use them too.
- `startDetectionWorker(): WorkerChannel` (`workerChannel.ts`) starts a
  detection worker. Every start function shares `channelOf(worker)`.
- `startFetchWorker(): WorkerChannel` (`workerChannel.ts`) starts the download
  worker, which fetches and stores the model's pieces.
- `startOcrWorker(): WorkerChannel` (`workerChannel.ts`) starts an OCR
  worker, which runs MuPDF and, once asked for, the OCR engine
  (docs/designs/ocr-and-images.md, T37).
- `startModelWorker(): WorkerChannel` (`workerChannel.ts`) starts a model
  worker, which runs ONNX Runtime Web for the model stage of Auto mode.
- `startRestoreWorker(): WorkerChannel` (`workerChannel.ts`) starts a restore
  worker: another PDF worker, from the same script, which restores an AI's PDF.
- `startPdfWorker(): WorkerChannel` (`workerChannel.ts`) starts the PDF worker
  and wraps `postMessage`, `message`, `messageerror`, `error` and `terminate`.

## Invariants

- One tab at a time holds a project. `webLocks.acquire` requests the lock with
  `ifAvailable: true` and resolves `undefined` when another holder has it. The
  lock is held until `release()`, or until the tab closes (`locks.ts:webLocks`).

- The visitor's folder changes hands or goes only while no tab runs a visitor's
  app: each of those takes the Web Lock `redactorator-visitor-app` for itself,
  if it is free, and reads `visitor.json` and the list again inside it before
  it writes (`visitorFolder.ts:alone`).
- A deletion is written down before the first file goes and until the last one
  has (`visitorFolder.ts:deleteVisitor`).

## Side Effects

- Starts a module Web Worker from `../pdf/worker.ts` once, when the core
  first asks, and terminates it on request (`workerChannel.ts:startPdfWorker`).
- Starts another module Web Worker from `../pdf/worker.ts` each time the core
  asks for a restore worker, and terminates it on request
  (`workerChannel.ts:startRestoreWorker`).
- Starts a module Web Worker from `../detect/detectWorker.ts` each time the
  core asks, and terminates it on request
  (`workerChannel.ts:startDetectionWorker`).
- Starts a module Web Worker from `../detect-model/modelWorker.ts` each time
  the core asks, and terminates it on request
  (`workerChannel.ts:startModelWorker`). The core does not ask yet.
- Starts a module Web Worker from `../fetch/fetchWorker.ts` once, as the engine
  starts (`workerChannel.ts:startFetchWorker`). It is the one worker that makes
  a request beyond the app's own files: the model's pieces.
- Starts a module Web Worker from `../ocr/ocrWorker.ts` each time the core
  asks, for a reading or a layer step, and terminates it on request
  (`workerChannel.ts:startOcrWorker`). It asks for one file of the app's own,
  the engine's, when the engine is first needed.
- Holds Web Locks named `redactorator-project:<projectId>`
  (`locks.ts:webLocks`).
- Reads, writes, lists and recursively removes files and folders through
  `engine/browser-store`.
- Makes no network requests. No file here calls `fetch`, `XMLHttpRequest`,
  `sendBeacon` or `WebSocket`.

## Verification

- Run: `pnpm test`. It includes `tsc -p .`, which covers `engine/host-browser`,
  and `pnpm exec fallow architecture --boundaries`.
