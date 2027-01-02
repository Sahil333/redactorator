# Accounts, payment and offline use (phase 8)

*   **Author:** Sahil Chaddha
*   **Status:** Proposed
*   **Date:** 2026-12-11

--------------------------------------------------------------------------------

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). That document replaces this one's payment parts: sections 2, 3, 5, 7, 11, 12 and 13 where they speak of Stripe, and the goals, journeys and alternatives about paying. The Stripe text is kept as the record of what was built
> first.

## Overview

Redactorator is a static app that runs in the browser. It has no server, no
sign-in and no way to take payment, and it cannot open without a connection to
the host that serves it.

This design adds the first server and puts the app behind an account. A person
signs in with Google or an emailed code. A free account can add 10 documents
ever. A paid account, at $15 a month, can add any number and can open and use
the app offline. A free account that has added its 10 documents keeps working
on them and can add no more; it can open its existing projects offline for
7 days after it last checked in with the server. An account whose paid time
and 7 days of grace have ended sees only a page asking to pay.

The app's work, in brief: a user adds PDFs to a *project*; they *mark*
personal data in them, by hand or from automatic *findings*; the app writes a
*cleaned* copy with the marked data removed or replaced by stand-in names; and
*restore* puts the real names back into a reply that used the stand-ins, from
name mappings kept in the project. `docs/PRD.md` describes this in full. The
code is in two parts: the UI in `app/` and the *engine* in `engine/`, which
`engine/README.md` describes.

Three roles are named in this document. The *owner* owns the product and is
this document's author. The *drafter* is the assistant that wrote the document
from the brief. *Reviewers* are the independent reviews recorded in the brief
and in the review of this document.

The product's promise stays as it is: no document, text or finding leaves the
browser. The account calls carry an account's session and random document
ids, and nothing about any file.

This document comes from the brief, which records the owner's decisions and
two rounds of independent review. The brief is kept outside the repository,
by the owner's decision (corrected in slice 7; entry 77). Several decisions
reverse the PRD and the HLD; the last section of the brief lists the
documents the owner needs to edit.

## The Problem

1.  **The app cannot be sold.** It does not know who is using it, so it cannot
    tell a paying user from anyone else, and it has nowhere to send a user to
    pay.
2.  **Free use cannot be limited.** Anyone who opens the app can use all of it
    without end.
3.  **There is nothing to run an account on.** The app is a set of static
    files. Sign-in, a count of documents and payment events all need a server
    and a place to keep a little data per account.
4.  **The app cannot open offline.** Every open or reload fetches the app from
    its host. A product sold as local stops working on a plane and during any
    outage of the host.
5.  **Projects belong to a browser, not to a person.** The app remembers one
    projects folder per browser profile. Once accounts exist, a second account
    on the same browser would see the first account's projects, and a locked
    user could reach them again by signing in with another address.

The proposed solution has six parts:

*   one server that serves the app and a small set of account calls from the
    app's own address;
*   sign-in through Auth0, with one account per verified email address;
*   a count of documents added, kept on the server, for free accounts;
*   payment through Stripe's hosted pages, and grants the owner gives by hand;
*   a signed record of an account's state, which the app checks without a
    connection, and a service worker that saves the app in the browser;
*   a subfolder per account for projects.

## Goals

Each goal is something a test or the owner can check.

*   **G1. Sign-in at the door.** A visitor who is not signed in cannot open or
    mark a document; they see the sign-in page. Sign-in is by Google or an emailed
    one-time code, with no passwords.
    Changed on 2027-01-01: in a browser where nobody has signed in, a visitor
    may add 3 documents first (`docs/designs/try-before-sign-in.md`).
*   **G2. One account per person's address.** Google and an emailed code at the
    same address reach the same account. Gmail addresses that differ only by
    dots or a "+tag" are one account. Every other address is compared in lower
    case.
*   **G3. A free allowance of 10 documents ever.** A document is counted when
    it is added to a project. Removing it gives nothing back. A file the app
    refuses, or whose add fails, is not counted. Importing a project counts its
    documents unless this account already counted them. One exception is
    accepted: when the server counts a document and its answer never reaches
    the app, the document is counted and not added, and the owner can give it
    back by command. A free account needs a
    connection to add a document, and the app shows how many remain.
    While the server has payment off, this allowance does not apply: every
    account is answered as paid and no document is counted
    (`docs/designs/sign-up-only.md`).
*   **G4. A drop larger than the allowance.** When a free user adds more files
    than they have left, the app adds the first ones in path order up to the
    number left, and lists the rest with the reason and a way to upgrade. Path
    order sorts files by their path inside the chosen folder, compared as
    text; for files chosen one by one that is the order of their names.
*   **G5. A paid plan.** $15 a month through Stripe's hosted checkout gives
    unlimited documents. Changing a card and cancelling happen on Stripe's
    hosted page. The owner can give an account the paid plan for a set period
    with a command.
*   **G6. What each state can do.**
    *   A free account that has added its 10 documents keeps full use of them
        and of its projects. Only a further add is refused, with a way to pay.
    *   An account whose paid time and grace have ended sees only the pay page,
        with no access to its projects, whether or not it has free documents
        left. The page states why it is shown.
    *   A lock that arrives while a project is open waits until unsaved changes
        are written.
*   **G7. Paid use offline.** A paid user can open the app and work with no
    connection, and while our server is down. The app locks 7 days after the
    paid-until date. During those 7 days it shows a warning with the lock date.
    The same 7 days apply after a failed charge, a cancelled plan and a grant
    that ended. Whatever the length of a plan or grant, a browser that has not
    checked in with the server for 38 days asks the user to connect and sign
    in.
*   **G8. Projects per account.** An account sees only its own projects. When
    the chosen folder also holds another account's projects, the app says so.
    A visitor's projects, made before anyone signed in, are moved into the
    account that signs in, or deleted, as the person chooses
    (`docs/designs/try-before-sign-in.md`, section 5).
*   **G9. The privacy boundary holds.** Every request the app makes goes to its
    own address. The only exceptions are page navigations to the sign-in and
    payment pages. Each account call sends only the fields this design lists,
    and a test fails on any other field or request.
*   **G10. Built and tested before a host is chosen.** The server runs on the
    developer's machine. The everyday browser tests run against it with
    stand-ins for Auth0 and Stripe, need no network and no account, and run on
    every change. A second suite runs the sign-in and payment journeys against
    a real Auth0 tenant and Stripe's test mode, at no cost and with no host.
*   **G11. The owner can answer a support question.** For any account the
    owner can see its state and what happened to it: sign-ins, counted
    documents, payment events and grants. None of this holds document data.
*   **G12. A free account offline.** For 7 days after its last check-in, a
    free account can open the app and its existing projects with no
    connection, and while our server is down. It cannot add a document until
    it is online. While the server has payment off, every account is answered
    as paid, so this does not occur (`docs/designs/sign-up-only.md`).

## Non-Goals

*   **Stopping a determined user.** A modified copy of the app, files edited by
    hand on disk, and a device clock set back all get round the count or the
    lock. The owner accepts this.
*   **Adding documents offline on a free account.** Adding needs a connection,
    because that is when the server counts.
*   **Microsoft sign-in.** The PRD lists it (ACC-1); the owner chose Google
    and an emailed code.
*   **Counting restores.** They are counted on no plan. A pasted text is a
    document since 30 December 2026, and counts as one
    ([text-documents.md](./text-documents.md)).
*   **Letting the user pick files in an oversized drop.** The app takes the
    first in path order.
*   **Usage telemetry, a plans page, team plans and enterprise single
    sign-on.**
*   **The release-hash items from HLD decision D9.** They are outside the scope
    the owner set for this piece.
*   **Self-service account deletion.** The owner deletes an account by hand on
    request.
*   **Moving projects made before accounts existed.** There are no users yet.
*   **Choosing the host.** DigitalOcean or AWS is decided later; nothing in the
    design depends on either. Since chosen: one Google Cloud machine behind
    Cloudflare (`docs/designs/hosting.md`).
*   **Tax handling.** The owner sells through Stripe directly and handles sales
    tax, VAT and invoices outside this design.

## Departures from the PRD and the HLD

The owner decides each of these and edits the live documents. The brief records
the decision for each.

| Item | What it says | What this design does |
| --- | --- | --- |
| PRD ACC-1 | Sign-in by emailed code, Google or Microsoft | Emailed code and Google only |
| PRD ACC-3, ACC-4; HLD "offline batch" | A batch of credits lets every plan add documents offline | No batch. A paid account adds offline without limit; a free account cannot add offline |
| PRD ACC-5 | A plans page | Not built in this piece |
| PRD ACC-6 | Delete the account on request | The owner deletes by command; no button in the app |
| PRD ACC-7 | Download invoices on a hosted billing page | Left to Stripe's portal |
| PRD ACC-8; HLD "a lapsed plan never locks data" | A lapsed plan keeps open, export, back up, purge and restore | A lapsed account sees only the pay page. A free account at its limit keeps all of these |
| PRD ACC-10 | 10 documents and 20,000 pasted characters a month; a document counts at its first cleaned output | 10 documents ever, counted when added; a pasted text is a document |
| PRD ACC-11; HLD "Telemetry" | Usage telemetry | Not built in this piece |
| PRD ACC-12; HLD "The free plan" | One document before sign-up | Sign-in comes first |
| HLD D2 | The accounts server is a closed, separate program | Its code is in this public repo |
| HLD D7 | A free plan of 10 documents a month | 10 documents ever (as PRD ACC-10 above) |
| HLD D8 | Sign-in by emailed code, Google or Microsoft, with optional passkeys | Emailed code and Google; no passkeys |
| HLD D9 | Release hashes shown and published | Not built in this piece |
| HLD "What keeps data in" | The loaded app keeps working with the network disconnected | True only for a browser holding a record: 7 days after the last check-in for a free account, at most 38 for a paid one. A visitor who has not signed in cannot try it |
| HLD "Deployment" | Static files behind a content delivery network; accounts a separate service | One server serves both; a network in front of it is a later choice (see Risks). Since chosen: Cloudflare in front of the whole site, with the model's pieces in R2 (`docs/designs/hosting.md`, section 5) |
| HLD "How it runs" | The service worker saves the models | It does not; the app already stores them itself |
| HLD risks table | A loaded app keeps working while the accounts service is down | True for a browser holding a valid record; a browser without one waits |

## Open Questions

*   **Emailed codes and the verified flag.** Auth0's documentation does not
    say whether a user who signed in with an emailed code is reported with
    `email_verified: true`. The design treats a completed emailed code as
    proof of the address whatever the flag says (Technical Plan, section 4).
    It was to be checked by hand on the development tenant when the real
    suite was first set up. Still open at slice 7: the development tenant's
    sign-in page did not show the emailed-code choice even with its
    connection switched on, so the check was not done. It is on the
    checklist for the real host in `server/README.md`, "Before launch".
    Since the app's own sign-in page (2026-12-13) the emailed code no longer
    depends on Auth0's page showing it, and the server does not read the
    flag for it.
*   **Requests for emailed codes.** Partly settled 2026-12-13 from Auth0's
    documentation. The Free plan's limits list `passwordless/start` at 50
    requests an hour "From an IP address" and the Authentication API as a
    whole at 300 a minute. Auth0's page on migrating to the authenticated
    passwordless endpoint says an authenticated `passwordless/start` request
    is treated as a regular authenticated API request, under the global
    Authentication API limit. Our calls send the client secret, so the
    reading is that the 50 an hour does not hold them to a shared limit for
    all users; no page says so outright. A code allows three wrong tries,
    and only the newest code works. No limit per address is documented. An
    item for the owner on the checklist in `server/README.md`.
*   **"Trust Token Endpoint IP Header" not shown in the dashboard.** Found
    on the development tenant on 2026-12-13, while its application still
    authenticated with "None". Auth0's documentation puts the toggle under
    the application's Settings, Advanced Settings, OAuth, says it exists
    only for Regular Web and machine-to-machine applications and "will not
    be available for non-authenticated applications", and names no plan
    that it needs. The Management API's client field is
    `is_token_endpoint_ip_header_trusted` (default `false`). The method is
    now "Client Secret (Post)"; whether the toggle then shows, or must be set
    through that field, is for the owner to see (`server/README.md`).
*   **Auth0's answers to a wrong or expired code.** Auth0's documentation
    (read 2026-12-13) gives the token call's statuses but no `error` or
    description for a wrong code, an expired one, or one tried too often.
    The server maps them as section 4 says, and the stand-in answers as
    Auth0 is reported to; the owner checks the page's words by hand against
    the real tenant (`tests/real/README.md`, "Checks done by hand").
*   **The `connection` parameter skipping Auth0's page.** Auth0's
    documentation says the parameter "prompts users to authenticate with the
    specified connection" but does not say in so many words that its own
    page is skipped. The owner checks by hand that "Continue with Google"
    goes straight to Google (`tests/real/README.md`).
*   **Auth0's plan limits.** The free tier's user limit and whether a custom
    sign-in domain is included were not checked against a current price page.
    Still open at slice 7; an item for the owner on the checklist in
    `server/README.md`.
*   **The Stripe API version to pin.** Settled in slice 5: `2026-11-18.endive`,
    the version of `stripe` 23.3.0, written into `server/README.md`. The
    fields read were checked against Stripe's API reference: an invoice
    line's `period` and `parent.type` (`subscription_item_details`; since
    `2025-03-31.basil` a line has no `type` and a subscription no period of
    its own), an invoice's `status` and `attempt_count`, a subscription's
    `status`, `cancel_at_period_end` and `cancel_at`. The real suite ran
    them against Stripe's test mode.
*   **Stripe's dates on a failed renewal, and when retries end.** Settled by
    the real suite in slice 5, with the retry settings of section 7: at the
    renewal the invoice is charged and stays `open`, the subscription
    becomes `past_due`, and paid-until stays where it was, as section 7
    says. Stripe tried 9 times in all and cancelled the subscription about 7
    days and 1 to 2 hours after the renewal; the unpaid invoice stays `open`
    after the cancellation, and the portal offers "Pay now" on it, so the
    server voids it (section 7, the owner's decision while building slice
    5). Stripe's
    portal cancels by setting `cancel_at` to the period's end, not
    `cancel_at_period_end`; section 7's "set to cancel" covers both, and the
    stand-in now does the same.
*   **A Checkout session for a customer on a test clock.** Settled in slice
    5: Stripe allows it, and the subscription it starts is on the clock (the
    real suite moves it through renewals).
*   **A binary of `better-sqlite3` for the host.** Checked when the host is
    chosen; on the checklist in `server/README.md`. Since checked:
    `docs/designs/hosting.md`, "Found when building (slice D1)", item 1.
*   **Adaptive Pricing.** Found in slice 5: with Stripe's Adaptive Pricing
    on, Checkout shows a local currency and adds a conversion fee the
    customer pays. It is off in the sandbox. Live mode does not take over
    test mode's settings, so it is on the checklist in `server/README.md`
    with the retry and portal settings.
*   **The service worker plugin's emergency build.** Settled in slice 6 from
    the plugin's code (`vite-plugin-pwa` 2.0.0); section 9 says how. The
    plugin's register module needs `workbox-window` in the app's own
    dependencies, which slice 6 added (entry 71).
*   **What deleting a Stripe customer does.** Settled in slice 7 from
    Stripe's API reference for `2026-11-18.endive`: deleting a customer
    cannot be undone and cancels its active subscriptions at once, and a
    deleted customer is still answered by a retrieve, with `deleted: true`.
    The reference does not say what deleting one twice answers, so
    `account delete` retrieves the customer first and counts a deleted or
    unknown one as deleted (section 13). The real suite deletes its
    customer in test mode (entry 79); its first run (2026-12-13) found that
    a second delete is answered `404 resource_missing` and that a deleted
    customer's cancelled subscriptions are still listed, and the stand-in
    was corrected to match.
*   **Recovering payments after a restore.** The Non-Functional
    Requirements said payments come back from Stripe "by the repair in
    section 7". Section 7 has no repair of its own: an account's paid time
    comes back at the next sync of its customer (a webhook event, checkout,
    the portal's return, or a check-in in the window before the lock
    date), and no command syncs every customer at once. Found in slice 7;
    whether one is wanted is the owner's question.

## Critical User Journeys (CUJs)

### CUJ 1: First visit and sign-in

*   **Given**: a visitor with no account, online.
*   **When**: they open the app and sign in with Google or an emailed code.
*   **Then**: with Google, the browser goes to Google and returns to the app;
    with an emailed code, they type the code into the app's own page and
    never leave it (changed 2026-12-13, section 4). The app shows an empty project list and "10 free documents left". Nothing about
    any file has been sent.

### CUJ 2: A free user adds documents

*   **Given**: a signed-in free account with 10 documents left, online.
*   **When**: they add 2 PDFs and a password-protected PDF.
*   **Then**: the 2 PDFs are added and the count shows 8 left. The protected
    file is listed as one that needs a password and is not counted
    ([password-protected-pdfs.md](./password-protected-pdfs.md)).

### CUJ 3: A drop larger than the allowance

*   **Given**: a free account with 3 documents left.
*   **When**: they drop a folder of 8 PDFs.
*   **Then**: the 3 that come first in path order are added. The other 5 are listed as
    not added because the free limit is reached, with a way to upgrade, in a
    message in the notification area. The count shows 0 left.

### CUJ 4: The limit, payment and return

*   **Given**: a free account that has added 10 documents.
*   **When**: they keep working, then try to add an 11th, choose to pay, and
    complete Stripe's checkout.
*   **Then**: their projects open and every document in them can be cleaned,
    downloaded and restored as before. The 11th add is refused with the reason
    and a way to pay. After paying they return to the app, the add works, and
    the app did not wait for Stripe's webhook to learn of the payment.

### CUJ 5: A paid user offline

*   **Given**: a paid account that has opened the app online at least once
    since paying.
*   **When**: they open the app with no connection and add a document.
*   **Then**: the app opens from the copy saved in the browser, shows their
    projects, and adds the document with no call to the server.

### CUJ 6: A renewal fails

*   **Given**: a paid account whose renewal charge failed today.
*   **When**: they use the app over the next 8 days without fixing the card.
*   **Then**: for 7 days the app works and shows a warning with the lock date
    and a link to update the card. Updating the card in that time lets
    Stripe's next retry succeed, and the warning goes. If they do nothing,
    Stripe's retries end and the subscription is cancelled; on day 8 they see
    only the pay page, which says the plan has lapsed, and their projects
    cannot be opened. Paying from that page starts a new subscription, and the
    app opens again.

### CUJ 7: A second account on the same browser

*   **Given**: account A has projects in a chosen folder on this browser.
*   **When**: account B signs in on the same browser and chooses the same
    folder.
*   **Then**: B sees none of A's projects and a notice that the folder also
    holds projects made by another account. B has its own allowance of 10.

### CUJ 8: The same person signs in the other way

*   **Given**: a user who signed in with Google at `jane.roe@gmail.com` and has
    projects and 4 documents left.
*   **When**: they later ask for an emailed code at `janeroe+work@gmail.com`.
*   **Then**: they reach the same account, with the same projects and 4 left.

### CUJ 9: The owner gives a grant

*   **Given**: a free account that has added 10 documents.
*   **When**: the owner runs the grant command for that address with an end
    date.
*   **Then**: at its next check-in the app opens as paid until that date. It
    shows the end date from 7 days before it, and locks 7 days after it.

### CUJ 10: Our server is down

*   **Given**: the server cannot be reached.
*   **When**: a paid user, and a free user who checked in three days ago, each
    open the app.
*   **Then**: the paid user's app opens from the saved copy and works as in
    CUJ 5. The free user's app opens their existing projects, and an add is
    refused with "Not added: we couldn't reach our server to check how many
    free documents you have left. Your files stay on this computer. Try
    again." Neither sees a message about payment. A visitor who has never signed in has no
    saved copy of the app, so their browser shows its own error page; this
    design cannot show them anything.

### CUJ 11: A free user offline

*   **Given**: a free account that last checked in two days ago.
*   **When**: they open the app with no connection and work on a document
    they added earlier.
*   **Then**: the app opens, the project opens, and cleaning, downloading and
    restoring work. Adding a file is refused until they are online. 7 days
    after that check-in the app asks them to connect.

## Technical Plan (Architecture)

### 1. The pieces

