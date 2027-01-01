# server

## Overview

The Node server (`docs/designs/accounts-and-offline.md`, Technical Plan, section 2). It serves the
built app with the security headers, the model's published pieces at `/models/`, and the account
calls at `/api/v1/`: sign-in through Auth0 (or the stand-in in the tests), by Google through
OpenID Connect's code flow or by a code emailed to the person and typed into the app's own page,
the session cookie, the check-in, which answers an account's state and its signed record,
the claim, which counts a free account's documents, the count of a visitor's steps, and payment through Razorpay's Hosted Checkout,
with Razorpay's webhook (`docs/designs/payments-razorpay.md`). The browser tests and the parity test run against it, so they check the headers
that ship. It keeps its accounts in one SQLite file.

It is built with `hono` and `@hono/node-server`, `better-sqlite3`, `openid-client` and `jose`, calls
Razorpay with Node's own `fetch`, and imports nothing from the app or the engine (the `server` zone in `.fallowrc.json`).

## Files

| File | What it does |
| --- | --- |
| `index.ts` | The program: reads the settings, opens the database, starts the hourly sweep unless payment is off (see "Payment"), listens (`listen.ts`), and closes the database on a stop signal. With payment off it logs `Payment is off (PAYMENT=off)` once at start |
| `listen.ts` | Serves the application on `HOST` and `PORT` and, when `HEARTBEAT_PORT` is set, Litestream's heartbeat on `127.0.0.1` alone |
| `heartbeat.ts` | Litestream's heartbeat: `GET /heartbeat` on its own port, which keeps the time in memory and is not logged, and `GET /api/v1/backups`, which answers 200 `{ "backups": "copying" }` while a heartbeat has come in the last 10 minutes, counted from the server's start, and 503 `{ "backups": "stopped" }` once none has (see "Backups: Litestream") |
| `cli.ts`, `commands.ts` | The owner's `account` command (see "The account command"); `cli.ts` is the program, `commands.ts` the commands |
| `config.ts` | Reads the settings from the environment once; stops at start naming any that is missing or wrong: a `PORT` that is not a port number, an `APP_DIR` that is not a folder, a `PUBLIC_URL` that is not an origin, a `SESSION_SECRET` under 32 characters. It reads `PAYMENT` first: with `PAYMENT=off` the Razorpay settings are neither required nor used, and one that is not empty stops the server |
| `app.ts` | The `hono` application: the security headers on every response; `/api/`, whose answers are never kept (`no-store`) and where an unknown path is a 404 in JSON; `/models/`; the files in `APP_DIR` (see "What the browser may keep"); and a request log of the time, method, path without its query string, and status |
| `db.ts` | Opens the SQLite file with the write-ahead log on and makes any table it lacks. A later change only adds tables or columns |
| `events.ts` | Writes and reads `account_events`; an event's detail holds only numbers and fixed words |
| `funnel.ts` | The sales funnel's steps (`docs/designs/sales-funnel.md`): adds to a day's total in `funnel_days`, for the two it sees in the requests themselves and the five `steps.ts` takes, and works out every step's total for the last 7 and 30 days |
| `panel.ts` | With `STATS_PANEL=on`, writes those totals, and the website's visits from Cloudflare Web Analytics, to Google Cloud Monitoring at start and each hour |
| `identity.ts` | An address's compared form, and the account a sign-in reaches: found by its subject, linked by a proven address, or made |
| `session.ts` | The signed session cookie `rd_session`, the check that loads its account (401 otherwise), and the check that a `POST` comes from the app's own origin (403 otherwise) |
| `auth.ts` | `auth/google`, `auth/start`, `auth/callback`, `auth/code`, `auth/code/sign-in` and `auth/signout`; the only file that speaks the provider's protocol |
| `clientIp.ts` | The browser's IP address, which goes to Auth0 with the emailed-code calls: the connection's own, or the header `CLIENT_IP_HEADER` names |
| `plan.ts` | Paid-until, the lock date and an account's state: `free`, `paid` or `lapsed`; the documents an account has counted, and how many a free account has left of its 10 |
| `account.ts` | `GET /api/v1/account`, the check-in, which also answers `tour`, where the account is with the tour (`new`, `answered` or `hidden`, docs/designs/walkthrough.md, section 5); `POST /api/v1/account/tour`, from the app's own origin, records `answered` or `hidden`, and a hidden tour stays hidden; for a free account the check-in answers `remaining` too, and for a free or paid one its signed record; while a checkout is in progress, and between paid-until and the lock date, it syncs with Razorpay first (see "Payment"). With payment off it answers every account `paid`, with the payment-off record, and neither syncs nor works out the account's state |
| `claim.ts` | `POST /api/v1/documents/claim` (see "Counting documents"); with payment off it grants every id and counts none |
| `steps.ts` | `POST /api/v1/steps`, a visitor's step counted (see "Counting a visitor's steps") |
| `record.ts` | The signed record (see "The record"), and the record of an account while payment is off, `issueOpenRecord` |
| `razorpay.ts` | The only file that speaks Razorpay's API: one call each, with a 10-second limit and Razorpay's `429` handled, each answer checked; the checkout's and the webhook's signatures |
| `paidTime.ts` | `syncAccount`, the one function that writes paid time from Razorpay; the per-account queue; `cancelAtOnce` and `cancelPlan` (see "Payment") |
| `billing.ts` | `billing/checkout`, `billing/pay.js`, `billing/return/<subscription>`, `billing/cancelled/<subscription>`, `billing/payment-method`, and for "Your plan" `billing/plan`, `billing/cancel` and `billing/invoice/<invoice>` (see "Payment") |
| `payPage.ts` | The hand-off page and its script |
| `razorpayWebhook.ts` | `POST /api/v1/razorpay/webhook`: checks Razorpay's signature, answers, then syncs the event's account |
| `limitedBody.ts` | Reads a request's body up to a limit |
| `onlyField.ts` | The text of a JSON body's one field |
| `standins/oidc.ts`, `standins/razorpay.ts` | The sign-in and Razorpay stand-ins the tests use (see "Tests") |
| `testing.ts` | What the route tests share: the app on an in-memory database with the stand-ins |
| `headers.ts` | The content security policy and the cross-origin isolation headers; `vite.config.ts` takes them from here too |
| `models.ts` | The lookup of a model piece by address, which never leaves `models/published/`; `vite.config.ts` uses it too |
| `vite.config.ts` | Builds `index.ts` and `cli.ts` for Node 24 into `server/.build/`: `index.mjs`, `cli.mjs` and a part they share under `assets/`. Every library is built into them except `better-sqlite3`, which loads from `node_modules` |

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
checkout, "Your plan", the check-in and the claim always reach this server. A new release is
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

