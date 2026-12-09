# engine/storage

## Overview

The storage port. The engine reaches project storage only through the `Store`
interface, so another backend can take the place of the current one: a folder
on the user's disk, another browser's storage, or a cloud (`store.ts` header
comment). The folder holds the interface and `sha256`, which the core and the
workers share. The browser implementation is `folderStore` in
[engine/browser-store](../browser-store/README.md).

The fallow boundary rules in `.fallowrc.json` (`{ "from": "storage", "allow": [] }`)
forbid this folder from importing any other engine zone.

## Interface

- `Store` (`store.ts`) has these methods. Each returns a `Promise`.
  - `read(path)` resolves to a `Uint8Array`, or `undefined` when there is no file.
  - `write(path, data)` writes a `Uint8Array` or a `string`, and resolves to `void`.
  - `folders(path)` and `files(path)` resolve to the names directly inside `path`.
    The root is `""`.
  - `remove(path)` removes a file, or a folder with everything in it.
- `sha256(bytes)` (`hash.ts`) resolves to the SHA-256 of `bytes` as 64 lowercase
  hex digits, through `crypto.subtle.digest`. It moved here from
  `engine/core/hash.ts`, which exports it again, so the download worker hashes
  with the same code (docs/designs/model-stage.md, decision T21).

## Invariants

These are contracts for every implementation (`store.ts:Store`).

- Paths are relative to the store's root and `/`-separated, for example
  `Folder/.redactorator/project.json`.
- A store refuses a path that has a `..` segment or a leading `/`.
- `read` returns a fresh array that the caller owns.
- `write` creates any missing folders. The file changes only once the whole
  write lands.

## Side Effects

- None. `sha256` reads its argument only.

## Verification

- Run: `pnpm test`. It includes `tsc -p engine/storage` and
  `pnpm exec fallow architecture --boundaries`.
