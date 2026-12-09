# Engine

## Overview

Everything below the UI. The engine reads PDFs, keeps projects, tracks marks
and approval, and writes cleaned files, all in the browser. The app talks to it
through one `Engine` object (`./api`). `./core` implements that object. The PDF
work runs in a Web Worker (`./pdf`), restore into an AI's PDF in a second one from
the same script, Auto mode's detection in a third (`./detect`), and the model
stage's runtime in a fourth (`./detect-model`). Auto mode searches a document's stored page text with the rules
of the packs a run loads, and the Session turns the hits into found values
that become marks only when the user confirms them. The packs and their
identifiers are listed in [detect/README.md](./detect/README.md). `./host-browser` supplies the browser pieces the core asks for:
the workers, Web Locks and File System Access stores.

Each subfolder is a fallow zone, and `.fallowrc.json` limits which zones each
one may import (see Invariants).

## Interface

- `globals.ts`: declares the three platform globals the engine uses without the
  DOM library: `crypto.randomUUID`, `crypto.subtle.digest("SHA-256", …)` and
  `TextDecoder.decode`. It is listed as a fallow `supportEntry` and in
  `tsconfig.base.json` `files`.
- `tsconfig.base.json`: ES2024 with no DOM types. `model`, `storage`,
  `pdf-protocol`, `detect-protocol`, `model-protocol`, `api`, `core`, `pdf`,
  `detect` and `detect-model` each extend it with their own tsconfig. Two
  exceptions: the worker entries `pdf/worker.ts`, `detect/detectWorker.ts` and
  `detect-model/modelWorker.ts` are built by their folder's
  `tsconfig.worker.json` (adds the `WebWorker` lib; the model worker's also
  adds `vite/client` for its `?url` imports), and `host-browser`
  has no tsconfig; the root `tsconfig.json` typechecks it with the DOM
  libraries. `tsconfig.test.json` typechecks the engine's `*.test.ts` files
  with vitest types.
- Subdirectories:
  - [api](./api/README.md): the public contract. `Engine`, `Library`, `Session`, `EngineState` and the error model. Types only.
  - [core](./core/README.md): `createEngine`, which holds the dispatcher, the Library, the open Session, intake, and the PDF-worker, detection and restore clients.
  - [model](./model/README.md): the shared data model and functions over it (geometry, text, marks, matching, images, projects, spreading, ground truth). All are pure except `newDocumentId`, which calls `crypto.randomUUID()`.
  - [storage](./storage/README.md): the `Store` port, the only route to project storage.
  - [pdf-protocol](./pdf-protocol/README.md): the request and reply messages between the core and the PDF worker, and their parsers.
  - [pdf](./pdf/README.md): the PDF worker (MuPDF). Prepare, match, open, render, text and apply; and, in the restore worker, restore into an AI's PDF.
  - [detect-protocol](./detect-protocol/README.md): the messages between the core and the detection worker, and their parsers.
  - [detect](./detect/README.md): the detection worker. Auto mode's recognizer, rules, validators and packs.
  - [model-protocol](./model-protocol/README.md): the messages between the core and the model worker, and their parsers.
  - [detect-model](./detect-model/README.md): the model worker. It starts ONNX Runtime Web with a probe graph; it loads no model yet.
  - [host-browser](./host-browser/README.md): `createBrowserEngine`, which fills the core's ports with browser APIs.

## Invariants

- Zone imports allowed by `.fallowrc.json` `boundaries.rules`:
  - `model` and `storage` import no other zone.
  - `pdf-protocol` imports `model`.
  - `api` imports `model` and `storage`.
  - `detect-protocol` and `model-protocol` import `model`.
  - `core` imports `model`, `storage`, `api`, `pdf-protocol`,
    `detect-protocol` and `model-protocol`.
  - `detect` imports `model` and `detect-protocol`.
  - `detect-model` imports `model` and `model-protocol`.
  - `pdf` imports `model`, `pdf-protocol` and `pdf-apply`.
  - `pdf-apply` (`pdf/apply.ts`) imports `model`, `pdf-protocol`, `pdf` and
    `pdf-write`. It is the only zone that may import `pdf-write`
    (`pdf/write/**`), which imports only `model` and `pdf`.
  - `host-browser` imports `model`, `storage`, `pdf-protocol`, `api` and `core`.
    Three lines are exempt: `host-browser/workerChannel.ts` names
    `../pdf/worker.ts`, `../detect/detectWorker.ts` and
    `../detect-model/modelWorker.ts` to start the workers, each under a
    `fallow-ignore-next-line boundary-violation` comment.
  - `app` imports `model`, `storage`, `api` and `host-browser`, and `tests`
    may import every zone.
- Only `host-browser` and the worker entries `pdf/worker.ts`,
  `detect/detectWorker.ts` and `detect-model/modelWorker.ts` use DOM or worker
  APIs. The rest of the engine compiles against `tsconfig.base.json` (ES2024,
  no DOM) and uses only the three globals in `globals.ts`: `crypto.randomUUID`
  (`model/project.ts`, `core/stored/projects.ts`), `crypto.subtle.digest`
  (`core/intake.ts`) and `TextDecoder` (`core/stored/projects.ts`).

## Side Effects

- `globals.ts` declares types only and has no runtime effect.
- The subfolders' effects are listed in their READMEs. In short: Web Worker
  messages (`pdf`, `core/pdf-client`, `detect`, `core/detect-client`,
  `detect-model`), File System Access reads and writes
  (`host-browser`, through `core/stored`), and Web Locks (`host-browser`). None
  of the engine READMEs lists a network request.

## Verification

- Run: `pnpm test`