On the host it is released with `deploy/release --emergency` (`deploy/README.md`, "The emergency
release"), which builds it this way and gives it the id `<commit>-emergency`.

It has no automated test. It was rehearsed once on the real host, through Cloudflare, on
2026-12-19: `deploy/release --emergency`, then `deploy/release --to` the release before it
(`docs/designs/hosting.md`, "Found when building (slice D3)", item 5). The tab's own second
reload, step 3 below, was not watched for. It can be rehearsed on a computer the same way:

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
| `HEARTBEAT_PORT` | Optional. The port, on `127.0.0.1` whatever `HOST` is, that takes Litestream's heartbeat; not `PORT`. Unset, there is no heartbeat listener and `/api/v1/backups` is a 404. See "Backups: Litestream" |
| `SESSION_SECRET` | At least 32 characters; signs the session cookie and each sign-in's cookie. Changing it signs everyone out |
| `RECORD_PRIVATE_KEY`, `RECORD_KEY_ID` | The path of the record's signing key, an ECDSA P-256 private key in PEM, and its id (see "The record") |
| `PAYMENT` | Optional. `off` switches payment off (see "Payment"): the four Razorpay settings below are then not required, and any of the six Razorpay settings below that is not empty stops the server, naming it, since a host that holds Razorpay's keys takes payment. Unset or empty, the server takes payment and needs the four. Any other value stops the server |
| `STATS_PANEL` | Optional. `on` sends the sales funnel's totals to Google Cloud Monitoring each hour; it works only on a Google Cloud machine. With any other value nothing is sent |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_SITE_TAG`, `CLOUDFLARE_ANALYTICS_TOKEN` | Optional, used with `STATS_PANEL=on`: the account and the website's tag in Cloudflare Web Analytics, each 32 hexadecimal characters, and an API token with Account Analytics Read alone. While one is missing or wrong the panel lacks the website's visits |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Required unless `PAYMENT=off`. The API key's id, `rzp_test_…` or `rzp_live_…` (any other start stops the server), which the hand-off page's form also carries; and its secret, which never leaves the server |
| `RAZORPAY_WEBHOOK_SECRET` | Required unless `PAYMENT=off`. The secret set on the webhook endpoint in Razorpay's dashboard; random text where no event is sent |
| `RAZORPAY_PLAN_ID` | Required unless `PAYMENT=off`. The monthly rupee plan. Its amount and currency are read from Razorpay, never set here |
| `RAZORPAY_API_BASE` | Optional. Razorpay's API address, set only to point at the stand-in, such as `http://127.0.0.1:4175` |
| `RAZORPAY_CHECKOUT_URL` | Optional. Where the hand-off page's form posts: `https://api.razorpay.com/v1/checkout/embedded` unless set, the stand-in's in the browser tests. Its origin is the hand-off page's `form-action` |

On the host (`docs/designs/hosting.md`, section 4) there is no settings file. The settings that are
not secret are one value attached to the Google Cloud project, which `deploy/gcp/settings` writes
from an owner's `deploy/settings.env`; `deploy/settings.example.env` lists them, with
`DATABASE_PATH=/var/lib/redactorator/accounts/accounts.sqlite`, `CLIENT_IP_HEADER=CF-Connecting-IP`
and `PAYMENT=off`. `SESSION_SECRET`, `OIDC_CLIENT_SECRET` and the record's private key are in Google's
Secret Manager, which `deploy/gcp/secrets` fills, with the tunnel's token beside them. The start
script reads both each time the server starts and writes the key to `/run/redactorator/`, a
memory-only folder. `deploy/README.md`, "Secrets", "The settings" and "Changing a secret or a
setting", says how each is set and changed.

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
- In the application's Advanced Settings, under Grant Types, **Passwordless OTP** switched on (the
  token call for the emailed code is refused without it). On its Credentials tab, under Advanced,
  **Trust token endpoint IP header** switched on (without it Auth0 ignores `auth0-forwarded-for`,
  and its logs and attack protection see every attempt as this server's). Auth0's documentation
  puts the switch under Advanced Settings, OAuth; the dashboard showed it on the Credentials tab
  on 2026-12-19.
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

An application of the suite's own in the tenant, `LocalGuard AI tests`, set up as the application
above but with the password connection switched on, whose allowed callback URLs are
`http://localhost:4173/api/v1/auth/callback` and, for `REAL_PORT=4184`, the same on port 4184, and
a test-only user with a password whose address is
verified. The live application allows neither `localhost` nor passwords. For payment, the business's Razorpay account in Test Mode with the settings under "What the
owner sets in Razorpay's dashboard". `tests/real/README.md` lists it all, with the settings file the
suite reads.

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

A lapsed account gets no record. Each record issued is logged as an event. With payment off every
record is a paid one whose `good_until` and `paid_until` are both 38 days after `iat` (see
"Payment").

### The two real key pairs

The app accepts two public keys from its first release, the current one and the next
(`app/account/keys.ts`, `record-1` and `record-2`, made on 2026-12-18); the server signs with the current one. The
owner makes both pairs once, on their own computer, with `openssl`:

```sh
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out record-1.private.pem
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out record-2.private.pem
node -e 'const c=require("node:crypto"),f=require("node:fs");for(const n of ["record-1","record-2"])console.log(n,JSON.stringify(c.createPublicKey(f.readFileSync(n+".private.pem")).export({format:"jwk"})))'
```

The last command prints each public half as a JWK. Each goes into `recordKeys` in
`app/account/keys.ts` with its id as `kid` (`record-1`, `record-2`); the public halves are not
secret. The private halves never enter the repository. The current one goes into the host's secret
store, and the server reads it through `RECORD_PRIVATE_KEY`, with `RECORD_KEY_ID` set to its id; the
next one stays with the owners and never goes to the host (`docs/designs/hosting.md`, section 4).
To change keys, the server switches to the next pair, and a later release adds a new next key. A
leaked key is replaced the same way, and a release removes it from `keys.ts`. On the host the
switch is two commands, `deploy/gcp/secrets --replace record-private-key` and a changed
`RECORD_KEY_ID` given to `deploy/gcp/settings` (`deploy/README.md`, "Changing a secret or a
setting").

The tests use a test pair made the same way: its private half is `tests/e2e/keys/record-test.private.pem`
and its public half `tests/e2e/recordKeys.ts`, which the build Playwright makes (`--mode e2e`) takes
in place of `app/account/keys.ts`. No other build refers to it.

## Payment

Payment is through Razorpay (`docs/designs/payments-razorpay.md`), in Indian rupees. No script of
Razorpay's runs in the app's pages.

**Payment off.** A server started with `PAYMENT=off` and no Razorpay setting has no payment
(`docs/designs/sign-up-only.md`, for the release that opens before payment). It mounts neither the
billing routes nor the webhook, so a request to either is answered as any unknown path under
`/api/` is, `404` `{"error":"not-found"}`; it starts no hourly sweep, and makes no call to Razorpay.
The check-in answers every account `{ id, state: "paid", email, record }` without working out its
state, and the record is a paid one whose `good_until` and `paid_until` are both 38 days
after the check-in, with `charge_failed` and `will_not_renew` false. It writes no `state` event.
`pnpm account show` prints the state worked out from the account's paid time, as before: `free`,
unless an owner gave a grant (then `paid`, and `lapsed` 7 days after the grant ends). The claim
grants every id, counts none, and answers with the number the account has left, 10 when nothing was
ever counted. The rest of this section holds only while payment is on.

**Paying.** "Upgrade" and "Pay for the plan" navigate to `GET /api/v1/billing/checkout`. In the
account's queue (below) the server syncs the account, then:

- an account that is not lapsed and has a live subscription is sent back to `/`, or to
  `/?payment=confirming` while none of its invoices is paid and it does not start later: there is
  nothing to buy;
- a lapsed account's live subscriptions are cancelled at once, with their unpaid invoices, first;
- an unfinished subscription (`created`, unpaid) with more than 10 minutes of its hour left, made to
  start when this one would, is reused; otherwise a new one is made, with the plan, `total_count`
  1200, `quantity` 1, `expire_by` an hour on, `customer_notify` false and `notes.account`, and stored
  before anything else, since Razorpay cannot list subscriptions by customer or note;
- while the account's paid-until is still ahead, as after "Cancel plan" or on a grant, the new
  subscription is made with `start_at` at paid-until, so nothing is paid twice: Hosted Checkout then
  takes only a ₹5 authorisation, which Razorpay refunds by itself, the subscription reads
  `authenticated` with no invoice, and it first charges at paid-until. Razorpay refuses a `start_at`
  10 years or more ahead; checkout then answers as when Razorpay cannot be reached;
- the answer is the hand-off page: a form that posts the person on to Hosted Checkout with the key
  id, the subscription, the plan's amount (or the ₹5 authorisation, 500 paise, for a subscription
  that starts later, which is the only amount Hosted Checkout takes for one) and currency (read from Razorpay once), `recurring`,
  "LocalGuard AI", "Monthly plan" and the two return addresses. `billing/pay.js`, from our own origin,
  submits it; the page's button does when scripts do not run. Its policy alone has `form-action` set
  to Hosted Checkout's origin; every other answer keeps `form-action 'none'`.

**Coming back.** Razorpay's page posts back to `POST /api/v1/billing/return/<subscription>`, a
cross-site post that carries no session cookie; the route reads none. A body of the three fields
whose subscription is the path's and whose signature checks with the key secret is *signed*; one
with `error[...]` fields is a *failure*; anything else, a bad signature included, goes to `/` with no
read. The server finds the account from the subscription it stored (after a database restore, a
signed return stores a lost subscription again for the account its notes name), syncs, and sends the
browser on with `303`: `/?payment=paid` (also for a subscription that starts later once its
authorisation is done), `/?payment=confirming` (a signed return reads up to 3 times, 2 seconds
apart, while the invoice is not yet paid), or `/?payment=failed`. A return for a
subscription another return synced in the last 10 seconds reads nothing, unless it is signed with
a new payment. "Cancel Payment" comes to `GET /api/v1/billing/cancelled/<subscription>`, which sends
the browser to `/?payment=cancelled`. Paid time comes only from what the server reads with its own key.

**One function brings paid time up to date.** `syncAccount` reads each subscription the server
stored for the account, its invoices, and the payment of each paid invoice not stored yet or of the
last 7 days, for a refund. It writes, in one transaction, the subscription's status as read; one
entitlement per paid invoice, to its `billing_end`, with its period's start, when it was paid, its
amount and currency; a full refund ends that period at its start (a partial one changes nothing);
`charge_failed_at` when past paid-until a live subscription is `pending` or `halted` or a payment of
its newest unpaid invoice failed; and `will_not_renew` when no subscription is live. A subscription's
own dates (`current_start`, `current_end`, `charge_at`) are never read: they move on whether or not a
renewal is paid. It reads Razorpay's present state, so calling it twice, late or in any order gives
the same result. A subscription Razorpay still reads `created` once its first invoice is paid, as it
does for a few seconds after paying, counts as live. Then it makes the changes the rules ask of
Razorpay, each cancel at once and never at the cycle's end: a lapsed account's live subscriptions are
cancelled with their unpaid invoices, so it can no longer be charged (but for one made by a checkout
still in progress, the person paying again); of several live subscriptions,
all but the earliest made; and an ended subscription's unpaid invoices. When it finds a renewal's
payment still `created`, as a charge is for some minutes before it settles, it syncs the account
again 7 minutes later, at most 3 times in a row (a timer in memory, one per account, lost on a
restart); a timer's sync that fails is written to the server's log as
`<time> settling: <account id> not synced: <why>`.

**The hourly sweep.** `startSweeping` in `paidTime.ts`, started by `index.ts` once the database is
open and stopped on `SIGINT` or `SIGTERM`, syncs once at start and then every hour each account with
a subscription stored as live and either no paid-until or one that has passed: every account in its
renewal window, in its 7 days, or lapsed with a subscription not yet cancelled; and each account with
an unfinished subscription (not ended, no paid invoice), so a payment whose return and event never
came is found. So within an hour of
its lock date an account can no longer be charged, even if its person never opens the app. It syncs
one account at a time, through the account's queue, and never runs two passes at once. An account
whose sync fails, as when Razorpay does not answer or does not recognise a stored subscription, is
written to the server's log, `<time> sweep: <account id> not synced: <why>`, at every pass until it
syncs; the others are synced. The account also keeps, for `pnpm account show`, when the run of
failures began and the last pass's reason, with one `sweep-failing` event for the run; a sync of the
account that succeeds, whatever started it, clears them.

**The account's queue.** Checkout, the return, the check-in's sync, an event's sync, the settling
timer's and the sweep's sync of one account run one after another, never at once, so two tabs that pay at the same moment get one
subscription. The `account` command runs in its own process, outside it.

**Calls to Razorpay.** Every call has a 10-second limit. A `429` is sent again after the seconds its
`Retry-After` names (2 when none, never more than 10), at most twice more. Anything else that is not
an answer ends the sync without writing; the next trigger reads again.

- `POST /api/v1/razorpay/webhook`: checks `X-Razorpay-Signature` over the raw body (`400
  bad-signature` when it does not check), answers `200`, then finds the event's subscription and
  syncs its account. An event is a reason to sync, never the data, so a repeated or out-of-order one
  changes nothing. An event about a subscription the server does not have does nothing.
- The check-in syncs first, waiting at most 5 seconds, while the account has an unfinished
  subscription (not ended, no paid invoice, whatever its age, but for one that starts later once
  its authorisation is done, which has nothing to find before it starts), and when the account has a live
  subscription and the time is between its paid-until and its lock date. A lapsed account with a
  subscription still stored as live is answered `lapsed` at once, and the sync that cancels the
  subscription runs after the answer. A check-in sync that fails, whichever of these started it, is
  written to the server's log as `<time> check-in: <account id> not synced: <why>`. Otherwise it makes no call.
**"Your plan".** Razorpay has no portal, so the app's account menu opens a panel of its own:

- `GET /api/v1/billing/plan` answers from the database, with no call to Razorpay:
  `{ subscription: "live" | "none", payments }`, each payment with when it was paid, its amount
  and currency, whether it was fully refunded, and its invoice id. Each row still keeps its period's
  end as Razorpay billed it (`period_end`), which the panel does not show today. `401 signed-out`;
  `403 lapsed` for a lapsed account, which cannot open the app.
- `POST /api/v1/billing/cancel` takes the session cookie and the `Origin` header, no body. In the
  account's queue it syncs, cancels each live subscription at once with its unpaid invoices, records
  `cancelled` `{ why: "by-person" }`, and sets `will_not_renew` and clears `charge_failed_at`. Paid
  time is kept. `204`, also when nothing was live; `403 bad-origin`; `502 payment-unavailable` when
  Razorpay does not answer, or refuses, and a subscription is left live.
- `GET /api/v1/billing/payment-method`, "Change payment method", opened in a new tab: the live
  subscription's own page on Razorpay, which offers "Update Payment Method" and does not send the
  person back; with none live, `/`.
- `GET /api/v1/billing/invoice/<invoice>`, "Invoice", opened in a new tab: for one of the account's
  own paid invoices, Razorpay's page for it, which shows the invoice and offers a download; for any
  other, `/`. The address is read from Razorpay each time and never stored.

A navigation with no session goes back to `/`. When Razorpay cannot be reached, checkout, the payment
method and an invoice send the browser to `/?refused=payment-unavailable`, which the app shows as a
page of its own.

### What the owner sets in Razorpay's dashboard

For the Test Mode account the real suite uses:

- Subscriptions switched on.
- A monthly plan in rupees; its id is `RAZORPAY_PLAN_ID`.
- An API key in Test Mode; its id and secret are `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
- No webhook: Razorpay sends no events to a developer's machine. The live webhook is in "Before launch".

## The account command

`pnpm account <command>` reads `DATABASE_PATH` from the environment, or from `.env`. On the host it
is `sudo redactorator-account <command>`, which runs the built command of the release in use as the
server's user, with the settings read from the Google Cloud project (`deploy/README.md`, "The
account command"):

- `show <email>`: the account's id, address, state, paid-until and lock date, counted documents, its
  Razorpay subscriptions newest first, each with its status as last read and when it was made and
  read (one the server cancelled as a second live subscription reads `cancelled as a duplicate`),
  its paid invoices newest first, each with its period, amount, subscription and "refunded" where it
  was (a refunded one shows only its start) (a payment on a subscription the server had cancelled,
  a duplicate's included, is one to refund if the owner chooses), whether its last charge failed and
  whether it renews, and, under "Recent events, newest first:", its last 20 events but the record
  issued at every check-in. While the hourly sweep cannot sync the account it adds
  `Sweep:      not synced since <time>; last: <why>`. Times are in UTC. It makes no call to Razorpay.
- `grant <email> --until <YYYY-MM-DD> --note <text> [--yes]`: paid time until the end of that day in
  India: midnight IST as the next day begins (18:30 UTC on the day named), the instant a Razorpay
  period ending that day ends. The app then says "paid until the end of" that day, and a plan paid
  for during the grant starts the day after. Before it gives the grant it warns, and asks unless
  `--yes`: when the account has had no paid time yet, that it will lock 7 days after its paid time
  ends, documents added while free included; and for each live subscription, that Razorpay will
  still charge it on its own date, or on the day it starts for one made to start later, so the
  person may pay for days the grant covers.
- `uncount <email> <n>`: removes the account's `n` most recently counted documents, which gives a
  free account that many back: the remedy when documents were counted and not added.
- `end <email>`: for a refund. Reads each stored subscription that has not ended and cancels at once,
  with its unpaid invoices, each that is live or still `created` (an unfinished one can be paid until
  its link expires); then ends every entitlement more than 7 days ago, so the grace is over and the
  account is `lapsed` from its next check-in. When Razorpay does not cancel, it says so and ends
  nothing. It makes no refund: it reminds the owner to refund in Razorpay's dashboard.
- `delete <email> [--yes]`: for a person who asks to be deleted. It says which account it found and
  that it will delete everything the server keeps about it and cancel its subscriptions that may
  still charge, and asks; `--yes` skips the question. It cancels those subscriptions as `end` does,
  then deletes the account's rows in every table, its events and its stored subscriptions included,
  and prints what it removed, how many subscriptions it cancelled, and the Auth0 user ids to delete in
  Auth0's dashboard (User Management, Users): Auth0 keeps one user per way of signing in, and nothing
  here deletes them. It is the one command that writes no event.
  - Razorpay keeps the phone number and email address given on its payment page, on the
    subscriptions and their payments, and no call removes them. The command prints the subscriptions'
    ids for the owner to name in a message to Razorpay's support asking it to erase them.
  - When Razorpay cannot be reached, it says so, deletes nothing and exits 1, so a subscription that
    may still charge is never left without its account. A subscription already ended in Razorpay
    counts as cancelled. An account with no subscription, a grant only or never paid, is deleted with
    no call to Razorpay. If a checkout gives the account another subscription meanwhile, it deletes
    nothing and says to run it again.
  - Razorpay's events about the deleted account's subscriptions that arrive afterwards are answered
    `200` and change nothing.
  - The account's session cookie is refused from then on, and its browsers go to the sign-in page
    at their next check-in. A browser that does not check in runs from its kept record until the
    record's `good_until`, at most 38 days, as after `end`.
  - A person who signs up again gets a new account, with a new id and a new allowance of 10. The
    projects on their computer stay in the folder named by the old id, which the new account does
    not show; the old folder can be renamed to the new id.

- `sync <email>`: reads the account's subscriptions from Razorpay, the refund of every paid invoice
  included, writes what it finds, and says what changed: after a refund in Razorpay's dashboard, or
  for "I paid but the app says free". Like every sync, it then cancels in Razorpay what the rules
  ask for: a lapsed account's live subscriptions, a second live one, an ended one's unpaid invoices.
  An account with no subscription makes no call.
- `sync --all`: after a restore (see "Backups"), or to bring every account up to date. It lists every
  subscription of `RAZORPAY_PLAN_ID` in Razorpay, 100 a page, since Razorpay cannot list them by
  customer or note, and stores each the server does not have for the account its `notes.account`
  names, with the time Razorpay made it. One whose note names no account here, as one of a deleted
  account, is counted and left alone. Then it syncs, one at a time and as `sync <email>` does, every
  account that has a subscription. It prints how many subscriptions it read and what it did with
  them, then for each account the subscriptions it stored again and what its sync changed, or why it
  was not synced, and goes on to the next; it ends with how many accounts it synced, and exits 1 if
  any was not. A `429` is sent again as every call's is. When Razorpay does not answer the list it
  stores and syncs nothing. A second run changes nothing.

- `stats`: the sales funnel's steps the server knows, the visitors' five among them, for the last 7 and 30 days in UTC, today included
  (`docs/designs/sales-funnel.md`, which also says what the numbers cannot). The website's visits are on the panel only.

`end`, `delete` and `sync` need `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (and
`RAZORPAY_API_BASE` to use the stand-in) when the account has a subscription to read or cancel, and
`sync --all` needs them and `RAZORPAY_PLAN_ID` always; the other commands need only `DATABASE_PATH`.

**While payment is off, the owners use only `show`, `delete` and `stats`.** They work with `DATABASE_PATH`
alone for an account with no subscription, and with payment off the server makes none. The other
commands are not used. All but `sync --all` still run with `DATABASE_PATH` alone; `sync --all`
stops at once, naming `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as missing settings:

- `grant` gives paid time, so once payment is switched on the account locks 7 days after the grant
  ends, as any account does whose paid time has ended.
- `end` ends paid time and says the account is lapsed from its next check-in, which is false while
  payment is off: the check-in answers every account `paid`.
- `uncount`, `sync` and `sync --all` have nothing to act on: nothing is counted, and no subscription
  is made.

## Counting documents

A free account may add 10 documents ever, while payment is on; with payment off nothing is counted
(see "Payment"). The app claims each new document's id once the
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

## Counting a visitor's steps

`POST /api/v1/steps` adds one to the day's total of a step that a browser with nobody signed in
reports (`docs/designs/try-before-sign-in.md`, section 6). The body is exactly `{ step }`, one of
`visitor-opened`, `visitor-added`, `visitor-downloaded`, `visitor-limit` and `visitor-signed-in`. A
call from another origin is a `403` (`bad-origin`), a body over 1,024 bytes a `413`, and anything
else a `400`; the rest is a `204`, also when the count could not be written, which is logged. The
route is there with payment on or off. It reads no cookie, and only the total is kept: the log's
line has the path and not the step. The app does not call it yet; a later slice of that design does.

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
`.test-data/e2e/` each run, the sign-in stand-in on `127.0.0.1:4174` and the Razorpay stand-in on
`127.0.0.1:4175`, whose pages the browser opens as `http://localhost:4175`, another site than the app's.

`pnpm test` then runs the payment-off browser run (`pnpm test:signup`, `playwright.signup.config.ts`),
after the main run, on the same port: the same command builds the app and the server and starts the
server on a new database, this time with `PAYMENT=off`, every Razorpay setting empty, and the app
built with `VITE_PAYMENT=off`, which hides payment. Its setup starts the sign-in stand-in only and
signs nobody in. Its one test (`tests/e2e/signup.spec.ts`) signs in a new account of its own, which
adds 11 documents; its menu shows no plan, and the server counted nothing.

The server listens on `HOST` alone. The real suite's setup (`tests/real/setup.ts`) therefore checks
it at `http://127.0.0.1:4173`, while the browser opens the app as `http://localhost:4173`.

## Releasing

A release replaces the built app the server serves, and, when its code changed, the server.

On the host the steps below are one command, `deploy/release`, run on an owner's machine with the
commit to release checked out (`docs/designs/hosting.md`, section 7). It refuses uncommitted
changes, a commit not on `origin/main`, an `app/account/keys.ts` with no key, and a commit from
before payment could be switched off. It builds, copies the pack to the host through Google's login
proxy, places the release beside the one in use and switches to it. Then, once the host has gone
live, it runs the check through Cloudflare, which compares what comes through Cloudflare with what
the server sends, and if the check passes records the release as the one in use. `deploy/release --to <id>` goes back to a release the host holds,
and `deploy/release --check` runs the check alone. `deploy/README.md`, "A release", "Going back"
and "The check through Cloudflare", says how each is carried out and what it prints.

1. Start from a commit on which `pnpm test` passed, and `pnpm test:real` too when sign-in or
   payment changed. `deploy/release` does not run the tests.
2. Build the app with `pnpm build`, never `--mode e2e`, which builds in the tests' record key, and
   the server with `pnpm build:server`. Every library but `better-sqlite3` is built into the
   server's files, so the host installs that driver alone, from a lockfile made for it
   (`deploy/README.md`, "The pack"). Its package carries a compiled part for Linux, so nothing is
   compiled on the host.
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
   so the new release is served at once. The server is restarted only when its own code changed
   (on the host, also its driver or the files that start it: `deploy/README.md`, "A release");
   while it restarts, paid accounts and free accounts that checked in within 7 days keep working
   from their records, and sign-in, payment and adding on a free account wait.
6. Open the app in a tab that was open before: it shows "A new version is ready". A new tab loads
   the new release.

A server release changes the database only by adding tables or columns (`db.ts`), so the previous
server still runs on the newer file. A rollback is a release of the previous folder and server,
`deploy/release --to <id>` on the host, but never back past the first release with payment off
(see "Before launch", "This release"); `deploy/release` refuses to build a commit from before the
server learned `PAYMENT=off` (`adf1f4b`).
A bad service worker is removed with the emergency release (see "The emergency release").

## Backups: Litestream

The SQLite file is copied continuously to object storage by [Litestream](https://litestream.io)
(version 0.5), a program of its own on the host; the server knows nothing of it. The server already
does what Litestream asks of the program that writes the file (`db.ts`): the write-ahead log, a
busy timeout of 5 seconds, and foreign keys on.

On the host (`docs/designs/hosting.md`, section 8) the backup goes to a private bucket in Google's
storage, and `deploy/README.md`, "The private bucket", "The alerts" and "A rebuilt host", says how it
is set up, watched and restored. Its settings, `/etc/litestream.yml`, are
`deploy/host/litestream.yml` as it is, with `path` the server's `DATABASE_PATH`:

```yaml
heartbeat-url: http://127.0.0.1:${HEARTBEAT_PORT}/heartbeat
heartbeat-interval: 1m
dbs:
  - path: /var/lib/redactorator/accounts/accounts.sqlite
    replica:
      url: gs://${BACKUP_BUCKET}/accounts
snapshot:
  interval: 1h
  retention: 168h
```

- Litestream fills `${HEARTBEAT_PORT}` and `${BACKUP_BUCKET}` from its environment, which its start
  script takes from the project's settings. It needs no key: it writes to Google's storage with the
  host's own identity. The bucket keeps what is overwritten or deleted there for 7 days.
- Litestream sends each change within about a second. A full snapshot every hour (Litestream's
  default is daily) keeps a restore short; snapshots are kept for 7 days. Both are the owner's to
  change. An hour in which nothing changed writes nothing, so the newest object in the bucket can
  be hours old while every change is copied (`docs/designs/hosting.md`, "Found when building
  (slice D1)", item 6).
- Run `litestream replicate`, which reads `/etc/litestream.yml`, as a service of its own beside the
  server, started before it; on the host that is the `litestream` service. Only one Litestream may
  copy the file: the command that makes a host refuses while another machine holds the host's
  identity. The `account` command writes
  to the same file beside the server, and Litestream copies its changes too.
- **The heartbeat.** Litestream asks a URL once a minute while every change has been copied, and
  stops asking when one cannot be or when it stops itself. With `HEARTBEAT_PORT` set, its settings
  name the server's own heartbeat, `heartbeat-url: http://127.0.0.1:<HEARTBEAT_PORT>/heartbeat`
  with `heartbeat-interval: 1m`, and `GET /api/v1/backups` says whether it still comes, for an
  uptime check to read. That port must not be reachable from outside the host: every request a
  proxy on the host passes on arrives from `127.0.0.1` too.
- **Watching it.** On the host, one of three Google uptime checks reads `/api/v1/backups` through
  Cloudflare every 5 minutes; the other two read the server's signed-out answer and a file only
  the model store holds. Each emails `ops@localguardai.com` when it opens and when it closes. Made
  to fire once on 2026-12-18 (UTC), the backups' alert opened 22 minutes after Litestream was
  stopped, and the other two 12 to 13 minutes after their fault (`deploy/README.md`, "The alerts").
- **Restore**, after a loss. It is done on a new host, by `sudo redactorator-restore`, the only
  command that makes the accounts folder: it refuses while that folder exists, so it never replaces
  a file. It makes the folder, brings the newest backup back with `litestream restore` as the
  server's user, then asks for the address of an account you know and shows it, as
  `redactorator-account show` does. `sudo redactorator-go-live` then starts Litestream, the server
  and the tunnel, in that order. `deploy/README.md`, "A rebuilt host", has every step: practised once
  on the live host on 2026-12-18 (UTC), it took 7 minutes 25 seconds from deleting the old host to
  the passing check, against a limit of 6 hours (`docs/designs/hosting.md`, goal H10). For the first
  host ever, `redactorator-restore --new` makes an empty file instead, and refuses while the bucket
  holds any backup.

  Once it is in service, run `sudo redactorator-account sync --all`: it finds again the subscriptions made after
  the last change Litestream sent and brings every account's paid time up to date from Razorpay.
  It says what it did for each account; one it could not sync is named, and the command is run
  again for it. While payment is off this last step is left out: the server has made no
  subscription to find, and the owners use only `show` and `delete` (see "The account command").
- **What a restore loses**: counts, grants and accounts made after the last change Litestream sent.
  An account's paid time comes back from Razorpay with `account sync --all`, or else at the next
  sync of its subscriptions: checkout, a return, a webhook event, a check-in in its renewal window,
  or `pnpm account sync <email>`. A subscription made after that change is unknown to the server
  until `account sync --all` finds it, or a signed return names it, either of which stores it again
  for the account its notes name. A lost grant does not come back: the owner gives it again. An
  account made after that change is gone, and with it what its subscriptions name: `sync --all`
  counts them and leaves them alone, and its person gets a new account at the next sign-in (the
  design's Risks table says how the owner relinks it).

## Before launch: the pass on the real host

What the tests cannot show, and what only a person can set up or check, once, on the real host
before the first user. Each item names where it is described.

The host is described in `docs/designs/hosting.md` and run by `deploy/README.md`, the runbook. The
pass is step 9 of that design's order of work (section 12), done through Cloudflare. A line ticked
below is recorded as done in that design, the runbook or a slice's pull request, and says where;
every other line is still open.

The first release opens with payment off. "This release" holds what is checked for it, from
`docs/designs/sign-up-only.md` (Non-Functional Requirements, and Technical Plan, section 5); "For
the payment release" holds what waits until payment is switched on.

**This release**

Rollout:

- The host's settings hold `PAYMENT=off` and no Razorpay setting. The release is an ordinary
  `pnpm build`, which hides payment: every release build leaves a paid account's plan line and
  "Manage plan" out of the account menu.
- If the host forgets `PAYMENT=off` and holds no Razorpay setting, the server does not start. If it
  holds placeholder Razorpay values, as a copy of `.env.example` does, the server starts with
  payment on; the checks below catch that before the host is public.
- No change to the database.

Rollback:

- The release before this one does not know `PAYMENT` and will not start without Razorpay
  settings. Started with them, it would treat every account as a free account, limited to 10
  documents and counted, so the payment release would no longer find every account with all 10
  left.
- So once this release is public, a fault is fixed by a new release, not by going back past this
  one.

The checks by hand, on the real host before it is public:

| Step | Passes when |
| --- | --- |
| Read the host's settings (`deploy/README.md`, "The settings", prints them) | `PAYMENT=off` is there, and no Razorpay setting |
| Read the server's start log | it holds `Payment is off (PAYMENT=off)` once |
| Sign in as a new account and add more than 10 documents | all are added |
| Open the account menu | it shows the address and "Sign out" only |
| Turn the network off and open the app again | it opens, and a document can be added |
| Open `/api/v1/billing/checkout` | the answer is 404 `not-found` |

The start log line and the missing sweep have no automated test; the second step is their check.
The menu step is also the check that the release build hides payment.

**Keys and secrets**

- [x] Make the two real signing key pairs ("The two real key pairs"), put the public halves in
      `app/account/keys.ts` and release it; keep the current private half in the host's secret
      store, with `RECORD_PRIVATE_KEY` and `RECORD_KEY_ID` naming it, and the next one with the
      owners. Until then no record checks: a production build opens only with the server's answer
      and cannot open offline. Done: `record-1` and `record-2` committed on 2026-12-18, and
      `record-1`'s private half put in Secret Manager as `record-private-key` by slice D2
      (`docs/designs/hosting.md`, section 4; `deploy/README.md`, "Secrets"; pull request 184).
      A browser opening the app offline from a record the live host signed is the line under
      "The service worker and releases".
- [ ] `SESSION_SECRET`, at least 32 random characters, the Auth0 client secret and the tunnel's
      token are in the host's secret store, not in a file; Litestream needs no key. On the host
      that store is Secret Manager (`deploy/README.md`, "Secrets"), which has held the session
      secret, the Auth0 application's client secret and the tunnel's token since slice D2. That
      client secret is the live application's: the one tenant became the production one, so no
      other secret replaces it. Until 2026-12-19 the same secret was also in the real suite's
      settings file on an owner's machine; the suite now has an application and a secret of its
      own. Still open: a look that `OIDC_ALLOW_HTTP` is not among the host's settings, which
      `deploy/gcp/settings` does not refuse.
- [ ] `pnpm test` runs the secrets check (`tools/secrets/`): no tracked file holds a live key, a
      webhook secret, a Razorpay key id or secret, a private key, or a Cloudflare tunnel token.

**Auth0, a production tenant**

The tenant the host used from the start was made the production one on 2026-12-19, after the
Privacy page (`docs/designs/hosting.md`, section 12, step 8); no second tenant exists. Most of it
was set up that day
(`deploy/README.md`, "Sign-in: Auth0 and Google"); a line is ticked only where that section records
it done.

- [x] A production tenant with the application of "What to set up in Auth0". Its allowed callback
      URL is `<PUBLIC_URL>/api/v1/auth/callback` and nothing else: no `localhost` address. Done on
      2026-12-19: the one tenant was made the production one, the real suite was given an
      application of its own in it (`tests/real/README.md`), and the two `localhost` addresses were
      taken off the live application. The owners chose a second application over a second tenant.
- [ ] Sign-out: the app's "Sign out" ends only this server's session cookie. It does not send the
      browser to Auth0's sign-out, so no allowed sign-out URL is needed today. An emailed-code
      sign-in leaves no sign-in at Auth0 in the browser: it never visits Auth0's pages. A Google
      sign-in passes through them, so Auth0 (and Google) may keep a sign-in in that browser, and the
      next "Continue with Google" there can go through without asking. Decide whether that is
      wanted; changing it is new work.
- [x] Google sign-in with the product's own Google client, not Auth0's development keys. Done on
      2026-12-19; the Google app is published and its branding verified (`deploy/README.md`,
      "Sign-in: Auth0 and Google").
- [ ] The emailed code, through the production email provider: a code reaches a real mailbox, from
      the product's address, and not as spam. The provider is Google Workspace's mail relay,
      signing in as `no-reply@localguardai.com` (`docs/designs/hosting.md`, section 2). A test mail
      sent that way from the development tenant passed SPF, DKIM and DMARC and landed in spam
      (`deploy/README.md`, "Mail through Workspace's relay (item 4)"). On 2026-12-19 the provider
      was set on the tenant and a code reached an owner's mailbox from `no-reply@localguardai.com`;
      the provider's test mail that day landed in spam, and where the code itself landed is not
      recorded.
- [ ] Both ways are switched on for the application, with the **Passwordless OTP** grant type and
      **Trust Token Endpoint IP Header** ("What to set up in Auth0"). On the app's own page,
      "Continue with Google" goes straight to Google, with no page of Auth0's between, and a code
      typed on the page signs in. Both ways, the grant type and the header are on, and each way
      signed an owner in on 2026-12-19; whether a page of Auth0's showed between is not recorded.
- [ ] `CLIENT_IP_HEADER`: unset when nothing stands in front of the server; otherwise the header the
      host's proxy sets and replaces ("The person's IP address"). Check it once: ask for a code and
      find the browser's own address, not the proxy's, in Auth0's log of that request. On the host
      it is `CF-Connecting-IP`, which Cloudflare sets and replaces and which reaches the server only
      through the tunnel (`docs/designs/hosting.md`, section 5). On 2026-12-19 Auth0's log of an
      emailed-code sign-in held the person's own address as `ip` and the host's outgoing address
      as `client_ip`; the entry for the code request itself was not opened.
- [ ] Google and an emailed code at the same address reach one account: the steps of
      `tests/real/README.md`, "Checks done by hand", on the real tenant. Note whether Auth0 reports
      an emailed-code user's address as verified (the design's open question).
- [x] No password connection is switched on for the application: the product has no passwords.
      Switched off on 2026-12-19. The connection still exists in the tenant, switched on for the
      real suite's application only.
- [ ] For the owner, not checked by this design: Auth0's free plan's user limit and price, and
      whether Auth0 limits how often a code can be asked for at one address (its documentation
      gives only limits per IP address).

**The host**

- [ ] `PUBLIC_URL` is the `https://` origin. After sign-in, the browser's tools show `rd_session`
      as `HttpOnly`, `Secure`, `SameSite=Lax`, path `/api`, on the real domain. On the host
      `PUBLIC_URL` is `https://app.localguardai.com`, and Cloudflare's Always Use HTTPS sends
      `http://` there (`deploy/cloudflare.md`); the look at the cookie is not recorded as done.
- [x] What the host or a proxy in front of the server logs: the server's own log holds no query
      string, cookie or network address; a log in front of it may. Answered in
      `docs/designs/hosting.md`, "Security and privacy": the server's log stays on the host, and
      Cloudflare keeps its own request log, with network addresses, on its side. The Privacy page,
      still to be written, has to name Cloudflare among the companies in the path.
- [x] `better-sqlite3` loads on the host's system. Done: `docs/designs/hosting.md`, "Found when
      building (slice D1)", item 1; `place` checks that it loads for every release
      (`deploy/README.md`, "The pack").
- [x] Litestream copies the file, and a restore is practised ("Backups: Litestream"). Done in the
      rebuild practised on 2026-12-18 (UTC): the restored file held the account noted before, and a
      sign-in afterwards reached the bucket within a minute (`deploy/README.md`, "A rebuilt host").
- [ ] How much one person downloads on a first visit, measured (the design's Risks table): once,
      on the real host, signed out, signed in and with the model (`docs/designs/hosting.md`,
      "Performance").

**The service worker and releases**

- [ ] With the real keys released and payment off: sign in, open a project, then open the app with
      no connection. It opens, and a document can be added. Not yet seen with a record the live
      host signed.
- [ ] A real release ("Releasing"): an open tab shows "A new version is ready" and "Update" loads
      it; a tab opened before the worker was installed keeps working. Releases have been made on
      the live host with `deploy/release` and passed the check through Cloudflare; neither tab is
      recorded as watched.
- [x] Rehearse the emergency release once ("The emergency release"). Done through Cloudflare on
      2026-12-19 (`docs/designs/hosting.md`, "Found when building (slice D3)", item 5).

**For the payment release**

None of this is done while the host has `PAYMENT=off`. It is the list for the release that switches
payment on. On the host, `pnpm account` below is `sudo redactorator-account` ("The account
command"), and what the payment release adds to the host is in `docs/designs/hosting.md`, goal H14
and section 5, "For the payment release".

- [ ] Razorpay's live key secret and the webhook's secret are in the host's secret store, not in a
      file: two more secrets in Secret Manager, which `deploy/gcp/settings` refuses as settings.
      `RAZORPAY_API_BASE` and `RAZORPAY_CHECKOUT_URL` are not set.

Razorpay in live mode: the owner's list is the design's "Before launch"
(`docs/designs/payments-razorpay.md`), issue 145's items 14 to 24, each item named here by its
number there. Item 16, international payments, is needed only for dollars and pounds, which are not
built; item 24's Stripe items have left this list.

- [ ] Razorpay's verification of the business, and the account activated; subscriptions, UPI
      AutoPay and bank mandates switched on in live mode, with their price (item 14).
- [ ] The product's website registered with Razorpay: Hosted Checkout can refuse UPI from a page
      whose website it does not have registered ("Payment blocked as website does not match
      registered website(s)", seen in Test Mode on 2026-12-15 from one local address) (item 14).
- [ ] The four policy pages on the product's website: terms, privacy, refund and cancellation, and
      shipping. The privacy page says what Razorpay collects on its own pages and keeps (the
      design's section 8) (item 15).
- [ ] The live plan in rupees at the owner's price, set with the accountant's answer on GST; its id
      is `RAZORPAY_PLAN_ID`. A Razorpay plan cannot be edited, so the price is set before it is
      made (items 17 and 21).
- [ ] The webhook endpoint at `<PUBLIC_URL>/api/v1/razorpay/webhook` with the events the server
      follows (`subscription.*`, `invoice.paid`, `invoice.expired`, `payment.captured`,
      `payment.failed`, `refund.processed`); its secret is `RAZORPAY_WEBHOOK_SECRET`. One event is
      checked in `pnpm account show` (item 18).
- [ ] Live keys: `RAZORPAY_KEY_ID` (`rzp_live_…`) and `RAZORPAY_KEY_SECRET`, in the host's secret
      store; the live key limited to the server's outgoing IP address if the dashboard offers it
      (item 19). The host's outgoing address is ephemeral: it is reserved first if the key is tied
      to it.
- [ ] **The live host starts with an empty database**, never one that held Test Mode
      subscriptions: Razorpay would not know them with the live key, and their accounts' syncs
      would fail at every trigger, which `pnpm account show` reports as `Sweep:` (item 19). By
      the payment release the host's database holds the accounts that signed up while payment was
      off, so it will not be empty; the payment release decides how this item is met.
- [ ] Razorpay's support has answered the owner's questions, above all whether Hosted Checkout is
      supported for a subscription in live mode; and the accountant has answered on GST, the
      invoice and UPI's "pause" (items 20 and 21). An answer that changes the design goes to it first.
- [ ] Razorpay's own messages to the customer read in Test Mode; once none contradicts the app, the
      server is changed to send `customer_notify: true` (it sends `false`), and the brand name and
      logo are set in the dashboard (item 22).
- [ ] One payment with a real card and one by UPI on the real host: the return as paid, the event in
      `pnpm account show`, "Change payment method", "Cancel plan", then a refund in Razorpay's
      dashboard, `pnpm account sync`, `pnpm account end` and `pnpm account delete`; then the first
      live renewal watched, and how soon a payment reads paid after the return noted (item 23).
- [ ] A restore practised with `pnpm account sync --all` ("Backups: Litestream"): it lists the live
      plan's subscriptions, stores none twice, and syncs every account.
- [ ] A grant by hand to a test account: `pnpm account grant <address> --until <a day>`, then in a
      browser set to India's time zone the app says "paid until the end of" that day (and "Your
      new plan starts on" the next).
- [ ] With the real keys released and payment on: a free account opens its projects with no
      connection and cannot add.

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

The Razorpay stand-in (`standins/razorpay.ts`) answers the Razorpay calls the server makes, with
Basic authentication: create, read, list by plan and cancel a subscription; list a subscription's
invoices; read a plan, an invoice, a payment and an order's payments; cancel an invoice. It refuses as
Razorpay words it: an unknown field on create, a filter by customer or note, a second cancel, a
cancel of an invoice that is not issued. It records each create's body and each call, for tests that
the server sent only what it should or read nothing. It does what the test account showed: a
subscription's first invoice is issued with no period until it is paid, a renewal moves the
subscription's own dates whether or not it is paid, a renewal's payment can stay `created` until a
delay the test sets has passed or a control settles it, a refund leaves its invoice paid, a cancel at the
cycle's end answers and changes nothing, and a subscription past its `expire_by` refuses payment but
reads `created` for 11 minutes more. Its Hosted Checkout page shows the posted name and amount ("₹NaN"
without it) and three buttons: Pay posts the signed fields back, Fail the unsigned error fields, and
Cancel Payment goes to `cancel_url` by GET. A subscription's own page offers "Update Payment Method"
and never sends the person back. Its pages are served as `localhost` while the API is at
`127.0.0.1`, two sites, so the return carries no session cookie in the browser tests either. Its
controls under `/test/` (`razorpayControls`) pay or fail a first payment, renew a subscription with
chosen dates, paid or failed, at once or settling, settle a renewal's charge now, refund, set a status, answer the next calls `429` or not at all, and
send a signed event to the server's webhook. The real suite is the check on it: a journey that fails
against Razorpay's Test Mode where it passes against the stand-in shows the stand-in is wrong.

The browser tests' global setup (`tests/e2e/setup.ts`) signs the shared test account in through the
stand-in and gives it a grant with the built `account` command, so every browser test runs as a
paid account. `pnpm test` runs them with
`--coverage`, which writes the counts for `server/`, and for the OCR worker's `engine/ocr/`, to
`coverage/unit/`; the browser tests' teardown (`tests/e2e/coverage.ts`) merges them into the file `fallow audit` reads, so server code
is scored like the app's.
