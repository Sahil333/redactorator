# Sign-up only: launching before payment

*   **Author:** Sahil Chaddha
*   **Status:** Proposed; reviewed twice on 2026-12-18 and revised after each review. The owner asked for no further review before building.
*   **Date:** 2026-12-18

--------------------------------------------------------------------------------

## Overview

LocalGuard AI (the repo's Redactorator) is a browser app that removes or
replaces personal data in documents, which a user groups into projects. It
opens to the public before it can take payment: the company is not registered
yet, and its Razorpay account cannot exist until it is.

This design makes one release in which payment is switched off. A person
signs in and uses everything. Payment arrives in a later release, designed
when the company and its Razorpay account exist.

The payment code built earlier (the project's phase 8, which added accounts,
payment and offline use) stays in the repository, tested as it is today. This
design adds a switch on the server and a rule in the app's build.

`docs/designs/accounts-and-offline.md` stays the design for accounts, sign-in,
the signed record and offline use. `docs/designs/payments-razorpay.md` stays
the design for payment, which is switched off, not changed.

Words used throughout:

*   **Payment is off** on a server started with the setting `PAYMENT=off`.
*   **Payment is hidden** in a build of the app that leaves the plan line and
    plan action out of a paid account's menu. Every release build hides
    payment; the builds the tests and developers use show it.
*   An account is **free**, **paid** or **lapsed**. A free account may add 10
    documents ever, cannot add documents offline, and opens offline for 7
    days. A paid account has no limit, adds offline, and opens offline for 38
    days. For 7 days after its paid time ends, a paid account is **in
    grace**: it works as before and is warned. After that it is lapsed: it
    is **locked**, meaning the app shows only a page asking it to pay, until
    it does. A lapsed account never becomes free again.
*   The **check-in** is the app's call to the server for the account's state
    (`GET /api/v1/account`).
*   The **signed record** is a signed note the server gives the app at each
    check-in. The app checks it without the server, which is how it opens
    offline.
*   The **claim** is the app's call that tells the server which documents a
    free account is adding (`POST /api/v1/documents/claim`). The server
    writes each document's id to its `counted` table, and that count is the
    10-document limit.
*   The **sweep** is an hourly job on the server that asks Razorpay about
    accounts whose paid time has ended and cancels their subscriptions.
*   A **saved copy** of the app is the copy a browser keeps so that the app
    opens with no connection. The browser fetches a newer release when the
    app is next opened online; an open tab then offers "Update", and a tab
    left open goes on running its old copy until the person takes it.
*   A value is **blank** when the setting is unset or is the empty text.
*   **The owners** are the two people who run the service and its `account`
    command. **The owner** is the one of them who wrote this design and made
    the decisions it cites.

## The Problem

**The service has no state for "signed in, and that is all".** Before payment
exists, a free account's 10-document limit has no purpose, and nobody can
become paid (`server/plan.ts:31-35`).

**The server will not start without Razorpay.** Four Razorpay settings are
required (`server/config.ts:62-78`). The billing routes and the webhook are
always mounted (`server/app.ts:42-43`), and the sweep starts with the server
(`server/index.ts:13`). Without a Razorpay account for the company, the host
would have to hold made-up values, and a checkout address typed by hand would
reach real payment code.

**An earlier design solved more than this.** A "beta offer" design opened
payment on a running system with one command. Its review found 4 blockers,
and the owner asked instead for the experience of "just sign-up", with
payment left to a later release.

## Goals

*   **U1. A signed-in account has no limit.** With payment off, every account
    adds any number of documents, online and offline, and opens offline for
    38 days after its last check-in.
*   **U2. The app leads nobody to payment wording.** With payment off, the
    server answers every account as `paid`, so nothing the app does shows a
    free or lapsed account's wording. With payment hidden, the app also
    leaves out the one place a paid account sees a plan: the plan line and
    plan action in the account menu.
*   **U3. The server has no payment.** With payment off the server starts
    with no Razorpay setting, mounts no billing route and no webhook, starts
    no sweep, and makes no call to Razorpay.
*   **U4. Nothing is counted.** With payment off no document id is written to
    `counted`. So when payment is later switched on, every account that
    signed up before it is a free account with all 10 documents left.
*   **U5. Each side is safe when nobody does anything.** A server without
    `PAYMENT=off` needs its Razorpay settings and takes payment, as today. A
    release build of the app hides payment with nothing to set. No table and
    no owner command is added.

**Unchanged.** No request is added and no answer gains a field
(`docs/designs/try-before-sign-in.md` has since added one, a visitor's step
counts). The owners
can delete an account with payment off, as they can today for an account with
no subscription (`server/commands.ts:204-207`, tested at
`server/commands.test.ts:440-445`). The existing tests do not set
`PAYMENT=off` and build the app in a mode that shows payment, so they
exercise payment as today; one line of `server/config.test.ts` changes for a
type (Detailed Implementation Plan, entry 2).

## Non-Goals

*   **Opening payment.** "When payment is switched on", below, lists what
    this design leaves that release.
*   **A notice inside the app, a day set by command, per-account extensions
    and owners paying early on the real host.** These belonged to the beta
    offer design.
*   **The Terms and Privacy pages and the app's links to them.** They are
    needed before launch and are a separate small change. The owner decided
    on 2026-12-17 that the pages live on the landing site, at
    `https://localguardai.com/terms` and `https://localguardai.com/privacy`,
    and that the app links to them in a new tab.
*   **The landing page.** It still says "Private Beta" and "$15 / mo
    target" (`index.html`), which a release with no payment contradicts.
    Changing it is launch work outside this design.
*   **A limit of the server's own on emailed codes.** The accounts design
    decided against one (`docs/designs/accounts-and-offline.md:720-727`).
*   **Hosting.** The server's host, Cloudflare, the files of the detection
    model that the app downloads, backups and mail are a separate document,
    not yet written.
*   **Payment wording reached by typing an address.** Nothing the app or the
    server does with payment off sends anyone to these, but a person who
    types them sees them. The worst is `/?payment=paid`: the app says "Your
    payment went through. Your plan is paid until the end of…, and then
    renews." (`app/account/paymentReturn.ts`). `/?refused=payment-unavailable`
    shows "We can't reach our payment provider".
*   **The check the app runs on each cleaned file it writes.** It warns and
    never refuses; nothing here changes it.

## Departures from the existing designs

*   **"10 free documents ever" (accounts design, G3) does not apply while
    payment is off.** It applies again, to every account, when payment is
    switched on.
*   **A free account offline (accounts design, G12) does not occur while
    payment is off.** Every account is answered as an unlimited one.
*   **The four Razorpay settings are not required when `PAYMENT=off` is set**
    (payment design, section 10). Without that setting the payment design's
    rule holds as written: the server does not start without them
    (`docs/designs/payments-razorpay.md:1643`).
*   **The server answers `paid` for an account that has paid nothing.** The
    word on the wire stays `paid` so that the app's existing rules for what
    an account can do run unchanged. The owners' `account show` prints the
    account's stored state, which is `free` unless an owner gave it a grant.

## Open Questions

The decisions below were made in conversation with the owner on the dates
given. No issue or pull request records them, and the beta offer design they
replaced was never committed.

### Decided by the owner

*   **2026-12-17: sign-up only, with payment in a later release,** in place
    of the beta offer design.
*   **2026-12-17: the Terms and Privacy pages live on the landing site,**
    linked from the app in a new tab. Built as a separate change.
*   **2026-12-17: a browser that stays offline keeps unlimited use for up to
    38 days after its last check-in,** even if payment was switched on in
    that time.
*   **2026-12-18: the server's switch is the explicit setting `PAYMENT=off`.**
    The first draft made payment off whenever the Razorpay settings were
    absent; the first review showed that fails open once payment is on
    (Alternatives, G).
*   **2026-12-18: the app hides only the account menu's plan line and plan
    action.**
*   **2026-12-18: the payment-off browser run has one test.**
*   **2026-12-18: every release build hides payment, with nothing to set.**
    The second review showed that a setting someone must remember for each
    release fails open (Alternatives, J). This replaced "hidden only in a
    build made with `VITE_PAYMENT=off`", decided earlier the same day.
*   **2026-12-18: while payment is off the owners use only `show` and
    `delete`** of the `account` command.

### Corrected after slice S1 was built

Not an owner decision: slice S2's pull request records this correction.

*   **2026-12-18: this design was corrected after slice S1 was built,** in
    slice S2, where the code on main differed from it: the quoted line of
    `paymentShown` (section 3 and entry 13), where entry 1 reads `PAYMENT`,
    and the `server/account.test.ts` row of section 5. Section 2's "What the
    server logs for it" now says that `account show` works the state out
    from paid time, not from events. The text rewritten here gives the
    lines on main, and the three line references outside the Detailed
    Implementation Plan that S2's changes had shifted were moved to match;
    the others into those files, `payments-razorpay.md:1643` and
    `server/README.md:78`, still hold. Entries
    24 to 27 still give those files' lines before S2. Other references into
    code that S1 moved, such as `server/config.ts:134` and
    `AccountMenu.tsx:38-39`, still give the lines before S1. The code was
    not changed.

### Still open

*   None for this release.

## Critical User Journeys (CUJs)

The sentences S-U1 to S-U3 named below are listed under "Every sentence this
release adds".

### CUJ 1: Signing up and using the app

*   **Given**: payment is off and hidden. A person has never used the app.
*   **When**: they sign in, make a project from 11 documents, and open the
    account menu.
*   **Then**: all 11 are added. The menu shows their address and "Sign out",
    with no plan line and no plan action. Nothing beside where files are
    added mentions free documents. The server's `counted` table has no row
    for the account.

### CUJ 2: Working offline

*   **Given**: the same person last opened the app online today.
*   **When**: they lose their connection, add 3 more documents, and open the
    app again 37 days after that last online visit, still offline.
*   **Then**: the documents are added, and the app opens from its signed
    record. 39 days after the visit it shows the existing "Connect and sign
    in to continue" page.

### CUJ 3: A payment address typed by hand

*   **Given**: payment is off. A person is signed in.
*   **When**: they open `/api/v1/billing/checkout` in the address bar.
*   **Then**: the server answers 404 with `{"error":"not-found"}`, as for any
    unknown path under `/api/`. No payment code ran, because none is mounted.

### CUJ 4: Starting the server with payment off

*   **Given**: the host's settings hold `PAYMENT=off` and no Razorpay
    setting.
*   **When**: the server starts.
*   **Then**: it starts and logs S-U1 once.

### CUJ 5: A setting that contradicts the switch

*   **Given**: the host's settings hold `PAYMENT=off` and also
    `RAZORPAY_KEY_ID`.
*   **When**: the server starts.
*   **Then**: it stops at start with S-U2, naming `RAZORPAY_KEY_ID`.

### CUJ 6: A server with no switch and no Razorpay setting

*   **Given**: the host's settings hold neither `PAYMENT` nor any Razorpay
    setting.
*   **When**: the server starts.
*   **Then**: it stops with the existing "Missing settings" error naming the
    four, exactly as today.

## Technical Plan (Architecture)

### At a glance

```text
   THE SERVER                              THE APP'S BUILD

   PAYMENT=off                             a release build
     no Razorpay settings needed             (pnpm build, and the
     no billing routes, no webhook            emergency release)
     no sweep                                 the menu of a paid account
     every account answered "paid"            has no plan line or action
     nothing counted

   no PAYMENT setting                      a test or development build
     the four Razorpay settings              (--mode e2e, pnpm dev)
     are required                            the menu is as today
     payment as today
```

The launch runs the upper state of each column. The existing tests run the
lower state of each. The payment release moves the launch to the lower
states.

### 1. The server's switch

`readConfig` (`server/config.ts:134`) reads one new optional setting,
`PAYMENT`, before anything else.

*   **`PAYMENT=off`:** the four Razorpay names are not required, and
    `config.razorpay` is undefined. If any of the six Razorpay settings is
    not blank, the server stops with S-U2. The six are the four required
    today (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
    `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`) and the two optional ones
    (`RAZORPAY_API_BASE`, `RAZORPAY_CHECKOUT_URL`).
*   **`PAYMENT` blank:** nothing changes from today. The four are required,
    and a missing one stops the server.
*   **Any other value:** the server stops with S-U3.

So a server takes payment unless someone wrote `PAYMENT=off`, and a host that
holds Razorpay keys cannot be started with payment off. After the payment
release deletes the `PAYMENT=off` line from the host's settings, a lost
secret stops the server, as it does today.

One case the switch does not catch: a host set up from `.env.example` holds
that file's placeholder Razorpay values (lines 43-46). If `PAYMENT=off` is
forgotten there, the server starts with payment on and false keys. The launch
checklist's two lines, "no Razorpay setting on the host" and "the start log
holds S-U1", are the check for it.

### 2. The server with payment off

**Routes** (`server/app.ts:30-46`). With `config.razorpay` undefined, `api()`
makes no Razorpay client and mounts neither the billing routes nor the
webhook. A request to either falls to the existing catch-all and gets 404
`{"error":"not-found"}`. The sign-in, check-in and claim routes are mounted
as today.

**The sweep** (`server/index.ts:13`). Not started. The server logs S-U1 once
at start.

**The check-in** (`server/account.ts:59-73`). With payment off the route
does not sync with Razorpay and does not read the account's stored state. It
answers `{ id, state: "paid", email, record }`, the shape a paid account gets
today, with the record below.

**What the server logs for it.** The server keeps a list of events for each
account, which `account show` prints in part. The check-in writes no `state`
event with payment off, and `account show` works an account's state out
from its paid time, not from events, so it goes on saying the account is
free. Each record the server signs is logged as a `record` event, which
holds the record's `state`, here `paid`; `account show` does not print
`record` events. So an owner using `account show` never sees "paid" for an
account that paid nothing, and the stored events still say truthfully what
record was issued.

**The signed record** (`server/record.ts`). A new function beside
`issueRecord` builds the record for payment off:

| Claim | Value |
| --- | --- |
| `state` | `"paid"` |
| `good_until` | now + 38 days |
| `paid_until` | now + 38 days |
| `charge_failed` | `false` |
| `will_not_renew` | `false` |

These are the claims a paid record has today
(`app/account/record.ts:25-32`), with no new one. Each check-in moves both
times forward. The app's rule for opening offline reads `good_until`
(`app/account/state.ts:86-90`), which gives the 38 days of U1. With these
values the app's warnings for a paid account show nothing
(`app/account/PlanNotice.tsx:40-57`).

**The claim** (`server/claim.ts:55-64`). With payment off the route answers
before it reads the account's state: every id granted, nothing written to
`counted`, and `remaining` read as today, which is 10 for an account with
nothing counted. This is the answer a paid account gets today. Because the
state is not read, an account that a stray grant has made lapsed is answered
the same way, as it is at the check-in. An app talking to this server never
calls the route, because it treats the account as paid
(`app/account/allowance.ts:42`); the server rule covers any other caller.

**The owners' commands.** While payment is off the owners use only `show`
and `delete`. Both work with no Razorpay setting for an account with no
subscription (`server/README.md:462-464`). The others still run, and must
not be used:

*   `grant` gives paid time, so the account would lock 7 days after the
    grant ends, once payment is on.
*   `end` ends paid time and reports that the account is locked, which is
    false while payment is off.
*   `uncount`, `sync` and `sync --all` have nothing to act on.

### 3. The app with payment hidden

`app/account/client.ts` gains one constant (lines 13-18):

```ts
/**
 * Whether this build shows payment: only the builds the tests and developers use, and not when
 * VITE_PAYMENT is "off". Every release build hides it. The payment release changes this line.
 */
// `?.` because the browser tests load this file in Node, through app/errors.ts, where there is no `import.meta.env`.
export const paymentShown = ["e2e", "development"].includes(import.meta.env?.MODE) && import.meta.env.VITE_PAYMENT !== "off";
```

It reads `import.meta.env?.MODE`, with a question mark, because the browser
tests load this file in Node, through `app/errors.ts`, where
`import.meta.env` does not exist.

| Build | Mode | Payment |
| --- | --- | --- |
| A release, `pnpm build` | `production` | hidden |
| The emergency release, `pnpm build --mode remove-worker` | `remove-worker` | hidden |
| The browser tests, the real suite, the coverage build | `e2e` | shown |
| The payment-off browser run | `e2e`, with `VITE_PAYMENT=off` | hidden |
| `pnpm dev` | `development` | shown |

The payment-off browser run keeps the mode `e2e` because that mode also
gives the build the tests' signing key (`vite.config.ts:149`).

One place reads the constant. In the account menu
(`app/account/AccountMenu.tsx:38-39`) the plan line and the plan action
render when `paymentShown || account.state !== "paid"`.

| Account as the app sees it | Payment hidden | Payment shown |
| --- | --- | --- |
| `paid` | address and "Sign out" only | "Paid plan" and "Manage plan", as today |
| `free` | "Free plan" and "Upgrade", as today | "Free plan" and "Upgrade", as today |

The `free` row cannot occur while the server has payment off. It is there
for the payment release: a saved copy from this release still offers a free
account its way to pay.

Nothing else in the app is gated, because nothing else is reached through
the app:

*   "Your plan" opens only from the plan action (`AccountMenu.tsx:39`).
*   The notice beside where files are added sends every paid account to its
    warnings (`PlanNotice.tsx:67`), which show nothing for the record of
    section 2.
*   "Upgrade" in a refused add (`app/NotAdded.tsx:36-43`) and the "used your
    10 free documents" sentences (`app/errors.ts:57,69`) appear only for a
    free account at its limit.
*   The lapsed page appears only for a `lapsed` answer.
*   The payment-return notices and the "can't reach our payment provider"
    page appear only when the server sends the browser to them, which only
    the billing routes do.

### 4. What leaves the browser

Nothing new. The check-in's answer has the fields a paid account's has
today, and the signed record has the claims a paid record has today. The
list in `docs/designs/accounts-and-offline.md`, section 12, does not change.

### 5. Tests

Tests are written before the code they cover.

**New server tests, beside the code.** The server's test helper
(`server/testing.ts`) starts a server with Razorpay settings today (line
105); it gains an option that starts one with payment off. The Razorpay
stand-in, a fake Razorpay that the tests run against, keeps a list of the
calls it receives (`server/standins/razorpay.ts:149`).

| File | Cases |
| --- | --- |
| `server/config.test.ts` | `PAYMENT=off` alone: `razorpay` undefined (CUJ 4). `PAYMENT=off` with each of the six Razorpay settings set in turn: stops with S-U2 naming it (CUJ 5). `PAYMENT=off` with a Razorpay setting present and blank: starts. `PAYMENT=on`: stops with S-U3. `PAYMENT` blank: behaves as unset. `PAYMENT` unset with no Razorpay setting: the existing "Missing settings" case, unchanged (CUJ 6) |
| `server/app.test.ts` | payment off: `GET /api/v1/billing/checkout`, `GET /api/v1/billing/plan` and `POST /api/v1/razorpay/webhook` each answer 404 `not-found` |
| `server/account.test.ts` | payment off: a new account is given an unfinished checkout, a stored subscription still `created`, which a check-in with payment on would sync with Razorpay first; a brand-new account with nothing stored makes no Razorpay call in either mode. Its check-in answers exactly `{ id, state: "paid", email, record }`; the record's claims are exactly `sub`, `iat` and the five of section 2; the account has no `state` event; the stand-in's call list is no longer after the check-in than before. The same test with payment on would fail on the answer's state, so it cannot pass by accident |
| `server/claim.test.ts` | payment off: a claim of 15 ids grants all 15, answers `remaining: 10` and leaves `counted` empty; an account made lapsed by an old grant is answered the same way |
| `server/record.test.ts` | the payment-off record's claims and times |

**One browser test, in the payment-off browser run**
(`playwright.signup.config.ts`). The main browser run builds the app and
starts the server with payment on, as today. The payment-off browser run
builds with `VITE_PAYMENT=off` and starts the server with `PAYMENT=off`, on
the same port, after the main run has finished. Both runs start their server
with the same command, which empties the shared database folder first
(`playwright.config.ts:14`).

The test, in `tests/e2e/signup.spec.ts`: a new account signs in; the test
opens the app for that account and makes a project by choosing 11 of the
repository's test PDFs on the projects page. It passes when the Documents
list holds 11 entries; the account menu shows the address and "Sign out" and
holds none of the whole words "plan", "Upgrade" or "Manage"; and the server
has counted nothing for the account, read with the existing `countedFor`
helper (`tests/e2e/account.ts:145`). This covers U1, U2 and U4 in the
browser, and gives the hidden branch of `AccountMenu.tsx` its coverage.

`pnpm test` runs the main browser run and then this one.

**By hand, on the real host before it is public.** Listed in
`server/README.md`, "Before launch", each with what must be seen:

| Step | Passes when |
| --- | --- |
| Read the host's settings | `PAYMENT=off` is there, and no Razorpay setting |
| Read the server's start log | it holds S-U1 once |
| Sign in as a new account and add more than 10 documents | all are added |
| Open the account menu | it shows the address and "Sign out" only |
| Turn the network off and open the app again | it opens, and a document can be added |
| Open `/api/v1/billing/checkout` | the answer is 404 `not-found` |

The start log line and the missing sweep have no automated test, because the
server's entry file has none today; the second step above is their check.
The menu step is also the check that the release build hides payment.

### Goals, journeys, plan and tests

| Goal | Journey | Plan | Test |
| --- | --- | --- | --- |
| U1 | CUJ 1, 2 | 2 | `account.test.ts`; `record.test.ts`; `signup.spec.ts`: 11 documents; by hand: offline |
| U2 | CUJ 1 | 2, 3 | `signup.spec.ts`: the menu; by hand: the menu on the release build |
| U3 | CUJ 3, 4 | 1, 2 | `config.test.ts`; `app.test.ts`: the 404s; `account.test.ts`: no Razorpay call; by hand: the start log |
| U4 | CUJ 1 | 2 | `claim.test.ts`; `signup.spec.ts`: nothing counted |
| U5 | CUJ 4, 5, 6 | 1, 3 | `config.test.ts`: all six cases; by hand: the menu on the release build |

CUJ 2's 37 and 39 days rest on the app's existing rule for a record's
`good_until`, which this release does not change and the existing offline
tests cover.

## Every sentence this release adds

The app gains no sentence. With payment hidden, the account menu leaves out
"Paid plan" and "Manage plan" for a paid account.

The server's two stopping sentences use its existing form for a wrong
setting: the problem, the names, then the note on where settings come from.

| Id | Where | Sentence |
| --- | --- | --- |
| S-U1 | The server's log, once at start | "Payment is off (PAYMENT=off)" |
| S-U2 | The server, stopping at start | "Set together with PAYMENT=off: RAZORPAY_KEY_ID." with every such name listed, then the existing note |
| S-U3 | The server, stopping at start | "Not a value for PAYMENT (off, or leave it out): PAYMENT." then the existing note |

## Alternatives Considered

"Rejected by author" below means the owner's decision, made in conversation
on the dates under Open Questions.

### Alternative A: the beta offer design

*   **Pros**: Payment opens with one command and no release. The app gives
    its own notice a week ahead, offline too. Accounts can be extended one at
    a time, and the owners can pay early on the real host.
*   **Cons**: 58 files, three tables, five owner commands, a signed mark in
    the record and a test configuration that changes server-wide state. Its
    review found 4 blockers and 43 major findings.
*   **Reason for Rejection**: Rejected by author: the owner asked for sign-up
    only, with payment designed when it can be built. The cost is that
    opening payment needs a release, and its notice has to be designed then.

### Alternative B: a long grant given to every account at sign-up

*   **Pros**: No change to the check-in, the record or the claim.
*   **Cons**: Every account holds a row of paid time that the payment release
    must delete, or each account locks 7 days after its grant ends. The
    billing routes would still have to be switched off.
*   **Reason for Rejection**: Rejected by author: it leaves data to undo,
    where the chosen design leaves none.

### Alternative C: keep every account free and lift the 10-document limit

*   **Pros**: The state on the wire is the true one.
*   **Cons**: A free account cannot add documents offline
    (`app/account/allowance.ts:43`) and its record lasts 7 days. Every
    document would be counted, so heavy users would start the payment
    release with none left.
*   **Reason for Rejection**: Rejected by author: it breaks U1 and U4.

### Alternative D: the server tells the app that payment is off

*   **Pros**: One build of the app works in both modes. A saved copy from
    this release would show a paid account "Manage plan" as soon as the
    server takes payment.
*   **Cons**: The check-in's answer or the signed record gains a field that
    every later copy must go on understanding, and the app must keep it for
    offline use.
*   **Reason for Rejection**: Rejected by author: the cost of the chosen
    design is smaller. After the payment release, a person who pays while
    still running a saved copy from this release has no "Manage plan" in the
    menu until they take the update the app offers. A free account is not
    affected, because its menu is never hidden.

### Alternative E: made-up Razorpay values on the host

*   **Pros**: No change to the server's settings.
*   **Cons**: The host holds values that look real. The billing routes stay
    mounted, so a typed checkout address reaches payment code and fails only
    because the key is false.
*   **Reason for Rejection**: Rejected by author: with `PAYMENT=off` there is
    no value to mistake for a key and no route to reach.

### Alternative F: hide payment in the app and change nothing on the server

*   **Pros**: Two files.
*   **Cons**: Every account would still be free with 10 documents, and the
    server would still need Razorpay settings to start.
*   **Reason for Rejection**: Rejected by author: it meets none of U1, U3 or
    U4.

### Alternative G: payment off whenever the Razorpay settings are absent

*   **Pros**: No new setting. This was the first draft's choice.
*   **Cons**: A blank setting counts as missing (`server/config.ts:89-92`).
    After the payment release, a lost secret would start the server with
    payment off: every account unlimited, lapsed ones included, no sweep, and
    Razorpay's webhooks answered 404. It would also reverse, for good, the
    payment design's rule that the server does not start without its keys.
*   **Reason for Rejection**: Rejected by author after the first review: it
    fails open.

### Alternative H: refuse to start when the database shows payment was ever on

*   **Pros**: Keeps Alternative G's "no setting" and closes most of its gap.
*   **Cons**: It fails open between switching payment on and the first row
    that shows it. It adds a query over the payment tables to start-up, and
    the owners' `uncount` command can delete one of the signals.
*   **Reason for Rejection**: Rejected by author: larger than one setting,
    and it still fails open for a time.

### Alternative I: a required `PAYMENT=on|off`

*   **Pros**: Every host states its mode.
*   **Cons**: Every existing set of settings, the tests' included, has to
    gain `PAYMENT=on`.
*   **Reason for Rejection**: Rejected by author: an optional setting that
    recognises only `off` leaves everything that exists today untouched.

### Alternative J: the app hides payment only when the build sets `VITE_PAYMENT=off`

*   **Pros**: The payment release needs no change to the app's code. This
    was the first revision's choice.
*   **Cons**: Every release before the payment release must remember the
    setting. A build that forgets it shows "Manage plan", which opens a
    panel saying the plan "is paid until … and then renews" to people who
    paid nothing. A committed settings file for the release mode would not
    be read by the emergency release, which builds in another mode
    (`server/README.md:78`), nor by any mode added later.
*   **Reason for Rejection**: Rejected by author after the second review: it
    fails open. Keying the constant on the build mode hides payment in every
    release with nothing to remember, at the cost of one changed line in the
    payment release.

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security and privacy

*   No request is added, and no answer gains a field. Since then
    `docs/designs/try-before-sign-in.md` adds one, `POST /api/v1/steps`, with
    payment on or off.
*   With payment off the running server holds no Razorpay key and mounts no
    route that calls Razorpay. The owners' `account` command can still call
    Razorpay when it is run with Razorpay settings of its own.
*   Whether an account is unlimited is decided on the server at every
    check-in. The app's build decides only what the menu shows.

### Rollout

*   The host's settings hold `PAYMENT=off` and no Razorpay setting. The
    release is an ordinary `pnpm build`, which hides payment.
*   If the host forgets `PAYMENT=off` and holds no Razorpay setting, the
    server does not start. If it holds placeholder Razorpay values, the
    server starts with payment on; the checks by hand in section 5 catch
    that before the host is public.
*   No database change.

### Rollback

*   The release before this one does not know `PAYMENT` and will not start
    without Razorpay settings. Started with them, it would treat every
    account as a free account and count its documents, which breaks U4.
*   So once this release is public, a fault is fixed by a new release, not by
    going back past this one. `server/README.md`, "Before launch", says so.

## Risks and Mitigations

| Risk | What happens | Mitigation |
| --- | --- | --- |
| An owner uses `grant` or `end` while payment is off | A grant leaves paid time, so that account locks 7 days after it ends once payment is on; `end` reports a lock that is not in force | `server/README.md` gives the rule: only `show` and `delete`. The payment release checks for grants before switching on |
| A host set up from `.env.example` forgets `PAYMENT=off` | The server starts with payment on and placeholder keys; accounts are free and counted | The first two checks by hand: the settings, and S-U1 in the start log |
| Someone sets `PAYMENT=off` on a host that takes payment | The server refuses to start, because the host holds Razorpay settings (S-U2) | Built into the switch |
| A browser stays offline across the payment release | It keeps unlimited use for up to 38 days from its last check-in | Accepted by the owner |
| A person types `/?payment=paid` | The app says their payment went through and the plan renews | Accepted: nothing sends anyone there, and nothing is charged |

--------------------------------------------------------------------------------

## Additional Resources

*   GitHub issue 145, "Before launch: what is still needed".
*   On 2026-12-17 the payment code took a ₹10 card subscription through
    Razorpay's Hosted Checkout in live mode, from a local server, and
    cancelled it from the app. The account was the owner's Individual one,
    which cannot become the company's. No record of that trial is in the
    repository.

## Future Improvements

### When payment is switched on

This design builds none of the following. It is what the payment release
starts from.

*   **Switching on:** delete `PAYMENT=off` from the host's settings, give the
    server the company's four Razorpay settings, and change the one line
    that sets `paymentShown` so that release builds show payment.
*   **Every existing account becomes a free account with 10 documents left.**
    This needs no code, because nothing was counted and no account has paid
    time, unless an owner gave a grant. Nobody is locked.
*   **A person who already holds more than 10 documents keeps them all.**
    Every project and document opens and can be worked on as before. The
    limit applies only to adding: they may add 10 more, and an eleventh is
    refused with a way to pay beside it.
*   **Documents added before the switch count if brought in again.**
    Importing one's own exported project into another browser, or adding a
    removed file again, claims documents the server has never seen.
*   **Saved copies from this release** leave "Paid plan" and "Manage plan"
    out of a paid account's menu until the person takes the update. The
    payment release decides whether to make old copies update at once; the
    app already shows an update page when the server's answer says a copy is
    too old (`app/account/client.ts:63-67`), and the server does not send
    that answer today.
*   **A browser that stays offline** keeps unlimited use for up to 38 days
    after its last check-in.
*   **Before switching on:** check that no account holds a grant.
*   **Count the visitor's documents**
    (`docs/designs/try-before-sign-in.md`, section 9). Once the person has
    pressed "Move to my account", claim the ids the browser keeps
    (`visitor-documents`) with the existing call,
    `POST /api/v1/documents/claim`. Repeated ids are free on the server, so a
    retry is safe. Decide three things first, since the server counts no
    further than 10 (`server/claim.ts`): are all projects kept when the
    visitor's 3 go past 10? Which account gets the ids if several people sign
    in on one browser? Is it intended that someone who signed in during the
    beta has 10 left, and someone later has 7?
*   **Change the visitor's sign-in dialog**, which says "Sign in to use the app freely
    during the beta." (`app/account/SignInDialog.tsx`).
*   **Mend Back from Razorpay's page.** Chrome may bring back the page as it
    was left for payment, with the open project closed but still drawn: it
    does not answer until it is reloaded. Found on 2027-01-01 while the same
    fault was mended for a visitor's trip to Google, by reloading the page
    when the browser says it brought it back
    (`app/account/AccountGate.tsx:useReloadOnceBroughtBack`).
*   **To decide then:** how and when people are told; what people who cannot
    pay in rupees get.

### Other

*   **The Terms and Privacy links**, as its own small change before launch.
*   **The landing page's wording**, before launch.
*   **A paid plan's last day reads one day late in a browser east of India**
    (issue 145, item 25), with the payment release.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Build order

Two slices, each a pull request with its tests written first. Each leaves
`pnpm test` passing.

1.  **S1, the switch and the rule.** The server's setting and its behaviour
    with payment off, the app's constant and the one place that reads it,
    the new server tests, and the payment-off browser run with its one test.
    After it, U1 to U5 hold.
2.  **S2, the documents.** `server/README.md`, `.env.example`, `app/README.md`,
    the root `README.md`, and pointer lines in the two existing designs.

S2 follows S1 and touches no file S1 touches.

### Target Files to Create/Modify

#### Server

#### 1. `server/config.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the server's settings.
*   **Proposed Changes**: `Config.razorpay` becomes
    `RazorpaySettings | undefined`. The old `required` list is split into
    `serverRequired` and `razorpayRequired`, the four Razorpay names. The
    first thing `readConfig` (line 148) does is call a new function,
    `readPaymentOff` (lines 139-146), which reads `PAYMENT` in this order:
    1.  A value that is neither blank nor `off` throws
        `SettingsError(["PAYMENT"], "Not a value for PAYMENT (off, or leave it out)")`.
    2.  With `off`: if any of the six Razorpay settings is not blank, throw
        `SettingsError(thoseNames, "Set together with PAYMENT=off")`.
        Otherwise payment is off.
    3.  Blank: payment is on.

    `readConfig` then calls `missing` with `serverRequired` alone when
    payment is off, and with both lists when it is on, and leaves
    `razorpay` undefined when payment is off. The rest of the old body of
    `readConfig` moved unchanged into a new function, `readServerConfig`
    (line 155), so that the file passes `fallow`'s complexity check; with
    payment on, the settings are read in the same order as before. The
    existing class appends the names and its note on where settings come
    from. `readRazorpayAccess` and `readRazorpayPlanId`, which the `account`
    command uses, do not change.

#### 2. `server/config.test.ts` (Modify) — S1

*   **Type / Scope**: Unit test.
*   **Proposed Changes**: Line 72 changes from `.razorpay.keyId` to
    `.razorpay?.keyId`, since the type can now be undefined. Line 91, the
    "Missing settings" message for an empty set of settings, stays as it is.
    Add the five new cases of section 5.

#### 3. `server/app.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the application's wiring.
*   **Proposed Changes**: In `api()` (lines 30-46), `settings` is the name
    the function gives `config.razorpay`. When it is undefined: make no
    Razorpay client, give `accountRoutes` its settings with
    `razorpay: undefined`, call `claimRoutes` with `true` as its fifth
    argument, and mount neither `/v1/billing` nor `/v1/razorpay`. Otherwise
    as today, with `false` as `claimRoutes`' fifth argument.

#### 4. `server/app.test.ts` (Modify) — S1

*   **Type / Scope**: Unit test.
*   **Proposed Changes**: Add one case. It builds the application from the
    same `Config` the file's other cases build (at line 47 the object's
    `razorpay` property), with that property set to undefined, and expects
    404 `{"error":"not-found"}` from `GET /api/v1/billing/checkout`,
    `GET /api/v1/billing/plan` and `POST /api/v1/razorpay/webhook`. The
    webhook route answers only POST (`server/razorpayWebhook.ts:51`), so a
    GET would get 404 with payment on too.

