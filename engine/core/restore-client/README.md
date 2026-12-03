# Restore client

## Overview

The engine-side client for the restore worker: a PDF worker of its own, started
from the PDF worker's script, that restores an AI's PDF
(docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7). The client
starts the worker at the first restore, keeps each restored PDF open in it so its
pages can be drawn, and ends it when the last restored PDF is closed and nothing
waits on it, when its Session closes, and on any failure. The next restore then
starts a new one. It does not report to the engine's worker status, so a file
that stops it leaves the project's PDF worker and documents as they are.

## Interface

- `client.ts`
  - `restoreClient(start: () => WorkerChannel): RestoreClient`
  - `RestoreClient`:
    - `restore(bytes, records)`: restores the PDF, the caller's array left as it
      was, and resolves to a `RestoredPdf` (`engine/api/facade.ts`: `id`, `pages`,
      `bytes`, `count`), or a `ClientError`: the worker's refusal (`encrypted`,
      `open-failed`, each with the reader's sentence, or `restore-failed`), or
      `restore-failed` when the worker could not start, stopped or sent what it
      was not asked for.
    - `page(id, page, scale)`: a page of an open restored PDF as `Pixels`, or
      the worker's error; `worker-stopped` when its PDF is no longer open.
    - `close(id)`: tells the worker to let the PDF go.
    - `stop()`: ends the worker and settles what waits on it.

## Invariants

- One worker at a time; requests wait until it says it is `ready` with this
  build's `READER_TAG`, and a worker of another build is ended.
- Every reply is parsed with `parsePdfReply`. One that does not parse, or that
  answers nothing asked, ends the worker: each restore waiting resolves to
  `restore-failed` and each page to `worker-stopped`.
- Restored PDFs are numbered from 1 across workers, so a number is never used
  twice; a number from an ended worker draws no page.
- Nothing of a restore is kept here but the numbers of the open PDFs: the bytes
  are sent as a copy and returned to the caller.

## Side Effects

- Starts and terminates Web Workers through the host's `start` function, and
  posts to them over `WorkerChannel`.

## Verification

- `tests/e2e/restore-pdf.spec.ts`, including a restore worker that stops.
