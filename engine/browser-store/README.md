# engine/browser-store

## Overview

The browser's implementation of the [`Store`](../storage/README.md) port, over
the File System Access API: the site's private storage, or a folder the user
picked. It moved here, unedited, from `engine/host-browser/stores.ts`, so the
workers can use it as the page does (docs/designs/model-stage.md, decision
T21). The download worker (`engine/fetch`) writes the model's pieces with it;
the model worker will read them with it. `engine/host-browser/stores.ts`
exports it again for the app.

The fallow boundary rules in `.fallowrc.json` let this folder import only
`storage`. It holds no type of a page, a finding or a setting.

## Interface

- `folderStore(root)` (`store.ts`) is a `Store` over a
  `FileSystemDirectoryHandle`.
- `privateStore()` (`store.ts`) is asynchronous. It resolves to `folderStore`
  over `navigator.storage.getDirectory()`, the site's private storage. It works
  in the page and in a worker.
- `writeWhole(file, data)` (`store.ts`) writes a whole file through
  `createWritable`.

## Invariants

- A store path must stay inside the store. `segments` throws
  `"A store path must stay inside the store"` for a leading `/` or a `..`
  segment, because a document's file name can come from an imported project
  file (`store.ts:segments`). A path that names no file throws
  `"A path names no file"` (`store.ts:folderStore.parent`).
- A file changes only once the whole write lands. `writeWhole` writes to a
  writable copy and closes it. If the write fails, it aborts the writable and
  rethrows the error (`store.ts:writeWhole`).
- `read` returns `undefined` on `NotFoundError` and rethrows any other error.
  `remove` ignores `NotFoundError` (`store.ts:folderStore`). `read` creates no
  folder, so asking whether a file is there writes nothing.
- **Libraries.** `tsconfig.json` compiles this folder with the `DOM` library,
  which types the File System Access API and a folder's `entries()`, and
  without `engine/globals.ts`, whose globals that library declares. The
  download worker's `fetch/tsconfig.worker.json` compiles it with the
  `WebWorker` library, the worker form of the same. The model worker's
  configuration will need the same when it imports this folder.

## Side Effects

- Reads, writes, lists and recursively removes files and folders through the
  File System Access API: the user-picked folder and the origin-private storage
  from `navigator.storage.getDirectory()`.
- Makes no network request.

## Verification

- Run: `pnpm test`. It includes `tsc -p engine/browser-store` and
  `pnpm exec fallow architecture --boundaries`.