#### 5. `server/index.ts` (Modify) — S1

*   **Type / Scope**: The server's entry point.
*   **Proposed Changes**: `stopSweeping` (line 13) is the function
    `startSweeping` returns when `config.razorpay` is defined. Otherwise it
    is a function that does nothing, and the file logs S-U1 once with
    `console.log`. The stop-signal handler below it does not change.

#### 6. `server/account.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the check-in route.
*   **Proposed Changes**: `AccountSettings.razorpay` becomes
    `RazorpayClient | undefined`. When it is undefined the route skips
    `syncWhenDue`, `stateOf` and the `state` event, and answers
    `{ id, state: "paid", email, record }` with the record from
    `issueOpenRecord`. With a client, the route is as today.

#### 7. `server/account.test.ts` (Modify) — S1

*   **Type / Scope**: Unit test.
*   **Proposed Changes**: Add the payment-off case of section 5. It starts
    its own test server with `startTestServer({ paymentOff: true })` and
    stops it when the test ends, as the file's other tests do with theirs.

#### 8. `server/record.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the signed record.
*   **Proposed Changes**: Add `issueOpenRecord(db, key, accountId, now)`, for
    the record of an account while payment is off. It signs the claims of
    section 2 exactly as `issueRecord` signs its own (lines 47-51), and logs
    the same `record` event with the record's `state`, `paid`.
    `issueRecord` and `claimsOf` do not change.