```text
 Browser (one origin: the app's own address)
 ┌──────────────────────────────────────────────────────────────────┐
 │ Service worker: saved copy of the app's files (never /api, never │
 │ /models)                                                         │
 │                                                                  │
 │ Account gate (new, app/account/): runs before the app mounts.    │
 │   decides: sign-in page | pay page | "connect" page | the app    │
 │   holds: the signed record (IndexedDB)                           │
 │                                                                  │
 │ App + engine (existing). Two changes:                            │
 │   - the store it opens is the account's own subfolder            │
 │   - adding documents asks the allowance port (new)               │
 └───────────────┬──────────────────────────────────────────────────┘
                 │ same origin only: /api/v1/...   (session cookie)
                 │ page navigations only: Auth0, Stripe
 ┌───────────────▼──────────────────────────────────────────────────┐
 │ Node server (new, server/)                                       │
 │   serves the built app with the security headers                 │
 │   /api/v1: sign-in, account, documents, billing, Stripe webhook  │
 │   SQLite file ── replicated to object storage (Litestream)       │
 └───────┬──────────────────────────────┬───────────────────────────┘
         │ OpenID Connect               │ Stripe API + webhooks
      Auth0                          Stripe
```

The page itself never calls Auth0 or Stripe. It navigates to them and comes
back, so `connect-src 'self'` in the content security policy stays as it is.

### 2. The server

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). Its payment routes, its `stripe` library and its Stripe settings are replaced there. The Stripe text is kept as the record of what was built
> first.

**Stack (the owner chose third-party libraries over Node's built-in modules;
rejected alternative: A26).** Node 24, TypeScript, in a
new top-level folder `server/`. The drafter's picks within that choice, each
pinned to an exact version like the repo's other dependencies:

| Need | Library | Why this one |
| --- | --- | --- |
| Routes | `hono` with `@hono/node-server` | No dependencies of its own; cookie and static-file helpers built in |
| SQLite | `better-sqlite3` | Synchronous, one file, supports the write-ahead log Litestream needs |
| Sign-in protocol | `openid-client` | Performs the state, nonce and token checks of the code flow |
| Payment | `stripe` | Webhook signature check and API calls |
| Signed record and session cookie | `jose` | One library signs on the server and verifies in the browser |

`better-sqlite3` is a native module. The chosen host must have a prebuilt
binary for its system or a compiler; this is checked when the host is chosen.
Since checked: the package carries a compiled part for Linux, and the host
installs the driver alone (`docs/designs/hosting.md`, section 7).

**Routes.** All account calls sit under `/api/v1/`, so a later change can add
`/api/v2/` while saved copies of the app still call the old one.

| Route | Kind | What it does |
| --- | --- | --- |
| `GET /api/v1/auth/google` | navigation | Redirects to Auth0 naming the Google connection, which sends the browser straight on to Google |
| `POST /api/v1/auth/code` | call | Has Auth0 email a sign-in code to an address |
| `POST /api/v1/auth/code/sign-in` | call | Checks the emailed code with Auth0 and sets the session cookie |
| `GET /api/v1/auth/start` | navigation | Redirects to Auth0's own sign-in page. The app does not link to it; the real suite's password user signs in through it |
| `GET /api/v1/auth/callback` | navigation | Finishes a sign-in begun at `auth/google` or `auth/start`, sets the session cookie, redirects to `/` |
| `POST /api/v1/auth/signout` | call | Clears the session cookie |
| `GET /api/v1/account` | call | The check-in: the account's state and its signed record |
| `POST /api/v1/documents/claim` | call | Counts document ids for a free account |
| `GET /api/v1/billing/checkout` | navigation | Creates a Stripe checkout and redirects to it |
| `GET /api/v1/billing/return` | navigation | Stripe sends the browser here after payment; applies it, redirects to `/` |
| `GET /api/v1/billing/portal` | navigation | Redirects to Stripe's customer portal |
| `POST /api/v1/stripe/webhook` | from Stripe | Payment events |
| everything else | static | The built app from `dist/`, with the security headers; `/models/` as today |

**The calls in detail.** Field names are fixed here so the calls and their
tests can be written from this table.

| Call | Sends | Answers |
| --- | --- | --- |
| `GET /api/v1/account` | Cookie `rd_session` | `200` with `{ id, state, email, remaining?, record? }`; `401` with `{ error: "signed-out" }`; or `200` with `{ update: true }` once this API version is retired |
| `POST /api/v1/documents/claim` | Cookie; body `{ ids: string[], allOrNothing: boolean }`, at most 200 ids, each a UUID in the form the engine makes | `200` with `{ granted: string[], remaining: number }`, the granted ids in the request's order (a refused `allOrNothing` claim still lists the ids counted before); `400` `{ error: "bad-request" }` for any other field, a wrong type, too many ids or a malformed id; `401`; `403` `{ error: "bad-origin" }` or `{ error: "lapsed" }` |
| `POST /api/v1/auth/signout` | Cookie | `204`, cookie cleared; `403` `{ error: "bad-origin" }` |
| `GET /api/v1/auth/start` | Nothing | `302` to the provider, setting cookie `rd_signin` |
| `GET /api/v1/auth/google` | Nothing | `302` to the provider with `connection=google-oauth2`, setting cookie `rd_signin` |
| `POST /api/v1/auth/code` | `Origin`; body `{ email }`, an address of at most 254 characters | `204`, Auth0 has sent a code, and cookie `rd_code` is set; `400` `{ error: "bad-address" }` for any other field, a wrong type or a value that is not an address; `403` `{ error: "bad-origin" }`; `429` `{ error: "too-many-codes" }` when Auth0 answers 429; `502` `{ error: "provider-unreachable" }` for any other answer of Auth0's, or none. The same whether or not the address has an account |
| `POST /api/v1/auth/code/sign-in` | Cookie `rd_code`, `Origin`; body `{ code }`, 1 to 32 digits | `204`, the session cookie set and `rd_code` cleared; `400` `{ error: "bad-request" }`; `401` `{ error: "wrong-code" }`; `401` `{ error: "code-expired" }` for a code that has run out or been tried too often, and for a missing or old `rd_code`; `403` `{ error: "bad-origin" }`; `429` `{ error: "too-many-codes" }`; `502` `{ error: "provider-unreachable" }`, or `{ error: "sign-in-failed" }` for an identity token that does not check |
| `POST /api/v1/stripe/webhook` | Stripe's signed body | `200`, also for a customer the server does not know; `400` for a bad signature; `500` when Stripe does not answer the sync, so that Stripe sends the event again |

`id` is the server's account id (`acct-` and 20 lowercase base32 characters,
section 3), never the address; the app names the account's folder by it
(section 10). `state` is `free`, `paid` or `lapsed`. `remaining` is present for
`free`. `record` is the signed record of section 6, present for `free` and
`paid`; everything else the app needs about a paid account is inside it. The
answer is kept this small because every field of this API version, `id`
included, must be served for as long as old copies of the app call it. Times
are seconds since 1970 in UTC.

**Security headers in one place.** The content security policy and the
cross-origin isolation headers live in `vite.config.ts` today and are sent only
by Vite's preview server. They move to one module, `server/headers.ts`. The
Node server sends them on every response, and `vite.config.ts` imports the
isolation headers from it for the development server. The policy's text does
not change.

**Development.** `pnpm dev` keeps Vite's development server for the app and
forwards `/api` to the Node server running beside it.

### 3. Data

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). Its `stripe_customer` column is no longer used; the subscriptions and the new entitlement columns are there. The Stripe text is kept as the record of what was built
> first.

One SQLite file. Times are stored as whole seconds since 1970 in UTC.

```text
accounts        id (text, primary key)        -- "acct-" + 20 random lowercase base32 characters
                email (text)                   -- as the user typed or Google reported it, for display
                email_key (text, unique)       -- the compared form, section 4
                stripe_customer (text, null)   -- set when checkout first starts
                charge_failed_at (integer, null)   -- set by a failed charge, cleared by a paid one
                will_not_renew (integer 0 or 1)    -- whether the current subscription is set to cancel
                created_at (integer)

identities      subject (text, primary key)    -- Auth0's id for one way of signing in
                account_id (text) -> accounts

counted         account_id (text), document_id (text)   -- primary key is the pair
                at (integer)

entitlements    id (integer, primary key)
                account_id (text) -> accounts
                source (text)                  -- "stripe" | "grant"
                reference (text)               -- the Stripe invoice id, or a generated id for a grant
                note (text, null)              -- the owner's note on a grant
                paid_until (integer)
                created_at (integer)
                unique (source, reference)

account_events  id (integer, primary key), account_id (text), at (integer),
                kind (text), detail (text, JSON of ids, numbers and fixed words)
```

There is no sessions table (the owner chose a signed cookie) and no table of
Stripe events already handled (section 7 says why none is needed).

**Paid-until** for an account is the latest `paid_until` over its entitlement
rows. The **lock date** is paid-until plus 7 days. From these the server derives one
of three states at each check-in:

| State | When | What the app does |
| --- | --- | --- |
| `free` | the account has no entitlement rows | Works. Adds are counted and need a connection; at 10, further adds are refused. Opens existing projects offline for 7 days after its last check-in |
| `paid` | now is at or before the lock date | Works, offline too; adds are not counted or reported |
| `lapsed` | it has entitlement rows and now is after the lock date | Pay page only |

An account never returns from `lapsed` to `free`. This is the owner's decision,
confirmed in the review of this document: an account that has ever had paid
time, by subscription or by grant, is locked when that time and its 7 days
end, whether or not it has free documents left.

`account_events` records: sign-in, identity linked, each claim with the number
granted and remaining, each record issued, each Stripe event with its type,
each grant, and each change of state.

### 4. Sign-in and identity

The app shows its own sign-in page (section 5) with two ways in. Google goes
through Auth0 to Google and back; the emailed code never leaves the app's page,
and the server talks to Auth0 for it. (Changed after the owner's testing,
2026-12-13: the app's "Sign in" sent the browser to Auth0's own page, which the
owner found unwanted; rejected alternative: A38.)

```text
 Google
 app                  server                     Auth0              Google
  │ navigate /auth/google │                        │                    │
  │──────────────────────▶│ redirect (state, nonce,│                    │
  │                       │ PKCE, connection=      │                    │
  │                       │ google-oauth2)         │                    │
  │◀──────────────────────│───────────────────────▶│ redirect ─────────▶│ user signs in
  │                       │                        │◀───────────────────│
  │   navigate /auth/callback?code=...             │                    │
  │──────────────────────▶│ exchange code ────────▶│                    │
  │                       │◀──── identity token ───│                    │
  │                       │ find or make account   │                    │
  │◀── set cookie, redirect to / ──────────────────│                    │

 Emailed code
 app                   server                          Auth0
  │ POST /auth/code         │                             │
  │ { email } ─────────────▶│ POST /passwordless/start ──▶│ emails a code
  │                         │ (address, IP address)       │
  │◀── 204, cookie rd_code ─│◀──────────── 200 ───────────│
  │   (the address, signed) │                             │
  │                         │                             │
  │ POST /auth/code/sign-in │                             │
  │ { code } + rd_code ────▶│ POST /oauth/token ─────────▶│ checks the code
  │                         │ (address, code, IP address) │
  │                         │◀──── identity token ────────│
  │                         │ check it; find or make      │
  │                         │ account                     │
  │◀── 204, set rd_session ─│                             │
  │ check-in, the app opens │                             │
```

*   **Google.** The server is a regular web application to Auth0 and uses the
    authorisation-code flow. `auth/google` names the connection
    (`connection=google-oauth2`), so Auth0 sends the browser straight on to
    Google without showing its own page. The state, nonce and PKCE values for
    one sign-in are kept in a short-lived cookie limited to `/api/v1/auth`,
    and the callback is the same for both navigations. `auth/start`, with no
    connection, still sends the browser to Auth0's own page; the app links to
    it nowhere (section 11 says who uses it).
*   **The emailed code.** Two calls, both under the own-origin rule below.
    *   `POST /api/v1/auth/code` takes `{ email }`. The server checks that it
        looks like an address, has Auth0 send a code to it
        (`POST /passwordless/start` with `connection: "email"`,
        `send: "code"`, authenticated with the client secret), and sets the
        cookie `rd_code`: the address, signed with the server's secret, for
        10 minutes, `HttpOnly`, `Secure`, `SameSite=Lax`, limited to
        `/api/v1/auth/code`. A new request replaces it, as Auth0's new code
        replaces the old one. The answer does not depend on whether the
        address has an account; the server does not look.
    *   `POST /api/v1/auth/code/sign-in` takes `{ code }` and nothing else:
        the address comes from `rd_code`, so a code can only be used from the
        browser that asked for it. The server exchanges the address and code
        at Auth0's token address (the grant
        `http://auth0.com/oauth/grant-type/passwordless/otp`, `realm: "email"`,
        `scope: "openid email"`, the client secret, and the callback address
        as `redirect_uri`, which Auth0 requires for this grant). It checks
        the identity token it gets back: the signature against the keys
        Auth0 publishes, the issuer, the audience (our client id) and the
        expiry. The subject must name the emailed code (`email|…`) and the
        address in the token, if any, must be the cookie's in lower case.
        The account is then found or made as below, with the address as
        proven, the `signed-in` event is recorded as for Google, the session
        cookie is set, `rd_code` is cleared, and the server answers `204`.
        The app then checks in, which opens it.
    *   **Auth0's answers, and what the page is told.** Auth0's answer to
        `passwordless/start` is `200` or a failure; a `429` is its limit on
        codes. Auth0's documentation (read 2026-12-13) gives no error words
        for the token call; what Auth0 sends is `403` with
        `error: "invalid_grant"` and a description. The server maps a
        description that speaks of an expired code or of the maximum number
        of attempts to `code-expired`, and any other `invalid_grant` to
        `wrong-code`; the page's words for a wrong code also say what to do
        if it ran out, so they stay true if Auth0 words an expired code as a
        wrong one. A `429` from either call is `too-many-codes`; any other
        answer, or none in 10 seconds, is `provider-unreachable`.
    *   **What the server keeps.** Neither the address nor the code outlives
        the request and the cookie: neither is stored, logged, or put in an
        event. The request log names the path, which holds neither.
*   **The user's IP address goes to Auth0** with both emailed-code calls, in
    the header Auth0 names, `auth0-forwarded-for`. Auth0 uses it for its
    logs and its attack protection (brute-force protection and suspicious
    IP throttling on the token endpoint), so that these see each person and
    not our server; it is not what Auth0's rate limits count. Auth0 accepts
    it only on an authenticated call from a confidential application, with
    an authentication method other than "None" and "Trust Token Endpoint IP
    Header" switched on (Management API field
    `is_token_endpoint_ip_header_trusted`). Until that is on, Auth0 ignores
    the header: its logs and its attack protection see every code request
    and every code tried as coming from our server's own address, so a
    flood from one person throttles everyone, and Auth0 cannot tell one
    person from another. The address sent is the connection's own by
    default. When a proxy stands in front of the server, the setting
    `CLIENT_IP_HEADER` names the header that proxy sets, and the server
    reads the address from it (the last entry, for a list); never from a
    header a browser could set unasked. The header carries exactly one IPv4
    or IPv6 address; a value that is not one is not sent. (Changed
    2026-12-13: the brief took the header to make Auth0's limit of 50 an
    hour count each person; Auth0's documentation says otherwise, see Open
    Questions.)
*   **Finding the account.** The identity token carries Auth0's subject for
    this way of signing in, and the address.
    1.  If `identities` has the subject, that is the account.
    2.  Otherwise the address must be proven. A Google sign-in is accepted only
        when Google reports the address as verified. An emailed-code sign-in is
        accepted as proven, because the user could only finish it by reading
        the code sent to that address. A sign-in whose subject is not yet
        known and whose address is not proven is refused. A returning user,
        found in step 1, is never refused for an unverified address.
    3.  The server computes the address's compared form. If an account has that
        `email_key`, the new subject is linked to it. If none has, a new
        account is made.
*   **The compared form.** Lower case. For `gmail.com` and `googlemail.com`
    only: dots in the name removed, anything from a "+" to the "@" removed, and
    the domain written as `gmail.com`.
*   Auth0's documentation says it keeps Google and emailed-code users separate
    and advises against linking them on an unverified address. The linking here
    happens on our server, in steps 2 and 3, and only on a proven address;
    nothing is linked inside Auth0.
*   **A changed address.** The subject finds the account first, so a user whose
    Google address changes keeps the account.
*   **The session cookie**, `rd_session`, is a token signed by the server with
    a secret (`jose`, HMAC). It holds the account id and an end date 30 days
    after sign-in, and is not renewed in between. It is set with `HttpOnly`,
    `Secure`, `SameSite=Lax` and `Path=/api`, so requests for the app's files
    and the model's files never carry it. An existing test checks that model
    requests carry no cookie. The short-lived cookie of one sign-in, described
    above, is `rd_signin`; it lasts 10 minutes.
*   **What a signed cookie cannot do** (the owner's choice; rejected
    alternative: A28):
    the server cannot end one session early. Two limits reduce what that
    costs. Every account call also loads the account's row, so a deleted
    account's cookie is refused at once. And changing the signing secret signs
    everyone out, which is the tool for a leaked secret.
*   **Calls from other sites.** Every `POST` call the app makes (the claim,
    sign-out and the two emailed-code calls) must carry an `Origin` header equal to the app's own address, or
    the server answers `403`. The cookie's same-site rule works per site, not
    per origin, so the check is made as well. Stripe's webhook is not subject
    to it; it is checked by Stripe's signature.
*   **What this does not stop.** The workers that parse untrusted PDFs run on
    the app's own origin, so a worker that was taken over could make account
    calls with the user's cookie and spend a free account's documents. An
    earlier draft added a second token to stop this; the review showed a
    worker could fetch that token itself, so it was removed. The risk is
    listed under Risks and Mitigations.
*   **One module talks to the provider.** `server/auth.ts` is the only file
    that knows Auth0's protocol, so moving to another provider changes that
    file and the `identities` rows.
*   **No limit of our own on sign-in.** Auth0's own page, which asks for
    codes itself, stays reachable without our server, so a limit on our
    routes would not limit codes. Auth0's limits and its attack protection,
    which sees each person through the IP address above once Auth0 trusts
    it, are the protection; the sign-in page makes a person
    wait 30 seconds before "Send a new code" can be pressed again. What is
    left is in Risks and Mitigations. (The second design review removed a
    sign-in limit of ours that protected nothing; it is not added back.)
*   **What signing out leaves behind.** "Sign out" clears this server's
    session cookie and nothing else. An emailed-code sign-in leaves nothing
    else behind: it never visits Auth0's pages, so the browser holds no
    sign-in at Auth0. A Google sign-in passes through Auth0's pages, which may
    keep a sign-in at Auth0 in that browser, and Google keeps its own; the
    next "Continue with Google" there can then go through without asking.
    Whether that is wanted is on the owner's list before launch.

### 5. The account gate in the app

> **What a signed-out browser shows is now designed in
> `docs/designs/try-before-sign-in.md`**, section 2: the visitor's app where
> nobody has signed in, and the pages below where someone has.

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). The pay page's return messages, the failed-charge warning's link and "Manage plan" are changed there. The Stripe text is kept as the record of what was built
> first.

A new module, `app/account/`, runs before the app mounts. Today the app reads
the remembered projects folder as soon as it mounts; with the gate first, no
store is opened until the account is known.

```text
 start
   │ check-in: GET /api/v1/account
   ├─ 200 free ────────────▶ the app, adds counted        (store the free record)
   ├─ 200 paid ────────────▶ the app                      (store the paid record)
   ├─ 200 lapsed ──────────▶ pay page       code: lapsed  (delete the record)
   ├─ 200 { update: true } ▶ update page    code: update
   ├─ 401 ─────────────────▶ sign-in page   (no code shown)    (record kept)
   └─ no answer
          │ read the stored record and check its signature
          ├─ good, now ≤ good-until, state paid ─▶ the app, as paid
          ├─ good, now ≤ good-until, state free ─▶ the app; every add is refused
          ├─ good, now > good-until ─────────────▶ connect page code: record-ended
          └─ none, or its signature does not check
                 ├─ the browser reports no connection ─▶ connect page  code: offline
                 └─ the browser reports a connection ──▶ fault page    code: server-unreachable
```

*   **"No answer"** means the request failed, took longer than 10 seconds,
    came back with a status of 500 or above, or came back as anything the app
    does not recognise: an error page from a proxy, a login page from a
    public network, a 404 during a release. All of these fall back to the
    stored record. Only an answer that parses as `{ update: true }` leads to
    the update page.
