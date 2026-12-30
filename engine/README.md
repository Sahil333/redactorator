# Engine

## Overview

Everything below the UI. The engine reads PDFs, keeps projects, tracks marks
and approval, and writes cleaned files, all in the browser. The app talks to it
through one `Engine` object (`./api`). `./core` implements that object. The PDF
work runs in a Web Worker (`./pdf`), restore into an AI's PDF in a second one from
the same script, Auto mode's detection in a third (`./detect`), and the model
stage's runtime in a fourth (`./detect-model`), the download of the model's
pieces in a fifth (`./fetch`), the one place that makes a request beyond the
app's own files, and OCR in a sixth (`./ocr`), which reads the pictures of
documents still being read and writes their invisible text layer
(docs/designs/ocr-and-images.md). Auto mode searches a document's stored page text with the rules
of the packs a run loads, and the Session turns the hits into found values
that become marks only when the user confirms them. The packs and their
identifiers are listed in [detect/README.md](./detect/README.md). `./host-browser` supplies the browser pieces the core asks for:
the workers, Web Locks and File System Access stores, which live in
`./browser-store` so the workers can use them too. The app supplies the
account's allowance of documents (`AllowancePort`): intake takes files only
within its budget, and every new document is claimed from it before it joins a
project (docs/designs/accounts-and-offline.md, section 8).

Each subfolder is a fallow zone, and `.fallowrc.json` limits which zones each
one may import (see Invariants).

## Interface

- `globals.ts`: declares the four platform globals the engine uses without the
  DOM library: `crypto.randomUUID`, `crypto.subtle.digest("SHA-256", …)`,
  `TextDecoder.decode` and `TextEncoder.encode`. It is listed as a fallow `supportEntry` and in
  `tsconfig.base.json` `files`.
- `tsconfig.base.json`: ES2024 with no DOM types. `model`, `text`, `storage`,
  `pdf-protocol`, `detect-protocol`, `model-protocol`, `fetch-protocol`,
  `ocr-protocol`, `api`, `core`, `pdf`, `detect`, `detect-model`, `fetch` and
  `ocr` each extend it with their own tsconfig. Three exceptions: the worker
  entries `pdf/worker.ts`, `detect/detectWorker.ts`,
  `detect-model/modelWorker.ts`, `fetch/fetchWorker.ts` and
  `ocr/ocrWorker.ts` are built by their folder's `tsconfig.worker.json`
  (adds the `WebWorker` lib; the model worker's also adds `vite/client` for its
  `?url` imports); `browser-store`'s tsconfig adds the `DOM` lib, which types
  a folder's `entries()`, and leaves out `globals.ts`, which that lib declares
  itself; and `host-browser` has no tsconfig; the root `tsconfig.json`
  typechecks it with the DOM libraries. `tsconfig.test.json` typechecks the engine's `*.test.ts` files
  with vitest types.
- Subdirectories:
  - [api](./api/README.md): the public contract. `Engine`, `Library`, `Session`, `EngineState` and the error model. Types only.
  - [core](./core/README.md): `createEngine`, which holds the dispatcher, the Library, the open Session, intake, and the PDF-worker, detection and restore clients.
  - [model](./model/README.md): the shared data model and functions over it (geometry, text, marks, matching, images, projects, spreading, proposals, ground truth). All are pure except `newDocumentId`, which calls `crypto.randomUUID()`.
  - [text](./text/README.md): a text document read, laid out, written and checked. Pure.
  - [storage](./storage/README.md): the `Store` port, the only route to project storage, and `sha256`.
  - [browser-store](./browser-store/README.md): `Store` over the browser's File System Access API, for the page and the workers.
  - [pdf-protocol](./pdf-protocol/README.md): the request and reply messages between the core and the PDF worker, and their parsers.
  - [pdf](./pdf/README.md): the PDF worker (MuPDF). Prepare, match, open, render, text and apply; and, in the restore worker, restore into an AI's PDF.
  - [detect-protocol](./detect-protocol/README.md): the messages between the core and the detection worker, and their parsers.
  - [detect](./detect/README.md): the detection worker. Auto mode's recognizer, rules, validators and packs.
  - [model-protocol](./model-protocol/README.md): the messages between the core and the model worker, and their parsers.
  - [detect-model](./detect-model/README.md): the model worker. It starts ONNX Runtime Web with a probe graph; it loads no model yet.
  - [fetch-protocol](./fetch-protocol/README.md): the messages between the core and the download worker, the shape of `model-files.json`, and their parsers.
  - [fetch](./fetch/README.md): the download worker. It fetches, checks and stores the model's pieces.
  - [ocr-protocol](./ocr-protocol/README.md): the messages between the core and the OCR worker, and their parsers.
  - [ocr](./ocr/README.md): the OCR worker. It decodes a page's pictures, has the OCR engine read them, and writes our layer.
  - [host-browser](./host-browser/README.md): `createBrowserEngine`, which fills the core's ports with browser APIs.