#### 9. `server/record.test.ts` (Modify) — S1

*   **Type / Scope**: Unit test.
*   **Proposed Changes**: Add: `issueOpenRecord` gives `state: "paid"`,
    `good_until` and `paid_until` of now plus 38 days, `charge_failed` false
    and `will_not_renew` false, signed with the given key.

#### 10. `server/claim.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the claim route.
*   **Proposed Changes**: `claimRoutes` takes a fifth argument,
    `paymentOff: boolean`. When it is true the route answers straight after
    the check of the request's body, before `stateOf` is called:
    `{ granted: claim.ids, remaining: remainingOf(db, id) }`, with nothing
    written to `counted`.

#### 11. `server/claim.test.ts` (Modify) — S1

*   **Type / Scope**: Unit test.
*   **Proposed Changes**: Add the two payment-off cases of section 5, each on
    its own test server started with `paymentOff: true`.

#### 12. `server/testing.ts` (Modify) — S1

*   **Type / Scope**: Test helper; starts a server for the unit tests.
*   **Proposed Changes**: `TestServerOptions` gains `paymentOff?: boolean`.
    When true, `config.razorpay` is undefined; the Razorpay stand-in is
    still started, so a test can show that nothing called it. The default
    stays payment on (line 105).

#### App

#### 13. `app/account/client.ts` (Modify) — S1

