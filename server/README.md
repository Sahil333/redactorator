# server

## Overview

The Node server (`docs/designs/accounts-and-offline.md`, Technical Plan, section 2). It serves the
built app with the security headers, the model's published pieces at `/models/`, and the account
calls at `/api/v1/`: sign-in through Auth0 (or the stand-in in the tests), by Google through
OpenID Connect's code flow or by a code emailed to the person and typed into the app's own page,
the session cookie, the check-in, which answers an account's state and its signed record,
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
| `auth.ts` | `auth/google`, `auth/start`, `auth/callback`, `auth/code`, `auth/code/sign-in` and `auth/signout`; the only file that speaks the provider's protocol |
| `clientIp.ts` | The browser's IP address, which goes to Auth0 with the emailed-code calls: the connection's own, or the header `CLIENT_IP_HEADER` names |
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
| `CLIENT_IP_HEADER` | Optional. The header a proxy in front of the server sets to the browser's IP address, such as `Fly-Client-IP` or `CF-Connecting-IP`; for a list such as `X-Forwarded-For`, its last entry is taken. Unset, the server takes the connection's own address. See "The person's IP address" |
| `SESSION_SECRET` | At least 32 characters; signs the session cookie and each sign-in's cookie. Changing it signs everyone out |
| `RECORD_PRIVATE_KEY`, `RECORD_KEY_ID` | The path of the record's signing key, an ECDSA P-256 private key in PEM, and its id (see "The record") |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | Stripe's secret key, the webhook endpoint's signing secret, and the id of the $15 monthly price |
| `STRIPE_API_BASE` | Optional. Stripe's address, set only to point at the stand-in, such as `http://127.0.0.1:4175` |
| `STRIPE_TEST_CLOCK` | Optional, the real suite only: the id of a Stripe test clock, on which new customers are made |

## Sign-in

The app shows its own sign-in page, with two ways in (the design's section 4).

**Google.** The server is a regular web application to the provider and uses the
authorisation-code flow, with state, nonce and PKCE. `auth/google` keeps one sign-in's values in
the cookie `rd_signin` (10 minutes, `Path=/api/v1/auth`) and sends the browser to the provider with
`connection=google-oauth2`, so the provider goes straight on to Google; `auth/callback` checks
them, finds or makes the account, sets `rd_session` and sends the browser to `/`. `auth/start`
does the same with no connection named, which shows Auth0's own page: the app links to it nowhere,
and the real suite's password user signs in through it. The provider's settings are fetched on
first use, so the server starts while the provider cannot be reached.

**The emailed code.** Two calls from the app's page, each refused without the app's own `Origin`:

| Call | Body | Answers |
| --- | --- | --- |
| `POST /api/v1/auth/code` | `{ email }` | `204` once Auth0 has sent a code, with the cookie `rd_code` (the address, signed, 10 minutes, `Path=/api/v1/auth/code`); `400` `bad-address`; `429` `too-many-codes`; `502` `provider-unreachable`. The same whether or not the address has an account |
| `POST /api/v1/auth/code/sign-in` | `{ code }` | `204` with `rd_session` set and `rd_code` cleared; `400` `bad-request`; `401` `wrong-code`, or `code-expired` for a code that ran out or was tried too often, or for no `rd_code`; `429` `too-many-codes`; `502` `provider-unreachable`, or `sign-in-failed` for an identity token that does not check |

The first calls Auth0's `POST /passwordless/start` (`connection: "email"`, `send: "code"`); the
second exchanges the address from `rd_code` and the code at Auth0's token address with the grant
`http://auth0.com/oauth/grant-type/passwordless/otp`, and checks the identity token's signature
against the keys Auth0 publishes, its issuer, audience and expiry, and that its subject is an
emailed code's (`email|…`) for the same address. Auth0's documentation names no error for a wrong
or expired code: an `invalid_grant` whose description speaks of an expired code or the maximum
number of attempts is `code-expired`, any other `wrong-code`. Neither the address nor the code is
stored, logged or put in an event.

**The person's IP address.** Both emailed-code calls send Auth0 the browser's IP address, exactly
one IPv4 or IPv6 address, in `auth0-forwarded-for`. Auth0 uses it for its logs and its attack
protection (brute-force protection and suspicious IP throttling on the token endpoint), not for its
rate limits: our calls carry the client secret, so they count against Auth0's general
Authentication API limit (300 a minute on the Free plan), shared by every user, and not the 50 an
hour per IP address of unauthenticated `passwordless/start` calls. Auth0 reads the header only when
the application authenticates with a secret and trusts it ("Trust Token Endpoint IP Header", see
"What to set up in Auth0"); until then its logs and attack protection see every request as this
server's. With `CLIENT_IP_HEADER` unset the address is the connection's own, which is right when
nothing stands in front of the server. Behind a proxy or load balancer, every request's connection
is the proxy's: set `CLIENT_IP_HEADER` to the header that proxy sets to the browser's address, and
only if every request reaches the server through it and it replaces any value the browser sent. A
header the browser can set itself would let anyone pose as another address to Auth0's attack
protection. A value that is not an IP address is not sent. Run locally, the address is
`127.0.0.1`, the browser's connection to the server on the same computer.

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
  are for trying it only), and the passwordless `email` connection, both switched on for the
  application.
