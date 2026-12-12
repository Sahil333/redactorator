# server

## Overview

The Node server (`docs/designs/accounts-and-offline.md`, Technical Plan, section 2). It serves the
built app with the security headers, the model's published pieces at `/models/`, and the account
calls at `/api/v1/`: sign-in through an OpenID Connect provider (Auth0, or the stand-in in the
tests), the session cookie, the check-in, which answers an account's state, and the claim, which
counts a free account's documents. The browser tests and the parity test run against it, so they
check the headers that ship. It keeps its accounts in one SQLite file. There is no signed record or
payment yet.

It is built with `hono` and `@hono/node-server`, `better-sqlite3`, `openid-client` and `jose`, and
imports nothing from the app or the engine (the `server` zone in `.fallowrc.json`).

## Files

| File | What it does |
| --- | --- |
| `index.ts` | The program: reads the settings, opens the database, listens on `HOST` and `PORT`, and closes the database on a stop signal |
| `cli.ts`, `commands.ts` | The owner's `account` command (see "The account command"); `cli.ts` is the program, `commands.ts` the commands |
| `config.ts` | Reads the settings from the environment once; stops at start naming any that is missing or wrong: a `PORT` that is not a port number, an `APP_DIR` that is not a folder, a `PUBLIC_URL` that is not an origin, a `SESSION_SECRET` under 32 characters |
| `app.ts` | The `hono` application: the security headers on every response; `/api/`, whose answers are never kept (`no-store`) and where an unknown path is a 404 in JSON; `/models/`; the files in `APP_DIR` (see "What the browser may keep"); and a request log of the time, method, path without its query string, and status |
| `db.ts` | Opens the SQLite file with the write-ahead log on and makes any table it lacks. A later change only adds tables or columns |
| `events.ts` | Writes and reads `account_events`; an event's detail holds only numbers and fixed words |
| `identity.ts` | An address's compared form, and the account a sign-in reaches: found by its subject, linked by a proven address, or made |
| `session.ts` | The signed session cookie `rd_session`, the check that loads its account (401 otherwise), and the check that a `POST` comes from the app's own origin (403 otherwise) |
| `auth.ts` | `auth/start`, `auth/callback` and `auth/signout`; the only file that speaks the provider's protocol |
| `plan.ts` | Paid-until, the lock date and an account's state: `free`, `paid` or `lapsed`; the documents an account has counted, and how many a free account has left of its 10 |
| `account.ts` | `GET /api/v1/account`, the check-in; for a free account it answers `remaining` too |
| `claim.ts` | `POST /api/v1/documents/claim` (see "Counting documents") |
| `standins/oidc.ts` | The sign-in stand-in the tests use (see "Tests") |
| `testing.ts` | What the route tests share: the app on an in-memory database with the stand-in |
| `headers.ts` | The content security policy and the cross-origin isolation headers; `vite.config.ts` takes them from here too |
| `models.ts` | The lookup of a model piece by address, which never leaves `models/published/`; `vite.config.ts` uses it too |
| `vite.config.ts` | Builds `index.ts` for Node 24 into `server/.build/index.mjs`; its libraries load from `node_modules` |

## What the browser may keep

| Files | `Cache-Control` | Why |
| --- | --- | --- |
| Under `assets/` | `public, max-age=31536000, immutable` | Vite names each by a hash of its content, so a changed file has a new name |
| The rest of `APP_DIR`: `index.html`, `model-files.json`, `favicon.svg` | `no-cache`, with an `ETag` (a hash of the content) | They keep their names, so the browser checks each on every load; an unchanged one is answered `304` with no body |
| `/models/` | none | The app stores the model's pieces itself |
| `/api/` | `no-store` | An account's answer is for that moment and that account |

Every response, a `304` too, carries the security headers.

The first row holds only while every file under `assets/` is named by its content. Vite names what
it builds that way, but copies `app/public/` as it is, so nothing goes in `app/public/assets/`.

## Settings

| Setting | Meaning |
| --- | --- |
| `HOST`, `PORT` | Where to listen |
| `APP_DIR` | The folder of the built app: `dist`, or `dist-coverage` after a build with `COVERAGE=1` |
| `REDACTORATOR_DATA` | Optional. The data folder whose `models/published/` holds the model's pieces; by default `~/redactorator-data/phase-6` |
| `DATABASE_PATH` | The SQLite file |
| `PUBLIC_URL` | The app's own address as the browser sees it, such as `https://app.example`: where sign-in returns to, and the only `Origin` a `POST` may carry |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The sign-in provider: the issuer exactly as its discovery document gives it (Auth0's ends in `/`), and the application's client id and secret |
| `OIDC_ALLOW_HTTP` | Tests only: `1` accepts a provider without HTTPS. The real server never sets it |
| `SESSION_SECRET` | At least 32 characters; signs the session cookie and each sign-in's cookie. Changing it signs everyone out |

## Sign-in