*   **Type / Scope**: TypeScript module; the app's account calls and the
    constants its sentences use.
*   **Proposed Changes**: Add `paymentShown`, exactly as section 3 quotes
    it, beside the file's other constants (`freeDocuments`, `grace`). It
    reads `import.meta.env?.MODE`, with a question mark, for the reason
    section 3 gives.

#### 14. `app/account/AccountMenu.tsx` (Modify) — S1

*   **Type / Scope**: React component.
*   **Proposed Changes**: The plan line (line 38) and the plan action (line
    39) render when `paymentShown || account.state !== "paid"`. Nothing else
    changes; `PlanDialog` (lines 42-50) opens only from the plan action.

#### Tests

#### 15. `playwright.config.ts` (Modify) — S1

*   **Type / Scope**: Playwright configuration, the main run.
*   **Proposed Changes**: Add a `testIgnore` of `signup.spec.ts`, so the main
    run, which has payment on, does not pick the payment-off test up. Export
    the four address settings its server gets (`HOST`, `PORT`, `APP_DIR`,
    `PUBLIC_URL`, today written inline at line 15) as one object, so the
    payment-off configuration can use the same ones.

#### 16. `playwright.signup.config.ts` (Create) — S1

*   **Type / Scope**: Playwright configuration, the payment-off browser run.
*   **Proposed Changes**: The same shape as the main configuration:
    *   `testDir` `tests/e2e`; `testMatch` `signup.spec.ts`; `outputDir`
        `test-results-signup/`.
    *   `use`: the main run's `baseURL`, `channel` and
        `serviceWorkers: "block"`, and no `storageState`, since its test
        starts signed out.
    *   `globalSetup` `tests/e2e/setup.signup.ts`; `globalTeardown` the main
        run's, `tests/e2e/coverage.ts`.
    *   `webServer`: the main configuration's `command` and `url`, with an
        `env` built from the exported address settings, `signupSettings`
        from `tests/e2e/account.ts`, and `VITE_PAYMENT: "off"`, which the
        build inside `command` reads.