*   **The pages' texts.** `offline`: "Connect to the internet to continue".
    `server-unreachable`: "We can't reach our server. The fault is on our
    side; try again shortly." `record-ended`: "Connect and sign in to
    continue". `payment-unavailable`, shown when the server could not reach
    Stripe to start a checkout or open the portal (it sends the browser back
    with `?refused=payment-unavailable`): "We can't reach our payment
    provider. Nothing was charged. Try again shortly.", with "Back to the
    app". The last is shown for any record past its good-until, paid or
    free. Offline the app cannot know whether a renewal went through, so it
    never says a plan has lapsed; only the server's `lapsed` answer does.
*   **Who can see these pages.** They are part of the app, so only a browser
    that can load the app sees them: one that reached the server, or one with
    the saved copy of section 9, which exists only after a sign-in on that
    browser. A visitor who never signed in and cannot reach the server gets
    the browser's own error page.
*   **Online, the server's answer decides.** A `lapsed` answer deletes any
    stored record. A stored record is used only when no answer came.
*   **A 401 keeps the record.** An expired sign-in while online means "sign in
    again", not "not paid", and the same browser still opens offline from its
    record. Two things delete a record: a `lapsed` answer, and signing out.
    The owner confirmed the sign-in page for this case in the review
    (rejected alternative: A31). Both rules have the same worst case for an
    account the owner has ended: its record runs out, at most 38 days later.
