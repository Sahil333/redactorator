# server

## Overview

The Node server (`docs/designs/accounts-and-offline.md`, Technical Plan, section 2). It serves the
built app with the security headers, the model's published pieces at `/models/`, and the account
calls at `/api/v1/`: sign-in through an OpenID Connect provider (Auth0, or the stand-in in the
tests), the session cookie, the check-in, which answers an account's state and its signed record,
the claim, which counts a free account's documents, and payment through Stripe's hosted pages, with
Stripe's webhook. The browser tests and the parity test run against it, so they check the headers
that ship. It keeps its accounts in one SQLite file.

It is built with `hono` and `@hono/node-server`, `better-sqlite3`, `openid-client`, `jose` and
`stripe`, and imports nothing from the app or the engine (the `server` zone in `.fallowrc.json`).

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
| `account.ts` | `GET /api/v1/account`, the check-in; for a free account it answers `remaining` too, and for a free or paid one its signed record; between paid-until and the lock date it syncs with Stripe first (see "Payment") |
| `claim.ts` | `POST /api/v1/documents/claim` (see "Counting documents") |
| `record.ts` | The signed record (see "The record") |
| `billing.ts` | `syncCustomer`, the one function that writes paid time from Stripe, and `billing/checkout`, `billing/return` and `billing/portal` (see "Payment") |
| `stripeWebhook.ts` | `POST /api/v1/stripe/webhook`: checks Stripe's signature, then syncs the event's customer |
| `standins/oidc.ts`, `standins/stripe.ts` | The sign-in and Stripe stand-ins the tests use (see "Tests") |
| `testing.ts` | What the route tests share: the app on an in-memory database with the stand-ins |
| `headers.ts` | The content security policy and the cross-origin isolation headers; `vite.config.ts` takes them from here too |
| `models.ts` | The lookup of a model piece by address, which never leaves `models/published/`; `vite.config.ts` uses it too |
| `vite.config.ts` | Builds `index.ts` for Node 24 into `server/.build/index.mjs`; its libraries load from `node_modules` |

## What the browser may keep

| Files | `Cache-Control` | Why |
| --- | --- | --- |
| Under `assets/` | `public, max-age=31536000, immutable` | Vite names each by a hash of its content, so a changed file has a new name |
| The rest of `APP_DIR`: `index.html`, `model-files.json`, `favicon.svg`, the service worker `sw.js` and its runtime `workbox-<hash>.js` | `no-cache`, with an `ETag` (a hash of the content) | They keep their names, so the browser checks each on every load; an unchanged one is answered `304` with no body. A service worker kept for a year could not be replaced for a year, so the build writes it here, outside `assets/` |
| `/models/` | none | The app stores the model's pieces itself |
| `/api/` | `no-store` | An account's answer is for that moment and that account |

Every response, a `304` too, carries the security headers.

The first row holds only while every file under `assets/` is named by its content. Vite names what
it builds that way, but copies `app/public/` as it is, so nothing goes in `app/public/assets/`.

## The service worker

The app registers a service worker (`sw.js`, made by `vite-plugin-pwa` from Workbox; see
`app/serviceWorker.ts` and `vite.config.ts`) once a signed-in account is let in. It keeps a copy of
every file the build writes, so the app opens with no connection and while this server is down. It
never keeps or answers anything under `/api/` or `/models/`, navigations included, so sign-in,
checkout, the portal, the check-in and the claim always reach this server. A new release is
fetched in the background when the app is loaded, and the app shows "A new version is ready"
until the person loads it; it never reloads by itself, but for the update page (the check-in's
`{ update: true }`).

### The emergency release

When a release of the worker is bad, it is removed by a release, not by a setting: the emergency
release, made with

```sh
pnpm build --mode remove-worker
```