The server is a regular web application to the provider and uses the authorisation-code flow, with
state, nonce and PKCE, through the provider's hosted page. `auth/start` keeps one sign-in's values
in the cookie `rd_signin` (10 minutes, `Path=/api/v1/auth`) and sends the browser to the provider;
`auth/callback` checks them, finds or makes the account, sets `rd_session` and sends the browser to
`/`. The provider's settings are fetched on first use, so the server starts while the provider
cannot be reached.

**Finding the account.** A known subject reaches its account whatever its address. A new subject
needs a proven address: an emailed code proves it by itself; any other way of signing in (Google,
and the real suite's password user) proves it only when the provider reports the address verified.
A proven address joins the account with the same compared form (lower case; for Gmail, without dots
or a `+tag`), or makes a new one. An unproven one is refused with a page that says so.

**The session cookie** `rd_session` is a token signed with `SESSION_SECRET` that holds the account
id and ends 30 days after sign-in. It is `HttpOnly`, `Secure`, `SameSite=Lax` and limited to
`/api`, so requests for the app's files and the model's pieces never carry it. Chrome keeps a
`Secure` cookie from `http://127.0.0.1` and `http://localhost`, so the tests run over HTTP.

### What to set up in Auth0

- An application of the type Regular Web Application. Its allowed callback URL is
  `<PUBLIC_URL>/api/v1/auth/callback`; `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are its client id
  and secret, and `OIDC_ISSUER` is `https://<tenant>/`.
- The `google-oauth2` connection with the product's own Google client (Auth0's development keys
  are for trying it only), and the passwordless `email` connection with the product's email
  provider, both switched on for the application.
- Nothing is linked inside Auth0: this server links the two ways of signing in by address.

### What the owner sets up for the real suite

A free development tenant with the application above, whose only allowed callback URL is
`http://localhost:4173/api/v1/auth/callback`, and a test-only user with a password whose address is
verified. `tests/real/README.md` lists it all, with the settings file the suite reads.

## The account command

`pnpm account <command>` reads `DATABASE_PATH` from the environment, or from `.env`:

- `show <email>`: the account's id, address, state, paid-until and lock date, counted documents and
  its last 20 events.
- `grant <email> --until <YYYY-MM-DD> --note <text> [--yes]`: paid time until the end of that day in
  UTC. For an account with no paid time yet it first says that the account will lock 7 days after
  its paid time ends, documents added while free included, and asks; `--yes` skips the question.
- `uncount <email> <n>`: removes the account's `n` most recently counted documents, which gives a
  free account that many back: the remedy when documents were counted and not added.

## Counting documents

A free account may add 10 documents ever. The app claims each new document's id once the
document is written, and keeps it only if it is granted. The body is exactly
`{ ids, allOrNothing }`: at most 200 ids, each a UUID in the form `crypto.randomUUID()` makes (the
engine's document ids; restated here, since the server imports nothing of the engine). Anything
else is a `400`. A call from another origin is a `403` (`bad-origin`), one with no session a `401`,
and a `lapsed` account's a `403` (`lapsed`).

For a free account, one transaction that takes the write lock grants the ids it has already
counted, at no cost, then new ids in the order of the request until 10 are counted, and answers
`{ granted, remaining }` with the granted ids in the request's order. With `allOrNothing` it grants
every new id or none; a refused claim still lists the ids counted before, so the app can tell how
many of a project's documents are new. Each claim is logged as an event with the numbers granted
and remaining. A paid account, which the app never sends, is granted every id and nothing is
stored.

## Running it

```sh
cp .env.example .env
mkdir -p .test-data
pnpm build
pnpm build:server
pnpm server
```

`pnpm server` reads `.env` when it exists; a setting in the environment wins over the file's.
With `.env.example`'s values it serves `dist/` on `127.0.0.1:8787`, where `pnpm dev` forwards
`/api`, and sign-in returns to `pnpm dev`'s address. To use the server's own address in the browser,
set `PUBLIC_URL=http://127.0.0.1:8787`.

The browser tests start it themselves (`playwright.config.ts`) on `127.0.0.1:4173`, on `dist/`,
or on `dist-coverage/` under `pnpm test`, with a new database under `.test-data/e2e/` each run and
the sign-in stand-in on `127.0.0.1:4174`.

## Tests

The unit tests sit beside the code (`*.test.ts`) and run under Vitest. Route tests build the app
on an in-memory database with the sign-in stand-in on a free port (`testing.ts`).

The stand-in (`standins/oidc.ts`) is a small OpenID Connect provider: its discovery document, keys
and token address, and a sign-in address that sends the browser straight back with a code. A test
names who signs in by adding `test_subject`, `test_email` and `test_verified` to that address
(`signingInAs`); Auth0's subjects name their way of signing in, so `email|…` is an emailed code,
`google-oauth2|…` Google and `auth0|…` a password.

The browser tests' global setup (`tests/e2e/setup.ts`) signs the shared test account in through the
stand-in and gives it a grant with the built `account` command, so every browser test runs as a
paid account. `pnpm test` runs them with
`--coverage`, which writes the counts for `server/` to `coverage/server/`; the browser tests'
teardown (`tests/e2e/coverage.ts`) merges them into the file `fallow audit` reads, so server code
is scored like the app's.