#### 17. `tests/e2e/account.ts` (Modify) — S1

*   **Type / Scope**: Test helpers.
*   **Proposed Changes**: A new export, `signupSettings`: `accountSettings`
    (lines 40-55) with its six Razorpay entries set to the empty text and
    `PAYMENT: "off"` added. Setting them to empty, not leaving them out,
    means a Razorpay setting in a developer's own shell cannot stop the
    server with S-U2. The header comment (lines 1-4) gains one sentence on
    the payment-off browser run.

#### 18. `tests/e2e/setup.signup.ts` (Create) — S1

*   **Type / Scope**: Global set-up for the payment-off browser run.
*   **Proposed Changes**: Starts the sign-in stand-in, the fake sign-in
    provider the browser tests use, and returns the function that stops it.
    It starts no Razorpay stand-in, signs nobody in and gives no grant.
    Playwright finds it by the path in entry 16, as it finds the main run's
    `setup.ts`.

#### 19. `tests/e2e/setup.ts` (Modify) — S1

*   **Type / Scope**: Global set-up for the main run.
*   **Proposed Changes**: Delete `test-results-signup/` before anything else,
    so a main run on its own never merges coverage counts left by an older
    payment-off browser run.

#### 20. `tests/e2e/signup.spec.ts` (Create) — S1

