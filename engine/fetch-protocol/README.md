# engine/fetch-protocol

## Overview

The message contract between the engine core and the download worker
(`engine/fetch`), and the shape of `model-files.json`, the list of the model's
pieces the build makes from the spec (docs/designs/model-stage.md, Technical
Plan, section 11, and Detailed Implementation Plan, P3). The code is pure, with
no state.

This zone imports nothing, so it declares its four codes and its own small
checks of unknown data. No message has a field that could carry a page, a
finding, a setting, a project's file name or free text: each carries a
request's name, counts, a code or an HTTP status.

Importers: `engine/fetch`, `engine/core/model-store/client.ts`,
`vite.config.ts` (which writes `model-files.json`) and the tests.

## Interface

`messages.ts`:

- `fetchErrorCodes` / `FetchErrorCode`: `fetch-failed`, `hash-mismatch`,
  `storage-full`, `storage-failed`.
- `FetchRequest`: `status`, `agree`, `download`, `check` or `remove`, each with
  no other field.
- `FetchReply`: `status` (`stored`, `agreed`, `bytesInAll`), `progress`
  (`done`, `of`, after each piece stored), `receiving` (`done`, `of`, while a
  piece arrives; `done` counts the bytes of the piece received so far), `ready`,
  `checked` (`removed`), `removed`, or `failed` (`code`; `status`, the HTTP
  status of a fetch that had one; and `kept`, of a download, the bytes stored
  of all).
- `ModelFiles`: `stallSeconds`; `folder`, under which every stored path is;
  `agreed`, the agreement's path; and `files`, each with its `marker` and its
  `pieces`, each a `ListedPiece` (`address`, `size`, `sha256`, `path`).

`parse.ts`:

- `parseFetchRequest(data: unknown): FetchRequest | undefined`
- `parseFetchReply(data: unknown): FetchReply | undefined`
- `parseModelFiles(data: unknown): ModelFiles | undefined`

## Invariants

- **Parsers fail closed.** A payload with an unknown `type`, or a field that
  fails its check, parses to `undefined`. A list fails whole when one element
  fails.
- A request carries its `type` alone; the parser keeps nothing else.
- Counts are non-negative safe integers; a piece's size is positive and its
  hash is 64 lowercase hex digits.
- Every stored path in `model-files.json` starts with its `folder` and a `/`
  and has no `..` segment. The folder is one name.
- **Boundary.** `.fallowrc.json` zone `fetch-protocol` may import nothing.

## Side Effects

- None. These are types and pure parsers.

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/fetch-protocol` and the
  `fallow architecture --boundaries` check).
- `tests/e2e/bundle.spec.ts` reads the built `model-files.json` with
  `parseModelFiles`.
