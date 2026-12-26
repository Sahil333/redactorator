# engine/core/model-store

## Overview

The model's state at the engine root, beside the PDF worker's status, so it
outlives a project; and the client of the download worker
(docs/designs/model-stage.md, Technical Plan, sections 11 and 13).

## Interface

- `slice.ts`:
  - `ModelPart`: `state`, the published `ModelState`
    (`engine/api/state.ts`), and `settingsRead`, whether the stored settings
    have been read.
  - `ModelChange`: what the download worker answered, or that a download
    starts: `modelStatus`, `modelDownloading`, `modelReady`, `modelChecked`,
    `modelRemoved`, `modelFailed`.
  - `model(part, change)`: the root's reducer for this part. It takes a
    `ModelChange`, wrapped as `{ type: "model", change }`, or a Library change,
    of which only `storeLoaded` with readable settings matters.
  - `startsByItself(part, choices)`: whether the download starts with no
    question, by the settings' choice or the open project's own.
- `client.ts`: `modelStoreClient(start, host)`, which starts the download
  worker once, keeps it, and asks for the status at once. It returns:
  - `download(agree)`: from `absent` or `failed` only, and not while a
    download is under way. It sets the state to `downloading` at once, records
    the agreement first when `agree`, then sends `download`.
  - `remove()`: `model-in-use` while the model downloads, or while a run
    that has a model stage is going (`host.inUse`, which `createEngine` answers with
    `modelStageRunning` of `engine/model`); otherwise it sends
    `remove`.
  - `check()`: sends `check`, unless a check found every piece right since the
    app was loaded. The Session calls it after a model stage that ended with
    `model-missing`, `model-damaged` or `self-test-failed`.
  - `progress()`, `subscribeProgress(listener)`: the latest bytes done of all
    while a download goes, 0 of all as it starts; undefined when no download
    goes. A `progress` reply changes nothing in the engine's state, so it
    re-renders only what subscribes (docs/designs/model-stage.md, appendix D,
    D-11).

## Invariants

- **The states and their changes** are TP 11's table: `checking` until the
  status arrives, then `ready` or `absent` with whether the user agreed;
  `downloading`, with no bytes (they are `progress()`); `ready` once every
  piece is stored;
  `failed` with the worker's code, HTTP status and the bytes the download
  kept; `absent`, agreed, when a
  check removed pieces; `absent`, not agreed, once removed.
- **The download starts by itself** (`startsByItself`) once the stored
  settings have been read (settings that could not be read, damaged or a
  newer build's, never count) and whenever they, the open project's own choice or the model's state change: when
  the model is `absent`, the user agreed, and in one of them `auto` is
  `"patterns-and-model"` and at least one kind is on (`modelKinds`; T27).
  `createEngine` checks it after every change.
- **The codes are one list.** A `FetchErrorCode` is shown as a
  `DownloadErrorCode` (`engine/model/errors.ts`); a code in one list and not the
  other fails the typecheck in `client.ts`.
- **A worker that cannot start, dies or sends what cannot be read** fails the
  download with `fetch-failed`; the next `download` starts a new worker.
- The client sends a step's name only: no page, finding, setting or file name.

## Side Effects

- Starts the download worker through the host's `startFetchWorker`, and posts
  to it.

## Verification

- Run: `pnpm test`.
- `tests/e2e/model-download.spec.ts`.
