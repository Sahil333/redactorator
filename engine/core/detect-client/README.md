# Detection clients

## Overview

The engine-side clients for the two workers of Auto mode: the detection
worker, which runs the pattern stage's recognizers
(docs/designs/auto-mode.md), and the model worker, which runs the model stage
(docs/designs/model-stage.md, Technical Plan, section 7). Each client owns its
worker and the one listener on it, sends `load` and waits for `ready`, then
hands the pages to the page loop, which sends them one at a time and checks
each answer. A fix to the loop is then made once.

The detection client starts a worker through the host's function at the first
run, keeps it for later runs, and ends it on Stop and on any failure; the next
run then starts a new one. The model client starts a worker for each stage and
ends it when the stage ends, stops or fails. The workers belong to the open
Session: one Session is open at a time, and closing it stops the clients.
The Session's detection effect runs the model client for a run's model stage
(`session/effects/detect.ts`).

## Interface

- `client.ts`
  - `DetectionClient`:
    - `run({ packs, pages, onPage })`: loads the packs and searches the pages
      one at a time, calling `onPage` with each page's hits and the number of
      values that met an error in a check. It resolves when the run ends, with
      how it ended (`finished`, `stopped` or `failed`), a code when it failed,
      and each loaded pack's id and version.
    - `stop()`: ends the worker; a run in progress resolves as `stopped`,
      keeping the packs it loaded.
  - `detectionClient(start: () => WorkerChannel): DetectionClient`: the
    client over the workers `start` makes.
  - `notStarted`: a client that starts no worker, so every run ends as
    `failed` with `detector-not-started`. Session tests use it.
- `modelClient.ts`
  - `ModelClient`:
    - `run({ kinds, pages, onReady, onPage, onPart? })`: starts a worker, loads the
      model with the kinds that are switched on, calls `onReady` with the
      spec's id and the thread count, then reads the pages one at a time,
      calling `onPage` with each page's index, hits and the number of spans
      the guards dropped. `onPart` hears how far a page read in several parts is
      (`PartsRead`), and all that is found in it so far, before its `onPage`. It resolves when the stage ends, with `ended`
      (`finished`, `stopped` or a `DetectionErrorCode`) and `threads` once a
      reply gave it.
    - `stop()`: ends the worker; a stage in progress resolves as `stopped`.
  - `modelClient(start: () => WorkerChannel): ModelClient`: the client over
    the workers `start` makes.
- `demoModel.ts`
  - `demoModel(known): ModelClient`: the model of the tour's demo project
    (docs/designs/walkthrough.md, section 8). It answers from the demo's pages
    in `known`, each value found where the page reads it right after its label,
    and starts no worker. A document with another page ends the stage as
    `model-missing`.
- `pageLoop.ts`
  - `Page`: a page's index and its characters, as both workers take them, and
    for a text with invisible characters its `second` reading
    (`model/pageText.ts:SecondReading`).
  - `pageLoop({ pages, send, answerOf, both, onPage, partOf?, onPart? })`: sends the first page at
    once and each next one after the page before has its answer. It does not
    listen to a worker: the client hands it each reply of the current run
    (`reply`), reports a dead or unreadable worker (`fail(code)`), or stops it
    (`stop`). `answerOf` says what a reply means for the page asked: its
    answer, `{ failed: code }`, or undefined for a reply that is not about
    that page. `partOf` says what a reply tells of a page not read to its end,
    which `onPart` hears; the parts of a second reading are counted after those of
    the first. `done` settles once, with `finished`, `stopped` or a
    `DetectionErrorCode` (`LoopEnd`).

## Invariants

Both clients:

- **A page with a second reading is searched twice**
  (docs/designs/text-documents.md, section 3): as it is, then with a space at each
  gap. `onPage` hears of it once, with what either found: the second's hits are
  placed on the page's own entries, and one both found is listed once. A PDF's
  page has no second reading, and is sent once.

- **What `pages[].chars` holds.** Entry i is the stored `PageText`'s
  character i: `"\n"` where that character has no box, its `c` otherwise.
  The worker reads `"\n"` as a character with no box, so a hit's `text` is
  what `rangeText` reads on the stored page.

- A run's failure is its result, never a thrown error:
  - the worker cannot start (`start` throws, or the channel reports an error
    before the worker ever answered): `detector-not-started`;
  - the worker answers `failed`: the reply's code, `recognizer-failed` from
    the detection worker, one of the five model-stage codes from the model
    worker;
  - the worker fails after it answered, sends a message that does not parse,
    or sends one the run does not wait for: `detector-failed`.
- Each failure ends the worker, so nothing it sends later lands.
- One run at a time: `run` while a run is going stops that run first.
- The core sends `load`, then one `page`, and waits for its `hits` before the
  next. There is no timer: a page that never answers keeps the run going
  until `stop`.
- A reply whose `run` is not the run in progress is ignored. Events of a
  worker already ended are ignored.
- `hits` must be for the page asked for, and each hit must lie on that page's
  characters (`pageLoop.ts:pageLoop`), and so must each `part` before them. Any other reply while a page is asked
  is `detector-failed`, apart from the model worker's `failed`, which ends the
  stage with its own code.

The detection client:

- `ready` must name the packs asked for, in order.

The model client:

- A `failed` reply before `ready` ends the stage with its code, and with the
  thread count when the reply has one.
- Its worker is ended whenever the stage ends, finished included, since the
  model holds hundreds of megabytes.

## Side Effects

- Starts and ends Web Workers through the host's function, and posts the
  pages' characters to them. It makes no network request.

## Verification

- Run: `pnpm test`. `tests/e2e/auto-run.spec.ts` drives the client from the
  app, with the real worker and with a fake one that never answers a page.
  `tests/e2e/auto-failures.spec.ts` drives it with fake workers that cannot
  start, cannot load their packs, fail on a page or stop answering, and runs
  again after each failure that opens no panel. Both reach the page loop.
- The browser tests `tests/e2e/model-*.spec.ts` drive the model client
  with a fake model worker (`tests/e2e/fakes.ts:fakeModel`).