## Invariants

- Zone imports allowed by `.fallowrc.json` `boundaries.rules`:
  - `model`, `storage` and `fetch-protocol` import no other zone.
  - `browser-store` imports `storage`.
  - `fetch` imports `fetch-protocol`, `storage` and `browser-store`. It may not
    import `model`, where a page's, a finding's and the settings' types live.
  - `pdf-protocol` imports `model`.
  - `text` imports `model`.
  - `api` imports `model` and `storage`.
  - `detect-protocol`, `model-protocol` and `ocr-protocol` import `model`.
  - `core` imports `model`, `text`, `storage`, `api`, `pdf-protocol`,
    `detect-protocol`, `model-protocol`, `fetch-protocol` and `ocr-protocol`.
  - `ocr` imports `model`, `ocr-protocol` and `pdf`: the OCR worker runs MuPDF
    itself.
  - `detect` imports `model` and `detect-protocol`.
  - `detect-model` imports `model`, `model-protocol`, `storage` and
    `browser-store`.
  - `pdf` imports `model`, `pdf-protocol` and `pdf-apply`.
  - `pdf-apply` (`pdf/apply.ts`) imports `model`, `pdf-protocol`, `pdf` and
    `pdf-write`. It is the only zone that may import `pdf-write`
    (`pdf/write/**`), which imports only `model` and `pdf`.
  - `host-browser` imports `model`, `storage`, `pdf-protocol`, `api`, `core`
    and `browser-store`. Five lines are exempt: `host-browser/workerChannel.ts`
    names `../pdf/worker.ts`, `../detect/detectWorker.ts`,
    `../detect-model/modelWorker.ts`, `../fetch/fetchWorker.ts` and
    `../ocr/ocrWorker.ts` to start the workers, each under a
    `fallow-ignore-next-line boundary-violation` comment.
  - `app` imports `model`, `storage`, `api` and `host-browser`, and
    `browser-store` through what `host-browser/stores.ts` exports again; `tests`
    may import every zone.
- Only `host-browser`, `browser-store` and the worker entries `pdf/worker.ts`,
  `detect/detectWorker.ts`, `detect-model/modelWorker.ts`,
  `fetch/fetchWorker.ts` and `ocr/ocrWorker.ts` use DOM or worker APIs. The rest of the engine compiles against `tsconfig.base.json` (ES2024,
  no DOM) and uses only the four globals in `globals.ts`: `crypto.randomUUID`
  (`model/project.ts`, `core/stored/projects.ts`), `crypto.subtle.digest`
  (`storage/hash.ts`), `TextDecoder` (`core/stored/projects.ts`,
  `text/source.ts`) and `TextEncoder` (`core/session/effects/textFile.ts`).

## Side Effects

- `globals.ts` declares types only and has no runtime effect.
- The subfolders' effects are listed in their READMEs. In short: Web Worker
  messages (`pdf`, `core/pdf-client`, `detect`, `core/detect-client`,
  `detect-model`, `fetch`, `core/model-store`, `ocr`, `core/ocr-client`), File System Access reads and
  writes (`browser-store`, through `core/stored` and `fetch`), and Web Locks
  (`host-browser`). One network request beyond the app's own files: `fetch`
  downloads the model's pieces, each with a plain `GET`, and is never sent
  anything from a document.

## Verification

- Run: `pnpm test`