*   **Type / Scope**: Browser test.
*   **Proposed Changes**: The one test of section 5, using the `test`
    exported by `tests/e2e/coverage.ts`. In order:
    1.  Make an identity with `newIdentity("email")` and sign in with
        `signInAs`.
    2.  Read the account's id with `accountIdOf`, and open the app with
        `openApp(page, "/", { account: id })`, so the test's settings go to
        that account and no real model is fetched.
    3.  On the projects page, give "Choose files" these 11 files from
        `tests/e2e/app.ts`: `twoPagePdf`, `oneWordPdf`, `crossPagePdf`,
        `tablePdf`, `longPdf`, `tjStringsPdf`, `rotatedCroppedPdf`,
        `letterA`, `letterB`, `logoA`, `logoB`. If the app refuses one of
        them when it is added, replace it with another fixture that the
        existing tests add without a refusal; the test needs 11 documents,
        not these 11.
    4.  Expect `documentButtons(page)` to have 11 entries.
    5.  Open the account menu with `accountButton`. Expect the identity's
        address and "Sign out", and no match for `/\b(plan|Upgrade|Manage)\b/i`
        in the menu's text.
    6.  Expect `countedFor(identity.email)` to be 0.

#### 21. `tests/e2e/coverage.ts` (Modify) — S1

