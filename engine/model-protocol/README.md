# engine/model-protocol

## Overview

The message contract between the engine core and the model worker
(`engine/detect-model`), which runs the model stage of Auto mode
(docs/designs/model-stage.md, Technical Plan, section 7, and Detailed
Implementation Plan, P3). It holds the five messages and the parsers that turn
an untrusted `postMessage` payload into a typed message or `undefined`. The code
is pure, with no state. It is shaped like `engine/detect-protocol`, and shares
the run number and the hit parser with it through `engine/model`.

Importers: `engine/detect-model/modelWorker.ts`,
`engine/core/detect-client/modelClient.ts` and
`tests/e2e/model-runtime.spec.ts`. Nothing in the app calls the model client
until slice S5; until then `.fallowrc.json` lists both files under the model
stage's temporary exemption (P2).

## Interface

`messages.ts`:

- `ModelRequest`: `load` (`run`, `kinds`, the ids of the kinds that are
  switched on, each a `KindId` of `engine/model/modelSpec.ts`) or `page` (`run`, `page`, `chars`, the page's
  characters).
- `ModelReply`: `ready` (`run`, `specId`, `threads`), `hits` (`run`, `page`,
  `hits`, `dropped`, how many spans the guards dropped) or `failed` (`run`,
  `code`, and `threads` when the runtime had started).

`parse.ts`:

- `parseModelRequest(data: unknown): ModelRequest | undefined`
- `parseModelReply(data: unknown): ModelReply | undefined`

## Invariants

- **Parsers fail closed.** A payload with an unknown `type`, a `run` that is
  not a positive integer, or any field that fails its guard, parses to
  `undefined`. Lists are parsed with `parseAll`, which drops the whole message
  when one element fails.
- A kind is a `KindId`: a mark type that `isMarkType` accepts.
- A `page` carries the page's characters only, as the pattern protocol sends
  them.
- `threads` is a positive integer; `dropped` a non-negative one; `specId` is
  not empty.
- `failed` carries one of the five codes of `modelStageErrorCodes`
  (`engine/model/errors.ts`), declared there once. A worker that cannot start,
  dies or sends something unreadable is seen through the channel's events.
- Each hit is read by `parseHit` from `engine/model/findings.ts`, the parser
  the pattern protocol uses.
- **Boundary.** `.fallowrc.json` zone `model-protocol` may import only
  `model`.

## Side Effects

- None. These are types and pure parsers.

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/model-protocol` and the
  `fallow architecture --boundaries` check).
- `tests/e2e/model-runtime.spec.ts` reads the real model worker's reply with
  `parseModelReply`.
