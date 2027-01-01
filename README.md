# Redactorator Blueprint

## System Overview

Redactorator is a browser-only app that removes or pseudonymises personal data
in documents. Nothing a user loads leaves the browser. Today it handles PDFs.

The user marks the values to remove, by hand or with Auto mode, approves each
document, and downloads a copy from which the marked content is deleted.
Approving a document changes no other document: each other document of the
project that shows one of its values readable asks there whether to hide it,
and a download of a file that shows one warns first
(`docs/designs/phased-workbench.md`, section 9). Auto mode searches one document's text for numbers and codes with a fixed format,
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
  out, and `pnpm report:review-cost` runs them (`REPORT=1`). The main run
  leaves out `signup.spec.ts`, which only the payment-off browser run has
  (docs/designs/sign-up-only.md).
- `playwright.signup.config.ts`: the payment-off browser run,
  `pnpm test:signup`. It uses the main run's server command, address and
  browser, on the same port: the app built in the mode `e2e` with
  `VITE_PAYMENT=off`, which hides payment, and the server started with
  `PAYMENT=off` and every Razorpay setting empty, on a new database. Its
  setup starts only the sign-in stand-in and signs nobody in. Beside
  `signup.spec.ts` it runs the visitor's tests, `visitor.spec.ts` and
  `visitor-steps.spec.ts`, which the main run has too. Its results go to
  `test-results-signup/`, and under `pnpm test:signup` (`COVERAGE=1`) its
  teardown merges both runs' coverage. `pnpm test` runs it after the main
  run (`test:coverage`) and before `fallow audit`, which reads that merged
  file.
- `vitest.config.ts`: unit tests are the `{app,engine,server,tools}/**/*.test.{ts,tsx}`
  files next to the code, and `tests/devServer.test.ts`, which starts the dev
  server and checks how it serves MuPDF's files. `pnpm test` runs them with
  `--coverage`, which counts `server/` and the OCR worker's `engine/ocr/` only,
  into `coverage/unit/`; the
  browser tests' teardown merges that into the file `fallow audit` reads.
- `.env.example`: the Node server's settings, for a `.env` that `pnpm server`
  reads and git ignores.

## Subdirectories & System Boundaries

- app: [./app/README.md](./app/README.md) - The browser UI. It starts the engine once a store is chosen, shows the project list or an open project, and draws engine-rendered pages on canvases. Outputs leave only as local saves.
- engine: [./engine/README.md](./engine/README.md) - Everything below the UI: the public API, the core (Library and Session), the data model, the storage port, the PDF worker and its protocol, and the browser host.
- server: [./server/README.md](./server/README.md) - The Node server: it serves the built app with the security headers, the model's pieces at `/models/`, and the account calls at `/api/v1/`: sign-in through Auth0, the check-in and its signed record, the count of a free account's documents, and payment through Razorpay. `pnpm build:server` builds it, `pnpm server` runs it, and `pnpm account` is the owner's command, whose `sync --all` finds again, after a restore, the subscriptions the database lost. Its README holds the release steps and the checklist for the pass on the real host. It imports nothing from the app or the engine.
- tools: [./tools/README.md](./tools/README.md) - Developer tools that run outside the app. `tools/dataset` validates ground-truth files, `tools/packs` compiles Auto mode's rules (`pnpm packs`), and `tools/secrets` fails `pnpm test` when a tracked file holds a live Stripe key, a webhook secret, a Razorpay key id or secret, a private key, or a Cloudflare tunnel token.
- deploy: [./deploy/README.md](./deploy/README.md) - The runbook and scripts for the live host (`docs/designs/hosting.md`): Google Cloud's set-up under `deploy/gcp/`, the host's own commands and services under `deploy/host/`, `deploy/release` for a release, going back and the check through Cloudflare, `deploy/models` for the model's pieces in R2, and `deploy/cloudflare.md`, Cloudflare's settings by hand. The real names and settings live in `deploy/names.env` and `deploy/settings.env`, which git ignores.
- tests/e2e - The Playwright browser tests, one per behaviour a user sees. They call the outside checker through `tests/e2e/oracle.ts`.
- tests/oracle: [./tests/oracle/README.md](./tests/oracle/README.md) - The outside checker that judges written outputs. It shares no code with the app or MuPDF.
- fixtures - Synthetic test PDFs, written by `tests/oracle/make_fixtures.py`; `fixtures/packs/`, one PDF and truth file per pack and the 100-page speed file, written by `tests/oracle/make_pack_fixtures.py` through `pnpm packs` and not committed; and `fixtures/golden/`: storage this build and the build before reader tags (`pre-phase-3/`) wrote, with the records expected after reading each, used by `tests/e2e/golden.spec.ts` and `tests/e2e/anchoring.spec.ts` to prove old projects still open, with their marks on their words.
- dataset: [./dataset/README.md](./dataset/README.md) - The ground-truth schema and dataset notes.
- docs - Copies of the live PRD, HLD and Implementation Plan (not edited here), and `docs/designs/`, design documents written in this repo.
- vendor/mupdf: [./vendor/mupdf/README.md](./vendor/mupdf/README.md) - The vendored MuPDF WebAssembly package (third-party).
- vendor/arlington: [./vendor/arlington/README.md](./vendor/arlington/README.md) - The PDF Association's Arlington PDF Model at one pinned commit (third-party, Apache 2.0): build-time data the allowlist's role table is generated from, never read at run time.