- In the application's Advanced Settings: under Grant Types, **Passwordless OTP** switched on (the
  token call for the emailed code is refused without it); under OAuth, **Trust Token Endpoint IP
  Header** switched on (without it Auth0 ignores `auth0-forwarded-for`, and its logs and attack
  protection see every attempt as this server's).
  - Auth0's documentation says the toggle exists only for Regular Web and machine-to-machine
    applications and "will not be available for non-authenticated applications": the
    application's authentication method, under Credentials, must be a secret ("Client Secret
    (Post)", which `openid-client` uses for a secret given as text), not "None". It names no plan
    the toggle needs.
  - If the dashboard still does not show it, the Management API sets it: the client field
    `is_token_endpoint_ip_header_trusted`, `true`, with `PATCH /api/v2/clients/<client id>`
    (default `false`; "trust that the IP specified in the `auth0-forwarded-for` header is the
    end-user's IP for brute-force-protection on token endpoint").
- In the `email` connection's settings, the code's lifetime left at Auth0's default, three minutes:
  the app's page says "It works for 3 minutes.", and a change to the lifetime there is made in
  `codeMinutes` in `app/account/SignIn.tsx` too. The page names no code length, so that can change
  freely. An email provider of the product's own: Auth0's built-in sender is for testing only.
- Nothing is linked inside Auth0: this server links the two ways of signing in by address.

### What the owner sets up for the real suite

A free development tenant with the application above, whose allowed callback URLs are
`http://localhost:4173/api/v1/auth/callback` and, for `REAL_PORT=4184`, the same on port 4184, and
a test-only user with a password whose address is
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
  Stripe customer, whether its last charge failed and whether it renews, and, under "Recent events,
  newest first:", its last 20 events but the record issued at every check-in.
- `grant <email> --until <YYYY-MM-DD> --note <text> [--yes]`: paid time until the end of that day in
  UTC. For an account with no paid time yet it first says that the account will lock 7 days after
  its paid time ends, documents added while free included, and asks; `--yes` skips the question.
- `uncount <email> <n>`: removes the account's `n` most recently counted documents, which gives a
  free account that many back: the remedy when documents were counted and not added.
- `end <email>`: for a refund. Cancels the account's subscriptions in Stripe at once, then ends every
  entitlement more than 7 days ago, so the grace is over and the account is `lapsed` from its next
  check-in. When Stripe does not cancel, it says so and ends nothing.
- `delete <email> [--yes]`: for a person who asks to be deleted. It says which account it found and
  that it will delete everything the server keeps about it, with its Stripe customer, and asks;
  `--yes` skips the question. It deletes the Stripe customer first, which in Stripe cancels the
  customer's subscriptions at once, then the account's rows in every table, its events included,
  and prints what it removed, how many live subscriptions were cancelled, and the Auth0 user ids
  to delete in Auth0's dashboard (User Management, Users): Auth0 keeps one user per way of signing
  in, and nothing here deletes them. It is the one command that writes no event.
  - When Stripe cannot be reached, it says so, deletes nothing and exits 1, so a customer that may
    still be charged is never left without its account. A customer Stripe no longer has, deleted
    in its dashboard or never known to it, counts as deleted. An account with no Stripe customer, a
    grant only or never paid, is deleted with no call to Stripe.
  - Stripe's webhook events about the deleted customer that arrive afterwards are answered `200`
    and change nothing.
  - The account's session cookie is refused from then on, and its browsers go to the sign-in page
    at their next check-in. A browser that does not check in runs from its kept record until the
    record's `good_until`, at most 38 days, as after `end`.
  - A person who signs up again gets a new account, with a new id and a new allowance of 10. The
    projects on their computer stay in the folder named by the old id, which the new account does
    not show; the old folder can be renamed to the new id.

`end` and `delete` need `STRIPE_SECRET_KEY` (and `STRIPE_API_BASE` to use the stand-in); the other
commands need only `DATABASE_PATH`.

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

## Releasing

A release replaces the built app the server serves, and, when its code changed, the server.

1. Start from a commit on which `pnpm test` passed, and `pnpm test:real` too when sign-in or
   payment changed.
2. Build the app with `pnpm build`, never `--mode e2e`, which builds in the tests' record key, and
   the server with `pnpm build:server`. The server loads its libraries from `node_modules`, so the
   host installs the release's dependencies too (`better-sqlite3` needs a binary for the host's
   system).
3. Put the built app in a folder of its own for this release, beside the previous one.
4. **Copy the previous release's `assets/` files into the new `assets/`**, keeping the new file
   where two have the same name, before the new release is switched in:

   ```sh
   cp -Rn <previous release>/assets/. <new release>/assets/
   ```

   Why: a tab opened before the service worker was installed, and a tab that keeps running an old
   release, which the app never reloads by itself, fetch their release's files from the server
   as they need them: a worker's script, a part of the app loaded late, a WebAssembly file. If the
   new release deleted them, such a tab would break. Vite names every file under `assets/` by a
   hash of its contents, so an old file and a new one never share a name. A browser running from
   the worker's saved copy does not need them. Since each release's `assets/` already holds what
   it carried over, the old files add up from release to release; nothing removes them yet.
5. Switch in one step: `APP_DIR` names a link to the release's folder, and the link is replaced
   with one to the new folder. The server reads each file from `APP_DIR` when it is asked for it,
   so the new release is served at once. The server is restarted only when its own code changed;
   while it restarts, paid accounts and free accounts that checked in within 7 days keep working
   from their records, and sign-in, payment and adding on a free account wait.
6. Open the app in a tab that was open before: it shows "A new version is ready". A new tab loads
   the new release.

A server release changes the database only by adding tables or columns (`db.ts`), so the previous
server still runs on the newer file. A rollback is a release of the previous folder and server.
A bad service worker is removed with the emergency release (see "The emergency release").

## Backups: Litestream

The SQLite file is copied continuously to object storage by [Litestream](https://litestream.io)
(version 0.5), a program of its own on the host; the server knows nothing of it. The server already
does what Litestream asks of the program that writes the file (`db.ts`): the write-ahead log, a
busy timeout of 5 seconds, and foreign keys on.

Its settings, in `/etc/litestream.yml`, with `path` the server's `DATABASE_PATH`:

```yaml
dbs:
  - path: /var/lib/redactorator/accounts.sqlite
    replica:
      url: s3://<bucket>/accounts
snapshot:
  interval: 1h
  retention: 168h
```

- The bucket's keys come from the host's secret store as `LITESTREAM_ACCESS_KEY_ID` and
  `LITESTREAM_SECRET_ACCESS_KEY`. A store other than Amazon S3 that speaks its protocol, such as
  DigitalOcean's, also needs its endpoint; Litestream's guide for that store names the setting.
- Litestream sends each change within about a second. A full snapshot every hour (Litestream's
  default is daily) keeps a restore short; snapshots are kept for 7 days. Both are the owner's to
  change.
- Run `litestream replicate`, which reads `/etc/litestream.yml`, as a service of its own beside the
  server, started before it. Only one Litestream may copy the file. The `account` command writes
  to the same file beside the server, and Litestream copies its changes too.
- **Restore**, practised once before launch and done after a loss. It writes a new file and never
  replaces one that exists:

  ```sh
  litestream restore -o /tmp/accounts-restored.sqlite /var/lib/redactorator/accounts.sqlite
  DATABASE_PATH=/tmp/accounts-restored.sqlite pnpm account show <an address you know>
  ```

  To put it in service, stop the server, move the restored file to `DATABASE_PATH` (removing the
  old file's `-wal` and `-shm` files with it), and start the server.
- **What a restore loses**: counts, grants and accounts made after the last change Litestream sent.
  An account's paid time comes back from Stripe at the next sync of its customer: a webhook event,
  checkout or the portal's return, or a check-in between its paid-until and its lock date. No
  command syncs every customer at once. An account made after that change is gone: its person
  gets a new account at the next sign-in (the design's Risks table says how the owner relinks it).

## Before launch: the pass on the real host

What the tests cannot show, and what only a person can set up or check, once, on the real host
before the first user. Each item names where it is described.

**Keys and secrets**

- [ ] Make the two real signing key pairs ("The two real key pairs"), put the public halves in
      `app/account/keys.ts` and release it; keep the private halves in the host's secret store,
      with `RECORD_PRIVATE_KEY` and `RECORD_KEY_ID` naming the current one. Until then no record
      checks: a production build opens only with the server's answer and cannot open offline.
- [ ] `SESSION_SECRET`, at least 32 random characters, the Auth0 client secret, Stripe's live secret
      key, the webhook's signing secret and the bucket's keys are in the host's secret store, not in
      a file. `OIDC_ALLOW_HTTP`, `STRIPE_API_BASE` and `STRIPE_TEST_CLOCK` are not set.
- [ ] `pnpm test` runs the secrets check (`tools/secrets/`): no tracked file holds a live key, a
      webhook secret or a private key.

**Auth0, a production tenant**

- [ ] A production tenant, not the development one the real suite uses, with the application of
      "What to set up in Auth0". Its allowed callback URL is `<PUBLIC_URL>/api/v1/auth/callback`
      and nothing else: no `localhost` address.
- [ ] Sign-out: the app's "Sign out" ends only this server's session cookie. It does not send the
      browser to Auth0's sign-out, so no allowed sign-out URL is needed today. An emailed-code
      sign-in leaves no sign-in at Auth0 in the browser: it never visits Auth0's pages. A Google
      sign-in passes through them, so Auth0 (and Google) may keep a sign-in in that browser, and the
      next "Continue with Google" there can go through without asking. Decide whether that is
      wanted; changing it is new work.
- [ ] Google sign-in with the product's own Google client, not Auth0's development keys.
- [ ] The emailed code, through the production email provider: a code reaches a real mailbox, from
      the product's address, and not as spam.
- [ ] Both ways are switched on for the application, with the **Passwordless OTP** grant type and
      **Trust Token Endpoint IP Header** ("What to set up in Auth0"). On the app's own page,
      "Continue with Google" goes straight to Google, with no page of Auth0's between, and a code
      typed on the page signs in.
- [ ] `CLIENT_IP_HEADER`: unset when nothing stands in front of the server; otherwise the header the
      host's proxy sets and replaces ("The person's IP address"). Check it once: ask for a code and
      find the browser's own address, not the proxy's, in Auth0's log of that request.
- [ ] Google and an emailed code at the same address reach one account: the steps of
      `tests/real/README.md`, "Checks done by hand", on the real tenant. Note whether Auth0 reports
      an emailed-code user's address as verified (the design's open question).
- [ ] No password connection is switched on for the application: the product has no passwords.
- [ ] For the owner, not checked by this design: Auth0's free plan's user limit and price, and
      whether Auth0 limits how often a code can be asked for at one address (its documentation
      gives only limits per IP address).

**Stripe, live mode**

Live mode does not take over test mode's settings: each is made again.

- [ ] The product and its $15.00 USD monthly price; its live id is `STRIPE_PRICE_ID`.
- [ ] Revenue recovery: retries within **1 week**, and **cancel the subscription** when all retries
      fail.
- [ ] The customer portal: update the card, cancel at the end of the period, see invoices; no plan
      switching.
- [ ] Adaptive Pricing **off**: otherwise Checkout shows a local currency and adds a conversion fee
      that the customer pays.
- [ ] A webhook endpoint at `<PUBLIC_URL>/api/v1/stripe/webhook` for the events the server uses:
      `checkout.session.completed`, `customer.subscription.created`,
      `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.finalized`,
      `invoice.paid`, `invoice.payment_failed` and `invoice.updated` (the real suite forwards the
      same list). Its signing secret is `STRIPE_WEBHOOK_SECRET`. The real suite takes its secret
      from `stripe listen`; production has none until the endpoint is made.
- [ ] One payment with a real card: checkout, the return as paid, the webhook's event in
      `pnpm account show`, the portal. Then refund it in Stripe's dashboard, `pnpm account end`,
      and `pnpm account delete`.
- [ ] For the owner, not checked by this design: sales tax and VAT duties, and invoices, which this
      design leaves out.

**The host**

- [ ] `PUBLIC_URL` is the `https://` origin. After sign-in, the browser's tools show `rd_session`
      as `HttpOnly`, `Secure`, `SameSite=Lax`, path `/api`, on the real domain.
- [ ] What the host or a proxy in front of the server logs: the server's own log holds no query
      string, cookie or network address; a log in front of it may.
- [ ] `better-sqlite3` loads on the host's system.
- [ ] Litestream copies the file, and a restore is practised ("Backups: Litestream").
- [ ] How much one person downloads on a first visit, measured (the design's Risks table).

**The service worker and releases**

- [ ] With the real keys released: sign in as a paid account, open a project, then open the app
      with no connection. A free account opens its projects offline and cannot add.
- [ ] A real release ("Releasing"): an open tab shows "A new version is ready" and "Update" loads
      it; a tab opened before the worker was installed keeps working.
- [ ] Rehearse the emergency release once ("The emergency release").

## Tests

The unit tests sit beside the code (`*.test.ts`) and run under Vitest. Route tests build the app
on an in-memory database with the sign-in stand-in on a free port (`testing.ts`).

The stand-in (`standins/oidc.ts`) is a small OpenID Connect provider: its discovery document, keys
and token address, and a sign-in address that sends the browser straight back with a code. A test
names who signs in by adding `test_subject`, `test_email` and `test_verified` to that address
(`signingInAs`); Auth0's subjects name their way of signing in, so `email|…` is an emailed code,
`google-oauth2|…` Google and `auth0|…` a password. A sign-in that names a `connection` is refused
for an identity of another connection. It also does what Auth0 does for an emailed code: its
`passwordless/start` keeps a six-digit code that lasts three minutes, and its token address takes
the passwordless grant, answering a wrong code, an expired one and one tried three times with
`403 invalid_grant` and Auth0's descriptions. Its controls under `/test/` (`codeControls`) give a
test the code sent to an address and the `auth0-forwarded-for` that came with it, make a code
expire, and have the next request about an address answered `429` or not at all (`503`).

The Stripe stand-in (`standins/stripe.ts`) answers the Stripe calls the server makes, in the shapes
of the pinned API version: customers, subscriptions and invoices, Checkout and portal sessions,
cancelling a subscription, voiding an open invoice, which a test can have it refuse, and deleting
a customer, which cancels its subscriptions. As Stripe does, a deleted customer is still answered,
as deleted, its subscriptions are still listed, and a second delete is refused as missing. Its checkout page completes at once, with a subscription and a paid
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
