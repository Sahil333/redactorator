# OCR client

## Overview

The engine-side client for the OCR worker (`engine/ocr`;
docs/designs/ocr-and-images.md, T13 and T37). It starts the worker through the
host's function with the first request, and again after the worker failed or
was ended, holds what it sends until the worker says it listens, and sends one
request at a time, each with a number of its own. The Session's reading queue
(`session/effects/ocrQueue.ts`) drives it page by page; the update that
prepares documents again uses it for the layer step. Detection's page loop is
not reused: it checks findings and stops at the first failed page, and a
reading goes on past a failed page.

## Interface

- `client.ts`
  - `ocrClient(start): OcrClient`.
  - `OcrClient`: `open(document, bytes, pictures)`, `engine()`, `page(document,
    page)`, `layer(document, pages)`, each resolving with the answer, or
    `"dropped"` or `"worker-failed"` (`NoAnswer`); `close(document)`;
    `hasEngine()`, whether the worker alive now holds one; `drop()`, which stops
    waiting for the answer in flight; and `end()`, which ends the worker.
  - `Layered`: the working copy with our layer, every page's text, and the
    words left out.

## Invariants

- An answer whose number is not the request waited for is dropped (T16): after
  `drop()`, or a request that took the place of the one in flight.
- A reply that does not parse, or is not the kind the request asked for, is
  the worker's fault: it is ended, and the request resolves as
  `"worker-failed"`. So does a worker that fails, or that cannot be started.
- A new worker holds no engine, so `hasEngine()` is false until `engine()`
  answers `engineReady` from it.

## Side Effects

- Starts and ends Web Workers through the host's `WorkerChannel`, and posts
  working copies to them. No network request.

## Verification

- Run: `pnpm test`; `tests/e2e/reading.spec.ts` drives it in the browser.
