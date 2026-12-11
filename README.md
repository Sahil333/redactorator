# Redactorator Blueprint

## System Overview

Redactorator is a browser-only app that removes or pseudonymises personal data
in documents. Nothing a user loads leaves the browser. Today it handles PDFs.

The user marks the values to remove, by hand or with Auto mode, approves each
document, and downloads a copy from which the marked content is deleted. Auto
mode searches one document's text for numbers and codes with a fixed format,
with the rules of the packs the project's profile chooses (the universal pack,
five countries and three industries; the list is in
[engine/detect/README.md](./engine/detect/README.md)). It offers what it finds
as found values in a panel, all ticked; the user unticks or changes the wrong
ones and confirms, and only then do the ticked values become marks. It does not
find names or free-text addresses. The rules left out, and why, are in
`docs/designs/auto-mode.md`, "Rules left out".

The app (`./app`, React 19) talks to one `Engine` object. A restored reply is
shown as formatted markdown with `react-markdown` 10.1.0 and `remark-gfm` 4.0.1,
part of the main bundle. The engine core keeps
projects in a folder the user picks, or in the browser's private storage. It
does all PDF work in a Web Worker that runs MuPDF compiled to WebAssembly
(vendored in `vendor/mupdf`). Restore into an AI's PDF runs in a second PDF
worker from the same script, the restore worker, started at the first such restore. Auto mode searches the stored page text in a
third Web Worker, the detection worker (`engine/detect`). A fourth, the model worker
(`engine/detect-model`), starts ONNX Runtime Web for the model stage of Auto mode
(`docs/designs/model-stage.md`); no run starts it yet. A cleaned file is written with the marked text
deleted, then re-opened and checked before the user can save it.

The core never names a browser API. It asks for a worker channel, a project
lock and a store through ports, and `engine/host-browser` fills them.

```text
app (React UI)
  └─ engine/host-browser: createBrowserEngine
       ├─ workerChannel.ts: new Worker(engine/pdf/worker.ts) ──────────────┐
       ├─ locks.ts: Web Locks                                              │
       ├─ stores.ts: File System Access (picked folder or private storage) │
       └─ engine/core: createEngine (dispatcher, Library, Session)         │
            ├─ engine/core/stored ── Store port (engine/storage)           │
            └─ engine/core/pdf-client ── WorkerChannel port ───────────────┤
                 (messages typed and parsed by engine/pdf-protocol)        │
engine/pdf/worker.ts (Web Worker, MuPDF) ◄─────────────────────────────────┘
  └─ engine/pdf/apply.ts ── engine/pdf/write: writeAndCheck
```

## Local Interface & Invariants

- `tsconfig.json`: typechecks `app`, `engine/host-browser`, `tests` and the
  `*.config.ts` files with the DOM libraries. Each other engine folder has its
  own tsconfig over `engine/tsconfig.base.json` (no DOM); see
  [engine/README.md](./engine/README.md).
