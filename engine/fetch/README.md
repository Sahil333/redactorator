# engine/fetch

## Overview

The download worker: a Web Worker that fetches the model's pieces, checks each
against its hash and stores it in the browser's private storage
(docs/designs/model-stage.md, Technical Plan, section 11). It is the one place
in `app/` and `engine/` that makes a request beyond the app's own files. It is
never sent a page, a finding or a setting: its requests carry a step's name
only, and its zone may not import the `model` zone, where their types live.
What it knows of the model comes from `model-files.json`, which the build makes
from the spec.

Nothing imports this folder but the tests; the host starts the worker from
`fetchWorker.ts` by URL.

## Interface

- `fetchWorker.ts`: the entry, and the only file in the engine that calls
  `fetch`. The app's account client, `app/account/client.ts`, is the only
  other caller. At start it fetches `/model-files.json`, the app's own file,
  and parses it with `parseModelFiles`; a list it could not have is fetched
  again at the next request. It opens `privateStore()` and gives `download.ts`
  what needs the worker's own interfaces: `fetchPiece`, which fetches one piece
  with its stall timer and tells the bytes received so far at most every
  250 ms, and `isFull`, which tells a full disk
  (`QuotaExceededError`) from another failed write. It answers one request at
  a time, in the order sent.
- `download.ts`: `answer(host, request)`, the steps, which use only the
  `Store` port and `sha256`:
  - `status`: `stored` when the list has files and every file's marker is
    there; `agreed` when the agreement is there; `bytesInAll`. It reads and
    creates nothing else.
  - `agree`: writes the agreement, an empty file. It answers only if it fails.
  - `download`: for each file whose marker is not there, each piece not stored
    is fetched, one after another; its hash checked; and it is written as a
    file of its own, whole or not at all; then the file's marker is written.
    It reports `progress` first with what is stored already and after each
    piece, and `receiving` while each piece arrives, with its bytes received
    so far added (docs/designs/model-stage.md, appendix D). A download that fails answers
    `failed` with `kept`: the bytes stored, of all. When every file is
    stored it deletes the folders under `models/` that hold no current file,
    an older model's, and answers `ready`. A list with no files fails at once
    with `fetch-failed`.
  - `check`: hashes every stored piece, deletes each one missing or wrong with
    its file's marker, and answers `checked` with how many.
  - `remove`: deletes `models/` whole, the agreement included, and answers
    `removed`.

## Invariants

- **Each request is a plain `GET`** to an address `model-files.json` lists,
  with no credentials and no referrer (`credentials: "omit"`,
  `referrerPolicy: "no-referrer"`), no body and no query.
- **A wrong piece is never stored.** A piece whose SHA-256 differs from the
  list's fails the download with `hash-mismatch`.
- **A piece is its size exactly.** An HTTP error, a connection that fails, or
  more or fewer bytes than the piece's size fails the download with
  `fetch-failed`, with the HTTP status when there was one.
- **A stall.** A piece that receives no bytes for `stallSeconds` is given up,
  and the download fails with `fetch-failed`. There is no automatic retry;
  the next `download` goes on from the pieces stored.
- **Writes.** A write that fails for want of space fails the download with
  `storage-full`; any other storage fault with `storage-failed`.
- **Boundary.** `.fallowrc.json` zone `fetch` may import only
  `fetch-protocol`, `storage` and `browser-store`.
- `tsconfig.json` compiles `download.ts` without the DOM or worker libraries;
  `tsconfig.worker.json` compiles `fetchWorker.ts`, and with it
  `browser-store`, with the `WebWorker` library.

## Side Effects

- Fetches `/model-files.json` and each piece it lists.
- Reads, writes and removes files under `models/` in the browser's private
  storage.

## Verification

- Run: `pnpm test`. It includes both tsconfigs and the boundary check.
- `tests/e2e/model-download.spec.ts` runs the real worker against a fake
  model's pieces; `tests/e2e/network.spec.ts` checks what its requests carry.
