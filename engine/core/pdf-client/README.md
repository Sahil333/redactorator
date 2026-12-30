# PDF client

## Overview

The engine-side client for the PDF worker. It starts the worker on demand and
sends `PdfRequest`s over its `WorkerChannel` (`engine/core/ports.ts`), and checks each reply with
`parsePdfReply` (`engine/pdf-protocol/parse.ts`) before using it. It matches
each reply to the request that is waiting for it, and reports the worker's
status (`unstarted`, `starting`, `ready`, `applying` or `stopped`).

## Interface

- `client.ts`
  - `pdfClient(startWorker: () => WorkerChannel): PdfClient`
  - `PdfClient`:
    - `onStatus(listener)`: calls the listener now and on each change. It
      returns an unsubscribe function.
    - `start()`: starts the worker, if no request has started it yet.
    - `prepare(bytes)`: the file's working copy, reading and removed kinds
      (`PreparedFiles`), or the worker's refusal.
    - `tryPassword(bytes, password)`: whether the password opens the file
      (`opens`, `wrong`), or with none whether it needs one (`needs-password`);
      `not-needed` or `unreadable` with either. It sends a copy.
    - `unlock(bytes, password)`: the file without its password, or
      `unlock-failed`. It sends a copy.
    - `match(keys, documents)`
    - `open(bytes, ocr)`: `ocr` gives each page's ranges of our OCR layer's
      words, as the stored page text has them.
    - `close()`: lets go of the document opened last, as a text document opens,
      which the worker has no part in (docs/designs/text-documents.md, section 4).
    - `render(source, page, scale)`, `text(page)` and `apply(edits,
      appearance, hadLayer)`: these act on the document opened last. `apply` resolves to
      the file's bytes, its model, the stand-ins it holds (`written`) and what the
      check found in it (`warnings`, docs/designs/warn-never-refuse.md).
    - `show(bytes)`: keeps a file `apply` made earlier for the document opened
      last open as its output again, so `render` can draw it; it resolves to
      undefined, or an error. It sends a copy, so the caller's bytes stay.
    - `wrap(image)`: an image file's pixels wrapped as a one-page PDF by the
      worker and prepared as `prepare` prepares a file, with the same answer
      (docs/designs/ocr-and-images.md, T38). It transfers the pixels' buffer,
      so the caller's `image.rgba` is detached.
    - `encode(format)` and `cutProfile(bytes)` act on the document opened last
      (T39). `encode` resolves to `Encoded`: `image`, the output `apply` made
      drawn at one pixel a point; `bytes`, its file as a PNG or a JPEG, absent
      for a WebP; and `before`, for a JPEG only, the working copy drawn the
      same way. `cutProfile` resolves to a WebP file without the colour
      profile Chrome's encoder adds; it sends a copy, so the caller's bytes
      stay.
  - `WorkerStatus`: `{ state, error? }`.
- `waiting.ts`
  - `Waiting<N, T>`: numbered requests that each wait for an answer, with
    `ask`, `answer` and `stop`.
  - `notRunning`: the `worker-not-running` error.
- `errors.ts`
  - `ClientError`: `{ code, message?, data? }`, where `message` is a sentence
    that the worker composed, and `data` a page and boxes a refusal applies to.
  - `ClientErrorCode`

## Invariants

- The worker starts once, at the first request or `start()`, whichever comes
  first; until then the status is `unstarted` (`client.ts:start`).
- Requests made before the worker says `ready` are held, and sent in order once
  it does (`client.ts:post`, `client.ts:ready`). A `ready` whose reader tag is
  not `READER_TAG` stops the client with `unexpected-reply`: a worker of
  another build would read and prepare documents otherwise than the project
  stores them.
- Fail closed. A reply that does not parse, a message error or a worker error
  stops the client with `unexpected-reply`, `unreadable-reply` or
  `worker-stopped`: it terminates the channel, sets the status to `stopped`
  with that code, and settles every pending request with the error. After
  that, every request
  resolves to `worker-not-running` (`client.ts:stop`, `Waiting.stop`,
  `Waiting.ask`, `client.ts:aboutOpenFile`).
- An answer about a document other than the one opened last, among them
  `encoded` and `cut`, settles its request
  with `stale-handle` (`client.ts:isStale`, `answerAboutFile`,
  `failAboutFile`).
- `render`, `text`, `apply`, `show`, `encode` and `cutProfile` resolve at once to `stale-handle` when no
  document has been opened, or the last one was closed: nothing is sent, and an
  answer on its way is dropped (`client.ts:aboutOpenFile`, `isStale`). The worker
  keeps the closed file until the next `open`.
- `apply` sets the status to `applying` as it posts (`client.ts:apply`).
- An error about a file settles the oldest request that is waiting on that
  file. Among replies, only an `apply` request's own answer or error ends the
  `applying` state; another request's error does not. This guards against two
  applies running at once (issue #23) (`client.ts:failAboutFile`). `open` also
  ends `applying`, since an apply still under way was for the document being
  left (`client.ts:open`, `client.ts:doneApplying`). `stop` sets the status to
  `stopped`.
- An error about the open file that matches no waiting request is still shown
  in the status (`client.ts:failAboutFile`).
- An error the worker cannot tie to a request (`unknown-request`) is shown in
  the status. It returns `applying` to `ready` (`client.ts:unknownRequest`).
- `prepare` and `open` transfer a copy of the caller's bytes, so the caller's
  array is never detached (`client.ts:prepare`, `client.ts:open`).

## Side Effects

- Posts messages to the in-browser PDF worker through `WorkerChannel.post`.
  These messages carry document bytes (transferred copies), an image file's
  decoded pixels (transferred), page text, match keys and edits.
- Calls `WorkerChannel.terminate()` when the client stops.
- Calls status listeners synchronously on every status change.

## Verification

- Run: `pnpm test`