*   **Type / Scope**: Coverage merge at the end of a browser run.
*   **Proposed Changes**: The merge reads the per-test `coverage.json` files
    under both `test-results/` and `test-results-signup/`, so the file the
    audit reads holds both runs after the second one ends.

#### Configuration

#### 22. `package.json` (Modify) — S1

*   **Type / Scope**: Scripts.
*   **Proposed Changes**: `test:coverage` does not change, so
    `pnpm test:coverage <filter>` works as documented
    (`tools/packs/README.md:52`). A new script, `test:signup`, is
    `COVERAGE=1 playwright test -c playwright.signup.config.ts`. In `test`,
    `pnpm test:signup` goes after `pnpm test:coverage` and before
    `fallow audit`. The order matters: each run's teardown writes the merged
    coverage file, and only the second run's holds both, so the audit must
    come after it.

#### 23. `.gitignore` (Modify) — S1

*   **Type / Scope**: Ignore rules.
*   **Proposed Changes**: Add `test-results-signup/`.

#### Documents

#### 24. `server/README.md` (Modify) — S2

*   **Type / Scope**: Documentation.
*   **Proposed Changes**:
    *   "Files" (lines 21-33): `index.ts` starts the sweep unless payment is
        off; `config.ts` reads `PAYMENT`; `account.ts` and `record.ts` gain
        their payment-off answers.
    *   "Settings" (the table from line 102): a `PAYMENT` row, and "required
        unless `PAYMENT=off`" on the four Razorpay rows.
    *   "Payment": one paragraph on the server with payment off.
    *   "The account command" (after line 449): the rule that only `show`
        and `delete` are used while payment is off, and why.
    *   "Running it" (lines 483-487): the payment-off browser run.
    *   "Before launch", "Keys and secrets" (line 586): the item at lines
        592-594 is split. Its Razorpay parts (the live key's secret, the
        webhook's secret, and `RAZORPAY_API_BASE` and
        `RAZORPAY_CHECKOUT_URL` not being set) move to the payment release.
        The rest stays for this release: the session secret, the Auth0
        client secret, the bucket's keys, and `OIDC_ALLOW_HTTP` not set.
    *   "Before launch", "Razorpay, live mode" (lines 627-669): the whole
        block is headed "For the payment release", with one line saying
        that none of it is done while `PAYMENT=off`. This includes the
        restore drill's `pnpm account sync --all` (lines 664-665) and the
        grant read in India's time zone (lines 666-668).
    *   "Before launch", "The service worker and releases" (lines 682-683):
        "a free account opens its projects offline and cannot add" moves to
        the payment release; "a paid account opens offline" stays, reworded
        for an account with payment off.
    *   "Before launch", a new block "This release": the Rollout and
        Rollback lines, and the table of checks by hand from section 5.