Its `sw.js` is the plugin's self-destroying worker, at the same address, so every browser that
has the worker finds it at its next load of the app. It takes over at once, unregisters itself,
deletes the copies the worker kept (Cache Storage only), and reloads each open tab of the app
once, which then loads from this server. The app built that way registers no worker. Site storage
is never cleared: IndexedDB, the browser's own storage of projects, and the record stay as they
were. The release after it, built as usual, brings the worker back at the next sign-in.

It has no automated test. It is rehearsed once on the real host before launch, and can be
rehearsed on a computer the same way:

1. Serve a usual build (`pnpm build`, `pnpm build:server`, `pnpm server` with
   `PUBLIC_URL=http://127.0.0.1:8787`; see "Running it"), sign in, open a project
   and wait until Chrome's DevTools show the worker activated under Application, Service workers,
   with the files under Cache storage. Reload once, so the tab is run by the worker.
2. Build the emergency release into the folder the server serves, as above.
3. Reload the tab. It reloads once more by itself; the worker and Cache storage are then gone, and
   the project is still there. Reload again: no worker is registered.
4. Build as usual again and reload: after sign-in the worker is registered again.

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
| `RECORD_PRIVATE_KEY`, `RECORD_KEY_ID` | The path of the record's signing key, an ECDSA P-256 private key in PEM, and its id (see "The record") |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | Stripe's secret key, the webhook endpoint's signing secret, and the id of the $15 monthly price |
| `STRIPE_API_BASE` | Optional. Stripe's address, set only to point at the stand-in, such as `http://127.0.0.1:4175` |
| `STRIPE_TEST_CLOCK` | Optional, the real suite only: the id of a Stripe test clock, on which new customers are made |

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
verified. For payment, a Stripe account in test mode (a sandbox) with the $15 monthly price and the
settings under "What the owner sets in Stripe's dashboard", and Stripe's command-line tool
(`stripe`) installed and signed in to that sandbox. `tests/real/README.md` lists it all, with the
settings file the suite reads.

## The record

The check-in's `record` is a JSON Web Token signed with ECDSA P-256 (`jose`, `ES256`), its key's id
in the header as `kid`. It has no standard expiry claim: the app checks the signature, then compares
`good_until` itself. Its claims:

| Claim | Meaning |
| --- | --- |
| `sub` | The account id |
| `state` | `paid` or `free` |
| `iat` | When the server issued it |
| `good_until` | After this the app may not run from it: for a paid record the earlier of the lock date and 38 days after `iat`, for a free one 7 days after `iat` |
| `paid_until` | Paid records only: the end of the paid time |
| `charge_failed` | Paid records only: the latest renewal's charge failed |
| `will_not_renew` | Paid records only: the entitlement that ends last is a grant, or the current subscription is set to cancel or has ended |

A lapsed account gets no record. Each record issued is logged as an event.

### The two real key pairs

The app accepts two public keys from its first release, the current one and the next
(`app/account/keys.ts`, empty until the owner fills it); the server signs with the current one. The
owner makes both pairs once, on their own computer, with `openssl`:

```sh
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out record-1.private.pem
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out record-2.private.pem
node -e 'const c=require("node:crypto"),f=require("node:fs");for(const n of ["record-1","record-2"])console.log(n,JSON.stringify(c.createPublicKey(f.readFileSync(n+".private.pem")).export({format:"jwk"})))'
```

The last command prints each public half as a JWK. Each goes into `recordKeys` in
`app/account/keys.ts` with its id as `kid` (`record-1`, `record-2`); the public halves are not
secret. The private halves never enter the repository: they go into the host's secret store, and
the server reads the current one through `RECORD_PRIVATE_KEY`, with `RECORD_KEY_ID` set to its id.
To change keys, the server switches to the next pair, and a later release adds a new next key. A
leaked key is replaced the same way, and a release removes it from `keys.ts`.

The tests use a test pair made the same way: its private half is `tests/e2e/keys/record-test.private.pem`
and its public half `tests/e2e/recordKeys.ts`, which the build Playwright makes (`--mode e2e`) takes
in place of `app/account/keys.ts`. No other build refers to it.