*   **The sign-in page** (changed after the owner's testing, 2026-12-13; the
    owner approved a sketch of it). One card on the projects page's
    background, in the app's own type and colours:
    *   First step: the heading "Sign in"; "New here? Signing in makes your
        account."; the button "Continue with Google", which goes to
        `auth/google`; "or"; a field labelled "Email address" and the button
        "Email me a code".
    *   Second step, in the same card once the code is sent: the heading
        "Check your email"; "We sent a code to [address]. It works for 3
        minutes."; a field labelled "Code"; the button "Sign in"; and two
        quieter buttons, "Send a new code" and "Use another address". The 3
        minutes are Auth0's default lifetime for a code (the owner's
        decision, 2026-12-13). The lifetime and the code's length are
        settings of the email connection in Auth0's dashboard, which the page
        cannot read: the sentence names no number of digits, and a change to
        the lifetime there is made in the page too (`codeMinutes` in
        `app/account/SignIn.tsx`). "Send a new code" waits 30 seconds
        after each code is sent, with "You can send a new code in N
        seconds." beside it, and once pressed says "We sent a new code."
    *   The page shows no code line and does not repeat that documents never
        leave the browser.
    *   **The Google button** follows Google's published rules for a sign-in
        button: the words "Continue with Google", Google's standard
        four-colour "G" (kept in the repo, `app/account/GoogleMark.tsx`, so
        nothing is fetched from Google) on a white button with a 1-pixel
        grey border (#747775) and dark text (#1F1F1F), 12 pixels before the
        mark, 10 after it and 12 after the words. It uses the app's own
        typeface, not Google Sans, which the app does not carry; it is no
        less prominent than the email form.
    *   **A fault in the form** is said under the field it concerns, in the
        card, and announced to a screen reader, again each time it is said
        again. The page sends what is typed and shows the server's answer;
        it does not repeat the server's checks of an address or a code. The
        faults: an address that is not an address, a code that is wrong or has run out, too many codes, our
        sign-in provider or our server not answering. These are the form's
        own checks, not messages about an action elsewhere, so they do not
        go to the notification area. The words are in entry 54.
    *   **Accessibility** (WCAG 2.2 AA): real labels; the address field has
        `autocomplete="email"`, the code field `autocomplete="one-time-code"`
        and a numeric keyboard; focus moves to the code field on the second
        step and back to the address on "Use another address"; Enter sends
        each step; each button says what it is doing while it waits
        ("Sending…", "Signing in…", "Going to Google…") and cannot be
        pressed twice.
    *   **The two fault pages** for a sign-in the server refused,
        `sign-in-failed` ("Sign-in did not finish") and `address-unproven`
        ("We could not confirm your address"), are the same card with their
        heading, their reason and their code line above the same two ways
        in.
*   **Every other page states its reason, shows its code and offers "Sign
    out"**, so that on a shared computer another person can sign in. Signing out with no
    connection deletes the record and the saved projects folder's handle for
    that account on this browser; the session cookie is cleared the next time
    the server is reached.
*   **Warnings inside the app** for a paid account. Each is computed from the
    record alone, so it is the same online and offline:
    *   now is past paid-until and the record says a charge failed: "Your
        payment failed. Update your card before [lock date]", with the link
        to Stripe's portal;
    *   the record says the plan will not renew and paid-until is within 7
        days or has passed: "Your plan ends on [paid-until]. You lose access
        to your projects 7 days after the plan ends." (changed after the
        owner's testing, 2026-12-13: it named the lock date as a date);
    *   now is past paid-until and neither of those applies: "We can't confirm
        your renewal. Connect before [lock date] to keep working."

    The lock date is paid-until plus 7 days.
*   **A change while the app is open.** The gate checks in again when the
    browser comes back online and once an hour, and re-reads the record's
    dates once a minute. One rule covers every case: when the outcome is no
    longer "the app" (a `lapsed`, `update` or 401 answer, or a record that
    has passed its good-until with no answer), the app first closes the open
    project through its existing leave step in `App.tsx`, which writes
    unsaved changes, and then shows the page. A check-in that gets no answer
    changes nothing by itself: the app keeps running, and only a record
    passing its good-until ends the session without an answer.
*   **Free accounts** see "N free documents left." beside the place where files
    are added. At 0 the note says "You have used your 10 free documents." and
    offers the way to pay. (Changed after the owner's testing, 2026-12-13: the
    note no longer says that removing a file gives nothing back, since the
    app cannot remove a file.) The add controls
    stay as they are; an add that cannot be granted is refused with its
    reason (section 8).
*   **The update page.** When the server retires this API version it answers
    the check-in with `{ update: true }`. Like every page, it replaces a
    running app only after the leave step. The page says "Updating to the
    latest version" and "The page reloads by itself once the new version is
    ready.". It asks the browser to look for a new release at once and then
    once a minute (the browser looks by itself only when the app is loaded,
    a running app may have been loaded long before, and the release may not
    be in place when the server first answers), waits for the service worker plugin's signal
    that a new version is ready, and then calls the plugin's own update
    function. The page reloads only after the new version has taken control,
    so there is no loop. If the tab is not run by the service worker (the
    browser has none, or blocks it), the page says "Reload the page to get
    the new version." with a "Reload" button. This is built into the first
    release so that a copy of the app of any age can be moved forward when
    its API version is retired. (Corrected in slice 6: the plugin's update
    function does not reload by itself in every case, see section 9, and a
    running app's browser would not look for the new release.)
*   **The trip to sign-in or payment and back** reloads the page, and the
    server sends the browser back to `/`, so the address's hash does not
    survive it. The project that was open opens again (the owner's request,
    added while building slice 5): when the app is left for sign-in, for
    payment or for one of the gate's pages, its id is remembered for that
    account in the tab's own storage, and the next time that account's app
    starts with no project in the address it opens that project once. Only
    the id is kept, never anything of a document and nothing in an address;
    a project that no longer exists leaves the projects page showing.
    Signing out remembers nothing. Restore results held in memory do not
    survive the trip. `ProjectView.tsx`, which holds the open tabs, reports
    whether a restore tab is open, and the account menu and the pay links
    ask before leaving: "Leave without your restored results?", "Restored
    results are kept only while this page is open. Download any you need
    first.", with "Leave" and "Cancel". A trip saves and closes the open
    project through the leave step before the browser goes. The project
    stays on screen, unchanging and inert, until the browser leaves, so no
    projects page shows in between; the same holds for "Update", which
    leaves the same way. If saving fails, the app stays in the project and
    shows the save problem. (Changed after the owner's testing, 2026-12-13:
    the projects page showed for a moment before the browser left.)

### 6. The signed record

*   **Format.** A JSON Web Token signed with ECDSA P-256. Its header holds
    `kid`, the id of the key that signed it. Its claims:

    | Claim | Meaning |
    | --- | --- |
    | `sub` | The account id |
    | `state` | `paid` or `free` |
    | `iat` | When the server issued it |
    | `good_until` | After this time the app may not run from this record |
    | `paid_until` | Paid records only: the end of the paid time |
    | `charge_failed` | Paid records only: true when the last renewal charge failed |
    | `will_not_renew` | Paid records only: true when the latest entitlement is a grant and no subscription is live, or the current subscription is set to cancel (corrected on 2026-12-15, owner, on payments-razorpay.md slice R4: a grant was said never to renew, but a live subscription, one that starts when the grant ends or one already charging, carries the plan on after it) |

    The lock date is not a claim; it is always `paid_until` plus 7 days. The
    token's standard expiry claim is not set. The app checks the signature and
    then compares the dates itself, so that a record past its `good_until`
    leads to the `record-ended` page and not to a rejected token.
*   **How long a record is good.** For a paid record, `good_until` is the
    earlier of the lock date and 38 days after `iat`. For a free record it is
    7 days after `iat`. The owner set the 38-day limit in the review: a plan or
    grant of any length is delivered as a series of records, each replaced at
    the next check-in. A grant ended early, a refund or a copied record stops
    within 38 days.
*   **Keys.** The private key is a secret on the server, outside this repo.
    From the first release the app carries two public keys, each with its id:
    the current one and the next one (`app/account/keys.ts`). The server signs
    with the current key. To change keys it starts signing with the next one,
    which every copy of the app already accepts, and a later release adds a
    new next key. The first key change therefore does not depend on how old a
    saved copy of the app is. A copy that missed the release carrying the new
    next key cannot check records after a second change; its user then sees
    the `record-ended` page when offline and is unaffected online.
*   **Check.** The app verifies the signature with `jose`, which uses the
    browser's built-in crypto. A record whose key id is not in the list, or
    whose signature does not check, is treated as no record. The owner chose a
    signed record; trusting one that cannot be checked would let anyone switch
    the check off by changing the key id (rejected alternative: A20).
*   **Storage.** IndexedDB, in the store that already holds the remembered
    folder's handle, under its own key. That store is a plain key-value store,
    so the database's version does not change and an older release of the app
    can still open it. The record is kept as the exact text received, beside
    the address and the number of free documents left that came with it in
    the same answer, which the app needs when it runs from the record and the
    record does not hold; the kept value carries a version of its own.
*   **Online, the record is read without its signature checked**, for its
    dates and flags: the answer came from our own server. A check-in whose
    record is not a record of that account in that state counts as no
    answer. Only a record the app runs from with no answer must pass the
    signature check.
*   **A leaked private key.** The server switches to the next key and a
    release removes the leaked key from the app's list. A person holding the
    leaked key can still forge records for a copy of the app they keep from
    updating; that is in the same class as a modified copy of the app, which
    the owner accepts. Honest users never hold a forged record, and online the
    server's answer overrides any record.
*   **Not built:** a defence against setting the device clock back. The owner
    accepts it.

### 7. Payment and paid-until

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). This whole section is replaced there. The Stripe text is kept as the record of what was built
> first.

*   **One function brings an account's payment state up to date.**
    `syncCustomer(customer)` asks Stripe for that customer's subscriptions and
    invoices, voids the unpaid invoices of subscriptions that have ended
    (below), and then, from the invoices as they stand after that:
    1.  for each paid invoice, for each subscription line, writes an
        entitlement row (`source: "stripe"`, `reference:` the invoice id,
        `paid_until:` the line's period end). Stripe's documentation states
        that for subscription lines this period is the subscription period.
        The unique key on (source, reference) makes writing the same invoice
        twice harmless;
    2.  sets `charge_failed_at` when the customer's latest invoice is unpaid
        after a failed charge, and clears it otherwise;
    3.  sets `will_not_renew` to whether the customer's current subscription
        is set to cancel or has ended, and to 0 when a new subscription is
        live.

    Because it always reads the present state from Stripe, calling it twice,
    late or in any order gives the same result, including after a user
    cancels and later subscribes again.
*   **The unpaid invoice of an ended subscription is voided** (the owner's
    decision while building slice 5). When Stripe's retries all fail it
    cancels the subscription and leaves the last invoice `open`, and its
    portal offers "Pay now" on it: paid late, it would buy what is left of a
    period that has passed, with no subscription behind it. Stripe's
    dashboard offers only "leave the invoice overdue" or "mark it
    uncollectible", and an uncollectible invoice can still be paid. So
    `syncCustomer` voids each `open` or `uncollectible` invoice whose
    subscription has ended (`canceled` or `incomplete_expired`); Stripe
    documents a void as final. It never voids a paid invoice, nor one of a
    subscription that has not ended, which Stripe may still be retrying. A
    void that fails leaves the invoice as it was and does not fail the sync;
    the next sync tries again. A voided invoice is no longer unpaid, so the
    failed charge clears: by then the account is lapsed (Stripe cancels
    after the lock date with the settings below), or, if Stripe cancels
    sooner, the plan shows as ending. A later subscription starts clean.
*   **The server never reads the subscription's own period dates.** Paid-until
    moves only when an invoice is paid. A failed renewal therefore leaves it
    where it was, and checking in during the 7 days cannot extend them.
*   **Paying.** The pay page and the "way to pay" link navigate to
    `/api/v1/billing/checkout`. The server:
    1.  creates a Stripe customer for the account if it has none, and stores
        its id on the account before going further;
    2.  calls `syncCustomer`. If the customer has a subscription that has not
        ended, the server redirects to Stripe's portal, where the user can fix
        the card. This stops a second subscription, and a second charge, while
        Stripe is still retrying the first;
    3.  otherwise creates a Checkout session for the $15 monthly price, for
        that customer, and redirects to it.

    The portal (`/api/v1/billing/portal`) opens Stripe's customer portal for
    the account's customer and returns through `/api/v1/billing/return`, so
    a cancellation made there shows at once. An account with no Stripe
    customer, such as one paid by a grant alone, has only checkout to
    manage and is sent there.
*   **Coming back.** Stripe returns the browser to `/api/v1/billing/return`.
    The server calls `syncCustomer` for the account's customer and redirects
    to `/`. The app therefore opens as paid at once; it does not wait for the
    webhook.
*   **The webhook** (the owner kept it in the review; rejected alternative:
    A30). For every event Stripe sends about a customer, an invoice or a
    subscription, the server checks Stripe's signature, finds the customer id
    in the event, and calls `syncCustomer`. It does not act on the event's own
    contents. For a customer the server does not know, as after an account
    was deleted, it answers `200` and does nothing, so Stripe does not keep
    retrying.
*   **A missed event.** At check-in, when an account has a Stripe customer and
    now is between its paid-until and its lock date, the server calls
    `syncCustomer` before answering, with a 5-second limit; if Stripe does not
    answer in time the server answers from what it has. Outside that window a
    check-in makes no call to Stripe.
*   **Settings made in Stripe's dashboard**, recorded in the manual checklist:
    retries end within 1 week of the first failure (Stripe offers 1 week as a
    setting), a subscription whose retries all fail is cancelled, and the
    customer portal lets a customer update a card and cancel at the period's
    end.
*   **Grants.** The owner's command writes an entitlement row
    (`source: "grant"`, a generated `reference`, the owner's `note`,
    `paid_until:` the end date). Because paid-until is the latest over all
    rows, a grant and a subscription can overlap without a special case.
*   **Not built:** automatic handling of refunds and chargebacks. The owner
    ends the account's paid time by command (section 13).

### 8. Counting documents

> **A visitor's 3 documents are counted in the browser, with no call**
> (`docs/designs/try-before-sign-in.md`, section 3).

**The server call.** `POST /api/v1/documents/claim`, as section 2 defines it.

*   The body holds document ids and one flag, and nothing else is accepted.
*   In one transaction that takes the write lock, the server first grants
    every id this account has already counted, at no cost, then grants new ids
    in the order of the request until 10 are counted. With `allOrNothing`, it
    grants all the new ids or none; a refused claim still grants the ids
    counted before, which cost nothing, so the app can tell how many of a
    project's documents are new (the owner's decision while building slice 4).
    Two tabs cannot both take the last document.
*   A paid account never calls it. A `lapsed` account is answered `403`.

**In the engine.** The engine's core does not use the network: it asks its
host for anything outside itself through small interfaces called ports, such
as `LockPort` in `engine/core/ports.ts`, which keeps two tabs from writing one
project. The worker that downloads the model sends no cookie by design. So the
core gets a new port. Since the app implements it, and the app may not import
the core, it is defined in the engine's public contract, `engine/api/facade.ts`:

```text
 AllowancePort
   budget():  the number of documents this account may still add, or "unlimited"
   claim(ids, allOrNothing):  the granted ids, or "unreachable"
```

`app/account/` implements it and passes it in where the engine is created. The
results, by case:

| Case | `budget()` | `claim(ids, …)` |
| --- | --- | --- |
| Paid account | "unlimited" | every id, with no call to the server |
| Free account, online | the `remaining` from the last answer | calls the server; returns its `granted`; sets the number left to its `remaining` |
| Free account, no answer from the server | as above | tries the same request 3 times in all, each with a 10-second limit and 1 second apart, then returns "unreachable" |
| Free account running from a stored record | the `remaining` kept beside the record | "unreachable", with no call |
| Free account whose claim the server answers `401` or `403` | as above | grants nothing, with no further try, and checks in at once, so the sign-in page or the pay page shows (the owner's decision, 2026-12-12) |

**Adding to a project (the owner chose: write, then count; rejected
alternatives: A12 and A13).**

```text
 1. intake, with the budget: files are taken in path order, each is checked
    and prepared; once as many are accepted as the budget allows, the rest
    are not prepared and are refused with the code "free-limit", but for a
    PDF that needs a password, which is listed and not counted, within the
    budget or past it (password-protected-pdfs.md, section 3). The
    progress total is the number of documents within the budget; intake cannot know
    ahead of time that one of them will be refused and bring in one more, so
    the count stops at that total
 2. search the accepted files for values the project already hides (as today)
 3. write the accepted files into the project's folder; the write step is
    given a "keep" function, which claims the written ids
 4. the write step removes the files of any id not kept, using the list of
    paths it already holds for undoing a failed write, and returns the
    kept documents; the others are refused: "free-limit" when the server
    granted fewer, "count-unreachable" when no answer came
 5. join the kept documents to the project and save its record
```

*   A file refused in step 1 for any other reason (not a PDF or an image
    file, unreadable) uses none of the budget and reaches no claim. Nor does
    a PDF that needs a password, which is listed and not refused. The files
    a password opens later go through steps 1 and 3 to 5 like any other
    added file, with one claim for the password, in the order they are
    listed ([password-protected-pdfs.md](./password-protected-pdfs.md),
    section 4).
*   A failure in step 2, or in step 3 before the claim, ends the add with
    nothing counted.
*   **The messages.** `free-limit`: "Not added: you have used your 10 free
    documents." `count-unreachable`: "Not added: we couldn't reach our server
    to check how many free documents you have left. Your files stay on this
    computer. Try again." The second is the same whether the device is
    offline, the server is down, or the app is running from a stored record.
    (Changed after the owner's testing, 2026-12-13: it was "Not added: our
    server did not answer. Try again.", which read as if a file were being
    uploaded.) Files left out show in the notification area, one message
    for each reason (entry 66).
*   **What can still go wrong, and is accepted.**
    *   If the tab closes during steps 3 to 5, written files can be left in
        the project's folder that its record does not list. The same happens
        today when a tab closes during an add. They are harmless and are left
        alone.
    *   If the server counts the ids and all three tries get no answer, or the
        tab closes after the claim and before step 5, the documents are
        counted and not added. Trying again counts new ids. This is rare and
        costs at most the documents in that one add. The owner gives them
        back with `account uncount` (section 13). A grant is not the remedy:
        under the full lock it would leave the account locked when it ended.

**Making a new project from files** uses the same write step and the same
"keep" function. The project's record is saved once, listing the kept
documents only. When none is kept, no project is made, and the effect is told
why, so it can refuse every file with `free-limit` or `count-unreachable`. A
PDF that needs a password is written first and needs no claim: with one, the
project is made even when no document is kept.

**Path order.** Intake already sorts by path. A dropped folder gives each file
only its name today, while a folder picked with the button gives the path
inside the folder, so the two sort differently. The drop is changed to pass the
path inside the folder too.

**Importing a project asks before it copies** (the owner's decision in the
second review; it departs from "write, then count" for import only). Import
already reads the project to be imported before copying it, so it has the
document ids first. A free account claims those ids with
`allOrNothing: true`. Ids this account already counted cost nothing, so
importing one's own project is free. Only when the claim is granted in full is
the project copied. Otherwise nothing is copied and the import is refused:
with `import-over-limit` and the two numbers its message needs (the ids not
granted, since a refused claim grants only those counted before, and the
`remaining` of the answer), or with
`count-unreachable` when no answer came. If the copy fails after a granted
claim, trying again claims the same ids, which now cost nothing.

**Duplicating a project** keeps its document ids, which this account has
already counted. No claim is made.

**Two mechanisms make the claim:** the write step's "keep" function, which
serves adding to a project and making a project from files, and import's
claim before copying. Intake cannot hold it, because the claim comes after
the write. A browser test, in `tests/e2e/account-free.spec.ts`, goes through
every way a document can enter a project and checks the server's count after
each. A new way of bringing documents in must go through the write step or be
added to that test.

**What is counted.** PDFs, image files (PNG, JPEG and WebP), `.txt` files and
pasted texts become documents (docs/designs/text-documents.md). A reply pasted
in Restore does not. An image file is
wrapped as a one-page PDF when it is added and passes through the same write
step, so it is counted as a PDF is, with no further change
(docs/designs/ocr-and-images.md, section 17; phase 7, slice S8). A file
removed from the project and added again keeps its id and uses none of the
allowance: intake fingerprints a chosen file before it applies the allowance,
and a file the project removed before takes its old id
(docs/designs/ocr-and-images.md, T43; phase 7, slice S4).

### 9. The service worker

A service worker is a script the browser keeps for a site and runs between the
app and the network. Here it saves the app's files so the app can open with no
connection. It is built with `vite-plugin-pwa` (the owner's choice; rejected
alternative: A27), which generates the worker from the Workbox library.

*   **When it is installed.** The app registers the worker only after the gate
    has let a signed-in account in. A visitor who never signs in, and a
    crawler, download the start page and its script and nothing more.
*   **The worker's own files** (`sw.js` and Workbox's runtime,
    `workbox-<hash>.js`) are written beside `index.html`, not under
    `assets/`, so the server answers them with `no-cache` and the browser
    checks them on every load. A worker cached for a year as immutable could
    not be replaced. Workbox's runtime is a file of the build, never fetched
    from another host. There is no web app manifest: the app is not
    installable.
*   **What is saved.** Every file the build emits: the start page, scripts,
    workers, styles, fonts, the WebAssembly files and the pattern packs (the
    rule files Auto mode uses to find personal data). The list comes from the
    build output, so phase 7's OCR files are included once they are part of
    the build.
*   **The size limit must be raised.** Workbox leaves out, without an error,
    any file larger than 2 MiB unless told otherwise. The PDF engine's and the
    model runtime's WebAssembly files are each larger than that. The limit
    is set above the largest built file (64 MiB; the largest, the model
    runtime's WebAssembly, is about 15 MB), the plugin fails the build when a
    file is over it, and a test fails if any built file is missing from the
    list.
*   **What is never saved or answered by the worker:** anything under `/api/`
    and anything under `/models/`. The app already stores the model's files
    itself.
*   **Opening offline.** A navigation is answered with the saved start page.
    The worker saves that page as the server sent it, security headers
    included. Workbox's revision of a file is a hash of its content, so a
    release that changed only the headers would leave the old ones in every
    saved copy; the start page's revision therefore also counts the
    headers (added in slice 6). A test opens the app offline and checks that the page is still
    cross-origin isolated and still under the content security policy; if the
    saved page does not carry the headers, this test fails and the worker's
    settings are corrected before release.
*   **Updates.** A new release is fetched in the background: the browser
    looks for one each time the app is loaded, and the update page asks it to
    look at once. The app shows "A new version is ready" with an "Update"
    button, in every open tab of the app; it does not reload by itself, so a
    redaction in progress is not interrupted. The button runs the leave step
    (asking first when a restore's results would be lost), so the open
    project is saved, closed and opened again after the reload; it stays on
    screen until the reload (section 5's trip). The one
    exception is the update page of section 5.
    *   **Who reloads** (corrected in slice 6). The plugin's own register
        module reloads every tab that the new version takes control of, and
        the new version takes control of every open tab at once, so pressing
        the button in one tab would reload the others, projects open or not.
        It also reloads none that had no worker when it registered, such as
        the tab in which the first worker was installed. So the app tells the
        plugin not to reload (its `onNeedReload` hook) and follows the change
        of the worker in control itself: the tab that asked reloads; any other
        keeps running the release it loaded, and its button then only
        reloads it.
    *   **The first tab.** The worker takes control of the tab that installed
        it once it is ready (Workbox's `clientsClaim`), so that tab also
        loads its later files from the saved copy, and offline.
*   **Old copies of the app.** Because the app does not reload by itself, a
    tab left open, or a browser that is never told to update, can run an old
    release for any length of time. The design does not assume a limit on
    that age. An old copy already accepts the next signing key (section 6),
    and the update page moves it forward when its API version is retired
    (section 5).
*   **Old files after a release.** A tab opened before the worker was
    installed fetches the previous release's files from the server as it
    needs them, for example a worker script loaded late. If a release deleted
    those files, that tab would break. So each release copies the previous
    release's `assets/` files into the new build's `assets/` folder before it
    is switched in; the build names each file by a hash of its contents, so
    old and new do not collide. This is a step in the release instructions in
    `server/README.md`.
*   **Removing the worker in an emergency** is done by a release, not by a
    setting. The plugin has a "self-destroying" build: its worker unregisters
    itself and deletes the files the main worker saved. The emergency
    release is that build, made with the build mode `remove-worker`. Site
    storage is never cleared, because that would delete users' projects. The
    release instructions describe it, and it is rehearsed once on the real
    host before launch; it has no automated test. Corrected in slice 6, from
    the plugin's code (version 2.0.0): the plugin's register module still
    registers the self-destroying worker on every load, so the app itself
    registers none in that mode; and the self-destroying worker reloads each
    open tab of the app once, when it takes over, which the release
    instructions say. Rehearsed on a local server while building slice 6.
*   **Tests.** Playwright cannot see requests a service worker answers, and the
    existing fakes replace worker scripts and model files by intercepting
    requests. The test configuration blocks service workers by default; the
    service worker's own tests turn them on (`tests/e2e/service-worker.spec.ts`,
    and one test in `tests/e2e/network.spec.ts`). Each Playwright test has a
    browser context of its own, so a worker one test installs is gone in the
    next. A new release and a server that is down are tested against a
    second server that the test starts on a copy of the build, so no file
    the other tests are served changes.

### 10. A subfolder per account

> **A visitor's projects are in `visitor/`**, which the account that takes them
> over goes on using (`docs/designs/try-before-sign-in.md`, section 5).

*   **Layout.**

    ```text
    <the folder the user picked>/
        acct-k3v9.../            <- account A's projects and settings
        acct-p7m2.../            <- account B's
    <the browser's own storage>/
        acct-k3v9.../            <- account A's projects before a folder is picked
        models/                  <- the downloaded model, shared by the browser
    ```

*   **Mechanism.** The store helper already takes any folder handle. The app
    asks the picked folder, or the browser's own storage, for the subfolder
    named by the account id, creating it if needed, and gives that to the
    engine as the store. Listing, moving, importing, settings and the step that
    moves projects from browser storage into a picked folder all work inside
    it with no change to the engine. The stored project format is untouched.
*   **The remembered folder** is kept per account: the key under which the
    folder's handle is stored in IndexedDB gains the account id.
*   **Choosing a folder.** The app's existing check, which refuses a folder
    that is itself one project, runs on the folder the user picked. Only when
    it passes is the account's subfolder created inside it, so a refused pick
    leaves nothing behind.
*   **Picking an account's own folder** (the owner's decision of 2026-12-13,
    built in slice 7). The account folders show in Finder, and a page cannot
    reach a picked folder's parent, so a person who picks `Projects/acct-A`
    would otherwise get `Projects/acct-A/acct-A` and seem to lose their
    projects.
    *   When the picked folder's name is the signed-in account's id, that
        folder is the account's folder: no second folder is made in it. The
        handle is remembered as picked, and on each later visit, and after
        Chrome asks again for permission, the same rule finds the account's
        folder (`accountFolder` returns the folder itself). The move of
        projects from the browser's storage lands in it.
    *   When its name has the shape of another account's id, the pick is
        refused with "“acct-…” is another account's folder. Sign in with that
        account to see its projects, or choose the folder that holds your
        projects." Nothing is made, moved or remembered.
    *   The one-project check still runs on the picked folder, which here is
        the store itself.
    *   The note about other accounts' projects is not shown in the
        account's own folder: other accounts' folders are its siblings,
        which the page cannot see from inside it.
    *   The engine and the stored format do not change. The refusal is the
        app's own (`app/errors.ts:FolderProblem`), not an engine error code.
*   **Other accounts in the same folder.** After choosing a folder, the app
    looks for sibling folders whose names have the account-id shape and that
    hold projects. If any exist it shows "This folder also holds projects made
    by another account. Sign in with that account to see them." After the
    owner's testing (2026-12-13) this is a notice in the notification area,
    not a card on the projects page: it shows at each load, on choosing the
    folder and after Reopen, and Dismiss puts it away until the next load.
*   **Where the account id comes from.** Online, from the check-in's `id`
    (section 2), from slice 2. With no answer, from the record's `sub` claim,
    which the gate has already checked, from slice 5.
*   **Projects made before accounts** sit at the top of the folder and are not
    listed. There are no users yet.
*   **The downloaded model** stays shared by the browser.

### 11. Tests and local stand-ins

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). The Stripe stand-in and the real suite's payment part are replaced there. The Stripe text is kept as the record of what was built
> first.

*   **The test server is the real server.** Playwright starts the Node server
    on the built app in place of Vite's preview server, so the tests check the
    headers that ship.
*   **Stand-ins**, in `server/standins/`: a small OpenID Connect provider
    that signs a test identity in without a page to fill and can be told
    which address and method to report, refuses a sign-in whose `connection`
    names another way of signing in than the identity's, and does what
    Auth0 does for the emailed code: it "sends" a code it keeps for the test
    to read, answers a wrong code, an expired code and a code tried too
    often as Auth0 does, and can be told to answer the next request with
    Auth0's limit (`429`) or not at all (`503`); it records the
    `auth0-forwarded-for` it was sent. So the everyday suite covers both ways
    of signing in with no network. A small imitation of the Stripe
    calls the server makes. The server takes the provider's address and
    Stripe's address from its settings, so the same program runs against the
    stand-ins and the real services. The stand-ins live under `server/`
    because the server's unit tests use them and the folder rules let server
    code import only from its own folder. A test-only setting lets the server
    accept a sign-in provider without HTTPS; the real server never sets it.
*   **The test signing key.** The app's key file names only the real keys.
    The build that Playwright makes replaces that file with one from
    `tests/e2e/` that holds a test public key, and the test server signs with
    the matching private key kept beside it. The release build never refers
    to the test key. The server's unit tests make a key pair as they run.
*   **Existing tests** start signed in. A setup step signs a test account in
    once through the stand-in and gives it a grant with the built `account`
    command, and every test reuses that session, so the current tests run as
    a paid account and keep their meaning.
*   **Tests that reach storage directly.** Each helper in `tests/e2e/app.ts`
    that reads or writes the browser's storage is marked as working either
    inside the shared test account's subfolder or at the top of storage,
    where the `models` folder stays.
*   **The parity test** (`tests/parity/`, run by `pnpm parity`, which checks
    that the model's results match across builds) opens the app too, so it
    runs against the Node server with the same setup.
*   **The network test** keeps its rule that every request goes to the app's
    origin, with one exception added: a page navigation to the two stand-in
    origins. It gains checks that the claim's body holds only ids and the
    flag, that the two emailed-code calls carry exactly what section 12 says,
    with no request to the provider but the server's, and that no request to
    `/api/` carries anything that is not on the published list in section 12.
*   **"No answer" in a browser test** is produced by making the test fail the
    page's requests to `/api/v1/account` while the page itself still loads.
    Opening the app with no connection at all needs the saved copy, so those
    journeys are tested with the service worker's own tests.
*   **The server also has unit tests** (the owner's choice, kept in the
    review; rejected alternative: A29; an exception to the repo's rule of
    browser tests first). They sit beside the server's code and run under
    Vitest against an in-memory database and the stand-ins, on ports chosen
    as they run. When `pnpm test` runs them, coverage is measured for the
    files under `server/` only and merged into the file the complexity audit
    reads. That audit, run by the repo's code-health tool `fallow`, fails a
    complex function that no test runs; with the merge it scores server code
    like app code. The browser tests still cover each journey end to end.
*   **Time.** Tests move the browser's clock with Playwright's clock control to
    reach paid-until, the lock date and good-until, and the stand-in Stripe
    issues invoices with chosen period ends.
*   **A second suite runs against the real services** (the owner's decision
    after the second review; rejected alternatives: A36 and A37). It costs
    nothing and needs no host.
    *   **What it is.** `pnpm test:real` runs the tests in `tests/real/`
        against the same Node server, started with a real Auth0 development
        tenant and Stripe's test mode. It is not part of `pnpm test`. A slice
        that changes sign-in or payment runs it before it is finished.
    *   **Settings.** The tenant's and Stripe's test values live in one file
        outside the repo, `~/redactorator-data/phase-8/real.env`, so that
        every checkout of the repo on the machine can read it and none can
        commit it. When the file is absent the command fails and names it; it
        does not skip.
    *   **Sign-in.** Google blocks automated browsers and an emailed code
        needs a mailbox a test can read, so the suite signs in as one
        test-only user with a password, which exists in the development
        tenant only. The product still has no passwords. The app no longer
        links to Auth0's own page, so the suite opens `/api/v1/auth/start`
        itself, which sends the browser there (changed with the app's own
        sign-in page, 2026-12-13). That address stays open to anyone, and
        that is safe: Auth0's page offers only the connections switched on
        for the application, and the production tenant has only Google and
        the emailed code, the same two ways the app's page offers, under the
        same account rules. A setting that hid the route outside tests was
        rejected because it would be one more setting to get wrong on the
        real host for no protection. Google sign-in, the emailed code, and
        the two reaching one account are checked by hand from a short list
        in `tests/real/README.md`; the emailed code is the owner's to test,
        since a test sends no real email.
    *   **Payment.** The server calls Stripe's real test API. The test pays
        on Stripe's real Checkout page with a test card. Stripe's
        command-line tool forwards real webhook events to the local server
        and supplies the webhook's signing secret for the run.
    *   **Time.** The test customer is created on a Stripe test clock, which
        the test moves forward to reach a renewal, a failed renewal and the
        end of the retries. A server setting used only by this suite names
        the clock. The server keeps real time while the clock runs ahead, so
        what the app shows at the clock's time is seen in a browser whose
        clock is set to it, and the lock is checked as a lock date the clock
        has passed; the pay page itself is the everyday suite's.
    *   **Each run starts clean.** The server's database is a new file per
        run, so the one test user is a new account each time; the run deletes
        its Stripe customer and clock when it ends.
    *   **Keeping the two suites in step.** The real suite is the check on
        the stand-ins. When a real-suite test fails where the same journey
        passes against a stand-in, the stand-in is wrong and is corrected in
        the same change.
*   **What neither suite can show**, which goes on a written checklist for one
    manual pass on the real host: delivery of emailed codes from the
    production email provider; the cookie on the real domain over HTTPS; the
    service worker across a real release; the emergency release; Stripe in
    live mode. The checklist is in `server/README.md`, "Before launch: the
    pass on the real host" (slice 7).

### 12. What leaves the browser, and what the server keeps

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). The payment rows of this list are replaced by section 8 there. The Stripe text is kept as the record of what was built
> first.

This is the published list that goal G9 and the network test enforce.

| Request | Carries |
| --- | --- |
| The app's files, pattern packs, model files | Nothing but the request itself; no cookie |
| `GET /api/v1/account` | The session cookie |
| `POST /api/v1/documents/claim` | The session cookie, the `Origin` header the browser adds, document ids, one flag |
| `POST /api/v1/account/tour` | The session cookie, the `Origin` header, and the body `{ tour }`: `answered` or `hidden` (docs/designs/walkthrough.md, section 5) |
| `POST /api/v1/steps` | The `Origin` header, and the body `{ step }`: one of five fixed names. No cookie and no referrer. Sent for a visitor only, each name at most once per browser (docs/designs/try-before-sign-in.md, section 6) |
| `POST /api/v1/auth/signout` | The session cookie, the `Origin` header |
| `POST /api/v1/auth/code` | The `Origin` header, and the body `{ email }`: the address the person typed |
| `POST /api/v1/auth/code/sign-in` | The cookie `rd_code` (the address, signed by the server), the `Origin` header, and the body `{ code }`: the code the person typed |
| Navigations to `/api/v1/auth/google`, `/api/v1/auth/start`, `/api/v1/auth/callback` and `/api/v1/billing/...` | The session or sign-in cookie, and the browser's default referrer: the app's page address without its `#` part, or the provider's origin. On the way back from sign-in, the code and state the provider added; the way back from Stripe carries nothing added (corrected in slice 7: the server's return address has no session id, and the network test checks the empty query) |
| Navigations to Auth0 (and through it to Google) and Stripe | What those pages ask the user for: a Google account, a card |

**What the server sends on to Auth0** for an emailed code: the address and,
for the sign-in, the code, each with the application's client id and secret
and the person's IP address in `auth0-forwarded-for` (section 4). Nothing
else goes from the server to Auth0 but the code flow's own exchange.

A document id is a random value made in the browser when a file is added. It is
not derived from the file. No file name, text, finding, hash or project name is
sent anywhere.

**What the server keeps.** The tables of section 3, and nothing about any
document beyond the random ids in `counted`. The server's request log holds
the time, the method, the path without its query string, and the status; it
holds no request body, no query string, no cookie and no network address.
An address or code given for an emailed code is kept nowhere: not in the
database, the log or an event (section 4).
Whatever a hosting provider logs in front of the server is checked when the
host is chosen. Since answered: `docs/designs/hosting.md`, "Security and
privacy".

### 13. The owner's commands

> **Payment is now designed in `docs/designs/payments-razorpay.md`** (Razorpay,
> 2026-12-14). `end` and `delete` call Razorpay there, and `sync` is added. The Stripe text is kept as the record of what was built
> first.

Run on the server with `pnpm account <command>`:

*   `account show <email>`: the account's state, paid-until, counted documents
    and its recent events, under "Recent events, newest first:", leaving out
    the record issued at every check-in.
*   `account grant <email> --until <YYYY-MM-DD> --note <text>`: writes a grant
    that ends at the end of that day in UTC. When the account has no paid
    time yet, the command first prints that the account will be locked 7 days
    after the grant ends, including for documents it added while free, and
    asks for confirmation. `--yes` skips the question; the test setup uses it.
*   `account uncount <email> <n>`: removes the account's `n` most recently
    counted documents from `counted`, giving a free account that many back.
    It is the remedy when documents were counted and not added.
*   `account end <email>`: for a refund. It cancels the account's
    subscription in Stripe and sets `paid_until` on each of its entitlement
    rows to one second more than 7 days before now, so the grace is already
    over (at exactly 7 days the lock date would be now, which still counts as
    paid). When Stripe does not cancel, it ends nothing. The account is
    `lapsed` from its next check-in. A browser that does not check in keeps
    working until its record's `good_until`, at most 38 days.
*   `account delete <email> [--yes]`: deletes the account's Stripe customer and then
    its rows in every table, its events included, and prints what it removed
    and a reminder to delete the user in Auth0's dashboard. A person who
    signs up again afterwards gets a new account with a new allowance.
    Settled in slice 7: it first says which account it found and asks, as
    `grant` does; `--yes` skips the question. Deleting the customer cancels
    its subscriptions at once (Stripe's reference), and the command says how
    many live ones there were. When Stripe cannot be reached it deletes
    nothing and exits 1, so no customer that may still be charged is left
    without its account. A customer Stripe no longer has counts as deleted,
    and an account with no Stripe customer is deleted with no call to
    Stripe. If a checkout gives the account another customer while Stripe
    is asked, the account is kept and the command says to run it again. The
    reminder names each Auth0 user id the account had, one per way of
    signing in. The deleted account's session cookie is refused at once.

Every command but `delete` writes an event to `account_events`.

## Alternatives Considered

Each entry gives the reason as the author, who is the owner, gave it. "No
reason given" means the owner chose without stating a trade-off; the drafter
has not written one for them, and each such entry names where the choice is
recorded. Entries marked "first review" or "second review" were proposed by
independent reviewers of the brief; "review of this document" means the review
of this design on 2026-12-12.

### Scope and offer

#### A1. No accounts at the MVP; add them with billing later

*   **Pros**: No server, no sign-in wall in front of pilot users, nothing that
    weakens the claim that nothing leaves the browser.
*   **Cons**: The app cannot be sold.
*   **Reason for Rejection**: Rejected by author: there will be a paid plan at
    $15 a month.
    Record: the brief, decision 5.

#### A2. Keep the accounts server closed, in a private repo (HLD decision D2)

*   **Pros**: A competitor who hosts the AGPL app does not also get the
    accounts server.
*   **Cons**: Two repos to build, test and release together.
*   **Reason for Rejection**: Rejected by author: the code goes in this repo,
    after being told the AGPL allows others to host the app commercially.
    Record: the brief, decision 1.

#### A3. 10 free documents a month, with a separate pasted-text allowance (PRD ACC-10)

*   **Pros**: A free user who runs out returns next month and may convert
    later.
*   **Cons**: A monthly reset to build; pasted text has to be measured.
*   **Reason for Rejection**: Rejected by author: the allowance is 10 documents
    ever, and pasted text and restores are not counted. No reason given.
    Record: the brief, decision 4. The owner stated a preference and no trade-off.

#### A4. A one-document trial before sign-up (HLD)

*   **Pros**: A visitor sees the tool work before giving an address.
*   **Cons**: A count kept in the browser that clearing storage resets.
*   **Reason for Rejection**: Rejected by author: sign-in is required before
    the first document.
    Record: the brief, decision 14. This is PRD ACC-12 as well as the HLD.
    Reversed by the owner on 2027-01-01, with 3 documents
    (`docs/designs/try-before-sign-in.md`).

#### A5. A no-card trial through Stripe, or no count until after pilots (first review)

*   **Pros**: No counter, no ledger of counted ids and no call per add; free
    and paid users take the same path.
*   **Cons**: A time limit in place of a document limit; nothing limits use
    during the trial.
*   **Reason for Rejection**: Rejected by author: the limit is 10 documents
    ever, built now.
    Record: the brief, decision 13.

#### A6. A merchant of record in place of Stripe directly (first review)

*   **Pros**: The merchant is the seller and handles sales tax and VAT in each
    buyer's country.
*   **Cons**: A higher fee per charge; different payment events.
*   **Reason for Rejection**: Rejected by author: Stripe directly. No reason
    given.
    Record: the brief, decision 17. The owner stated a preference and no trade-off.

### The sign-in wall and the lock

#### A7. Sign-in at the first counted act, with the app open to visitors (first review)

*   **Pros**: A visitor can load and mark a file and watch the network stay
    silent before giving an address.
*   **Cons**: Two states of the app to build and test.
*   **Reason for Rejection**: Rejected by author: a signed-out visitor cannot
    open or mark a document. Once the count moved to the add, sign-in was
    needed at that moment anyway, and the alternative would only show an empty
    app.
    Reversed by the owner on 2027-01-01: a visitor may add 3 documents
    (`docs/designs/try-before-sign-in.md`).

#### A8. A lapsed account keeps access to its projects (PRD ACC-8; first review)

*   **Pros**: A user is never shut out of their own name mappings; the lock
    cannot be read as holding data for payment. The files stay readable on
    disk in any case.
*   **Cons**: A lapsed user keeps opening, exporting and restoring without
    paying.
*   **Reason for Rejection**: Rejected by author three times for an account
    whose paid time has ended, the last after five of seven reviewers argued
    for this alternative. No reason given. For a free account at its limit the
    author later adopted it (brief, decision 24): such an account keeps its 10
    documents and is refused only further adds.
    Confirmed a fourth time in the review of this document, where reviewers
    proposed that a lapsed account become a free account again, with or
    without the rest of its 10 documents. Record: the brief, decisions 10, 24
    and 26. The owner stated a preference and no trade-off.

#### A9. Lock a free account the moment it has added 10 documents

*   **Pros**: One rule for "out of documents" and "lapsed".
*   **Cons**: The 10th document can never be cleaned, so the allowance is 9;
    the lock lands in the middle of an add.
*   **Reason for Rejection**: Rejected by author: keep working on the 10.

### Counting

#### A10. Count a document at its first cleaned download (HLD)

*   **Pros**: A user spends a document only after seeing a result.
*   **Cons**: "Download preview" saves a cleaned file before approval and
    would bypass it; a server call inside the save click can break Chrome's
    save dialog; every new output path in phase 7 would need the gate.
*   **Reason for Rejection**: The author's first choice, withdrawn by the
    author after the first review: "10 documents across the projects. It
    shouldn't be more difficult than that for this free tier."

#### A11. Let the user pick which files to add when a drop exceeds the allowance (second review)

*   **Pros**: The user decides where their last free documents go.
*   **Cons**: One more dialog.
*   **Reason for Rejection**: Rejected by author: first by name. No reason
    given.
    Record: the brief, decision 15. The owner stated a preference and no trade-off.
    The goals call the same rule "path order": files chosen one by one have
    only their names as paths.

#### A12. Count, then write, and give the count back when the write fails

*   **Pros**: The simplest order in the app.
*   **Cons**: The server needs a call that lowers a count, which can be typed
    into the browser's developer tools after a real add; a tab closed mid-add
    loses a free document.
*   **Reason for Rejection**: Rejected by author in favour of write, then
    count. No reason given.
    Chosen while this design was drafted, on 2026-12-11. The owner stated a preference and no trade-off.
    Record: the brief, decision 27.

#### A13. Reserve, then confirm

*   **Pros**: A failed add returns its count by itself when the hold lapses;
    no call that lowers a count.
*   **Cons**: Two calls per add, a table of holds and expiry logic; a slow add
    can outlast its hold.
*   **Reason for Rejection**: Rejected by author in favour of write, then
    count. No reason given.
    Chosen while this design was drafted, on 2026-12-11. The owner stated a preference and no trade-off.
    Record: the brief, decision 27.

### Offline use and the record

#### A14. An offline batch of credits for free accounts (HLD)

*   **Pros**: Being offline never blocks a free user's next document.
*   **Cons**: A ledger of documents owed, settled at the next connection.
*   **Reason for Rejection**: Rejected by author: unless someone is on the paid
    plan, offline does not work, because usage must be tracked.
    In the review of this document the owner allowed a free account to open
    its existing projects offline for 7 days after its last check-in (A34);
    adding offline on a
    free account stays rejected.

#### A15. Paid offline use only while a tab stays open

*   **Pros**: No service worker to build or keep correct.
*   **Cons**: Closing or reloading the tab offline loses the app; an outage of
    the server stops everyone at the next reload.
*   **Reason for Rejection**: Rejected by author: the service worker was added
    to the scope.
    Record: the brief, decision 6. Without it, "paid users work offline"
    held only for a tab already open.

#### A16. A one-day offline limit for paid accounts

*   **Pros**: A cancelled plan stops working on that browser within a day.
*   **Cons**: Locks a paying user after one day without a connection.
*   **Reason for Rejection**: Rejected by author, who replaced it with A17.

#### A17. Warn a day after the last check-in, lock after a week

*   **Pros**: Bounds how long a refunded or cancelled account works offline to
    a week.
*   **Cons**: Locks a paid user who still has paid time left; the warning
    shows every weekend; an outage of the server runs the same clock.
*   **Reason for Rejection**: The author's first choice, withdrawn by the
    author after the first review in favour of the paid-until date: the server
    already knows that date.

#### A18. Store the record unsigned (second review)

*   **Pros**: No signing key to guard or change; no risk that a saved app
    rejects a record signed with a newer key.
*   **Cons**: The date can be changed with one line in the browser's developer
    tools.
*   **Reason for Rejection**: Rejected by author: signed.
    Record: the brief, decision 22: an unsigned date can be changed with one
    line in the browser's developer tools; a signed one needs a modified copy
    of the app.

#### A19. No grace after a cancelled plan or an ended grant (second review)

*   **Pros**: No free week after an end that was chosen on purpose.
*   **Cons**: Two rules where one would do; the record needs to say how the
    plan ended.
*   **Reason for Rejection**: Rejected by author: the same 7 days for every
    paid account.
    Record: the brief, decision 20: one rule for a failed charge, a cancelled
    plan and an ended grant.

#### A20. Keep trusting a record signed by a key the app does not know

*   **Pros**: A mistake in changing keys cannot lock a paid user who is
    offline.
*   **Cons**: Changing the key id in the stored record would switch the
    signature check off, which undoes the decision to sign.
*   **Reason for Rejection**: Rejected by the drafter as inconsistent with the
    author's decision to sign the record; the author was told and did not
    object.

### Identity and projects

#### A21. Every account on one browser sees all projects there (today's behaviour)

*   **Pros**: Nothing to build; colleagues sharing a browser see each other's
    projects.
*   **Cons**: A locked user signs in with a second address, opens the same
    projects and gets 10 more documents.
*   **Reason for Rejection**: Rejected by author: a project is shown only to
    the account that made it.

#### A22. An owner field in each project file, with lists filtered by owner

*   **Pros**: All projects stay in one folder.
*   **Cons**: Changes the stored format, which needs a migration and makes
    older builds refuse every project; a filter on every list; separate rules
    for import, move and shared settings; the import button copied another
    account's project.
*   **Reason for Rejection**: The author's first choice, withdrawn by the
    author after the second review in favour of a subfolder per account.

#### A23. Google sign-in and an emailed code at the same address as two accounts

*   **Pros**: Nothing to link; matches what Auth0 does by default.
*   **Cons**: A user who signs in the other way sees none of their projects and
    gets a second allowance.
*   **Reason for Rejection**: Rejected by author: one account.
    Record: the brief, decision 21.

#### A24. Each Gmail spelling as its own account (second review)

*   **Pros**: No address rule to get right before launch.
*   **Cons**: One Gmail inbox collects 10 free documents per spelling.
*   **Reason for Rejection**: Rejected by author: one account.
    Record: the brief, decision 23: otherwise one Gmail inbox collects a free
    allowance per spelling.

### Server and build

#### A25. A server that holds no data (first review)

*   **Pros**: No database, no backups, no disk; the count lives in Auth0's
    per-user data and grants are Stripe coupons.
*   **Cons**: The count and grants depend on two vendors' interfaces and
    limits; nowhere to keep the support log or the ids already counted.
*   **Reason for Rejection**: Rejected by author: keep SQLite.
    Record: the brief, decision 18. The ids already counted and the support
    log need a store in any case.

#### A26. Node's built-in modules only, or built-ins with libraries for the protocols only

*   **Pros**: No dependencies to pin in the first; three in the second.
*   **Cons**: Hand-written sign-in protocol code in the first; in both,
    `node:sqlite`, whose stability in Node 24 was not confirmed.
*   **Reason for Rejection**: Rejected by author in favour of libraries
    throughout. No reason given.
    Chosen while this design was drafted, on 2026-12-11. The owner stated a preference and no trade-off.
    Record: the brief, decision 27.

#### A27. A hand-written service worker, or the plugin for the file list only

*   **Pros**: No Workbox code in the app; every rule stated in this repo's own
    code.
*   **Cons**: The team owns update, clean-up and emergency removal.
*   **Reason for Rejection**: Rejected by author in favour of the ready-made
    plugin. No reason given.
    Chosen while this design was drafted, on 2026-12-11. The owner stated a preference and no trade-off.
    Record: the brief, decision 27.

#### A28. A session kept in SQLite, with a random id in the cookie

*   **Pros**: The server can end any session at once, on sign-out or when an
    account is deleted.
*   **Cons**: One more table, read on every account call.
*   **Reason for Rejection**: Rejected by author in favour of a signed cookie
    with no table. No reason given.
    Chosen while this design was drafted, on 2026-12-11. The owner stated a preference and no trade-off.
    Record: the brief, decision 27.

#### A29. Exempt the server from the audit's coverage score, or measure the server during the browser tests

*   **Pros**: No second set of tests for behaviour the browser tests already
    cover; the first needs nothing built.
*   **Cons**: The exemption stops the audit flagging complicated, unexercised
    payment and sign-in code; measuring needs Node's counts converted and a
    clean server shutdown on every run.
*   **Reason for Rejection**: Rejected by author in favour of unit tests for
    the server. No reason given.
    Chosen while this design was drafted, on 2026-12-12, and kept in the
    review of this document after one reviewer objected. The owner stated a preference and no trade-off.
    Record: the brief, decisions 26 and 27.

#### A30. Ask Stripe at check-in only, with no webhook (review of this document)

*   **Pros**: One way of writing payment state in place of three; no webhook
    route, signature check or event handlers. The app learns its state only at
    check-in in any case.
*   **Cons**: Departs from the integration Stripe documents. The server, and
    the support log, learn of a failed charge or a cancellation only when that
    user next opens the app. A check-in near a renewal waits on a call to
    Stripe.
*   **Reason for Rejection**: Rejected by author in the review: keep the
    webhook. Record: the brief, decision 26. The owner stated a preference and
    no trade-off.

#### A31. Open the app from the record when the sign-in has run out (review of this document)

*   **Pros**: A paying user is never stopped by an expired sign-in or by an
    outage at Auth0; they see a notice to sign in again.
*   **Cons**: An account the owner ended keeps working on a browser whose
    sign-in has run out, until its record's date. A record copied to another
    browser works online without any sign-in.
*   **Reason for Rejection**: The owner chose this in the review, then
    revisited it and chose to show the sign-in page. Record: the brief,
    decision 26. The owner stated a preference and no trade-off.

#### A32. A session that outlasts the record (first review)

*   **Pros**: A paid user is asked to sign in less often than once a month.
*   **Cons**: The session cookie cannot be cancelled early (A28), so a copied
    cookie would work for as long as the session lasts.
*   **Reason for Rejection**: Rejected by author: keep 30 days. Record: the
    brief, decision 25.

#### A33. A record good for as long as the paid time or grant (this design's first form)

*   **Pros**: A user with a long grant is never asked to connect.
*   **Cons**: The server cannot take a record back. A long grant ended early,
    or a record copied from one, would keep working until its date, which
    could be months away.
*   **Reason for Rejection**: Rejected by author in the review: every record
    is good for at most 38 days. Record: the brief, decision 26.

#### A34. A free account needs a connection for everything (this design's first form)

*   **Pros**: One rule to explain; no record for free accounts.
*   **Cons**: Any outage of the single server stops every free user,
    including on documents already added, though counting needs the server
    only when a document is added.
*   **Reason for Rejection**: Rejected by author in the review: a free account
    opens its existing projects offline for 7 days after its last check-in and
    can add nothing.
    Record: the brief, decision 26.

#### A35. Import copies the project first and claims afterwards (this design's first form)

*   **Pros**: The same order as adding documents: write, then count.
*   **Cons**: A refused or unanswered claim leaves a copy to delete, and the
    copy step has to report what it copied.
*   **Reason for Rejection**: Rejected by author in the second review: import
    asks before it copies, because it already knows the document ids. Record:
    the brief, decision 28.

#### A36. Real services in every test, with no stand-ins

*   **Pros**: One set of tests; nothing imitated.
*   **Cons**: Every test run needs the network and two outside accounts, runs
    slower, and can fail for reasons outside the code. Faults such as an
    unreachable server still have to be simulated.
*   **Reason for Rejection**: Rejected by author: a separate real suite.
    Record: the brief, decision 29.

#### A37. Real services by hand only, with stand-ins in every automated test (this design's first form)

*   **Pros**: Nothing extra to build.
*   **Cons**: Nothing is checked against the real services unless a person
    does it, and the design relied on Stripe behaviour its documentation does
    not settle.
*   **Reason for Rejection**: Rejected by author: "I want to test against real
    endpoints for this development not some imitation." Record: the brief,
    decision 29.

#### A38. Sign in on Auth0's own page (this design's first form)

*   **Pros**: Nothing of sign-in to build or test in the app; Auth0's page
    asks for the address and the code itself, so the server never handles
    either and needs no calls of its own for them.
*   **Cons**: The person leaves the app for a page that does not look like
    it, and Google needs one more click there.
*   **Reason for Rejection**: Rejected by author after testing the built
    app (2026-12-13): the sign-in page was bland and the trip to Auth0's own
    page unwanted; the app shows its own page, and the server talks to
    Auth0 where needed. Record: the brief of feedback slice 2.

--------------------------------------------------------------------------------

## Risks and Mitigations

"Accepted" means the owner or this design knowingly leaves the risk in place.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| The lock on a lapsed account is read as the user's own data being held for payment | Cancellations, complaints and disputed charges; five of seven reviewers of the brief raised it | Accepted by the owner, four times. The app shows the lock date beforehand, and the files stay readable on the user's disk |
| A lapsed account loses its unused free documents, and a grant locks a free account when it ends | A user who paid once, or was given a grant, is worse off than one who never paid | Accepted by the owner. The `grant` command says so and asks for confirmation |
| A worker that parses untrusted PDFs is taken over | It can make account calls with the user's cookie: spend a free account's documents, or sign the browser out. It cannot send document content out: the policy allows connections to the app's own origin only, and the claim accepts only id-shaped values, at most 10 of which are ever stored for a free account | Accepted. `account uncount` gives spent documents back |
| One Node process serves every file, including the large WebAssembly files | Bandwidth cost and load grow with users; the HLD put static files behind a content delivery network | The service worker is installed only after sign-in, so visitors and crawlers fetch little. Built files are named by content and cached by browsers. The download size per user is measured before the host is chosen; a content delivery network can be put in front without changing the app. Since chosen: Cloudflare is in front (`docs/designs/hosting.md`, section 5), and the download is measured once on the real host (that design, "Decided by the owner") |
| One server instance, because SQLite has one writer | A deploy or a crash is downtime | Paid accounts, and free accounts that checked in within the last 7 days, keep working from their records. Sign-in, payment and adding on a free account wait. Accepted |
| The record's private key leaks | Records can be forged | The server signs with the next key, which every copy of the app already accepts, and a release removes the leaked key. A forger can still use a copy of the app they keep from updating; accepted, in the same class as a modified copy |
| The session secret leaks | Sessions can be forged | Changing the secret signs everyone out |
| A session cookie is copied | It works for up to 30 days; the server cannot cancel it | Accepted (the owner's choice; rejected alternative: A28). A deleted account's cookie is refused |
| A record is copied to another browser | That browser opens the app whenever the server gives no answer, until the record's `good_until` | At most 38 days for a paid record and 7 for a free one. Accepted, in the same class as a modified copy of the app |
| A refund, or a grant ended early | The account keeps working on a browser that does not check in | At most 38 days. Online and signed in, it stops at the next check-in |
| Auth0 is unreachable | Nobody can sign in. A browser whose 30-day sign-in has run out cannot get in while online | Its record still opens the app offline. Accepted (the owner's choice; rejected alternative: A31) |
| Stripe is unreachable | Nobody can pay or change a card. A check-in between paid-until and the lock date waits up to 5 seconds, then answers from what the server has | Paid-until is held on our server |
| The server counts a claim and the app never learns of it | Free documents are spent with nothing added | Three tries per claim. Rare; `account uncount` gives them back |
| A tab closes during an add | Files are left in the project folder that no project lists | Accepted. The same happens today |
| A bad service worker release | Users run a broken app | The emergency release, which removes the worker; rehearsed before launch |
| The database is lost between replication points | Recent counts and grants are lost; payments are read again from Stripe. An account made since the last point is gone: at its next sign-in the user gets a new account id, so their projects sit in a folder the app no longer shows and their payment is not linked | Litestream replicates continuously, which keeps the window to seconds; a restore is practised before launch. The owner relinks by hand: the old folder can be renamed, and the payment found in Stripe by email |
| The user clears the site's data | The record and the remembered folder are gone | Signing in online restores both. Projects in a picked folder are untouched; projects kept in the browser's own storage are lost, as today |
| The stand-ins drift from the real services | The everyday tests pass against behaviour the real services do not have | The real suite runs the same sign-in and payment journeys against the real services; a difference is fixed in the stand-in in the same change |
| The real suite depends on outside services | It can fail for reasons outside the code: no network, a rate limit, a changed page at Auth0 or Stripe | It is separate from `pnpm test`, so it never blocks the everyday run; a failure is read before it is acted on |
| Auth0's or Stripe's limits and prices | Costs rise with free accounts | Open question; checked before launch |
| Someone uses the emailed-code calls against other people | `POST /auth/code` makes Auth0 email a code to any address typed in, so it can fill a stranger's inbox with our codes and run up our email provider's sending. `POST /auth/code/sign-in` lets someone guess codes for an address they asked a code for | Both calls need the app's own `Origin`, so another site cannot make a visitor's browser send them; a script can still send them directly. Auth0 allows three wrong tries per code and accepts only the newest code, which lasts three minutes by default; a guess also needs the `rd_code` of the browser that asked. Our calls carry the client secret, so they fall under Auth0's general Authentication API limit (300 a minute on the Free plan), which is shared by all our users, not the 50 an hour per IP address of unauthenticated calls. Auth0's attack protection sees each person through `auth0-forwarded-for` only once "Trust Token Endpoint IP Header" is on; until then it sees every request as our server's, so one abuser can get everyone throttled. The page waits 30 seconds before "Send a new code". Not stopped: a script can ask for codes to many inboxes up to Auth0's general limit, and the server adds no limit of its own (section 4). Accepted; watched in Auth0's logs |
| The proxy header named by `CLIENT_IP_HEADER` can be set by the browser | A person sends a made-up IP address with each request and escapes Auth0's attack protection, or gets another address blocked | Name a header only when every request reaches the server through a proxy that replaces it; with no setting, the connection's own address is used. The server reads the last entry of a list. On the checklist for the real host |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy.** Section 12 is the whole list of what is sent and of what the
    server keeps. The support log holds ids, numbers and event types.
*   **Secrets.** The Auth0 client secret, Stripe keys, the webhook signing
    secret, the session secret, the record's private key and the storage keys
    are read from the environment. A file git ignores holds them for local
    runs, with a checked-in example that has test values only. `pnpm test`
    fails when a tracked file holds a live Stripe key, a webhook signing
    secret or a private key.
*   **Abuse of sign-in.** Limits on emailed codes belong to Auth0, per
    person through the IP address the server passes on (section 4); the
    server adds none of its own. What is left is in Risks and Mitigations.
*   **Backups.** Litestream replicates the SQLite file continuously to object
    storage. A restore is practised before launch. A restore can lose the
    latest counts and grants; an account's payments come back from Stripe at
    the next sync of its customer (section 7; corrected in slice 7, which
    found no separate repair, see Open Questions). `server/README.md`,
    "Backups: Litestream", says how to set it up and restore.
*   **Rollback.** Server changes to the database only add tables or columns, so
    the previous server release still runs. The app's rollback is a new release
    of the old code; the service worker picks it up like any release. The
    browser's IndexedDB database keeps its version, so the old code can still
    open it.
*   **Load.** One machine serves the app's files and the account calls. Each
    account call is one or two indexed SQLite reads or one short write.

--------------------------------------------------------------------------------

## Additional Resources

*   The brief this design was drafted from, with both reviews of the
    concept, kept outside the repository by the owner's decision.
*   `docs/PRD.md` (ACC-1 to ACC-12), `docs/HLD.md` ("Hosted delivery and the
    privacy boundary", "Accounts, plans and billing"),
    `docs/Implementation-Plan.md` (phase 8).
*   Stripe documentation read on 2026-12-12: subscriptions overview, Smart
    Retries, subscription webhooks, webhooks, the invoice and invoice line
    objects, cancelling subscriptions.
*   Auth0 documentation read on 2026-12-12: passwordless and email one-time
    codes, user account linking, verified email usage, the Google connection,
    developer keys.
*   Auth0 documentation read on 2026-12-13, for the app's own sign-in page:
    the Authentication API's "Get code or link" (`POST /passwordless/start`)
    and "Authenticate user" (`POST /oauth/token` with the passwordless
    grant), "Embedded passwordless login in regular web applications" and
    its "Relevant API endpoints", email one-time codes and passwordless best
    practices, the rate limits of the free tier, the application settings
    ("Trust Token Endpoint IP Header"), `/authorize` and Universal Login on
    the `connection` parameter. Google's sign-in branding guidelines, read
    the same day.

## Future Improvements

*   **Refunds and chargebacks handled from Stripe's events**, in place of the
    owner's command.
*   **A plans page, usage telemetry and the release-hash items**, which remain
    in phase 8 of the Implementation Plan.
*   **Self-service account deletion.**
*   **A defence against a device clock set back**, by remembering the latest
    time the app has seen.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Build order

The work lands in seven slices. Each leaves `pnpm test` passing.

1.  **The server skeleton.** The Node server serves the built app with the
    security headers, and the browser and parity tests run against it. The
    server has no database and no account calls yet. No behaviour changes.
2.  **Sign-in, the gate and account states.** Sign-in through the stand-in,
    identity, the session, the check-in, the three states, the `show` and
    `grant` commands, the gate and its pages. Existing tests start signed in
    as an account with a grant. Nothing is counted, and there is no record:
    the gate decides from the check-in alone.
3.  **A subfolder per account.**
4.  **Counting.** The allowance port, the claim, intake's budget, and the add,
    create and import paths.
5.  **Payment and the record.** The stand-in Stripe, checkout, return, portal,
    webhook, the signed record for paid and free accounts, the warnings, the
    `end` command.
6.  **The service worker.** The saved copy of the app, the update notice, the
    update page.
7.  **Commands and documents.** The `delete` command, the secrets check, the
    documents, and (the owner's addition) a picked folder that is an
    account's own.

Each entry below describes what its file does, slice by slice. A file is part
of every slice named in its entry and of no other. The table lists the entries
of each slice.

| Slice | Entries |
| --- | --- |
| 1 | 1, 2, 3, 4, 5, 6, 7, 8, 23, 27, 28, 29, 69, 70, 71, 72, 74, 75 |
| 2 | 1, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 21, 23, 24, 25, 27, 28, 30, 33, 45, 50, 51, 52, 53, 54, 55, 61, 62, 63, 71, 72, 74, 78, 79 |
| 3 | 31, 32, 33, 47, 48, 49, 62 |
| 4 | 7, 15, 16, 17, 23, 30, 33, 34 to 44, 46, 50, 52, 56, 57, 62, 64, 65, 66, 67 |
| 5 | 1, 4, 7, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 30, 33, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 62, 64, 69, 71, 74, 78, 79 |
| 6 | 1, 23, 27, 28, 30, 31, 33, 50, 51, 53, 54, 60, 62, 69, 71 |
| 7 | 1, 16, 22, 23, 33, 48, 49, 62, 67, 68, 70, 71, 73, 75, 76, 77, 79 |

Slice 1 makes this design's first edits to `vite.config.ts` and
`playwright.config.ts`. Phase 7 changes the same two files in another checkout;
whichever merges second takes the other's changes in.

### Target Files to Create/Modify

Paths are from the repo's root. "Section" means a section of the Technical
Plan above. "S1" to "S7" are the slices. Entries 78 and 79, the real
suite, were added last and sit with the other test entries, after entry 33.

**Server (all new)**

#### 1. `server/README.md` (Create)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**:
    *   S1: describes what the server is and how to run it locally.
    *   S2: describes the sign-in settings and what to set up in Auth0 (the
        Google client, the email provider), and what the owner sets up once
        for the real suite: a free development tenant, its application with
        `http://localhost:4173/api/v1/auth/callback` allowed, and the
        test-only password user.
    *   S5: describes the Stripe settings (a retry window of 1 week, cancel
        after retries, the portal's options), names the pinned Stripe API
        version, and says how the owner makes the two real signing key pairs
        with `openssl`, where the public halves go (entry 58) and that the
        private halves are kept in the host's secret store. Also what the
        owner sets up for the real suite: a Stripe account in test mode with
        the $15 price, and Stripe's command-line tool signed in.
    *   S6: describes the service worker, the `no-cache` rows for its
        files, and the emergency release of section 9: how to make it, what
        it does, and how to rehearse it.
    *   S7: describes the Litestream setup, the release steps (copy the
        previous release's `assets/` files into the new build) and the
        checklist for the manual pass on the real host, with what phase 8
        learned only a person can set up or check; and the `delete`
        command.
    *   Feedback 2: the Auth0 settings the emailed code needs (the
        "Passwordless OTP" grant type, "Trust Token Endpoint IP Header", the
        email connection, an email provider before launch), the setting
        `CLIENT_IP_HEADER` and what the host must set, and the two new
        calls.

#### 2. `server/tsconfig.json` (Create)

*   **Type / Scope**: TypeScript project. S1.
*   **Proposed Changes**: Node types and no DOM library, with the repo's strict
    options, covering `server/**`. The root project does not include `server/`,
    so without this file the server's code is not type-checked.

#### 3. `server/vite.config.ts` (Create)

*   **Type / Scope**: Build configuration.
*   **Proposed Changes**: Builds for Node 24 into `server/.build/`, the way
    `tools/vite.config.ts` builds the tools. S1: `server/index.ts` to
    `index.mjs`. S2: adds `server/cli.ts` to `cli.mjs`, and keeps
    `better-sqlite3` outside the bundle because it is a native module.

#### 4. `server/config.ts` (Create)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: Reads the settings from the environment once and
    fails at start naming any required one that is missing. Each slice
    requires only the settings it uses.

    | Slice | Setting | Meaning |
    | --- | --- | --- |
    | S1 | `HOST`, `PORT` | Where to listen |
    | S1 | `APP_DIR` | The folder of the built app: `dist`, or `dist-coverage` when `COVERAGE=1` |
    | S1 | `REDACTORATOR_DATA` | Optional. The data folder whose `models/published/` holds the model's pieces; defaults to `~/redactorator-data/phase-6`, as `vite.config.ts` does today |
    | S2 | `DATABASE_PATH` | The SQLite file; `:memory:` in unit tests |
    | S2 | `PUBLIC_URL` | The app's own address, used for redirects and the `Origin` check |
    | S2 | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The sign-in provider |
    | S2 | `OIDC_ALLOW_HTTP` | Optional, tests only: `1` accepts a provider without HTTPS |
    | S2 | `SESSION_SECRET` | Signs the session cookie |
    | S5 | `RECORD_PRIVATE_KEY`, `RECORD_KEY_ID` | Sign the record |
    | S5 | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | Stripe |
    | S5 | `STRIPE_API_BASE` | Optional. Stripe's address; set only to point at the stand-in |
    | S5 | `STRIPE_TEST_CLOCK` | Optional, the real suite only: the id of a Stripe test clock; new customers are created on it |
    | F2 | `CLIENT_IP_HEADER` | Optional. The header a proxy in front of the server sets to the browser's IP address, replacing any the browser sent; unset, the connection's own address is used (section 4) |

#### 5. `server/headers.ts` (Create)

*   **Type / Scope**: TypeScript module. S1.
*   **Proposed Changes**: `contentSecurityPolicy(modelHost?)`, which builds
    the policy text now in `vite.config.ts`, and the two isolation headers.
    The model's host is passed in because it comes from the engine's model
    settings, which server code may not import: `vite.config.ts` passes it as
    today, and the server passes none, since the model is served from the
    app's own origin. Vite's development server sends the isolation headers
    and its preview server sends the policy and the isolation headers, both
    from this module, as each does today.

#### 6. `server/models.ts` (Create)

*   **Type / Scope**: TypeScript module. S1.
*   **Proposed Changes**: `publishedFile(dataFolder, address)`, the lookup of a
    model piece by address that never leaves the published folder, moved from
    `vite.config.ts`. Only the lookup is shared: entry 7 wraps it in a `hono`
    handler and `vite.config.ts` keeps its own handler around it, because the
    two servers take handlers of different shapes.

#### 7. `server/app.ts` (Create)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: Builds the `hono` application; tests build it with
    their own settings.
    *   S1: the headers on every response, `/models/` through entry 6, the
        files in `APP_DIR`, and a request log of time, method, path without
        its query string, and status.
    *   S2: takes the database; mounts the routes of entries 13 and 15.
    *   S4: mounts entry 17.
    *   S5: mounts entries 19 and 20.

#### 8. `server/index.ts` (Create)

*   **Type / Scope**: Program entry.
*   **Proposed Changes**: S1: reads the settings and listens on `HOST` and
    `PORT`, on that address alone: the browser reaches `127.0.0.1` as
    `localhost` too, so the network test needs nothing more, and the real
    suite has Stripe's tool forward events to `127.0.0.1`. S2: opens the database before listening and closes it on a stop
    signal.

#### 9. `server/db.ts` (Create)

*   **Type / Scope**: TypeScript module. S2.
*   **Proposed Changes**: Opens the SQLite file with the write-ahead log on and
    creates every table of section 3 if absent. Rule for later changes: they
    only add tables or columns.

#### 10. `server/events.ts` (Create)

*   **Type / Scope**: TypeScript module. S2.
*   **Proposed Changes**: `record(accountId, kind, detail)` writes one row to
    `account_events`; `recent(accountId, limit)` reads them. `detail` is typed
    as ids, numbers and fixed words and stored as JSON, so free text cannot be
    logged.

#### 11. `server/identity.ts` (Create)

*   **Type / Scope**: TypeScript module. S2.
*   **Proposed Changes**: `emailKey(address)` returns the compared form.
    `accountFor({ subject, email, proven })` applies the three steps of
    section 4 in one transaction: it returns the account of a known subject
    whatever `proven` is, refuses an unknown subject when `proven` is false,
    and otherwise links or makes the account, with an id of `acct-` and 20
    lowercase base32 characters.

#### 12. `server/session.ts` (Create)

*   **Type / Scope**: TypeScript module. S2.
*   **Proposed Changes**: Signs and checks `rd_session` (30 days, fixed;
    `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api`). `requireAccount`
    returns the account for a request or answers `401`; it loads the account's
    row, so a deleted account is refused. `requireOwnOrigin` answers `403` to a
    `POST` whose `Origin` is not `PUBLIC_URL`; the webhook does not use it.

#### 13. `server/auth.ts` (Create)

*   **Type / Scope**: Routes. S2.
*   **Proposed Changes**: `auth/start`, `auth/callback` and `auth/signout`,
    using `openid-client`; the only file that speaks the provider's protocol.
    The provider's settings are fetched on first use, so the server can start
    before the provider is reachable. Keeps one sign-in's state in `rd_signin`
    (10 minutes, `Path=/api/v1/auth`). Passes `proven: false` to entry 11 for
    a Google address that Google does not report as verified, and `true` for
    an emailed-code sign-in.
    Feedback 2 (the app's own sign-in page, 2026-12-13): `auth/google`,
    which starts the same flow naming the Google connection, and
    `auth/code` and `auth/code/sign-in` for the emailed code, with the
    cookie `rd_code` and Auth0's answers mapped as section 4 says. The
    identity token from the token call is checked with `jose` against the
    keys in the provider's discovery document. `server/clientIp.ts` (new)
    takes the person's IP address from the connection, or from the header
    `CLIENT_IP_HEADER` names.

#### 14. `server/plan.ts` (Create)

*   **Type / Scope**: TypeScript module. S2.
*   **Proposed Changes**: `paidUntil(accountId): number | undefined`,
    `lockDate(paidUntil): number` (plus 7 days) and
    `stateOf(accountId, now): "free" | "paid" | "lapsed"`, as section 3's table
    defines.

#### 15. `server/account.ts` (Create)

*   **Type / Scope**: Route.
*   **Proposed Changes**: `GET /api/v1/account`, answering as the table "The
    calls in detail" in section 2 defines.
    *   S2: answers `id`, `state` and `email`.
    *   S4: adds `remaining` for a free account, as 10 minus its counted rows.
    *   S5: adds `record`, and before answering calls `syncCustomer` for an
        account with a Stripe customer when now is between its paid-until and
        its lock date, with a 5-second limit.

#### 16. `server/cli.ts` (Create)

*   **Type / Scope**: Program entry.
*   **Proposed Changes**: The commands of section 13, each behaving exactly as
    stated there. S2: `account show`, `account grant` with `--yes`. S4:
    `account uncount`. S5: `account end`. S7: `account delete`, with `--yes`
    as `grant` has. It reads the
    same settings as the server from the environment. The commands
    themselves are in `server/commands.ts`, which `server/commands.test.ts`
    tests; `cli.ts` is the program only.

#### 17. `server/claim.ts` (Create)

*   **Type / Scope**: Route. S4.
*   **Proposed Changes**: `POST /api/v1/documents/claim` as sections 2 and 8
    define: validates the body, restating the id's form because server code
    may not import the engine's check; answers `403` to a lapsed account;
    runs one transaction that takes the write lock; answers the granted ids
    and the number remaining; logs the numbers. A paid account that calls it
    is granted every id and nothing is stored.

#### 18. `server/record.ts` (Create)

*   **Type / Scope**: TypeScript module. S5.
*   **Proposed Changes**: `issue(account, now)` returns the signed record with
    exactly the claims of section 6, for a `paid` or a `free` account, using
    `jose` (ECDSA P-256), `RECORD_PRIVATE_KEY` and `RECORD_KEY_ID`. It sets no
    standard expiry claim.

#### 19. `server/billing.ts` (Create)

*   **Type / Scope**: Routes and a shared function. S5.
*   **Proposed Changes**: `syncCustomer(customer)`, which voids the unpaid
    invoices of ended subscriptions and performs the three steps of section
    7, and the routes `billing/checkout`, `billing/return`
    and `billing/portal`, which use it as section 7 states. The Stripe client
    is made with the API version named in `server/README.md`. When
    `STRIPE_TEST_CLOCK` is set, a new customer is created on that clock.

#### 20. `server/stripeWebhook.ts` (Create)

*   **Type / Scope**: Route. S5.
*   **Proposed Changes**: Checks Stripe's signature on the raw body, reads the
    customer id from the event, and calls `syncCustomer` when the server knows
    that customer. Answers `200` in both cases and `400` for a bad signature.

#### 21. `server/standins/oidc.ts` (Create)

*   **Type / Scope**: Test helper, a small HTTP server. S2.
*   **Proposed Changes**: The discovery document, a sign-in address that
    redirects straight back with a code, the token address and the keys. A
    test sets which subject, address, method and verified flag the next sign-in
    reports. It listens on the port it is given: `127.0.0.1:4174` under
    Playwright, a free port in each unit test.
    Feedback 2: `POST /passwordless/start` and the passwordless grant of
    `POST /oauth/token`, as section 11 says, with controls under `/test/`
    to read the code sent to an address and the `auth0-forwarded-for` it
    came with, to make an address's code expire, and to have the next
    request answered `429` or `503`; and a sign-in address that refuses a
    `connection` that is not the identity's.

#### 22. `server/standins/stripe.ts` (Create)

*   **Type / Scope**: Test helper, a small HTTP server. S5.
*   **Proposed Changes**: The Stripe calls the server makes (create a
    customer, list its subscriptions and invoices, create a checkout session,
    create a portal session, cancel a subscription, delete a customer), a
    checkout page that completes at once, and helpers to give a customer a
    paid or failed invoice with a chosen period, a subscription in a chosen
    state, and to send a signed event to the server. It listens on
    `127.0.0.1:4175` under Playwright and a free port in each unit test.
    S7: deleting a customer cancels its subscriptions, as Stripe does; a
    deleted customer is still answered by a retrieve, as deleted, and its
    subscriptions are still listed; deleting one it does not have is an
    error, `resource_missing`, as a second delete is in Stripe.

#### 23. Server unit tests (Create)

*   **Type / Scope**: Vitest tests beside the code. Tests of routes build
    `server/app.ts` with an in-memory database and stand-ins on free ports;
    tests of plain functions call them directly.
*   **Proposed Changes**:
    *   S1: `server/app.test.ts` (the headers on every response; the log line
        has no query string; a file outside `APP_DIR` is not served),
        `server/models.test.ts` (an address cannot leave the published
        folder), `server/config.test.ts` (a missing required setting is
        named).
    *   S2: `server/identity.test.ts` (the compared form for Gmail and other
        addresses; a second sign-in method joins the account; an unknown
        subject with an unproven address is refused; a known subject with an
        unproven address is accepted; a changed address keeps the account),
        `server/session.test.ts` (a cookie past its date, a cookie with a bad
        signature, the cookie's flags, a deleted account's cookie, a `POST`
        from another origin), `server/auth.test.ts` (the code flow against
        the stand-in, a wrong state value), `server/plan.test.ts` (free,
        paid, the 7 days, lapsed; an account never returns from lapsed to
        free), `server/account.test.ts` (each state's answer),
        `server/events.test.ts` and `server/db.test.ts` (rows written and
        read; tables made once), `server/cli.test.ts` (`show`; `grant`, its
        warning and `--yes`).
    *   S4: `server/claim.test.ts` (order of granting, ids already counted,
        the limit, `allOrNothing`, two claims at once for the last document,
        each kind of bad body, 201 ids, a paid account granted everything with
        nothing stored, a lapsed account refused); `account.test.ts` gains
        `remaining`; `cli.test.ts` gains `uncount`.
    *   S5: `server/record.test.ts` (the claims of a paid and of a free
        record; `good_until` capped at 38 days for a one-year grant; the
        signature checks against the public key), `server/billing.test.ts`
        (`syncCustomer` for a paid invoice, a failed charge, a cancelled
        subscription, and a new subscription after a cancelled one; the
        customer stored before checkout; an account with a live subscription
        sent to the portal; a new customer made on the test clock when one is
        set), `server/stripeWebhook.test.ts` (a bad signature,
        a repeated event, events out of order, an unknown customer answered
        `200`); `account.test.ts` gains the record and the sync inside its
        window; `plan.test.ts` gains a grant and a subscription overlapping;
        `cli.test.ts` gains `end`.
    *   S6: `app.test.ts` gains that the worker's script and its runtime
        are answered `no-cache`, never the year-long header of `assets/`.
    *   S7: `commands.test.ts` (the commands' tests; `cli.ts` is the
        program only) gains `delete`: the question, the customer deleted
        with its subscription, every row gone and no event written; no on
        the question; no Stripe customer; a customer Stripe no longer has; no
        live subscription; Stripe unreachable; a checkout during the delete;
        signing up again. `session.test.ts`'s test of a deleted account's
        cookie now deletes it with the command.
    *   Feedback 2: `auth.test.ts` gains `auth/google` naming the connection,
        and both emailed-code calls with every outcome: a code sent for any
        address alike, a bad address, a wrong code then the right one, an
        expired code, a code tried too often, too many codes, the provider
        not answering, a token that does not check, a code offered from a
        browser that did not ask, another origin; and that neither the
        address nor the code reaches the log or an event.
        `clientIp.test.ts` (new): the connection's address by default, the
        named header's last entry only when the setting names it, and
        nothing for a value that is not an IP address.

**Test setup and browser tests**

#### 24. `tests/e2e/setup.ts` (Create)

*   **Type / Scope**: Playwright global setup.
*   **Proposed Changes**: S2: starts the sign-in stand-in, signs the shared
    test account in through it, runs
    `node server/.build/cli.mjs account grant <address> --until <a date ten years on> --note test --yes`
    with the test server's `DATABASE_PATH`, and saves the signed-in browser
    state for every test to reuse; stops the stand-in at the end of the run.
    S5: also starts and stops the Stripe stand-in.

#### 25. `tests/e2e/account.ts` (Create)

*   **Type / Scope**: Test helpers. S2.
*   **Proposed Changes**: `signInAs(page, { address, method })` for tests that
    need their own account, the shared account's id, `noAnswer(page)`, which
    makes the page's requests to `/api/v1/account` fail, and wrappers over the
    stand-ins' controls.

#### 26. `tests/e2e/recordKeys.ts` and `tests/e2e/keys/record-test.private.pem` (Create)

*   **Type / Scope**: Test data. S5.
*   **Proposed Changes**: A test key pair for the record, made once with
    `openssl`. `recordKeys.ts` exports the public half in the same shape as
    entry 58 and replaces it in the test build (entry 69). The private half
    is what the test server's `RECORD_PRIVATE_KEY` points at. The secrets
    check exempts this one folder.

#### 27. `playwright.config.ts` (Modify)

*   **Type / Scope**: Test configuration.
*   **Proposed Changes**:
    *   S1: the web server command becomes build the app, build the server,
        start `server/.build/index.mjs` with `HOST=127.0.0.1`, `PORT=4173` and
        `APP_DIR` set to `dist` or `dist-coverage` by `COVERAGE`.
    *   S2: adds the global setup and the saved signed-in state as the
        default; passes the server `DATABASE_PATH` (a file under
        `.test-data/`, which the command empties first; not `test-results/`,
        which Playwright clears itself), `PUBLIC_URL`, the stand-in's address
        with `OIDC_ALLOW_HTTP=1`, and test secrets.
    *   S5: builds the app in the mode that swaps in the test keys (entry
        69); passes the record and Stripe settings.
    *   S6: adds `serviceWorkers: "block"` as the default, and so does the
        parity configuration (entry 28).

#### 28. The parity test (Modify)

*   **Type / Scope**: `playwright.parity.config.ts`,
    `tests/parity/pipeline.spec.ts`, `tests/parity/README.md`.
*   **Proposed Changes**: S1: the configuration starts the Node server in
    place of Vite's preview server, and the README says so. S2: the
    configuration uses the same global setup and signed-in state as entry 27,
    and the test opens the app as the shared account. S6: it blocks service
    workers, as entry 27 does.

#### 29. `tests/e2e/coverage.ts` (Modify)

*   **Type / Scope**: Test fixtures and teardown. S1.
*   **Proposed Changes**: The teardown also merges
    `coverage/server/coverage-final.json`, written by entry 70, into
    `coverage/coverage-final.json` when that file is present, so the audit
    reads one file.

#### 30. `tests/e2e/network.spec.ts` (Modify)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**:
    *   S2: the "own origin" test allows page navigations to the sign-in
        stand-in's origin and nothing else; a new test checks that the
        check-in carries only the cookie, and that model requests still carry
        none.
    *   S4: a new test checks that the claim's body holds only `ids` and
        `allOrNothing`.
    *   S5: the navigation exception gains the Stripe stand-in's origin.
    *   S6: a test with service workers on checks that the worker asks the
        app's own origin for the app's built files and nothing else, each a
        plain `GET` with no cookie or body.
    *   Feedback 2: the two emailed-code calls carry exactly the `Origin`,
        the body and (for the second) the cookie `rd_code`, with no query or
        referrer; a sign-in by emailed code makes no request to another
        origin, and a Google sign-in leaves only by the page's navigation to
        the provider.

    The existing test "a PDF opens and renders with the network off" opens
    the app online and then goes offline; it needs no change, because a
    check-in with no answer does not close a running app.

#### 31. `tests/e2e/app.ts` (Modify)

*   **Type / Scope**: Test helpers. S3, S6.
*   **Proposed Changes**: S6: `builtApp`, the folder of the build the tests
    run, which the service worker's tests compare the worker's list with.
    S3: each helper that reaches storage is given one of two
    places.
    *   Inside the shared account's subfolder, adding its folder themselves:
        `storedText`, `storedNames`, `storedFiles`, `loadStorage`,
        `workingCopy`, `writeStored`, `storeUnderOlderReader`,
        `projectFolder`.
    *   Taking a full path from the top of storage, as today: `storedNamesIn`
        and `storeAuto`. Callers that mean a path inside the account pass it
        through a new helper `inAccount(path)`.
    *   `standInForFolderPicker` is unchanged: it stands for the folder the
        user picks, and the app makes the account's subfolder inside it.

#### 32. Tests that reach storage with their own code (Modify)

*   **Type / Scope**: Browser tests. S3.
*   **Proposed Changes**:
    *   `tests/e2e/auto.ts`: unchanged in what it writes. Its `storedModel`
        writes `models/` at the top of storage, where the model stays.
    *   `tests/e2e/model-settings.spec.ts`: its checks that `models` is or is
        not in storage keep reading the top through `storedNamesIn`; its read
        of the settings file goes through `inAccount`.
    *   `tests/e2e/model-download.spec.ts`, `tests/e2e/saving.spec.ts`,
        `tests/e2e/top-bar.spec.ts`: each reads the settings file, now in the
        account's subfolder, through `inAccount`.
    *   `tests/e2e/folder.spec.ts`, `tests/e2e/model-download.spec.ts`: their
        reads of the picked folder `"Picked"` look inside the account's
        subfolder of it.
    *   `tests/e2e/approval.spec.ts`, `tests/e2e/kept-file.spec.ts`,
        `tests/e2e/projects.spec.ts`, `tests/e2e/spreading.spec.ts`: their own
        reads and writes of project files use `inAccount`.
    *   `tests/e2e/golden.spec.ts`, `tests/e2e/anchoring.spec.ts`: they load
        stored projects through `loadStorage` and compare paths from
        `storedFiles`, so the projects land in the account's subfolder and the
        compared paths are those inside it.
    *   `tests/e2e/model-failures.spec.ts`, `tests/e2e/model-runtime.spec.ts`:
        they touch only `models/` at the top and are checked, not changed.

#### 33. New browser tests (Create)

*   **Type / Scope**: Playwright tests, one file per group of journeys.
*   **Proposed Changes**:
    *   S2, `tests/e2e/account-sign-in.spec.ts`: a new visitor signs in and
        reaches an empty project list; journey 8; sign-out; an expired session
        shows the sign-in page; a lapsed account sees the pay page with its
        code and can sign out from it. S4 adds "10 free documents left" to
        the first. S5 adds that an expired session keeps the record.
    *   S3, `tests/e2e/account-projects.spec.ts`: journey 7; the notice about
        another account's projects; the remembered folder per account; a
        refused folder pick leaves no subfolder behind.
    *   S4, `tests/e2e/account-free.spec.ts`: journeys 2 and 3; a refused file
        is not counted; at 10 the projects still open and a further add is
        refused with the upgrade action; an add with no answer adds nothing
        and shows the `count-unreachable` message; two tabs and the last
        document; importing one's own project is free; importing another
        account's project is counted, or refused whole with both numbers in
        the message, and nothing is copied; and one test that goes through
        every way a document can enter a project (adding files, a new project
        from files, importing, duplicating) and checks the server's count
        after each.
    *   S5, `tests/e2e/account-paid.spec.ts`: journeys 4, 6 and 9; the portal
        link; an account with a live subscription is sent to the portal, not
        to checkout; each of the three warnings; a `lapsed` answer during a
        session saves and closes the open project; the restore-tab question
        before leaving.
    *   S5, `tests/e2e/account-offline.spec.ts`, using `noAnswer`: a paid and
        a free record open the app; a free record refuses an add with
        `count-unreachable`; a record past good-until shows `record-ended`,
        also for a paid record past its lock date; a record with a bad
        signature and one with an unknown key id are treated as none; an
        unreadable answer is treated as no answer; the `offline` and
        `server-unreachable` pages.
    *   S6, `tests/e2e/service-worker.spec.ts` (service workers on): the
        worker is not registered for a signed-out visitor; every built file
        is in the saved list, read from the worker's cache; journeys 5, 10 and
        11 with the network off from a cold start; the app offline is
        cross-origin isolated and under the policy; `/api/` and `/models/` are
        never answered from the saved copy; "A new version is ready" appears
        and nothing reloads by itself; `{ update: true }` shows the update
        page and reloads once, after a new version is in control.
    *   S7, `tests/e2e/account-projects.spec.ts`: picking the account's own
        folder keeps its projects there with no folder of the same name
        inside, on a later visit and after Chrome asks again; picking
        another account's folder is refused, and nothing is made, moved or
        remembered.
    *   Feedback 2, `tests/e2e/account-sign-in.spec.ts` and a new
        `tests/e2e/account-sign-in-form.spec.ts`: sign-in by Google and by
        emailed code on the app's own page; journey 8 through that page; a
        wrong code, then the right one; an expired code and "Send a new
        code"; "Use another address"; too many codes; the provider not
        answering; the two fault pages offering both ways in; the whole form
        by keyboard alone.

#### 78. `playwright.real.config.ts` (Create)

*   **Type / Scope**: Test configuration for the real suite.
*   **Proposed Changes**: S2: reads `~/redactorator-data/phase-8/real.env` and
    fails naming it when it is absent; builds the app and the server; starts
    the server on `localhost:4173` with the tenant's settings and a new
    database file under `.test-data/`; runs `tests/real/` one test at a time,
    with service workers blocked. S5: its setup starts Stripe's command-line
    tool forwarding events to `/api/v1/stripe/webhook`, takes the signing
    secret from it, creates a test clock and passes its id as
    `STRIPE_TEST_CLOCK`; its teardown deletes the clock, which deletes the
    customers on it. Because Playwright starts `webServer` before any global
    setup, the setup (`tests/real/setup.ts`) builds and starts the server
    itself, with the secret and the clock, and its teardown stops it. Two
    projects order the files: sign-in first, while the test user is free,
    then payment.

#### 79. `tests/real/` (Create)

*   **Type / Scope**: The real suite's tests and its notes.
*   **Proposed Changes**:
    *   S2, `tests/real/sign-in.spec.ts`: the test user signs in on Auth0's
        real page with its password, reaches the app, signs out, and signs in
        again to the same account; a wrong `state` on the way back is
        refused.
    *   S2, `tests/real/README.md`: how to set the suite up, what the
        settings file holds, and the checks done by hand: sign in with
        Google; sign in with an emailed code at the same address and reach
        the same account; note whether Auth0 reports the emailed-code user as
        verified.
    *   S5, `tests/real/payment.spec.ts`: the test user pays on Stripe's real
        Checkout page with a test card and the app opens as paid on return;
        the webhook arrives and changes nothing further; moving the clock
        past a renewal moves paid-until by one period; with a card that
        fails, moving the clock past the renewal leaves paid-until where it
        was and shows the failed-charge warning; moving it past the end of
        the retries leaves the subscription cancelled and its lock date
        passed by the clock (the server keeps real time, so it is not asked
        for the pay page); paying again starts a new subscription;
        cancelling in Stripe's portal shows the "plan ends on" warning. The
        steps run as one test, since they share the one test customer. Each test records the dates Stripe
        reports, which answers the open question about a failed renewal.
    *   S5, `tests/real/README.md` gains the Stripe setup.
    *   Feedback 2: the sign-in tests open `/api/v1/auth/start` themselves,
        since the app no longer links to Auth0's page (section 11); the
        checks done by hand gain the emailed code on the app's own page,
        with the two Auth0 settings it needs switched on first.
    *   S7, `tests/real/payment.spec.ts` ends with `account delete`: the
        customer is deleted in Stripe's test mode with its subscription, the
        server keeps nothing of the account, and the session cookie is
        refused.

**The engine**

#### 34. `engine/api/facade.ts` (Modify)

*   **Type / Scope**: TypeScript interfaces. S4.
*   **Proposed Changes**: Adds `AllowancePort` with `budget()` and
    `claim(ids, allOrNothing)` as section 8 defines. It sits in the public
    contract, beside `IncomingFile`, and not in `engine/core/ports.ts`: the app
    implements it and may not import the core, and the boundary check follows
    a type exported again from `host-browser` back to where it is defined.

#### 35. `engine/core/createEngine.ts` (Modify)

*   **Type / Scope**: Engine root. S4.
*   **Proposed Changes**: Takes the allowance port with its other ports and
    gives it to intake, the Library host and the Session host.

#### 36. `engine/core/intake.ts` (Modify)

*   **Type / Scope**: TypeScript module. S4.
*   **Proposed Changes**: Takes a budget. Once that many files are accepted,
    the remaining chosen files are not read or prepared and are refused with
    `free-limit`. The progress total is the number of documents within the budget,
    not the number chosen; when one within it is refused and one more is
    prepared, the count stops at that total.

#### 37. `engine/core/stored/projects.ts` (Modify)

*   **Type / Scope**: Storage functions. S4.
*   **Proposed Changes**:
    *   `writeOriginals` takes an optional `keep(documents)`, called once every
        file is written. It removes the files of documents `keep` does not
        return, using the list of paths it already holds for undoing a failed
        write, and returns the kept documents together with the reason `keep`
        gave for the others (`free-limit` or `count-unreachable`).
    *   `createProject` passes `keep` through and saves the record once with
        the kept documents. When none is kept it removes the new folder, as it
        does on a failure, and returns the reason in place of a project.
    *   `importProject` takes an optional `allowed(documentIds)`, called after
        it has read the project to import and before it copies. When that
        answers no, nothing is copied and `importProject` returns the reason,
        as one more of the outcomes it already returns.
    *   No stored format changes.

#### 38. `engine/core/session/effects/add.ts` (Modify)

*   **Type / Scope**: Session effect. S4.
*   **Proposed Changes**: `AddHost` gains the allowance port. The effect gives
    `writeOriginals` a `keep` that claims the new ids, joins the kept
    documents, and refuses the others with the reason returned. The `keep`, which the create effect shares, and import's `allowed` are
    built over the port in `engine/core/claim.ts` (`keepClaimed`,
    `allowedClaimed`).

#### 39. `engine/core/library/effects/create.ts` (Modify)

*   **Type / Scope**: Library effect. S4.
*   **Proposed Changes**: Gives `createProject` the same `keep`. When
    `createProject` returns a reason in place of a project, the effect
    returns no Session and refuses every accepted file with that reason; this
    is not the `change-failed` problem, which stays for real failures. Files
    left out of a partial grant are refused with the reason returned.

#### 40. `engine/core/library/effects/import.ts` (Modify)

*   **Type / Scope**: Library effect. S4.
*   **Proposed Changes**: Gives `importProject` an `allowed` that claims the
    ids with `allOrNothing`. Maps the two new outcomes to `import-over-limit`
    and `count-unreachable` in its table of outcomes, whose type gains them.

#### 41. `engine/core/library/host.ts` and `engine/core/session/facade.ts` (Modify)

*   **Type / Scope**: Host interfaces. S4.
*   **Proposed Changes**: `LibraryHost` and `SessionHost` each carry the
    allowance port, and `facade.ts` passes it to `adderOf`.

#### 42. `engine/core/library/effects/open.test.ts` and `engine/core/session/facade.test.ts` (Modify)

*   **Type / Scope**: Existing unit tests. S4.
*   **Proposed Changes**: Both write out `LibraryHost` or `SessionHost` in
    full, so each gains an allowance port that answers "unlimited". Without
    this the engine's test type-check fails.

#### 43. `engine/api/errors.ts` (Modify)

*   **Type / Scope**: Error codes. S4.
*   **Proposed Changes**: Adds `free-limit`, `count-unreachable` and
    `import-over-limit`, whose data holds the number of documents needed and
    the number left.

#### 44. `engine/host-browser/createBrowserEngine.ts` (Modify)

*   **Type / Scope**: Browser host. S4.
*   **Proposed Changes**: Takes the allowance port as a second argument and
    passes it to `createEngine`. The app takes the port's type from
    `engine/api` (entry 34).

#### 45. `engine/fetch/fetchWorker.ts` and `engine/fetch/README.md` (Modify)

*   **Type / Scope**: Comments and documentation. S2.
*   **Proposed Changes**: Both say the worker is the only file that calls
    `fetch`. Each becomes: "The only file in the engine that calls `fetch`.
    The app's account client, `app/account/client.ts`, is the only other
    caller."

#### 46. Engine READMEs (Modify)

*   **Type / Scope**: Documentation. S4.
*   **Proposed Changes**:
    *   `engine/README.md` and `engine/core/README.md`: describe the allowance
        port and intake's budget.
    *   `engine/host-browser/README.md`: describes `createBrowserEngine`'s
        second argument.
    *   `engine/core/library/README.md` and
        `engine/core/library/effects/README.md`: describe `LibraryHost`'s new
        port and the order of a create and an import.
    *   `engine/core/session/README.md` and
        `engine/core/session/effects/README.md`: describe `SessionHost`'s new
        port and the order of an add.
    *   `engine/core/stored/README.md`: describes `keep` and `allowed`.
    *   `engine/api/README.md`: lists the three new error codes.

**The app**

#### 47. `app/keyValue.ts` (Create)

*   **Type / Scope**: TypeScript module. S3.
*   **Proposed Changes**: `kept(key)`, `keep(key, value)` and `forget(key)`
    over the app's IndexedDB store, moved from the private helper in
    `app/projectsFolder.ts`. The database stays at version 1. The remembered
    folder uses it from this slice; the record of entry 59 uses it later.

#### 48. `app/projectsFolder.ts` (Modify)

*   **Type / Scope**: TypeScript module. S3.
*   **Proposed Changes**: Uses entry 47; its header comment no longer says the
    folder handle is all that IndexedDB holds. `rememberedFolder` and
    `rememberFolder` take the account id and key the handle by it. Adds
    `accountFolder(root, accountId)`, which returns the account's subfolder,
    creating it, and `otherAccounts(root, accountId)`, which reports whether
    sibling folders with the account-id shape hold projects. S7:
    `accountFolder` returns `root` itself when `root`'s name is the
    account's id, and `otherAccounts` reports none there; it adds
    `isAnotherAccountsFolder(folder, accountId)`, true for a folder named
    with another account's id (section 10).

#### 49. `app/useProjectsFolder.ts` (Modify)

*   **Type / Scope**: React hook. S3.
*   **Proposed Changes**: Takes the account id. Every store it makes is the
    account's subfolder: of the browser's storage, of the remembered folder,
    and of a newly picked folder. On a new pick it runs the existing check on
    the picked folder first and creates the subfolder only when the check
    passes. Reports whether the picked folder holds other accounts' projects.
    The import picker is unchanged, since a project to import is picked by its
    own folder. S7: a picked folder named with another account's id is
    refused before the check, and nothing is made in it; a picked folder
    named with the account's own id is the account's folder, now and on
    later visits (section 10).

#### 50. `app/account/client.ts` (Create)

*   **Type / Scope**: TypeScript module; the app's only calls to `/api/v1/`.
*   **Proposed Changes**:
    *   S2: `checkIn()`, with a 10-second limit, returns the answer's fields;
        `"signed-out"` for a 401; or `"no-answer"` for a failed or timed-out
        request, a status of 500 or above, or any answer it does not
        recognise. `signOut()`. The address the app navigates to for sign-in.
    *   S4: `claim(ids, allOrNothing)` returns `{ granted, remaining }` or
        `"no-answer"`.
    *   S5: the addresses for checkout and the portal; `checkIn()` returns
        the record with a free or paid answer, and an answer without one is
        not recognised; `claim` returns `"turned-away"` for a `401` or `403`,
        which is not tried again (section 8's table); `signOut()` says
        whether the server answered.
    *   S6: `checkIn()` also returns `"update"` for an answer that parses as
        `{ update: true }`.
    *   Feedback 2: the address for "Continue with Google"; `sendCode(email)`
        and `signInWithCode(code)`, each returning a fixed word the sign-in
        page shows: the server's outcome, or `"no-answer"` for a failed
        request, one over 10 seconds, or an answer it does not recognise.

#### 51. `app/account/state.ts` (Create)

*   **Type / Scope**: TypeScript module, no browser calls.
*   **Proposed Changes**: The account's state as one type, and the function
    that derives it.
    *   S2: from a check-in result alone: signed out, free, paid, lapsed, and
        for no answer the `offline` or `server-unreachable` page by whether
        the browser reports a connection.
    *   S5: no answer first consults the stored record's claims and the
        current time, giving the record cases of the gate diagram in
        section 5.
    *   S6: the `update` case.

#### 52. `app/account/useAccount.ts` (Create)

*   **Type / Scope**: React hook.
*   **Proposed Changes**:
    *   S2: runs the check-in at start, when the browser comes back online and
        once an hour; exposes the state and `signOut`.
    *   S4: exposes the allowance port of entry 56.
    *   S5: stores, re-reads once a minute, and deletes the record as section
        5 says; `signOut` also forgets the record, and with no answer from
        the server the account's remembered folder too. A check-in that finds
        a sign-out still waiting forgets the record first, in case the
        sign-out was cut short. The once-a-minute look checks in again when
        the running record has passed its good-until, and the page then
        follows the answer, or `record-ended` with none.

#### 53. `app/account/AccountGate.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**:
    *   S2: shows the page for the current state or, for an account that may
        use the app, the app, giving it the account id and the state. It
        provides a React context through which the app registers its leave
        step; before showing a page over a running app it calls that step,
        which saves the open project.
    *   S5: the context also carries whether a restore tab is open.
    *   S6: for the `update` state it shows the update page and runs the
        update of section 5 through entry 60.

#### 54. `app/account/GatePage.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**: One layout, with the reason, the code, the one
    action that fixes it, and "Sign out" where an account is signed in. It
    uses the same colour and type classes as `app/NotAdded.tsx` and meets
    WCAG 2.2 AA. After the owner's testing (2026-12-13) it shares the
    projects page's frame, `app/ScreenFrame.tsx`, the header and the page's
    background, so every page has the projects page's background.
    *   S2: the sign-in page; the pay page, with its reason; the `offline`
        and `server-unreachable` pages.
    *   S5: the pay page's link to checkout; the `record-ended` page.
    *   S6: the `update` page.
    *   Feedback 2: the sign-in page and the two fault pages show the card
        of entry 80 in place of the "Sign in" link; the sign-in page loses
        its code line and its sentence about documents.

#### 80. `app/account/SignIn.tsx` and `app/account/GoogleMark.tsx` (Create)

*   **Type / Scope**: React components. Feedback 2.
*   **Proposed Changes**: The two ways in of section 5: the Google button,
    with Google's mark from `GoogleMark.tsx`, and the emailed-code form in
    its two steps. Its sentences:

    | When | Words |
    | --- | --- |
    | The sign-in page | "Sign in"; "New here? Signing in makes your account."; "Continue with Google"; "or"; "Email address"; "Email me a code" |
    | The second step | "Check your email"; "We sent a code to [address]. It works for 3 minutes."; "Code"; "Sign in"; "Send a new code"; "Use another address" |
    | While waiting | "Going to Google…"; "Sending…"; "Signing in…"; "You can send a new code in N seconds."; once sent again, "We sent a new code." |
    | No address, or not an address (`bad-address`) | "Enter your email address, such as name@example.com." |
    | No code, or not digits (`bad-request`) | "Enter the code from the email. It is digits only." |
    | `wrong-code` | "That code did not work. Check it against our newest email, or send a new code." |
    | `code-expired` | "That code has run out. Send a new code and use the newest email." |
    | `too-many-codes` | "Too many codes were asked for. Wait a few minutes, then try again." |
    | `provider-unreachable` | "We can't reach our sign-in provider. Try again shortly." |
    | `sign-in-failed` | "Sign-in did not finish. Send a new code and try again." |
    | No answer from our server | "We can't reach our server. Try again shortly." |

#### 55. `app/account/AccountMenu.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**: S2: the signed-in address and "Sign out". S5: the
    plan ("Free plan" or "Paid plan"), and "Manage plan" (to Stripe's portal)
    or "Upgrade" (to checkout);
    when the gate's context reports an open restore tab, each of these and
    "Sign out" asks before leaving, because a restore's results are held in
    memory. After the owner's testing (2026-12-13) the button is round and
    shows the first character of the address in upper case, on the projects
    page and at the foot of an open project's panel strip alike; its
    accessible name stays "Account: <address>", and the address is the
    menu's first line, above the plan.

#### 56. `app/account/allowance.ts` (Create)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: The `AllowancePort` for the browser, with exactly the
    results in section 8's table. S4: the paid and the two online free rows,
    including the three tries, their limits and their spacing. S5: when the
    app is running from a stored record, `claim` answers "unreachable" with no
    call.

#### 57. `app/account/PlanNotice.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**: S4: for a free account, "N free documents left."
    (until the owner's testing of 2026-12-13 it went on "Each file you add
    uses one, and removing it won't give it back."); at 0, "You have used
    your 10 free documents." It shows on Home, under the add
    controls, and at the foot of an open project's documents list. S5: the
    three warnings of section 5, and "Upgrade" at 0, a link to checkout. (Slice
    4 shipped no "Upgrade", since there was nowhere for it to go yet.)

#### 58. `app/account/keys.ts` (Create)

*   **Type / Scope**: Data. S5.
*   **Proposed Changes**: The two real public keys the app accepts for the
    record, current and next, each with its id. The owner makes both key
    pairs as `server/README.md` describes; until then the list is empty, so
    a build without them opens only with the server's answer. Nothing in
    this file or its imports refers to a test key.

#### 59. `app/account/record.ts` (Create)

*   **Type / Scope**: TypeScript module. S5.
*   **Proposed Changes**: Reads, writes and forgets the record under the key
    `account-record` through entry 47, and `verified(record)`, which checks
    the signature with `jose` against entry 58 and returns the claims, or
    nothing when the key id is unknown or the signature does not check.

#### 60. `app/serviceWorker.ts` and `app/UpdateReady.tsx` (Create)

*   **Type / Scope**: TypeScript module and React component. S6.
*   **Proposed Changes**: `serviceWorker.ts` registers the worker through the
    plugin's register module once the gate has let an account in, and exposes
    the plugin's "new version ready" signal and its update function.
    `UpdateReady.tsx` shows "A new version is ready" with a button that calls
    that function. It also follows the change of the worker in control,
    which the plugin is told not to act on, and asks the browser to look for
    a new release for the update page (section 9).

#### 61. `app/main.tsx` (Modify)

*   **Type / Scope**: App entry. S2.
*   **Proposed Changes**: Renders `AccountGate` around `App`.

#### 62. `app/App.tsx` (Modify)

*   **Type / Scope**: React component.
*   **Proposed Changes**:
    *   S2: receives the account id and state from the gate and registers its
        existing leave step with the gate's context.
    *   S3: passes the account id to `useProjectsFolder` and shows the notice
        about another account's projects (in the notification area since the
        owner's testing of 2026-12-13).
    *   S4: receives the allowance port and passes it to
        `createBrowserEngine`; shows `PlanNotice`; passes dropped files to
        `incomingFiles` in their new shape (entry 65).
    *   S5: its leave step remembers the open project when the app is left
        for anything but a sign-out, and at start it opens the project
        remembered for the account when the address names none (section 5).
    *   S6: shows `UpdateReady`.
    *   S7: shows the folder problems of `useProjectsFolder` through
        `folderProblemText` (entry 67).

#### 63. `app/Home.tsx` and `app/TopBar.tsx` (Modify)

*   **Type / Scope**: React components. S2.
*   **Proposed Changes**: `Home.tsx`'s header and the end of `TopBar.tsx`,
    after settings, each gain `AccountMenu`, so the signed-in address shows on
    every screen. The controls that add files are not changed. (As built, an
    open project's account button sits at the foot of its panel strip, not
    in `TopBar.tsx`.)

#### 64. `app/ProjectView.tsx` (Modify)

*   **Type / Scope**: React component.
*   **Proposed Changes**: S4: its own drop area, and the files it passes on
    from `Workspace`, use the new shape of entry 65. S5: tells the gate's
    context whether it holds a restore's results.

#### 65. `app/DropZone.tsx` and `app/incomingFiles.ts` (Modify)

*   **Type / Scope**: React component and helper. S4.
*   **Proposed Changes**: `DropZone.tsx`'s `onFiles` gives each file as
    `{ file, path }`, where `path` is the file's path inside a dropped folder
    and is absent for a file dropped by itself. `incomingFiles.ts` accepts
    either a `File` or that pair, and uses the given path before the one a
    picked folder supplies. The two callers of `onFiles`, in entries 62 and
    64, pass the pairs through; files from `PickFiles` stay plain `File`s.
    *   After the owner's testing (2026-12-13) `DropZone.tsx` shows no block at
        the top: every message that used it goes to the notification area as
        a failure, with the same sentence. On the projects page: the PDF
        engine's error, a refused import (`import-over-limit` and
        `count-unreachable` among them), a refused projects folder, projects
        that could not be read, and the engine's other problems outside a
        project. In a project: the PDF engine's error when the document in
        front could not be opened, and a document whose original is missing.
        The owner chose the notification area for the three that stand in
        for the page's content (the engine stopped, the projects could not be
        read, an original that is missing).

#### 66. `app/NotAdded.tsx` (Modify)

*   **Type / Scope**: React component. S4.
*   **Proposed Changes**: Files refused with `free-limit` or
    `count-unreachable` are shown in their own block with the neutral border
    and wash the app uses for notices, not the error colours: the count of
    files left out, the reason, and the files. S5: for the limit, an
    "Upgrade" action, a link to checkout. (Slice 4 shipped no "Upgrade", since
    there was nowhere for it to go yet.)
    *   After the owner's testing (2026-12-13) the block is gone: files not
        added show in the notification area, on the projects page and in a
        project, one message for each reason. A message says how many files
        were not added and why, with "Upgrade" after the `free-limit` reason,
        and lists the files' names: in the message for up to three, behind
        "Show files" for four or more, so a long list does not crowd the
        area. A fault's message has a failure's colours and is
        read out at once; an allowance's has a notice's. Each stays until
        Dismiss or the next add, also while another document is opened.

#### 67. `app/errors.ts` (Modify)

*   **Type / Scope**: Messages. S4, S7.
*   **Proposed Changes**:
    *   S7: `FolderProblem` and `folderProblemText`, the app's own refusal
        of a picked folder that is another account's: "“acct-…” is another
        account's folder. Sign in with that account to see its projects, or
        choose the folder that holds your projects." (section 10).
    *   `free-limit`: "Not added: you have used your 10 free documents."
    *   `count-unreachable`: "Not added: we couldn't reach our server to
        check how many free documents you have left. Your files stay on this
        computer. Try again." (until 2026-12-13, "Not added: our server did
        not answer. Try again.")
    *   `import-over-limit`: "This project has N documents you have not added
        before, and you have M free documents left."

#### 68. `app/README.md` (Modify)

*   **Type / Scope**: Documentation. S7.
*   **Proposed Changes**: Describes the gate, the account folder, the record
    and the service worker. Feedback 2: the sign-in page.

**Build, rules and documents**

#### 69. `vite.config.ts` (Modify)

*   **Type / Scope**: Build configuration.
*   **Proposed Changes**:
    *   S1: takes the policy and the isolation headers from entry 5 and the
        lookup from entry 6 in place of its own copies, and forwards `/api`
        to the Node server on `127.0.0.1:8787` in development.
    *   S5: in the build mode `e2e`, which only Playwright's command uses,
        resolves `app/account/keys.ts` to `tests/e2e/recordKeys.ts`.
    *   S6: adds `vite-plugin-pwa` with the settings of section 9: every
        built file in the list, the size limit raised above the largest built
        file, `/api/` and `/models/` excluded, updates by prompt, no web app
        manifest, registration left to entry 60, Workbox's `clientsClaim`,
        and the build mode `remove-worker` for the emergency release.

#### 70. `vitest.config.ts` (Modify)

*   **Type / Scope**: Test configuration. S1.
*   **Proposed Changes**: Includes `server/**/*.test.ts`. Sets coverage to use
    `@vitest/coverage-istanbul`, for `server/**` only, written as JSON to
    `coverage/server/`; it is collected only when Vitest is run with
    `--coverage`, which `pnpm test` does and `pnpm parity` does not. S7:
    includes `tools/**/*.test.ts` too, for the secrets check's tests
    (entry 73).

#### 71. `package.json` and `pnpm-lock.yaml` (Modify)

*   **Type / Scope**: Dependencies and scripts. Each dependency is added at an
    exact version, the latest stable when its slice is built.
*   **Proposed Changes**:
    *   S1: `hono`, `@hono/node-server`, `@vitest/coverage-istanbul`. Scripts
        `build:server` (`vite build -c server/vite.config.ts`) and `server`
        (`node --env-file-if-exists=.env server/.build/index.mjs`). `typecheck` gains
        `tsc -p server`. In `test`, `vitest run` becomes
        `vitest run --coverage`.
    *   S2: `better-sqlite3`, `@types/better-sqlite3`, `openid-client`,
        `jose`. Scripts `account`
        (`node --env-file-if-exists=.env server/.build/cli.mjs`) and
        `test:real` (`playwright test -c playwright.real.config.ts`).
    *   S5: `stripe`.
    *   S6: `vite-plugin-pwa`, and `workbox-window`, which the plugin's
        register module imports and the app bundles; pnpm installs a
        package's peer only where the app names it.
    *   S7: `test:tools` gains `node tools/.build/secrets.mjs`, first,
        after `pnpm build:tools`, so it also runs on its own.

#### 72. `.fallowrc.json` (Modify)

*   **Type / Scope**: Folder rules.
*   **Proposed Changes**: S1: a `server` zone for `server/**`, stand-ins and
    tests included, that may import nothing outside itself; `tests` may import
    `server`; `supportEntry` gains `server/index.ts`. S2: `supportEntry` gains
    `server/cli.ts`. `app/account/` falls under the existing `app` zone. No
    coverage exemption is added.

#### 73. The secrets check (Create and Modify)

*   **Type / Scope**: Developer tool. S7.
*   **Proposed Changes**:
    *   Built in slice 7 as `tools/secrets/scan.ts`, which holds the
        patterns and reads the files git tracks, `tools/secrets/check.ts`,
        the program, and `tools/secrets/scan.test.ts`, whose made-up secrets
        are put together as it runs, so the file holds none itself. A
        finding names the file, the line and the kind, never the value.
    *   `tools/secrets/check.ts` (Create): fails when a tracked file holds a
        Stripe live key (`sk_live_` or `rk_live_` followed by 16 or more
        letters or digits), a Stripe webhook secret (`whsec_` followed by 16
        or more), or a private key block (`-----BEGIN` … `PRIVATE KEY-----`; a
        PGP key's `PRIVATE KEY BLOCK-----` too, added in slice 7),
        except under `tests/e2e/keys/`. Test settings use values that do not
        match: `sk_test_…` keys and a webhook secret of the form `whsec_test`.
    *   `tools/vite.config.ts` (Modify): adds the check as a second entry,
        built to `tools/.build/secrets.mjs`.
    *   `tools/README.md` (Modify): describes it.

#### 74. `.env.example` (Create) and `.gitignore` (Modify)

*   **Type / Scope**: Settings.
*   **Proposed Changes**: `.env.example` lists the settings of entry 4 with
    test values, growing with each slice (S1, S2, S5); for
    `RECORD_PRIVATE_KEY` it gives the path of the test key, not a key.
    Feedback 2 adds `CLIENT_IP_HEADER`, commented out. S1:
    `.gitignore` gains `.env`, `server/.build/` and `.test-data/`.

#### 75. `README.md` (Modify)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: S1: describes the `server` folder and its commands,
    and says the browser tests run against the Node server. S7: adds, under
    Global Invariants, the list of what leaves the browser. Feedback 2: the
    emailed-code calls and the navigation to `auth/google` join the list.

#### 76. `AGENTS.md` (Modify)

*   **Type / Scope**: Project rules. S7. The owner decides policy; the
    proposed wording is given for approval.
*   **Proposed Changes**: Under "How we work", after "Browser integration tests
    first; unit tests only where a bug shows they help": "The server
    (`server/`) also has unit tests beside its code." Under "Rules from the
    product", after "Ask before adding any new outbound request": "The account
    calls and what each may carry are listed in
    `docs/designs/accounts-and-offline.md`, section 12."

#### 77. `docs/designs/accounts-and-offline.md` (Create)

*   **Type / Scope**: Design document. S7.
*   **Proposed Changes**: This document. Corrected in slice 7: the entry
    also named `docs/designs/accounts-and-offline-brief.md`, the brief this
    document was drafted from; the owner decided the brief stays out of the
    repository, so it is not added, and the links to it are removed. Each
    slice corrected this document where the code showed it wrong, and said
    so where it did.

Not changed, and why: `tests/e2e/fakes.ts` keeps working because service
workers are blocked in every test but the service worker's own;
`tests/devServer.test.ts` starts Vite's development server, whose handling of
MuPDF's files this design does not touch; `engine/core/formats/project.ts`,
because the stored project format does not change;
`engine/core/library/effects/open.ts`, because nothing is cleared when a
project opens; `app/Workspace.tsx`, because the add controls and drop areas
are not replaced. `docs/PRD.md`, `docs/HLD.md` and
`docs/Implementation-Plan.md` are copies of live documents and are edited by
the owner.

### Verification Plan

*   **Compilation/Build**: `pnpm build` and `pnpm build:server`; `pnpm
    typecheck`, which gains `tsc -p server`.
*   **Unit Tests**: `vitest run --coverage`, which gains the server tests of
    entry 23.
*   **Static Analysis & Linting**: `pnpm exec fallow architecture --boundaries`
    with the new `server` zone, and `pnpm exec fallow audit` at the end of
    `pnpm test`. `fallow` is the repo's code-health tool: it enforces which
    folders may import which, and its audit fails a complex function that no
    test runs.
*   **Test Coverage Requirement**: no number is set. The audit's rule applies
    to the server as to the app.
*   **E2E/Integration**: `pnpm test:coverage` against the Node server and the
    stand-ins: the existing browser tests signed in as an account with a
    grant, and the new tests of entry 33, one group per Critical User Journey.
    `pnpm parity` against the same server.
*   **Real services**: `pnpm test:real`, run by any slice that changes
    sign-in or payment, against the owner's Auth0 development tenant and
    Stripe's test mode. It is not part of `pnpm test`.
*   **The outside checker**: unchanged. `tests/oracle/` judges written outputs
    for leaked data and shares no code with the app; this design does not
    touch how outputs are written, so no new leak fixture is owed.
*   **Manual**: the checklist in `server/README.md`, run once on the real
    host before launch, covering what the stand-ins cannot show, with one
    rehearsal of the emergency release.

--------------------------------------------------------------------------------

*Drafted with EGM*