#### 25. `.env.example` (Modify) — S2

*   **Type / Scope**: Example configuration.
*   **Proposed Changes**: Lines 39-42 stay. A commented `# PAYMENT=off` is
    added above them, with two lines: it is set without any Razorpay line,
    and on a host with payment off the four lines below are deleted, not
    left with their placeholder values.

#### 26. `app/README.md` (Modify) — S2

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: The entry for `account/client.ts` (line 197) gains
    `paymentShown` and the builds that show payment. The entry that lists
    `AccountMenu` (line 210) gains one sentence: a paid account's plan line
    and plan action are left out when payment is hidden.

#### 27. `README.md` (Modify) — S2

*   **Type / Scope**: The repository's own notes.
*   **Proposed Changes**: The `playwright.config.ts` entry (lines 80-86)
    gains the payment-off browser run: its configuration, what it builds and
    starts, and that `pnpm test` runs it after the main run.

#### 28. `docs/designs/sign-up-only.md` (Create) — before S1

*   **Type / Scope**: Design document.
*   **Proposed Changes**: This document.

#### 29. `docs/designs/accounts-and-offline.md` (Modify) — S2

*   **Type / Scope**: Design document.
*   **Proposed Changes**: Goals G3 and G12 each gain one line pointing here
    for the server with payment off.

#### 30. `docs/designs/payments-razorpay.md` (Modify) — S2

*   **Type / Scope**: Design document.
*   **Proposed Changes**: Section 10 (settings) gains one line: the four are
    required unless `PAYMENT=off`, with a pointer here. "Before launch" gains
    one line: the list is for the payment release.

### Verification Plan

`fallow` is the repo's code-health tool. `fallow architecture --boundaries`
checks which folders may import which, and `fallow audit` scores changed code
for complexity and for how much of it the tests run.

*   **Compilation/Build**: `pnpm build` and `pnpm build:server`, run by hand
    once for each slice. `pnpm test` does not make a release build; its
    browser runs build in the mode `e2e`.
*   **Unit Tests**: `vitest run --coverage`. The server's tests sit beside
    its code, and this change adds cases to five of them.
*   **Static Analysis & Linting**: `pnpm typecheck`;
    `pnpm exec fallow architecture --boundaries`; `pnpm exec fallow audit`.
*   **Test Coverage Requirement**: `fallow audit` passes. The hidden branch
    of `AccountMenu.tsx` is run by the payment-off browser run, and the new
    server branches by their unit tests.
*   **E2E/Integration**: `pnpm test:coverage`, then `pnpm test:signup`.
    `pnpm test` runs the typecheck, the two `fallow` checks, the unit tests
    and both browser runs in order.
*   **The real suite** (`pnpm test:real`, the payment journeys against
    Razorpay's Test Mode) is not part of `pnpm test`. It is run once after
    S1, since S1 changes files it builds from.
*   **By hand**: the table in section 5, on the real host before it is
    public.

--------------------------------------------------------------------------------

*Drafted with EGM*
