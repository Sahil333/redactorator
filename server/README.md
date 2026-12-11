# server

## Overview

The Node server (`docs/designs/accounts-and-offline.md`, Technical Plan, section 2). It serves the
built app with the security headers, and the model's published pieces at `/models/`. The browser
tests and the parity test run against it, so they check the headers that ship. It has no database
and no account calls yet.

It is built with `hono` and `@hono/node-server`, and imports nothing from the app or the engine
(the `server` zone in `.fallowrc.json`).

## Files

| File | What it does |
| --- | --- |
| `index.ts` | The program: reads the settings and listens on `HOST` and `PORT` |
| `config.ts` | Reads the settings from the environment once; stops at start naming any that is missing or wrong: a `PORT` that is not a port number, an `APP_DIR` that is not a folder |
| `app.ts` | The `hono` application: the security headers on every response, `/models/`, the files in `APP_DIR` (see "What the browser may keep"), and a request log of the time, method, path without its query string, and status |
| `headers.ts` | The content security policy and the cross-origin isolation headers; `vite.config.ts` takes them from here too |
| `models.ts` | The lookup of a model piece by address, which never leaves `models/published/`; `vite.config.ts` uses it too |
| `vite.config.ts` | Builds `index.ts` for Node 24 into `server/.build/index.mjs`; its libraries load from `node_modules` |

## What the browser may keep

| Files | `Cache-Control` | Why |
| --- | --- | --- |
| Under `assets/` | `public, max-age=31536000, immutable` | Vite names each by a hash of its content, so a changed file has a new name |
| The rest of `APP_DIR`: `index.html`, `model-files.json`, `favicon.svg` | `no-cache`, with an `ETag` (a hash of the content) | They keep their names, so the browser checks each on every load; an unchanged one is answered `304` with no body |
| `/models/` | none | The app stores the model's pieces itself |

Every response, a `304` too, carries the security headers.

The first row holds only while every file under `assets/` is named by its content. Vite names what
it builds that way, but copies `app/public/` as it is, so nothing goes in `app/public/assets/`.

## Settings

| Setting | Meaning |
| --- | --- |
| `HOST`, `PORT` | Where to listen |
| `APP_DIR` | The folder of the built app: `dist`, or `dist-coverage` after a build with `COVERAGE=1` |
| `REDACTORATOR_DATA` | Optional. The data folder whose `models/published/` holds the model's pieces; by default `~/redactorator-data/phase-6` |

## Running it

```sh
cp .env.example .env
pnpm build
pnpm build:server
pnpm server
```

`pnpm server` reads `.env` when it exists; a setting in the environment wins over the file's.
With `.env.example`'s values it serves `dist/` on `127.0.0.1:8787`, where `pnpm dev` forwards
`/api`.

The browser tests start it themselves (`playwright.config.ts`) on `127.0.0.1:4173`, on `dist/`,
or on `dist-coverage/` under `pnpm test`.

## Tests

The unit tests sit beside the code (`*.test.ts`) and run under Vitest. `pnpm test` runs them with
`--coverage`, which writes the counts for `server/` to `coverage/server/`; the browser tests'
teardown (`tests/e2e/coverage.ts`) merges them into the file `fallow audit` reads, so server code
is scored like the app's.