## Payment

**One function brings payment up to date.** `syncCustomer(customer)` asks Stripe for the customer's
subscriptions and invoices and writes what it finds: an entitlement for each paid invoice, to the end
of its subscription lines' period, written once however often it is synced; `charge_failed_at` when
the newest invoice is still unpaid after Stripe tried to take it, cleared otherwise; and
`will_not_renew` when no live subscription renews. It reads Stripe's present state, so calling it
twice, late or in any order gives the same result.

Before it writes, it voids each unpaid (`open` or `uncollectible`) invoice of a subscription that has
ended, the one thing it writes to Stripe. When Stripe's retries all fail it cancels the
subscription but leaves the last invoice open, and its portal offers "Pay now" on it, which would
buy part of a period that has passed with no subscription behind it. Stripe's dashboard has no
setting for this: it offers only to leave the invoice overdue or mark it uncollectible, and an
uncollectible invoice can still be paid. A paid invoice, and one of a subscription Stripe may still
be retrying, is never voided. A void that fails leaves the invoice as it was and the sync goes on;
the next one tries again. The server never reads a subscription's own
period dates: paid-until moves only when an invoice is paid. The webhook, the return from checkout
and the check-in call it; nothing else writes paid time from Stripe.

- `GET /api/v1/billing/checkout`: makes the account's Stripe customer and stores it first, if it has
  none (on `STRIPE_TEST_CLOCK` when set); syncs; sends an account whose subscription has not ended to
  the portal, so a card Stripe is still retrying is fixed there rather than paid twice; otherwise
  makes a Checkout session for the monthly price and sends the browser to it.
- `GET /api/v1/billing/return`: Stripe's way back after checkout and from the portal. It syncs, then
  sends the browser to `/`, so the app opens as paid without waiting for the webhook.
- `GET /api/v1/billing/portal`: Stripe's customer portal; an account with no Stripe customer, such
  as one paid by a grant alone, is sent to checkout instead.
- `POST /api/v1/stripe/webhook`: checks Stripe's signature (`400` when it does not check), finds the
  event's customer and syncs it. An event is a reason to sync, never the data. A customer no account
  has is answered `200`; a sync Stripe does not answer, `500`, so Stripe sends the event again.
- The check-in syncs first, waiting at most 5 seconds, when the account has a Stripe customer and the
  time is between its paid-until and its lock date; outside that window it makes no call to Stripe.

A navigation with no session goes back to `/`. When Stripe cannot be reached, checkout and the portal
send the browser to `/?refused=payment-unavailable`, which the app shows as a page of its own.

### The Stripe API version

The server pins **`2026-11-18.endive`**, the version `stripe` 23.3.0 is written for, so the
library's types match what Stripe answers. The fields `syncCustomer` reads were checked against
Stripe's API reference on 2026-12-12: an invoice's `status`, `attempt_count` and `customer`; an
invoice line's `period` and `parent.type` (`subscription_item_details` for a subscription line,
whose period Stripe documents as the subscription's); a subscription's `status`,
`cancel_at_period_end` and `cancel_at`. Since `2025-03-31.basil` a subscription has no period of its
own and an invoice line has no `type`, which is why those older fields are not read. The changelog
lists no breaking change to invoices, invoice lines, subscriptions, Checkout or the portal in
`2026-11-18.endive`. The real suite runs these calls against Stripe's test mode.

### What the owner sets in Stripe's dashboard

- A product with one price, $15.00 USD a month; its id is `STRIPE_PRICE_ID`.
- Revenue recovery: retry a failed card payment up to 8 times within **1 week**, and **cancel the
  subscription** once all retries fail.
- The customer portal's default configuration: a customer can update their card, cancel at the end
  of the period, and see their invoices; switching plans is off.