## Global Invariants

- No outbound request with document data. Three places call `fetch` beyond the
  app's own files: `engine/fetch/fetchWorker.ts`, to download the model's pieces,
  `app/account/client.ts`, for the account calls, and `app/account/steps.ts`, for
  a visitor's step counts; none is ever sent anything from a document. No file in `app/` or `engine/` calls
  `XMLHttpRequest`, `sendBeacon`, `WebSocket` or `EventSource`. The other
  requests are for the app's own bundled files, such as the font
  `app/main.tsx` imports, and the service worker's copies of them. Each
  request for a piece is a `GET` with no body, cookie, query or referrer, to an
  address `model-files.json` lists (docs/designs/model-stage.md, Technical Plan,
  section 11). The CSP above limits connections to `'self'`, and adds the host
  of the spec's `base` only when that is not the app's own.
- **What leaves the browser** is this list and nothing else
  (`docs/designs/accounts-and-offline.md`, Technical Plan, section 12; goal
  G9; for payment, `docs/designs/payments-razorpay.md`, section 8; for a visitor,
  `docs/designs/try-before-sign-in.md`, section 10). Every
  request goes to the app's own origin, but for page navigations to the
  sign-in provider (Auth0, on the way to Google) and to Razorpay, and the
  hand-off page's form, which posts to Razorpay's Hosted Checkout. A document id is a random
  UUID made in the browser when a file is added, never derived from the file;
  no file name, text, finding, hash or project name is sent anywhere. The
  last column names the test in `tests/e2e/network.spec.ts` that checks the
  row.

  | Request | Carries | Checked by |
  | --- | --- | --- |
  | The app's built files, pattern packs and font, from the page, its workers and the service worker | A `GET` with no body. No cookie of the app's: the session cookie is limited to `/api`. The worker asks for a file not named by its content with `?__WB_REVISION__=` and a hash of the file | "the worker asks the app's own origin for the app's built files and nothing else"; "the detection worker loads from the app's origin"; "the app's typeface is bundled with it" |
  | The model's pieces, under `/models/` | A `GET` for an address `model-files.json` lists, with no body, cookie, query or referrer | "a download's requests are each a plain GET" |
  | `GET /api/v1/account`, the check-in | The session cookie; no body, query, referrer or `Origin` | "the check-in carries the session cookie and nothing else" |
  | `POST /api/v1/documents/claim`, a free account's claim | The session cookie, the `Origin` header the browser adds, and the body `{ ids, allOrNothing }`: the new documents' ids and one flag; no query or referrer | "the claim carries the session cookie and a body of the new documents' ids and allOrNothing" (the `Origin` header is checked by the server's tests, which refuse a claim without it) |
  | `POST /api/v1/steps`, a visitor's step, each at most once per browser and none once "Allow anonymous usage data" is off | The `Origin` header and the body `{ step }`: one of five fixed names; no cookie, query or referrer | "a whole session, up to the account it signs in to, sends only the app's files, the check-in, the steps and the code's calls", under "as a visitor"; the headers in `tests/e2e/visitor-steps.spec.ts` |
  | `POST /api/v1/auth/signout` | The session cookie and the `Origin` header; no body or referrer | Not checked by the network test |
  | `POST /api/v1/auth/code`, asking for an emailed code | The `Origin` header and the body `{ email }`: the address the person typed; no cookie, query or referrer | "the two calls carry the Origin, the address or the code, and the code's cookie, nothing else" |
  | `POST /api/v1/auth/code/sign-in`, signing in with it | The cookie `rd_code` (the address, signed by the server), the `Origin` header and the body `{ code }`: the code the person typed; no query or referrer | The same test |
  | Navigations to `/api/v1/auth/google` (or `/api/v1/auth/start`, which the app links to nowhere) and back to `/api/v1/auth/callback` | The session or sign-in cookie, the browser's default referrer, and on the way back the code and state the provider added | Only that they stay on the app's origin or the provider's: "every request in a session goes to the app's own origin, but for the page's trip to the sign-in provider for Google" |
  | Navigation to `/api/v1/billing/checkout` | The session cookie and the browser's default referrer: the app's page address without its `#` part; no query | "the trip to pay leaves only by the hand-off page's form and navigations to Razorpay's stand-in" |
  | `GET /api/v1/billing/pay.js`, from the hand-off page | The session cookie, which the browser adds for its path and the server does not read, and the referrer `<PUBLIC_URL>/api/v1/billing/checkout` | The same test, which also checks that the hand-off page loads nothing else |
  | The hand-off page's form post to Razorpay's Hosted Checkout | `key_id`, `subscription_id`, `amount`, `currency`, `recurring`, `name`, `description`, `callback_url` and `cancel_url`, all set by the server; the referrer `<PUBLIC_URL>/`; no cookie | The same test |
  | Razorpay's post to `/api/v1/billing/return/<subscription>` | `razorpay_payment_id`, `razorpay_subscription_id` and `razorpay_signature`, or the `error[...]` fields; Razorpay's origin as referrer; no cookie | The same test |
  | Razorpay's navigation to `/api/v1/billing/cancelled/<subscription>` | Nothing added | The same test |
  | `GET /api/v1/billing/plan`, "Your plan" | The session cookie; no body, query, referrer or `Origin` | "Your plan's call carries the session cookie and nothing else" |
  | `POST /api/v1/billing/cancel`, "Cancel plan" | The session cookie and the `Origin` header the browser adds; no body, query or referrer | The same test |
  | New-tab navigations to `/api/v1/billing/payment-method` ("Change payment method") and `/api/v1/billing/invoice/<invoice>` ("Invoice"), and on to Razorpay's pages for the subscription and the invoice | The session cookie to our server; no referrer, query or body; nothing to Razorpay's page | "Change payment method is a new tab's navigation to the payment method"; "Your plan's call carries the session cookie and nothing else" |
  | Page navigations to Auth0, on the way to Google, and to Razorpay | What those pages ask the person for: a Google account; a phone number, an email address, a card or a UPI id | The same two tests: these are the only requests to another origin, and each is a navigation or the hand-off page's form |

  For an emailed code the server sends Auth0 the address and the code, with
  the person's IP address so that Auth0's logs and attack protection see each
  person;
  it keeps neither. The server keeps the tables of the design's section 3 and
  nothing about a document beyond the random ids it counted; its request log holds the time,
  method, path without its query string, and status
  ([server/README.md](./server/README.md)).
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
  a project's `.localguard/`, so an older build still opens the project as it
  last saw it (`engine/core/stored/projects.ts`). A project's table of
  stand-ins, `.localguard/stand-ins.json`, lives outside the reader folders,
  as it rests on values, not on how a build reads a PDF; it only ever gains
  records, and one that can't be read is never replaced
  (`engine/core/stored/standIns.ts`). A newer release's record,
  `.localguard/project-4.json`, is never read or written; while it is there,
  no file of a removed document is deleted, and a copy with a new id leaves
  it out (`engine/core/stored/projects.ts`).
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
  `navigator.storage.getDirectory()`: original documents, `.localguard/`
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
  `fallow audit --base origin/main`, which looks at what the branch changed
  since it left main. Fetch first, so `origin/main` is up to date.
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