- `vite.config.ts`: builds `app/` into `dist/`, or into `dist-coverage/` with
  istanbul instrumentation of `app/` and `engine/` when `COVERAGE=1`.
  The security headers come from `server/headers.ts`: a Content-Security-Policy
  header that allows scripts, workers, fonts, images, styles and connections
  only from the app's own origin (`'self'`), plus `'wasm-unsafe-eval'`, sent as
  a header so the worker gets it too; and `Cross-Origin-Opener-Policy:
  same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which make
  the page cross-origin isolated, so ONNX Runtime Web can run with several
  threads; a worker script must then carry the embedder header too. The Node
  server and `pnpm preview` (`127.0.0.1:4173`) send all three; the dev server
  sends the two isolation headers, and forwards `/api` to the Node server on
  `127.0.0.1:8787`.
  The build emits ONNX Runtime Web's loader and `.wasm` as the app's own files,
  through the `onnxruntime-web-use-extern-wasm` condition and the model
  worker's `?url` imports.
  A plugin emits `model-files.json` from the model's spec
  (`engine/model/modelSpec.ts`): the stall time and each piece's address,
  size, hash and stored path, which the download worker reads. The Node,
  preview and dev servers serve `/models/` from `models/published/` in the data
  folder (`REDACTORATOR_DATA`, by default `~/redactorator-data/phase-6`), with
  the lookup in `server/models.ts`, and answer "not found" there when the
  folder is absent.
  Both the build and the dev server take `mupdf` from `vendor/mupdf/package/dist`,
  not `node_modules`: the dev server tells the browser to keep a file under
  `node_modules` for a year, under a tag that a new vendored build leaves as it
  was.
- `playwright.config.ts`: browser tests in `tests/e2e` run in Chrome against a
  build served by the Node server (`server/`) on `127.0.0.1:4173`, so they see
  the headers that ship. Under `pnpm test` they run
  through `test:coverage` (`COVERAGE=1`), so the build is the instrumented
  `dist-coverage/` one, and the server serves that. The CSP header is the same in both builds. Tests
  tagged `@report` measure and have no pass mark; the default run leaves them
  out, and `pnpm report:review-cost` runs them (`REPORT=1`).
- `vitest.config.ts`: unit tests are the `{app,engine,server}/**/*.test.{ts,tsx}`
  files next to the code, and `tests/devServer.test.ts`, which starts the dev
  server and checks how it serves MuPDF's files. `pnpm test` runs them with
  `--coverage`, which counts `server/` only, into `coverage/server/`; the
  browser tests' teardown merges that into the file `fallow audit` reads.
- `.env.example`: the Node server's settings, for a `.env` that `pnpm server`
  reads and git ignores.

## Subdirectories & System Boundaries

- app: [./app/README.md](./app/README.md) - The browser UI. It starts the engine once a store is chosen, shows the project list or an open project, and draws engine-rendered pages on canvases. Outputs leave only as local saves.
- engine: [./engine/README.md](./engine/README.md) - Everything below the UI: the public API, the core (Library and Session), the data model, the storage port, the PDF worker and its protocol, and the browser host.
- server: [./server/README.md](./server/README.md) - The Node server: it serves the built app with the security headers, and the model's pieces at `/models/`. `pnpm build:server` builds it and `pnpm server` runs it. It imports nothing from the app or the engine.
- tools: [./tools/README.md](./tools/README.md) - Developer tools that run outside the app. `tools/dataset` validates ground-truth files, and `tools/packs` compiles Auto mode's rules (`pnpm packs`).
- tests/e2e - The Playwright browser tests, one per behaviour a user sees. They call the outside checker through `tests/e2e/oracle.ts`.
- tests/oracle: [./tests/oracle/README.md](./tests/oracle/README.md) - The outside checker that judges written outputs. It shares no code with the app or MuPDF.
- fixtures - Synthetic test PDFs, written by `tests/oracle/make_fixtures.py`; `fixtures/packs/`, one PDF and truth file per pack and the 100-page speed file, written by `tests/oracle/make_pack_fixtures.py` through `pnpm packs` and not committed; and `fixtures/golden/`: storage this build and the build before reader tags (`pre-phase-3/`) wrote, with the records expected after reading each, used by `tests/e2e/golden.spec.ts` and `tests/e2e/anchoring.spec.ts` to prove old projects still open, with their marks on their words.
- dataset: [./dataset/README.md](./dataset/README.md) - The ground-truth schema and dataset notes.
- docs - Copies of the live PRD, HLD and Implementation Plan (not edited here), and `docs/designs/`, design documents written in this repo.
- vendor/mupdf: [./vendor/mupdf/README.md](./vendor/mupdf/README.md) - The vendored MuPDF WebAssembly package (third-party).
- vendor/arlington: [./vendor/arlington/README.md](./vendor/arlington/README.md) - The PDF Association's Arlington PDF Model at one pinned commit (third-party, Apache 2.0): build-time data the allowlist's role table is generated from, never read at run time.

## Global Invariants

- No outbound request with document data: only `engine/fetch/fetchWorker.ts`
  calls `fetch`, to download the model's pieces, and it is never sent anything
  from a document. No file in `app/` or `engine/` calls `XMLHttpRequest`,
  `sendBeacon`, `WebSocket` or `EventSource`. The other requests are for the
  app's own bundled files, such as the font `app/main.tsx` imports. Each
  request for a piece is a `GET` with no body, cookie, query or referrer, to an
  address `model-files.json` lists (docs/designs/model-stage.md, Technical Plan,
  section 11). The CSP above limits connections to `'self'`, and adds the host
  of the spec's `base` only when that is not the app's own.
- Every PDF is prepared once, when it is added and again only when the reader
  tag (`engine/pdf-protocol/messages.ts:READER_TAG`) changes, into a working
  copy that keeps only what a reader sees on screen or in print
  (`engine/pdf/prepare/`). The app shows, reads, marks and writes from the
  working copy; the user's file is never changed, and a file preparation
  can't clean is refused with a reason.
- Nothing of a restore is stored or sent: a reply, a chosen text file or PDF and
  the restored result live in the app's memory while their tab is open, a
  restored PDF also in the restore worker, and are gone on reload. A restored link or image is shown as text, never followed or
  loaded, since its address can hold a restored value (`app/RestoredMarkdown.tsx`).
- Stored files are only ever added: each reader tag has a folder of its own in
  a project's `.redactorator/`, so an older build still opens the project as it
  last saw it (`engine/core/stored/projects.ts`). A project's table of
  stand-ins, `.redactorator/stand-ins.json`, lives outside the reader folders,
  as it rests on values, not on how a build reads a PDF; it only ever gains
  records, and one that can't be read is never replaced
  (`engine/core/stored/standIns.ts`).
- Redaction deletes text and blanks image pixels before it covers.
  `engine/pdf/write/redact.ts:redact` removes the glyphs under each mark
  (the areas are each text mark's ink band, or a drawn box) and sets image
  pixels under each box to one value, and only then draws the boxes. In
  Pseudonymise the same text pass deletes each marked value's text and patch
  0006 writes its stand-in where the value was, with no box; image pixels under
  the value are blanked too. `engine/pdf/write/index.ts:writeAndCheck` re-opens the result and
  `engine/pdf/write/check.ts:check` throws `WriteRefused` when text or image
  content is left under a box, when unmarked letters are gone or moved, when
  a box covers part of a drawing, when a stand-in is missing or does not show,
  when a drawing other than a plain rectangle or line lies under a
  pseudonymised value, or when the file fails the structural check
  preparation also runs (one unencrypted revision, no annotations or form, no
  key outside the allowlist). A failed check produces no output
  (`engine/pdf/apply.ts:apply`), and the app says why from its code. The exact limits of
  each check are in [engine/pdf/write/README.md](./engine/pdf/write/README.md).
- A box that covers part of a drawing is refused. `redact` removes each part of
  a vector path (each move step) that a box covers whole
  (`REDACT_LINE_ART_REMOVE_IF_COVERED`). The gate refuses the file when a box
  overlaps any other part, unless that part is a single axis-aligned
  rectangle or straight line, which hides nothing outside the box
  (`partly-covered-drawing`; docs/designs/pdf-leak-suite.md, part 6).
- Zone imports are limited by `.fallowrc.json` `boundaries.rules`, which
  `pnpm test` checks with `fallow architecture --boundaries`. `app` may import
  only `model`, `storage`, `api` and `host-browser`. Three lines are exempt:
  `engine/host-browser/workerChannel.ts` names `../pdf/worker.ts`,
  `../detect/detectWorker.ts` and `../detect-model/modelWorker.ts`, each under a
  `fallow-ignore-next-line boundary-violation` comment. The full table is in
  [engine/README.md](./engine/README.md).
- One tab at a time holds a project, through a Web Lock named
  `redactorator-project:<projectId>` (`engine/host-browser/locks.ts:webLocks`).

## Global Side Effects

- File System Access reads and writes in the user's picked folder or in
  `navigator.storage.getDirectory()`: original documents, `.redactorator/`
  records and settings.
- IndexedDB `redactorator` (the picked folder's handle only) and
  `sessionStorage` (open tab ids only), both from `app/`.
- One module Web Worker for PDF work, a module Web Worker for Auto mode's
  detection once a run starts, and Web Locks for projects.
- Saved outputs go to a file the user chooses (`showSaveFilePicker`), or to a
  browser download.

## System Verification

- Run: `pnpm test`, which runs the typecheck, fallow boundaries, vitest, the
  Python tools tests, the Playwright browser tests with coverage, and
  `fallow audit`.
- Report: `pnpm report:review-cost` counts the cost of a findings review on
  each pack's generated PDF, on the production build, and writes
  `test-results/review-cost.json` (`tests/e2e/review-cost.spec.ts`).

## Licence

Copyright (C) 2026 Redactorator contributors

Redactorator is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version. It is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
FITNESS FOR A PARTICULAR PURPOSE. The full text is in [LICENSE](./LICENSE).

Third-party code in `vendor/` keeps its own licence: MuPDF
(`vendor/mupdf/package/LICENSE`, AGPL) and the Arlington PDF Model
(`vendor/arlington/LICENSE`, Apache 2.0).