- Adaptive Pricing for Checkout turned **off**, so Checkout charges the $15 in USD. It is off in test
  mode now; the setting does not carry over, so it must be turned off again in live mode.
- Nothing for unpaid invoices after the retries end: the dashboard cannot void them, so the server
  does (see "Payment").
- A webhook endpoint at `<PUBLIC_URL>/api/v1/stripe/webhook` for the events of customers,
  subscriptions, invoices and Checkout sessions; its signing secret is `STRIPE_WEBHOOK_SECRET`.

## The account command

`pnpm account <command>` reads `DATABASE_PATH` from the environment, or from `.env`:

- `show <email>`: the account's id, address, state, paid-until and lock date, counted documents, its
  Stripe customer, whether its last charge failed and whether it renews, and its last 20 events.
- `grant <email> --until <YYYY-MM-DD> --note <text> [--yes]`: paid time until the end of that day in
  UTC. For an account with no paid time yet it first says that the account will lock 7 days after
  its paid time ends, documents added while free included, and asks; `--yes` skips the question.
- `uncount <email> <n>`: removes the account's `n` most recently counted documents, which gives a
  free account that many back: the remedy when documents were counted and not added.
- `end <email>`: for a refund. Cancels the account's subscriptions in Stripe at once, then ends every
  entitlement more than 7 days ago, so the grace is over and the account is `lapsed` from its next
  check-in. When Stripe does not cancel, it says so and ends nothing. It needs `STRIPE_SECRET_KEY`
  (and `STRIPE_API_BASE` to use the stand-in); the other commands need only `DATABASE_PATH`.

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

The browser tests start it themselves (`playwright.config.ts`) on `127.0.0.1:4173` (or the port
`E2E_PORT` names, for a run while another checkout holds 4173), on `dist/`,
or on `dist-coverage/` under `pnpm test`, built with `--mode e2e`, with a new database under
`.test-data/e2e/` each run, the sign-in stand-in on `127.0.0.1:4174` and the Stripe stand-in on
`127.0.0.1:4175`.

The server listens on `HOST` alone. The real suite's setup (`tests/real/setup.ts`) therefore has
Stripe's tool forward events to `http://127.0.0.1:4173/api/v1/stripe/webhook`, while the browser
opens the app as `http://localhost:4173`.

## Tests

The unit tests sit beside the code (`*.test.ts`) and run under Vitest. Route tests build the app
on an in-memory database with the sign-in stand-in on a free port (`testing.ts`).

The stand-in (`standins/oidc.ts`) is a small OpenID Connect provider: its discovery document, keys
and token address, and a sign-in address that sends the browser straight back with a code. A test
names who signs in by adding `test_subject`, `test_email` and `test_verified` to that address
(`signingInAs`); Auth0's subjects name their way of signing in, so `email|…` is an emailed code,
`google-oauth2|…` Google and `auth0|…` a password.

The Stripe stand-in (`standins/stripe.ts`) answers the Stripe calls the server makes, in the shapes
of the pinned API version: customers, subscriptions and invoices, Checkout and portal sessions,
cancelling a subscription, and voiding an open invoice, which a test can have it refuse. Its checkout page completes at once, with a subscription and a paid
invoice for a month from now, and sends no event; its portal page cancels at the period's end by
setting `cancel_at`, as Stripe's own portal does. A
test sets a customer's subscriptions and invoices and sends a signed event to the server's webhook
through its controls under `/test/` (`standInControls`). The real suite is the check on it: a
journey that fails against Stripe's test mode where it passes against the stand-in shows the
stand-in is wrong.

The browser tests' global setup (`tests/e2e/setup.ts`) signs the shared test account in through the
stand-in and gives it a grant with the built `account` command, so every browser test runs as a
paid account. `pnpm test` runs them with
`--coverage`, which writes the counts for `server/` to `coverage/server/`; the browser tests'
teardown (`tests/e2e/coverage.ts`) merges them into the file `fallow audit` reads, so server code
is scored like the app's.
