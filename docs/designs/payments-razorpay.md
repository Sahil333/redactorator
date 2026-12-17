# Payments with Razorpay

*   **Author:** Sahil Chaddha
*   **Status:** Proposed; every recommendation accepted by the owner on 2026-12-14 (Open Questions)
*   **Date:** 2026-12-14

--------------------------------------------------------------------------------

## Overview

LocalGuard AI (the repo's Redactorator) is sold as one monthly plan, with 10
free documents first. Phase 8 built accounts, payment and offline use from
`docs/designs/accounts-and-offline.md`, and built payment on Stripe. That
design stays the design for accounts, the free allowance, the signed record,
the service worker and the account folders. This document replaces only its
payment parts: the provider, how a person pays and comes back, how the server
learns what has been paid, how a plan is managed and cancelled, and the tests
and commands that go with them.

**Why Stripe is replaced.** The business is registered in India. Stripe does
not open new accounts for Indian businesses: its support page says they "are
not able to sign up for a new Stripe account through our website", with no
date given (E55). The code was built against a Stripe sandbox registered in the
United States, which the business cannot take live. On 2026-12-14 the owner
chose Razorpay, used directly, with the business as the seller, after a
comparison of the gateways authorised by the Reserve Bank of India (RBI) and
after checks in a Razorpay test account the same day.

**What changes for a user.**

*   They pay in rupees, by an Indian card, UPI AutoPay or a bank mandate, on
    Razorpay's pages, and come back to the same tab of the app.
*   "Manage plan" opens a small panel in the app, not a provider's portal. It
    shows when the plan renews and the payments made, and offers "Change how
    you pay" (on Razorpay's page, in a new tab) and "Cancel plan".
*   Cancelling stops the plan at once and keeps the time already paid for.
*   Razorpay's page asks for their phone number and email address. Razorpay
    keeps both with the payment.

**What does not change.** 10 free documents ever; a paid account is
unlimited; access is lost 7 days after the paid time ends; a lapsed account
sees only the pay page and never returns to free. The app's own pages load no
script from a payment provider. No document, text or finding leaves the
browser, and the server sends Razorpay nothing about a person but a random
account id. Messages go to the app's notification area.

**Terms used in this document.**

*   A **plan** is Razorpay's price template: an amount, one currency and a
    period (monthly here).
*   A **subscription** ties one paying person to a plan. Our server creates it;
    the person then makes a first payment, which Razorpay calls the
    *authorisation payment*.
*   A **mandate** is the person's standing permission to be charged again: a
    card's standing instruction, a UPI AutoPay mandate, or an eMandate on a
    bank account. The authorisation payment sets it up.
*   An **invoice** is Razorpay's record of one period's charge. A **payment**
    is one attempt to pay it.
*   **Hosted Checkout** is a Razorpay page reached by an ordinary HTML form
    that posts to `https://api.razorpay.com/v1/checkout/embedded`. It needs no
    Razorpay script on the page that holds the form.
*   **`short_url`** is the link Razorpay returns with a new subscription. It
    opens Razorpay's own page for that subscription.
*   **Paid-until**, the **lock date** (paid-until plus 7 days), the **record**
    and the **check-in** are as `accounts-and-offline.md` defines them.
*   **[last day paid]**, in the sentences the app shows, is the day of
    paid-until minus one second, since a paid period, and a grant, ends at
    midnight IST (Q13): "paid until the end of 13 January 2027".
*   A **live subscription** is one that can still charge: its status is
    `authenticated`, `active`, `pending`, `halted` or `paused`, or it is
    `created` with an invoice already paid, which Razorpay shows for a few
    seconds after the first payment (E57). Any other `created` one has not
    been paid yet; `cancelled`, `completed` and `expired` have ended.
*   The **hand-off page** is the one page of our server that is not the app:
    it holds the form that posts the person on to Hosted Checkout (section 1).
    The **pay page** is, as in AO, the app's page for a lapsed account, with
    "Pay for the plan".
*   The **account's queue** runs one account's syncs and payment steps one
    after another (section 1). It has nothing to do with the lock date.
*   **Section N** means section N of this document's Technical Plan; "AO
    section N" means one of `accounts-and-offline.md`'s.
*   **IST** is India Standard Time, UTC+05:30.
*   **E1** to **E65** name the facts in the appendix "Evidence", each with its
    source and whether it is confirmed. **Observed** means seen in the
    business's Razorpay test account on 2026-12-14; **documented** means the
    named body's own publication says so (Razorpay's documentation, unless
    another is named).

Three roles are named. The *owner* owns the product. The *drafter* wrote this
document. The *builder* is whoever builds a slice from it.

## The Problem

1.  **Nobody can pay.** The payment code calls Stripe, which the business
    cannot use.
2.  **Razorpay has no page that returns the customer after paying, as
    documented for subscriptions.** The subscription's own page (`short_url`)
    keeps the customer on Razorpay's site after payment, and Create
    Subscription refuses every return address (E9). Razorpay documents a way
    back only through its script in a page of the merchant's, which the owner
    rules out for the app's pages.
3.  **Razorpay's subscription dates run ahead of payment.** A subscription's
    `current_start` and `current_end` move forward even when a renewal fails,
    and the next period's invoice carries its dates before it is paid (E13).
    The server must not take paid time from either.
4.  **Razorpay does not end a subscription that stops paying.** Its documented
    end state is `halted`, never cancelled (E25), and in the test account a
    failed card renewal left the subscription `active` (E23). The 7-day rule
    must be enforced by our server.
5.  **There is no portal.** Changing how one pays, cancelling and finding an
    invoice must be offered by the app, using what Razorpay provides.
6.  **Razorpay keeps what its page collects.** The phone number and email
    address a person types on Razorpay's page stay on the subscription, its
    invoices and payments, and no call removes them (E34).
7.  **Renewals cannot be tested end to end against Razorpay.** Its test mode
    has no clock, cannot fail a card renewal on purpose, cannot complete a UPI
    renewal, and will not send events to a developer's machine (E22, E23,
    E24, E32).
8.  **Customers abroad cannot pay yet.** The test account refuses plans in
    dollars and pounds and refuses foreign cards (E26).

The proposed solution has seven parts:

*   a hand-off page served by our server that posts the person on to Razorpay's
    Hosted Checkout, and a return address that needs no session cookie;
*   one function that rebuilds paid time from paid, unrefunded invoices of the
    subscriptions the server itself created;
*   the server's own clock for failures and the lock, with an hourly sweep
    that cancels what Razorpay would leave running;
*   a "Your plan" panel in the app, with cancelling done at once;
*   Razorpay's events as a hint to read again, never as the only source;
*   a stand-in for Razorpay in the everyday tests, and a real suite against
    the test account for what it can show;
*   a design for dollars and pounds that is not built until Razorpay shows a
    dollar plan working.

## Goals

Each goal is something a test or the owner can check. Where each is met is
listed in "Goals, journeys, plan and tests" at the end of the Technical Plan.

*   **G1. No provider script in our pages.** The app's pages load no script
    from Razorpay or anyone else. The one page of ours that is not the app,
    the hand-off page, loads one script from our own origin and posts one form to
    Razorpay. Razorpay is reached only by page navigations and that form.
*   **G2. Paying for the first time.** A free or lapsed account pays the rupee
    plan by card or UPI on Razorpay's Hosted Checkout and comes back to the
    same tab of the app, as paid, without waiting for an event from Razorpay.
    The project that was open opens again.
*   **G3. The return trusts nothing it is sent.** The return address works
    without the session cookie. Paid time comes only from what the server
    reads from Razorpay with its own key. A forged, replayed or unsigned post
    to it changes no account.
*   **G4. Every way back says what happened.** After paying, after a payment
    that is still being confirmed, after a failed payment, and after the
    person left Razorpay's page, the app says which, in the notification area
    (or on the pay page for a lapsed account).
*   **G5. Paid time is paid time.** Paid-until is the latest `billing_end` of
    the account's paid invoices whose payment is not fully refunded, or of a
    grant. A subscription's own dates never move it.
*   **G6. One live subscription per account.** Asking to pay twice reuses the
    unfinished subscription or sends the person back to the app. A second live
    subscription, if one is ever found, is cancelled by the server.
*   **G7. The lock is judged by our clock.** Within an hour after an account's
    lock date, the server cancels any subscription it still has live, whether
    or not the person opens the app. The 7 days, the warnings and the full
    lock of `accounts-and-offline.md` are unchanged.
*   **G8. The plan is managed in the app.** A paying person can see when the
    plan renews and the payments made, change how they pay, and cancel. A
    cancel takes effect at once and keeps the time already paid for.
*   **G9. Events help, but nothing waits on them.** Every journey in this
    document passes with no event delivered.
*   **G10. Razorpay learns no more than it must.** The server sends Razorpay a
    plan id, fixed words, numbers and the random account id, and never an
    email address or a name. The list of what leaves the browser (section 8)
    stays complete, and the network test fails on anything not on it.
*   **G11. Tested without the owner's live account.** The everyday suite runs
    against a stand-in for Razorpay, with no network, and covers renewals,
    failures, the lock, a charge that takes minutes to settle and Razorpay's
    rate limit. The real suite pays, comes back, cancels and refunds against
    the test account.
*   **G12. Dollars and pounds are designed for.** Each subscription records
    its plan and each payment its currency, so a plan per currency can be
    added later by settings and a choice of currency in the app.
*   **G13. The owner can answer a support question and recover.** For any
    account the owner can see its subscriptions and their states, read them
    again from Razorpay, and, after a database restore, find again the
    subscriptions the server had lost.

## Non-Goals

*   **A merchant of record.** The business is the seller and keeps its tax
    duties (owner's decision, 2026-12-14).
*   **A provider's script in the app.** Neither Razorpay's `checkout.js` nor
    its Subscription Button runs in the app's pages.
*   **Reopening the lock.** The full lock of a lapsed account, confirmed by the
    owner four times, is not revisited.
*   **Dollars and pounds now.** Designed in section 12; built only after
    Razorpay activates international payments and a dollar plan is shown to
    work (open question Q2).
*   **Tax.** GST on Indian sales, VAT and sales tax abroad, and tax invoices
    are the owner's and the accountant's (Before launch).
*   **Refunds made by the server.** The owner refunds in Razorpay's dashboard.
    The server only notices a refund (section 3).
*   **Razorpay's "cancel at the end of the cycle".** Not used (alternative A8).
*   **Pausing a plan, changing the price of a live subscription, or more than
    one plan per currency.**
*   **Erasing a person's details at Razorpay by ourselves.** No call does it
    (E34); the owner asks Razorpay's support (section 9).
*   **Stopping a determined user.** As in `accounts-and-offline.md`.

## Departures from the existing design, the PRD and the HLD

The owner decides each and edits the live documents (`docs/PRD.md`,
`docs/HLD.md`, `docs/Implementation-Plan.md`). "AO" is
`docs/designs/accounts-and-offline.md`.

| Item | What it says | What this design does |
| --- | --- | --- |
| AO goal G5; HLD "Upgrade and billing" | $15 a month through Stripe's hosted Checkout; card change and cancel on Stripe's portal | A rupee plan (price open, Q4) through Razorpay's Hosted Checkout; "Change payment method" on Razorpay's subscription page; cancel in the app, at once |
| AO goal G9; AO section 12 | The only requests to other origins are navigations to the sign-in and payment pages | Kept. Added: one page of ours, the hand-off page, that posts a form to Razorpay; two new account calls (`billing/plan`, `billing/cancel`); navigations in a new tab to Razorpay's pages |
| AO section 2, "Security headers in one place", and `securityHeaders` in `server/headers.ts` | The policy's text does not change; it holds `form-action 'none'` on every response | The hand-off page alone has `form-action` set to Razorpay's checkout origin |
| AO section 2, stack table; AO A26 | `stripe` library; the owner chose libraries over hand-written code | No library: plain HTTPS calls (section 10). The owner decided this on 2026-12-14 (Q15), departing from the choice of libraries in AO A26 |
| AO section 2, routes | `billing/checkout` redirects; `billing/return` is a GET; `billing/portal`; `stripe/webhook` | `billing/checkout` answers the hand-off page; `billing/return/<subscription>` is a POST from Razorpay; `billing/cancelled/<subscription>`; no portal; `razorpay/webhook`; and `billing/pay.js`, `billing/payment-method`, `billing/plan`, `billing/cancel` and `billing/invoice/<id>` (sections 1, 2 and 5) |
| AO section 3 | `accounts.stripe_customer` keys an account's payments | A new table of the subscriptions the server created. The column stays, unused (the migration rule only adds) |
| AO section 7 | Stripe retries for a week and cancels; cancel at the period's end in the portal | Our server cancels at the lock date; cancelling is at once |
| AO section 7, "Not built: automatic handling of refunds" | The owner ends paid time by command | A full refund found by a sync ends that period at its start (section 3); `account end` stays for ending everything at once |
| AO section 7, "A missed event" | The check-in syncs between paid-until and the lock date | Also while a checkout is in progress; and an hourly sweep (section 4) |
| AO section 11 | Stripe stand-in; real suite on a Stripe test clock with Stripe's tool forwarding events | Razorpay stand-in; the real suite has no clock and no events; renewals are checked by hand |
| AO section 13 | `end` and `delete` call Stripe | They call Razorpay; `delete` cannot delete the person at Razorpay; new `sync` command |
| AO Non-goal "Tax handling" | Sells through Stripe directly | Sells through Razorpay directly |
| PRD ACC-7 | Upgrade, change card, invoices and cancel on a hosted billing page | Upgrade on Razorpay's page; change how you pay on Razorpay's subscription page; invoices and cancel in the app's "Your plan" panel |
| PRD ACC-3 | Billing calls carry no document data | Kept |
| HLD "Accounts, plans and billing" table | Stripe holds payment details; the Accounts API keeps "Stripe customer id" | Razorpay holds payment details and the person's phone and email; the server keeps subscription ids |
| HLD "Billing" row (Stripe Billing: Checkout, portal, webhooks) | Stripe Billing | Razorpay Subscriptions, Hosted Checkout, webhooks; no portal |
| Implementation Plan, "After the MVP (v1)" | "Stripe billing and the paid plan" | Razorpay billing and the paid plan |

## Open Questions

On 2026-12-14 the owner accepted every recommendation of this document
("I agree with all the recommendations in PR 151 with the required additions
on issue 145"). The questions keep their numbers so that every reference to
them still holds. Nine are now decisions. The other nine cannot be settled by
a decision: each waits on Razorpay's support, a check in the test account,
the accountant or the real host, and each says how it is settled. "Ask
support" means a question in the owner's message to Razorpay's support, which
now has twelve questions; each is named here by its topic.

### Decided by the owner on 2026-12-14

*   **Q5. Razorpay's own emails and text messages to the customer: on, once
    the owner has read them.** Each subscription is created with
    `customer_notify` true or false. When true, Razorpay sends the customer
    messages when a charge succeeds, when it fails (with a link to update the
    card), when the subscription is halted or cancelled, and others (E38).
    They give the customer a receipt and a failure notice by email, which the
    app has no way to send. The owner first reads each message Razorpay would
    send, in test mode, and checks that none contradicts the app (for example
    a "halted" message that does not mention our 7 days); until then the
    server sends `false`, and from then `true` (issue 145, item 22). The
    checkout's own one-time codes go to the phone number whatever this
    setting is (E35).
*   **Q11. A partial refund keeps its period.** A full refund ends its period
    (section 3); a partial one changes nothing, since the owner gives one as
    goodwill without ending the plan.
*   **Q12. "We can't confirm your renewal" shows from 2 days after
    paid-until.** Until now it showed as soon as paid-until passed. A UPI
    renewal completes by 9 PM IST on the debit day and may slip to the next
    day; an eMandate takes one to two days (E48). "Your payment failed" still
    shows as soon as the server knows of a failure.
*   **Q13. The app names the last day paid for.** A paid period's
    `billing_end` falls at midnight IST (E11, E12), so paid-until falls at the
    very start of a day: "Your plan ends on 14 January 2027" would mean the
    plan ended as 14 January began. The app writes "paid until the end of
    13 January 2027": the day of paid-until minus one second, in the
    browser's own time zone, as the app writes dates today. A grant ends
    at midnight IST too, as the day after its last day begins (corrected
    in R5: it ended at the last second of its day in UTC, which a browser
    in India read as the day after; section 9). The lock
    date ("before [lock date]", "on [lock date]") is not changed: the lock
    falls at the start of that day. The sentences this changes are S3, S8,
    S20, S21, S30, S32 and S34 (see "Every user-facing sentence").
*   **Q14. Customers abroad are no longer told before they leave the app
    (reversed by the owner on 2026-12-16).** At first S33, "Payment is in
    Indian rupees, by an Indian card, UPI or bank mandate.", showed on the pay
    page, in "Your plan", and in the free documents' note beside "Upgrade".
    After testing the app the owner removed it from everywhere: "At random
    places isn't right. Let's just remove this from everywhere." A customer
    abroad now meets only Razorpay's own refusal of their card on its page,
    "International cards are not supported" (E26), and comes back as after
    any failed payment (CUJ 3) or "Cancel Payment" (CUJ 4).
*   **Q15. Plain HTTPS calls, not Razorpay's library.** Section 10 gives the
    reasons. This departs from the owner's earlier choice of libraries over
    hand-written code (AO A26), and is recorded under Departures.
*   **Q16. The two new account calls are approved:**
    `GET /api/v1/billing/plan` and `POST /api/v1/billing/cancel`, which carry
    the session cookie, the `Origin` header and nothing else (section 8).
    `AGENTS.md` asks for approval before a new outbound request; this is it.
*   **Q17. `account sync --all` is built.** Issue 145, item 7, asked whether a
    command that syncs every account is wanted. It is, and it also finds again
    the subscriptions a restored database lost (section 9).
*   **Q18. The return waits as designed:** up to 3 reads, 2 seconds apart
    (about 4 to 6 seconds with the reads themselves), before it sends the
    person on as "still confirming" (section 2). It is measured on the real
    host and changed there if needed.

### Decided by the owner on 2026-12-15, after slice R3

The questions slice R3 raised in its pull request (PR 155), answered "Yes,
all of it":

*   **A failing sweep in `account show`: yes, in slice R5**, with the owner's
    other tools (entry 11). Until then a failing sync of the sweep is a line
    in the server's log at every pass (section 4). Built in R5, "recorded
    once per run of failures, not once per pass" (owner, 2026-12-15):
    section 9.
*   **The settling timer stops after 3 reads.** For one unsettled renewal
    charge the server reads the account again 7 minutes after the sync that
    found it, at most 3 times in a row; if the payment is still `created`
    after the third, the timer stops and the hourly sweep carries on. Any
    other trigger may start a new run of 3 (section 3).
*   **A lapsed account's checkout in progress is not cancelled** by the lapse
    cancel, as R3 built it (section 3).
*   **Background syncs log their failures.** The check-in's sync after its
    answer and the settling timer's sync each write one line to the server's
    log when they fail, in the sweep's form: the time, what ran, the
    account's id and the error's message (sections 3 and 4). R3 logs every
    check-in sync that fails, since the first two rows' syncs also run on
    after the answer once their 5 seconds have passed.

### Decided by the owner on 2026-12-15, on slice R4's questions (PR 158)

*   **Cancelling keeps the panel open.** "'Cancel plan' shall keep the panel
    open with cancel button showing a loading circular icon and disabled."
    After the cancel question is answered, "Your plan" stays open; "Cancel
    plan" is disabled and shows the app's turning icon (still with reduced
    motion) and `aria-busy`, and "Change payment method" and "Close" are
    disabled, until our server answers. Escape and a click outside do
    nothing meanwhile, so a cancel never fails unseen. Then the panel shows
    the plan with nothing live and the notice S34, or S31 (section 5). No
    words were added for a screen reader: the button keeps its name and is
    announced busy and disabled.
*   **A grant that ends 10 years or more ahead:** "Pay for the plan" is shown
    disabled, not hidden, when paid-until is more than 9 years ahead, a
    margin under Razorpay's limit (E64). "Ideally such a grant will never
    happen. We plan to give a grant of at most 2 months." No new sentence.
    Checkout's answer for a refused start stays as the last line of defence.
    A granted person sees until when the grant runs in "Your plan" (S21).
*   **The ₹5 is explained before the person leaves:** S35, beside "Pay for
    the plan" and above S33, only when paying now makes a subscription that
    starts later (paid time remains, as after a cancel or on a grant). Not
    in the 7 days after paid-until, not on the pay page, not beside a free
    account's "Upgrade". The ₹5 was seen returned for a card and for UPI
    (E63).
*   **A grant given after someone paid again:** `account grant` warns the
    owner when the account has a live subscription, since Razorpay still
    charges on its own date. Built in slice R5 (entry 11; section 9).
*   **S33 in "Your plan" beside "Pay for the plan" only:** accepted as built (and removed from everywhere on 2026-12-16, below).
*   **A grant followed by a live subscription renews.** Raised while
    building the answers above: the record said a grant that ends last never
    renews, so a person who paid on a grant was shown S21 and S3 ("You lose
    access…") and came back to S9 instead of S8. Decided: a grant that ends
    last counts as not renewing only while no subscription is live (section 3;
    AO section 6, corrected), whether the subscription starts after the grant
    or was already charging when it was given.

### Decided by the owner on 2026-12-16, after testing "Your plan" by hand

*   **The payments become a table** ("Improve the payment sections of the
    Manage plan panel. Something like in the screenshot."): a bordered card,
    a header row and one row per payment, with the columns "Date", "Total",
    "Status" and "Actions" (S26, section 5). The period paid for leaves the
    row; it can come back as a column if the owner asks.
*   **"Pay for the plan" in "Your plan" becomes "Resubscribe", and S35 moves
    into an "i" beside it** ("Maybe we shall change the button text to
    'Resubscribe' the plan and in an info icon show this warning."). An
    account that has never paid, a grant alone, reads "Subscribe" instead (the
    planning session's addition, for the owner to confirm). The pay page keeps
    "Pay for the plan" (S4), and the free plan "Upgrade" (S25, S35).
*   **S33 goes from everywhere** ("At random places isn't right. Let's just
    remove this from everywhere."), which reverses Q14. A customer abroad now
    meets only Razorpay's refusal on its page (CUJ 12).

### Still open

*   **Q1. Is Hosted Checkout supported for a subscription?** Razorpay
    documents Hosted Checkout for one-off orders only (E1). It worked for a
    subscription in the test account (E2), and the result was the same as
    paying on the subscription's own page. *Depends on it:* the whole of
    section 1 and section 2. *How it is settled:* the design is built on it
    now, and support is asked (the message's question on Hosted Checkout;
    issue 145, item 20). If support says it is not supported, the fallback
    is to move the hand-off page to a separate origin of the business (for
    example `pay.<the product's domain>`) that loads Razorpay's
    `checkout.js` with `subscription_id`, `callback_url` and
    `redirect: true`, which Razorpay documents for subscriptions and which
    returns the same three signed fields by the same POST (E5). The return,
    the sync and everything after are unchanged; only the hand-off page
    moves and gains Razorpay's script, on a page that is not the app's. That
    fallback still needs the owner's approval, since Razorpay's script would
    then run on a page of the business's; so this stays a question.
*   **Q2. Do dollar and pound subscriptions work once international payments
    are activated?** Today plans in USD, GBP and EUR are refused and foreign
    cards are refused (E26). Razorpay's documentation says card subscriptions
    work in its supported currencies, but also says Hosted Checkout is for
    India only (E50). *Depends on it:* section 12, and whether a second
    provider is needed for customers abroad. *How it is settled:* support is
    asked (the message's question on plans in USD and GBP); international
    payments are requested once the policy pages exist (issue 145, items 15
    and 16); then the check is repeated: a USD plan, a USD subscription paid
    through Hosted Checkout with an international test card, and one renewal.
    Section 12 is built only after that passes. If it fails, the choice is
    between a second provider for customers abroad and rupee pricing for
    everyone; that is the owner's.
*   **Q3. How does a failed renewal behave in live mode?** Razorpay documents
    retries on the three days after a failure, then `halted` (E25). In the
    test account a failed card renewal could not be produced on purpose, the
    only failures left the subscription `active`, and its dates moved on
    regardless (E13, E23). The return also carried
    `token_recurring_status=rejected`, unexplained, yet renewals worked
    (E49). *Depends on it:* section 4's rule for "the charge failed". The
    design does not depend on `pending` or `halted` appearing: it judges by
    paid invoices and our clock, and treats a failed payment as failure
    whatever the subscription's state. *How it is settled:* support is asked
    (the message's questions on simulating a failed renewal and on Hosted
    Checkout, which asks what `token_recurring_status` means), and what live
    mode does in the first month on the real host is recorded (issue 145,
    item 23).
*   **Q4. The rupee price.** ₹1,299 a month stays a placeholder. *Depends on
    it:* only the plan created in Razorpay's dashboard; the app shows no
    price, and the hand-off page takes the amount from the plan (section 1).
    *How it is settled:* the owner sets it with the accountant's answer on
    whether the price includes GST at 18% (issue 145, items 17 and 21).
*   **Q6. Paying again before paid-until. Settled by slice R4's try on
    2026-12-15: `start_at` works, so S32 is not used.** A person who cancels
    and then wants the plan back gets a new subscription. Charged at once,
    its first period would overlap the time already paid for. Razorpay
    documents a `start_at` that starts a subscription later, with a ₹5
    authorisation refunded by itself (E47). In the test account a
    subscription made with `start_at` three weeks ahead was paid through
    Hosted Checkout by card and by UPI, as the hand-off page posts it, with
    one difference: the form must send `amount` 500, the ₹5 authorisation.
    With the plan's amount Razorpay's page shows ₹1,299 and refuses the
    payment (E63). The return was signed and checked; the subscription read
    `authenticated` with no invoice at all, so nothing the sync counts as
    paid time appears before `start_at`; and the ₹5 was refunded within
    minutes (E63). Razorpay refuses a `start_at` 10 years or more ahead
    (E64). The server therefore makes the subscription with `start_at` at
    paid-until whenever paid-until is ahead (section 1). *Not proven in Test
    Mode*, which cannot wait weeks: the first charge at `start_at`, its
    invoice's `billing_start` and `billing_end`, and live mode; and an
    eMandate's authorisation, which Hosted Checkout did not offer.
*   **Q7. Does cancelling through the API revoke a UPI AutoPay mandate, and
    must "pause" be offered?** NPCI's rules require a merchant to offer a
    revoke on its own site that is sent through UPI, and to support pause
    (E44). *Depends on it:* whether the app's "Cancel plan" meets that rule
    for UPI subscribers. *How it is settled:* both are now in the message to
    support; the accountant is asked whether "support pause" binds the
    merchant or only the payment provider (issue 145, items 20 and 21).
*   **Q8. What does "Update Payment Method" do after a failed renewal?** The
    subscription's own page offers it, with a ₹5 authorisation (E21).
    Whether it also retries the unpaid invoice, and what the page shows for a
    `pending` or `halted` subscription, is not known. *Depends on it:*
    whether "Change payment method" alone can rescue a failed renewal. *How it
    is settled:* it is now in the message to support. Meanwhile the warning
    says to change how one pays, and the sync picks up any payment that
    follows, whatever brought it.
*   **Q9. Where does a customer find an invoice, and is it a tax invoice?
    The first part settled by slice R4's try on 2026-12-15: the page is
    readable, so "Invoice" links it.** Each Razorpay invoice has its own
    `short_url`. For a paid subscription invoice it opens, with no sign-in,
    a page with the seller's name and address, the invoice's number, the
    amount paid, the day paid, the plan's name and description, the totals,
    and "Download Invoice" (a PDF) and "Print Invoice"; it shows no period
    and, for the test plan, no tax lines, and "Issued to" is empty for a card
    subscription. It opens the same after the subscription is cancelled and
    after a full refund, which it does not mention (E65). Whether it meets
    India's rules for a GST invoice is still the accountant's question
    (issue 145, item 21).
*   **Q10. How soon after a signed return does the invoice read as paid in
    live mode?** In the test account it read paid when read after the return
    (E2). Renewal charges took about six minutes to settle (E22). *Depends
    on it:* how often the "still confirming" path of section 2 is seen. *How
    it is settled:* the path is built, and the time is measured on the real
    host (issue 145, item 23).

## Critical User Journeys (CUJs)

The journeys of AO that do not involve payment (sign-in, counting, offline,
folders) are unchanged.

### CUJ 1: Paying for the first time

*   **Given**: a free account that has used its 10 documents, online, with a
    project open.
*   **When**: they choose "Upgrade".
*   **Then**: the app saves and closes the project and the tab goes to our pay
    page, which at once posts them on to Razorpay's Hosted Checkout. Razorpay's
    page shows "LocalGuard AI", the amount in rupees, and asks for their phone
    number and email address, then a card or UPI. They pay, pass their bank's
    check, and Razorpay sends the tab back to us. The app opens as paid, the
    project opens again, and the notification area says "Your payment went
    through. Your plan is paid until the end of [last day paid], and then
    renews." The 11th add now works. No event
    from Razorpay was needed.

### CUJ 2: Coming back while the payment is still being confirmed

*   **Given**: CUJ 1, but when the tab comes back Razorpay does not yet show
    the invoice as paid.
*   **When**: the server has read three times, 2 seconds apart (about 4 to
    6 seconds with the reads themselves).
*   **Then**: the app opens as free, with "Razorpay has not yet confirmed your
    payment. This can take a few minutes; the app checks again by itself." The
    app checks in every 30 seconds, also after the person dismisses the
    notice. When the payment shows, the app becomes paid and the notice
    changes to "Your payment went through…", which shows even if the first
    notice was dismissed. If after 10 minutes nothing shows, the notice says
    "We could not confirm your payment yet. If you paid, your plan starts as
    soon as Razorpay confirms it; you don't need to pay again.", unless the
    first notice was dismissed, in which case nothing more is said.

### CUJ 3: Coming back after a failed payment

*   **Given**: CUJ 1, but the bank refuses the payment.
*   **When**: Razorpay sends the tab back.
*   **Then**: the app opens as free, with "Your payment did not go through.
    Try again, or pay another way." and a "Try again" action, which goes back
    to the same subscription's payment. A lapsed account sees the same
    sentence on the pay page.

### CUJ 4: Coming back after leaving the payment

*   **Given**: CUJ 1, but on Razorpay's page they choose "Cancel Payment".
*   **When**: Razorpay sends the tab back.
*   **Then**: the app opens as before, with "You left Razorpay's page before
    paying. Nothing was charged." Choosing "Upgrade" again while more than
    10 minutes of the subscription's hour remain reuses it.

### CUJ 5: A renewal

*   **Given**: a paid account, a month after paying.
*   **When**: Razorpay charges the renewal at the end of the period, and the
    charge takes some minutes to settle.
*   **Then**: the server learns of it from Razorpay's event, or from its own
    hourly sweep, or at the person's next check-in. Paid-until moves to the
    end of the new period. Until then the app works as paid. If it has not
    moved 2 days after paid-until (Q12), the app shows "We can't confirm your
    renewal. Connect before [lock date] to keep working."

### CUJ 6: A renewal that fails, through to the lock

*   **Given**: a paid account whose renewal payment fails.
*   **When**: they do nothing for 8 days.
*   **Then**: from the server's next sync, the app shows "Your payment failed.
    Change payment method before [lock date]", whose link opens Razorpay's page
    for the subscription in a new tab. Razorpay may retry on its own. If no
    payment arrives, the account is `lapsed` from the lock date (the server's
    clock). Within the hour after it, the server cancels the subscription in
    Razorpay and cancels its unpaid invoices, so nothing more can be charged
    or paid on it. The person sees only the pay page.

### CUJ 7: Paying again from the lock

*   **Given**: a lapsed account.
*   **When**: they choose "Pay for the plan" on the pay page and pay.
*   **Then**: the server makes sure no old subscription is live, creates a new
    one, and the journey continues as CUJ 1. The app opens as paid until a
    month from now.

### CUJ 8: Changing how one pays

*   **Given**: a paid account.
*   **When**: they open "Your plan" from the account menu and choose "Change
    how you pay".
*   **Then**: Razorpay's page for their subscription opens in a new tab and
    offers "Update Payment Method", which takes a ₹5 authorisation by card,
    UPI or bank mandate. Razorpay's page does not bring them back; the app's
    tab stays as it was, and they close the new tab when done.

### CUJ 9: Cancelling

*   **Given**: a paid account, paid until the 14th.
*   **When**: they open "Your plan", choose "Cancel plan", read "Cancel your
    plan? Nothing more will be charged. You can use the app until the end of
    [last day paid]. Your projects lock 7 days after that, on [lock date], unless you pay
    again." and confirm.
*   **Then**: the server cancels the subscription in Razorpay at once. The
    app says "Your plan is cancelled. It is paid until the end of [last day
    paid]." and works until the
    lock date like any plan that ends, with the warning of AO section 5 from
    7 days before paid-until. "Your plan" now offers "Resubscribe" (S25).

### CUJ 10: The owner's grant

*   **Given**: any account.
*   **When**: the owner runs `account grant`.
*   **Then**: as AO CUJ 9. A grant and a subscription can overlap; paid-until
    is the later of the two. "Your plan" shows the end date and "Subscribe"
    (S25; "Resubscribe" for an account that has paid before).

### CUJ 11: The owner's refund and delete

*   **Given**: a paid account that asks for its money back and then for its
    account to be deleted.
*   **When**: the owner refunds the payment in Razorpay's dashboard, runs
    `account end`, then `account delete`.
*   **Then**: `end` cancels the subscription in Razorpay and ends the account's
    paid time, so it is lapsed at its next check-in. The refund, once the
    server reads it, also ends that period at its start (section 3).
    `delete` cancels anything still live in Razorpay, deletes everything our
    server keeps, and prints the subscription ids the owner names to
    Razorpay's support to ask them to erase the person's phone number and
    email address, which no call can remove.

### CUJ 12: A customer abroad (designed, not built)

*   **Today**: a person with a foreign card reaches Razorpay's page, which
    refuses the card with "International cards are not supported" (E26).
    Nothing in the app tells them before they leave it (Q14, reversed by the
    owner on 2026-12-16). They come back with "Cancel Payment" or after the
    failure, as CUJ 3 or 4.
*   **Once section 12 is built**: the app asks which currency to pay in,
    with rupees, US dollars or pounds offered and one suggested from the
    browser's time zone. The person pays the dollar or pound plan by card on
    Razorpay's page, and the rest is as CUJ 1.

## Technical Plan (Architecture)

### At a glance

```text
 Browser, one tab
 ┌────────────────────────────────────────────────────────────────────────────┐
 │ The app (no provider script)                                               │
 │   "Upgrade" / "Pay for the plan" ─ navigate ─▶ GET /api/v1/billing/checkout│
 │   "Your plan" panel ─ calls ─▶ GET  /api/v1/billing/plan                    │
 │                               POST /api/v1/billing/cancel                  │
 │   "Change payment method" ─ new tab ─▶ GET /api/v1/billing/payment-method   │
 │   "Invoice"               ─ new tab ─▶ GET /api/v1/billing/invoice/<id>     │
 │                                                                            │
 │ The hand-off page (ours, not the app): one form, one script of our origin  │
 │   form POST ─────────────────────────────▶ Razorpay Hosted Checkout        │
 │                                             (phone, email, card or UPI,    │
 │                                              bank's check)                 │
 │   ◀── POST /api/v1/billing/return/<subscription> (signed fields) ──────────│
 │   ◀── GET  /api/v1/billing/cancelled/<subscription> ───────────────────────│
 └──────────────────────────────┬─────────────────────────────────────────────┘
                                │
 ┌──────────────────────────────▼─────────────────────────────────────────────┐
 │ Node server                                                                │
 │   server/billing.ts      the routes above; the hand-off page (payPage.ts)  │
 │   server/paidTime.ts     syncAccount: the one writer of paid time          │
 │                          sweepAccounts: hourly                             │
 │   server/razorpay.ts     the only file that speaks Razorpay's API          │
 │   server/razorpayWebhook.ts  POST /api/v1/razorpay/webhook                 │
 │   SQLite: razorpay_subscriptions, entitlements (+ columns)                 │
 └──────────────────────────────┬─────────────────────────────────────────────┘
                                │ HTTPS, Basic auth with the key id and secret
                             Razorpay API
```

Every route keeps the rules of AO section 2: a navigation with no session goes
back to `/` (the return and the cancelled route excepted, which need none); calls under `/api/` are answered `Cache-Control: no-store`; the
request log holds the time, method, path without its query, and status. A
path that holds a subscription id or an invoice id is logged with it; those
ids are Razorpay's, random, and say nothing about the person.

### 1. Paying

**Creating the subscription.** The app's "Upgrade" links, the account menu's
"Upgrade", the pay page's "Pay for the plan" and "Your plan"'s "Pay for the
plan" all navigate to `GET /api/v1/billing/checkout`, as today. The server,
in the account's queue (below):

1.  **Brings the account up to date** with `syncAccount` (section 3). If
    Razorpay cannot be reached, it sends the browser to
    `/?refused=payment-unavailable`, the page that exists today.
2.  **Decides, from what it now knows:**
    *   The account is not `lapsed` and has a live subscription: `302` to
        `/`, or to `/?payment=confirming` when none of that subscription's
        invoices is paid yet and it does not start later (Q6). There is nothing to buy: a payment still being
        confirmed would otherwise be paid twice (a free account still shows
        "Upgrade" while it is confirmed), and a failing renewal is fixed
        from the warning's link.
    *   The account is `lapsed` and still has a live subscription: the sync
        of step 1 has cancelled it at once (sections 3 and 4) before going
        on. A lapsed account never keeps a subscription that could charge.
    *   The account has an unfinished subscription (`created`, with no paid
        invoice) whose `expire_by` is more than 10 minutes away, made to
        start when a new one would (corrected in R4, below): the server
        reuses it, so a second tab, a "Try again" or a quick second visit
        does not make another.
    *   Otherwise it creates one.
3.  **Creates the subscription**, when needed, with `POST /v1/subscriptions`:

    | Field | Value | Why |
    | --- | --- | --- |
    | `plan_id` | `RAZORPAY_PLAN_ID` | The rupee plan |
    | `total_count` | `1200` | The most Razorpay allows for a monthly plan (E28): 100 years, so the plan never runs out |
    | `quantity` | `1` | One plan |
    | `expire_by` | now plus 1 hour | A pay link that is not used within the hour cannot be paid later (E29) |
    | `customer_notify` | `false` until the owner has read Razorpay's messages in test mode, then `true` (Q5; issue 145, item 22) | Razorpay's own messages to the customer |
    | `notes` | `{ "account": "<account id>" }` | The only way to find an account from Razorpay's side after our database is lost (section 9) |
    | `start_at` | paid-until, only when paid-until is in the future (Q6: it works, E63) | A person who cancelled and pays again, or who pays on a grant, does not pay twice for the same days (section 5) |

    Nothing else is sent: no email address, name or phone. Razorpay needs
    none to create a subscription (E39).
4.  **Stores the subscription id before anything else**, in
    `razorpay_subscriptions` (section 7), with its status `created`, its
    `expire_by`, its `start_at` and its plan. Subscriptions cannot be listed by customer or by
    note (E15), and card subscriptions have no Razorpay customer (E14), so a
    subscription the server did not store is one it cannot find again except
    by the recovery of section 9.
5.  **Answers `200` with the hand-off page.**

The plan's amount and currency are read from Razorpay once, with
`GET /v1/plans/<id>`, the first time they are needed, and kept for the
server's life. They are never a setting of ours, so the price lives in one
place: the plan in Razorpay's dashboard.

**The account's queue.** One server process runs (AO, Risks), so the server
keeps one queue per account in memory: checkout, the return, the cancel call,
the check-in's sync, an event's sync and the sweep's sync of one account run
one after another, never at once. Two tabs that ask to pay at the same moment
therefore get the same subscription. The `account` command runs as another
process and is not in the queue; section 9 says why that is accepted.

**The hand-off page.** A page of our server, not of the app. Its whole content,
with the values filled in and escaped as HTML attribute text:

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LocalGuard AI: payment</title>
<script src="/api/v1/billing/pay.js" defer></script>
</head>
<body>
<p id="going">Taking you to Razorpay to pay…</p>
<p id="back" hidden>The payment was not finished. <a href="/">Back to LocalGuard AI</a></p>
<form id="pay" method="post" action="https://api.razorpay.com/v1/checkout/embedded">
<input type="hidden" name="key_id" value="rzp_live_…">
<input type="hidden" name="subscription_id" value="sub_…">
<input type="hidden" name="amount" value="129900">
<input type="hidden" name="currency" value="INR">
<input type="hidden" name="recurring" value="1">
<input type="hidden" name="name" value="LocalGuard AI">
<input type="hidden" name="description" value="Monthly plan">
<input type="hidden" name="callback_url" value="<PUBLIC_URL>/api/v1/billing/return/sub_…">
<input type="hidden" name="cancel_url" value="<PUBLIC_URL>/api/v1/billing/cancelled/sub_…">
<button>Continue to Razorpay</button>
</form>
</body>
</html>
```

*   `amount` and `currency` must be sent: without them Razorpay's page shows
    "₹NaN" and offers one-off methods only; with them and `recurring=1` it
    shows the amount and offers UPI (E3). `amount` is in paise, the plan's
    `item.amount`; for a subscription made with `start_at` ahead, it is 500,
    the ₹5 authorisation, which is the only amount Hosted Checkout takes for
    one (E63; corrected in R4). Which of the two a reused subscription needs
    is known from the `start_at` stored with it. Razorpay's page then shows
    "Amount payable is ₹5".
*   `name` is what Razorpay's page shows as the seller (E10). `description`
    is shown under it and copied onto the payment.
*   The key id is public by design: it is in every such form. The key secret
    never leaves the server.
*   No `prefill[email]` or `prefill[contact]`: sending them would send the
    person's address to Razorpay from us (G10). Razorpay's page asks for both
    itself (E34).
*   The subscription id is in the return addresses' paths, so that even an
    unsigned return (a failure, which carries no subscription id, E6) names
    the subscription it came from. Razorpay accepted such addresses in the
    test account, `http://127.0.0.1` ones included (E8).

**How it submits within the content security policy.** The app's policy
forbids inline script (`script-src 'self' 'wasm-unsafe-eval'`) and any form
submission (`form-action 'none'`). The hand-off page keeps the first and changes
the second:

*   **The auto-submit is a script file from our own origin**,
    `GET /api/v1/billing/pay.js`, which `script-src 'self'` already allows. It
    is the same few lines for everyone, served by the server with
    `Content-Type: text/javascript`:

    ```js
    const [entry] = performance.getEntriesByType("navigation");
    if (entry?.type === "back_forward") {
      document.getElementById("going").hidden = true;
      document.getElementById("back").hidden = false;
    } else {
      document.getElementById("pay").submit();
    }
    ```

    The check for "back_forward" guards against a trap: a person who pressed
    Back on Razorpay's page and returned to this page would otherwise be posted
    straight back to Razorpay; they would see "The payment was not finished."
    with a way back to the app, and the button. In Chrome the trap does not
    arise: the form is submitted before the page has finished loading, so
    Chrome replaces the page's history entry, and Back from Razorpay's page
    goes to the app's page (E61). The check stays as a guard.
*   **The button** submits the same form when scripts do not run.
*   **The one-line change to the policy.** In `securityHeaders` in
    `server/headers.ts`, the line `"form-action 'none'"` becomes
    `formAction === undefined ? "form-action 'none'" : \`form-action ${formAction}\``,
    where `formAction` is a new, optional second argument. Only the hand-off page
    passes it: the origin of `RAZORPAY_CHECKOUT_URL`
    (`https://api.razorpay.com`). Every other response keeps
    `form-action 'none'`. `server/app.ts`'s middleware, which today sets the
    headers on every response after the route has run, leaves a
    `Content-Security-Policy` that the route set itself.
*   **What the policy cannot see.** `form-action` governs our page's
    submission. Razorpay's checkout answers that POST with a page of its own
    (E2), not a redirect to another host; if it ever redirected, Chrome would
    apply `form-action` to the redirect and block it. The real suite runs with
    the real headers, so it would catch that (section 11).
*   The cross-origin isolation headers stay as on every response. They do not
    affect a top-level navigation to another origin.

**What the person sees** after the post: Razorpay's Hosted Checkout in the
same tab, with "LocalGuard AI", "Amount payable is ₹1,299", a request for a
mobile number and an email address, then card details or UPI, then Razorpay's
one-time code page and the bank's check, all in the same tab (E10). On Hosted
Checkout UPI is a field for a UPI id, not the QR code of the subscription's own
page (E24), and Razorpay can refuse it from a page whose website it does not
have registered (E60). The page shows no "Test Mode" mark in test mode (E52).

### 2. Coming back

```text
 browser (Razorpay's page)          our server                       Razorpay API
   │ POST /api/v1/billing/return/sub_X                                   │
   │ razorpay_payment_id, razorpay_subscription_id, razorpay_signature   │
   │ (no session cookie: a cross-site POST)                              │
   │───────────────────────────────▶│ find sub_X in razorpay_subscriptions
   │                                │ check the signature                │
   │                                │ syncAccount(account of sub_X) ────▶│ read
   │                                │   up to 3 reads, 2 s apart,        │
   │                                │   while not yet paid               │
   │◀── 303 /?payment=paid │ confirming │ failed ──────────────────────│
   │ GET / (a top-level GET; the cookie's path is /api, so none is sent)  │
   │ the app's check-in to /api/v1/account carries the Lax cookie again; │
   │ the app opens, reopens the project, shows the notice                │
```

**Why there is no cookie.** Razorpay's page posts the form back from
`api.razorpay.com`. The session cookie is `SameSite=Lax`, which a browser does
not send on a cross-site POST, so the return arrives with no session (E4). It
does not need one: the server finds the account from the subscription id, and
it reads no cookie on this route at all. The `303` answer turns the next
request into a top-level GET of `/` on our own site. That request carries no
cookie either, since the session cookie's path is `/api` (AO section 4); the
app's check-in that follows is a same-site request under `/api`, so it
carries the `Lax` cookie as usual.

**`POST /api/v1/billing/return/<subscription>`**, step by step:

1.  **Reads the form body**, `application/x-www-form-urlencoded`, at most
    8 KiB; a larger or unreadable body is treated as empty. The `Origin`
    check of AO section 4 does not apply: this POST comes from Razorpay's
    page by design.
2.  **Finds the subscription** named in the path in `razorpay_subscriptions`.
3.  **Checks the signature**, when the body has `razorpay_payment_id`,
    `razorpay_subscription_id` and `razorpay_signature`: the subscription id in
    the body must equal the one in the path, and the signature must equal the
    hexadecimal HMAC-SHA256 of `<payment id>|<subscription id>` keyed with
    `RAZORPAY_KEY_SECRET` (E5), compared in constant time
    (`crypto.timingSafeEqual` on buffers of equal length). The return is then
    *signed*. A body with `error[code]` and the other `error[...]` fields is a
    *failure*. Anything else is *nothing*.
4.  **A signed return for a subscription the server does not have** (only
    after a database restore lost it): the server reads the subscription, and
    if its `notes.account` names an account that exists, stores it for that
    account and goes on. This is the recovery of section 9 for one
    subscription, and it is done only for a signed return, so it cannot be
    used to probe.
5.  **Syncs the account** with `syncAccount`, through the account's queue.
    For a signed return, if the subscription's newest invoice is not yet paid,
    it reads again, up to 3 reads in all, 2 seconds apart (Q18). Any other return is read once, with one exception against floods: if the
    same subscription was synced by a return in the last 10 seconds, a return
    that is not signed, or a signed one naming the same payment id as that
    sync (held in memory only), is answered without reading Razorpay again.
6.  **Answers `303`**:

    | What came back | What the sync found | Where the browser goes |
    | --- | --- | --- |
    | Signed | The account is paid by an invoice of this subscription, or the subscription starts later (Q6) and reads live, its authorisation done (added in R4: such a subscription has no invoice until it starts, E63) | `/?payment=paid` |
    | Signed | Not yet paid, or Razorpay did not answer | `/?payment=confirming` |
    | Failure, for a subscription the server has | Anything | `/?payment=failed` |
    | Nothing, a bad signature, or a subscription the server does not have (signed or not, once step 4 has not found it) | No read | `/` |

The error fields of a failure are never read beyond telling a failure from
the rest: they are not signed and carry no subscription id (E6). Nothing in
any return is written to the database or the log.

**`GET /api/v1/billing/cancelled/<subscription>`**, Razorpay's `cancel_url`:
Razorpay sends the browser here, with no parameters, when the person chooses
"Cancel Payment" (E7: observed for a form with an order; the real suite checks
it for a subscription in R1). The server reads nothing and answers
`303 /?payment=cancelled`. The subscription stays `created` and is reused by
a checkout while more than 10 minutes of its hour remain (section 1), or it
expires.

**What the app does with `?payment=`.** The gate reads the word once at start,
as it reads `?refused=` today (`app/account/state.ts`), and removes it from the
address with `history.replaceState`, so a reload does not repeat the notice.

*   For an account the app opens for (free or paid), the notice goes to the
    notification area of the projects page or of the reopened project, as a
    notice for `paid`, `confirming` and `cancelled`, and as a failure for
    `failed`. Each stays until dismissed.
*   For a lapsed account, the pay page shows the same sentence in its card,
    under its own text. That is the card's content, as a sign-in fault is the
    sign-in card's, not a block at the top of a page.
*   `confirming`: the app checks in every 30 seconds, on the app or the pay
    page, for at most 10 minutes counted from the page's load (owner,
    2026-12-15). The check-in syncs a checkout in progress (section 3, "When
    it runs"), so the app turns paid as soon as Razorpay shows the invoice
    paid, and the notice becomes the `paid` one. After 10 minutes it becomes
    S10.
*   `failed` offers "Try again", a navigation to `billing/checkout`, which
    reuses the subscription, asking first when a restore's results would be
    lost, as "Upgrade" does. On the pay page "Pay for the plan" is that
    navigation already, so the card adds no second button.
*   S8 names the last day paid, which the app reads from its paid record. A
    `paid` or `confirming` return therefore shows S8 once the app holds a
    paid record that renews (`willNotRenew` false), and S9 until then, with
    its check-ins. A `paid` return finds that record at the first check-in,
    since the server has just written it.
*   A notice dismissed in the notification area stays dismissed for the
    page's life. Dismissing S9 does not stop the check-ins (owner,
    2026-12-15): someone who has just paid and closes the message should not
    wait for the hourly check-in to be treated as paid, nor miss the
    confirmation. S9 is not shown again; when the payment is confirmed the
    app turns paid and shows S8, which is then dismissed like any notice; if
    the 10 minutes end with nothing confirmed, nothing more is said (no
    S10), and the hourly check-in carries on. On the pay page the sentence
    cannot be dismissed. It is a status there, and a failure is an alert, so a screen
    reader reads each out as it reads a sign-in fault on the sign-in card.

**What an attacker could do by posting to the return, and why it does not
matter.**

*   *Forge a success.* Without the key secret they cannot make a signature
    that checks. Even a valid signature changes nothing by itself: paid time
    comes only from what the server reads from Razorpay with its own key.
*   *Replay a real success* (from their own payment, or one seen in a log of
    theirs): the server reads Razorpay again and finds what is true. Their
    browser is sent to `/` with a word; it carries no one else's session.
*   *Post failures or nonsense for someone's subscription id*: the server
    reads Razorpay, which is harmless, and their own browser sees a notice.
    The 10-second rule above stops this from spending our Razorpay rate limit.
*   *Learn whether a subscription id exists*: every answer is a `303` whose
    target depends only on what was posted and on what Razorpay says, and the
    ids are Razorpay's random ones.
*   *Make the server attach a subscription to an account*: only a signed
    return does that, and only to the account Razorpay's own `notes` name.

**A tab closed during payment.** If the person pays and closes the tab before
Razorpay sends it back, no return arrives. The payment is found by Razorpay's
event, by the check-in (which syncs while the account has an unfinished
subscription: one not ended, with no paid invoice, whatever its age), or by
the hourly sweep (section 4), which reads every account with an unfinished
subscription. As with Stripe, the app does not know until one of these runs;
without the event, within the hour at most, and at once when the person opens
the app. (Corrected in R3: this said the sweep found it once paid-until was
reached, but such a subscription is stored `created`, not live, so its
account was not swept; and the check-in looked for only 75 minutes. A missed
event then left the person charged every month while the app showed them
free, until they pressed "Upgrade" or the owner ran `account sync`.)

### 3. The one function that brings paid time up to date

`syncAccount(db, razorpay, accountId, now)` in `server/paidTime.ts` replaces
`syncCustomer` in `server/billing.ts`. It is the only code that writes paid
time from Razorpay. It reads the present state of every subscription the
account has, writes what it finds in one transaction, and then makes the few
changes in Razorpay that the rules below require.

**What it reads**, for each subscription in `razorpay_subscriptions` for the
account:

1.  `GET /v1/subscriptions/<id>`: `status`, `ended_at`, `expire_by`. The
    subscription's `current_start`, `current_end` and `charge_at` are never
    read for paid time (E13).
2.  `GET /v1/invoices?subscription_id=<id>`: each invoice's `status`,
    `billing_start`, `billing_end`, `payment_id`, `amount_paid`, `currency`,
    `paid_at` and `order_id` (E12). More than 100 invoices are paged.
3.  For each invoice with `status: paid` that the server has not stored yet,
    or whose `billing_end` is after now minus 7 days:
    `GET /v1/payments/<payment_id>`, for `refund_status`. A refund leaves the
    invoice `paid` (E16), so the payment is the only place it shows. Older
    periods cannot decide paid-until, so their refunds are read only by
    `account sync` (section 9) or a refund event (section 6).
4.  For the newest unpaid invoice of a live subscription, when now is past
    paid-until: `GET /v1/orders/<order_id>/payments`, for any payment with
    `status: failed` or `created`. (Listing payments by `invoice_id` does not
    filter; by order it does, E53.)

**What it writes**, in one transaction that takes the write lock:

1.  **The subscription's status as read**, with the time it was read.
2.  **One entitlement row per paid invoice not fully refunded**, as AO section
    3 defines rows: `source: "razorpay"`, `reference:` the invoice id,
    `paid_until:` `billing_end`, and the new columns `period_start`
    (`billing_start`), `paid_at`, `amount` (`amount_paid`, in the currency's
    smallest unit), `currency` and `subscription` (section 7). The unique key on
    (source, reference) makes writing it twice harmless. An invoice whose
    `billing_end` is missing writes no row; a later sync writes it once
    the period shows. When the period is still missing 10 minutes after the
    invoice was paid, the sync records the event `razorpay` with
    `{ type: "invoice-without-period" }`, once, for the owner to see (the
    field is in Razorpay's samples, not its field tables, E12). Razorpay
    leaves it out for a few seconds after a first payment (E62), which is no
    reason to tell the owner; R3 added the 10 minutes, after the event was
    recorded for such a moment in the real suite.
3.  **A full refund ends its period at its start.** For a paid invoice whose
    payment has `refund_status: "full"`, the row's `paid_until` becomes the
    smaller of its value and `period_start`, and `refunded_at` is set. A
    partial refund changes nothing (Q11). The row is never deleted: an account
    that has had paid time keeps a row, so it can never become `free` again
    (AO section 3).
4.  **`charge_failed_at`** is set (kept if already set) when all of these
    hold, and cleared otherwise: the account has a live subscription; now is
    past paid-until; and that subscription is `pending` or `halted`, or its
    newest invoice is unpaid and a payment of it has `status: failed`. The
    rule does not wait for `pending` or `halted`, which the test account never
    showed for cards (E23, Q3).
5.  **`will_not_renew`** is 1 when the account has no live subscription, and
    0 when it has one; a `created` subscription whose invoice this sync found
    paid is live (E57). With the record's rule that a grant that ends last
    does not renew while no subscription is live (AO section 6, as corrected
    in R4 with the owner on 2026-12-15), S3, "Your plan is paid until the end
    of…", shows for a cancelled plan, an ended one and a grant with nothing
    live after it. A grant with a live subscription, one that starts when the
    grant ends (Q6) or a monthly plan already charging, reads as renewing:
    S20 in "Your plan", no S3, and S8 on the way back from paying.
6.  **Events**: `payment` with the new paid-until for each new row; `refund`
    for each period a refund ended; `subscription` with the new status when it
    changed.

**What it changes in Razorpay**, after the transaction, each change followed
by the subscription's status written again:

*   **A lapsed account's live subscriptions are cancelled** at once
    (`POST /v1/subscriptions/<id>/cancel` with `cancel_at_cycle_end: false`),
    with the event `cancelled` `{ why: "lapsed" }` (section 4). One made by a
    checkout still in progress (no paid invoice, made less than 75 minutes
    ago, as in the check-in's first row) is left: it is the person paying
    again, and its first charge buys paid time. Added in R3 and kept by the
    owner on 2026-12-15: a lapsed person's new subscription that Razorpay
    reads `authenticated` before its invoice is paid would otherwise be
    cancelled by the pay page's confirming check-ins.
*   **A second live subscription is cancelled.** When more than one
    subscription of the account is live, every one but the earliest made is
    cancelled at once, with `{ why: "duplicate" }`. Razorpay allows several
    live subscriptions for one person (E20); section 1's queue makes this
    rare. Any payment the cancelled one took is the owner's to refund;
    `account show` names it. A cancel Razorpay refuses, as it does in the
    seconds after a first payment ("another subscription operation is in
    progress"), is left to the next sync.
*   **The unpaid invoices of an ended subscription are cancelled**
    (`POST /v1/invoices/<id>/cancel` on each `issued` one), so nothing is left
    that could be paid with no subscription behind it. Razorpay allows this on
    an issued subscription invoice (E19). A cancel that fails is tried again
    at the next sync.

None of these depends on the event or the time that led to the sync.

**Safe when run twice, late or in any order.** It always reads the present
state and never acts on what an event or a return said. Its writes either add
a row that is already there (ignored), lower a refunded row's paid-until to a
fixed value, or set a flag from what it just read. The account's queue means
two syncs of one account never interleave, so an earlier read cannot be
written after a later one. A sync that the `account` command runs at the same
time as the server's can interleave; the worst it can do is set a flag from a
read a moment older, which the next sync corrects.

**When a charge is still settling.** A renewal payment stays `created` for
some minutes before it is captured or fails (E22). When a sync finds the
newest invoice of a live subscription unpaid with a payment `created`, it
starts a timer, one per account, that syncs that account again 7 minutes
later, at most 3 times in a row (owner, 2026-12-15): if the payment is still
`created` after the timer's third sync, the timer stops and the hourly sweep
carries on; a sync of any other trigger may start a new run of 3. A timer's
sync that fails writes one line to the server's log,
`<time> settling: <account id> not synced: <why>`. The timer is lost when the
server restarts; the sweep, the check-in and the next event cover that.

**When it runs.**

| Trigger | Which accounts | Waits for it? |
| --- | --- | --- |
| `billing/checkout` | the account paying | Yes; `payment-unavailable` if Razorpay does not answer |
| The return | the subscription's account | Yes, up to 3 reads (section 2) |
| `billing/cancel` | the account cancelling | Yes |
| The check-in, when the account has an unfinished subscription: one not ended, with no paid invoice, whatever its age (corrected in R3: it was one made less than 75 minutes ago), but for one that starts later and reads live, which has nothing to find before it starts (added in R4: after its `start_at` the account is past paid-until, so the second row and the sweep read it). The first sync after its hour and the 11 minutes Razorpay takes to mark it expired (E29) finds it paid or ended, so an abandoned checkout costs one sync a check-in only until then | that account | Up to 5 seconds, then answers from what it has; a sync that fails writes a line to the server's log, as in the third row below |
| The check-in, when the account has a live subscription and now is between paid-until and the lock date | that account | Up to 5 seconds, as today; a sync that fails is logged, as above |
| The check-in, when the account is lapsed and the server still has a live subscription stored with a paid invoice (one with none is synced before the answer, by the first row) | that account | No: it answers `lapsed` and the sync runs after; one that fails writes a line to the server's log, `<time> check-in: <account id> not synced: <why>` |
| An event from Razorpay (section 6) | the event's subscription's account | No: the event is answered first |
| The 7-minute timer above, at most 3 times in a row | that account | — |
| The hourly sweep (section 4) | every account with a live subscription stored and no paid-until or a paid-until that has passed, and every account with an unfinished subscription | — |
| `account sync` (section 9) | one account, or all | The command waits |

**Calls to Razorpay and its rate limit.** Every call goes through one function
in `server/razorpay.ts` with a 10-second limit. An answer `429` (Razorpay's
"Too many requests", seen once in 105 calls, with `Retry-After: 2`, E30) is
tried again after the number of seconds `Retry-After` gives (2 when it gives
none, never more than 10), at most twice more. A `429` after that, a
time-out, a network failure or a status of 500 or more ends the sync without
writing, as "Razorpay did not answer". The caller then does what the table
above says; the next trigger tries again.

**A stored subscription Razorpay does not recognise.** When Razorpay refuses
to read a subscription the server has stored (`400` "The id provided does not
exist"), as it would if the server were set with a key of the other mode or of
another account than the one that made it, the sync of that account ends
without writing, as when Razorpay does not answer, and keeps doing so at every
trigger. The subscription is not counted as ended. Counting it as ended would
hide a wrongly set key: the account would look as if it had nothing live, and
once the key was put right it could be charged twice. Because of this, the
live host starts with an empty database, so that no subscription made with
the test key is ever read with the live one (issue 145, item 19). The owner
decided this on 2026-12-15, after slice R1.

### 4. Renewals, failures and the lock

**Whose clock.** Razorpay's states are not used to decide the lock: the test
account never reached `pending` or `halted` for a card, and a subscription
whose renewal failed stayed `active` with its dates moved on (E23). The
server's own rule of AO section 3 decides: the account is `paid` until the
lock date (paid-until plus 7 days) and `lapsed` after it, with paid-until
taken only from paid invoices and grants.

**What the app shows, and when.** The record's claims and the app's warnings
are those of AO sections 5 and 6, with the changes marked.

| Time | What the server knows | What the app shows |
| --- | --- | --- |
| Before paid-until | — | Nothing; S3, "Your plan is paid until the end of…", in the last 7 days if the plan will not renew |
| Paid-until reached | Razorpay charges the renewal at the period's end; a card payment settles within minutes (E22), UPI by 9 PM IST that day or the next, an eMandate in one to two days (E48) | Nothing until 2 days after paid-until (changed, Q12); until now S2 showed from paid-until |
| A payment of the renewal failed | `charge_failed_at` set by the next sync | "Your payment failed. Change payment method before [lock date]" (changed: S1), with the link of section 5 |
| 2 days after paid-until, nothing known | No newer paid invoice | "We can't confirm your renewal. Connect before [lock date] to keep working." (kept) |
| A renewal paid in the meantime | A new paid invoice | The warning goes at the next check-in |
| The lock date passes | `lapsed` | The pay page (kept) |

**When the server cancels a subscription.** Always at once
(`cancel_at_cycle_end: false`), never at the end of the cycle (A8), and always
followed by cancelling the subscription's unpaid invoices:

*   the person chooses "Cancel plan" (section 5);
*   the account is lapsed and the subscription is live (this section);
*   it is a second live subscription (section 3);
*   the owner runs `account end` or `account delete` (section 9).

**The hourly sweep.** `sweepAccounts(now)` in `server/paidTime.ts`, started by
`server/index.ts` once the database is open and stopped on the stop signal.
Once an hour, and once at start, it syncs each account that has a subscription
stored as live and either no paid-until or a paid-until that has passed. That
is every account in its renewal window, in its 7 days, or lapsed with a
subscription not yet cancelled. It also syncs each account with an unfinished
subscription (not ended, no paid invoice, whatever its age, but for one
that starts later and reads live, as section 3's first check-in row has it),
so a payment whose return and event never came is found within the hour
(section 2). Such
a subscription leaves the set by itself once a sync stores it as paid,
expired or cancelled, so an abandoned checkout costs a read an hour only
until Razorpay marks it expired, a little over an hour after it was made. A
payment found this way on an account that has meanwhile paid through another
subscription is written like any other, and the duplicate rule (section 3)
cancels the later made. Accounts with only live subscriptions before their
paid-until, or only ended ones, are not read. One account at a time, through the account's queue; never two passes
at once, so an hour that comes while a pass is still running is skipped.
The sync cancels the live subscriptions of a lapsed account. So within an
hour of its lock date an account stops being chargeable, even if the person
never opens the app again, and a renewal whose event was missed is found
within an hour. An account whose sync fails, because Razorpay does not
answer or does not recognise a stored subscription (section 3), does not
stop the pass: it is written to the server's log, one line at every pass
until it syncs (`<time> sweep: <account id> not synced: <why>`), and the
other accounts are synced. Added in R5 (owner, 2026-12-15): the account
keeps when the run of failures began and the last pass's reason, which
`account show` prints (section 9), with one event a run; a sync of the
account that succeeds, whatever started it, clears them. On the stop signal no pass starts again, and a
running pass ends after the account it is syncing. As built in R3, the
pass is `sweepAccounts(db, razorpay, now, log)` and `startSweeping` starts
and stops it.

**What if the person pays in the meantime.** Any payment Razorpay takes on a
live subscription in the 7 days, whether a retry of Razorpay's own, one
after "Change payment method" (Q8), or anything else, is a paid invoice that the
next sync finds: paid-until moves and the warning goes. After the server has
cancelled the subscription, Razorpay's page for it refuses payment (E18) and
its unpaid invoices are cancelled. If a payment still lands at the moment of
the cancel, the next sync writes its period like any other and the account is
paid until that period's end, with no live subscription, so it will not renew;
`account show` lists it for the owner to refund if they choose.

**Why Razorpay's own retries are left alone.** Razorpay documents retries on
the three days after a failure (E25); NPCI allows at most one attempt and
three retries for each UPI debit (E44). Both fall inside the 7 days, so the
server adds no retries of its own and does not shorten Razorpay's.

### 5. Managing the plan

There is no portal (Problem 5). The account menu's "Manage plan" opens a
panel in the app, "Your plan". It is a dialog over the page in which it was
opened, built like the app's other dialogs, and it never leaves the app.

**What it shows**, for a paid account (sentences in the table at the end):

*   The state of the plan, from the record already held: paid until
    the end of [last day paid] and then renews (S20); paid until then and
    ending, with the lock sentence (S21);
    or the failed payment and the lock date (S22).
*   "Change payment method" (S23), when the account has a live subscription.
*   "Cancel plan" (S24), when it has a live subscription.
*   "Resubscribe" (S25), when it has none and the account has paid before,
    as after a cancel; "Subscribe" when it never has, as on a grant alone
    (owner, 2026-12-16; it was "Pay for the plan"). While paid time remains,
    a round "i" beside it shows S35 in a small box, on hover, focus or a press,
    until the pointer leaves, focus moves on or Escape; a screen reader hears
    S35 as the button's name.
*   Under "Payments" (S26), the account's paid invoices, newest first, as a
    table in a bordered card (owner, 2026-12-16): columns "Date" (the day
    paid), "Total" (the amount, right-aligned), "Status" ("Paid", or
    "Refunded" for a fully refunded one) and "Actions" ("Invoice", S27, since
    Q9 found that Razorpay's page shows a readable invoice, E65). The period
    paid for is not shown; the server still keeps each period's end. The
    table is labelled by its heading for a screen reader, and scrolls within
    the panel, its header row in view. "No payments yet." (S28) when there are
    none.
*   "Close".

**The call behind it.** `GET /api/v1/billing/plan`, with the session cookie
only. It answers from our database, with no call to Razorpay, so it is quick
and does not spend the rate limit:

```text
200 {
  "subscription": "live" | "none",
  "payments": [
    { "paidAt": 1765700000, "amount": 129900, "currency": "INR",
      "refunded": false, "invoice": "inv_…" }
  ]
}
401 { "error": "signed-out" }
```

`paidAt` comes from the invoice's `paid_at`, kept with the row. (Until the
owner's feedback of 2026-12-16 each payment also carried `from` and
`until`, its period, `until` from the row's `period_end`; the table shows no
period, so they went. `period_end` is still written, so the period can come
back as a column.) A lapsed
account is answered `403 { "error": "lapsed" }`; it cannot open the app to ask.
The panel shows "We can't reach our server. Try again shortly." (S29) when the
call gets no answer.

**Cancelling.** "Cancel plan" asks first (S30, with "Cancel plan" and "Keep
plan"). On "Cancel plan" the app calls `POST /api/v1/billing/cancel` with the
session cookie and the `Origin` header and no body. The server, in the
account's queue, syncs, cancels each live subscription at once, cancels their
unpaid invoices, records `cancelled` `{ why: "by-person" }`, writes what a
sync would with nothing live (`will_not_renew` set, `charge_failed_at`
cleared), and answers (corrected in R4: the sync comes first, so a
subscription paid since the last sync is cancelled too, and a sync after the
cancels that Razorpay did not answer would have left the plan reading as
renewing until the next sync, which may never come with nothing live):

*   `204`: cancelled, or nothing was live;
*   `401 { "error": "signed-out" }`; `403 { "error": "bad-origin" }`;
*   `502 { "error": "payment-unavailable" }`: Razorpay did not answer, or
    refused a cancel, as it does in the seconds after a first payment (E57),
    and a subscription is still live. The panel says S31. When our server
    gives no answer at all, the panel says S29.

While the call waits, the panel stays open and cannot be closed; "Cancel
plan" is disabled, busy, with the app's turning icon, and "Change how you
pay" is disabled (owner, 2026-12-15). After a `204` the app checks in at
once, which brings a record with `will_not_renew`, says "Your plan is
cancelled. It is paid until the end of [last day paid]." (S34) in the
notification area, and the panel, still open, shows the plan with nothing
live: S21, and "Resubscribe" with its "i" for S35. (Corrected in R4 on the
owner's answer: the panel closed after a cancel.) On a refusal the panel says
S31, or S29 for no answer, with the plan unchanged. Paid time is kept: it comes from the
paid invoices, which a cancel does not touch, and Razorpay keeps the
subscription's period too (E18).

Razorpay's "cancel at the end of the cycle" is not used: it leaves no trace in
the API, cannot be undone, and did not stop a renewal in the test account
(E17; alternative A8). Cancelling at once gives the same result for the
person, because paid time does not depend on the subscription being live.

**Paying again after a cancel**, before paid-until: "Resubscribe" goes to
`billing/checkout`. Q6's try found that `start_at` works (E63), so the
server creates the subscription with `start_at` set to paid-until, the person
pays the ₹5 authorisation on Razorpay's page, the return says S8, and the new
plan charges from paid-until; S32 is not used. The same holds on a grant. After paid-until and during the 7 days, the new
subscription charges at once and nothing is paid twice. Razorpay refuses a
`start_at` 10 years or more ahead (E64): for a grant more than 9 years
ahead "Subscribe" (or "Resubscribe") is shown disabled (owner, 2026-12-15),
and should checkout still be reached, it answers as when Razorpay does not
answer (`/?refused=payment-unavailable`). Before the person leaves, the "i"
beside the button says when the new plan starts and that Razorpay takes ₹5
and returns it (S35).

**Changing how one pays.** "Change payment method" is a link that opens
`GET /api/v1/billing/payment-method` in a new tab (`target="_blank"`,
`rel="noopener noreferrer"`). The server, for the signed-in account's live
subscription, reads it from Razorpay and answers `302` to its `short_url`.
That page shows "Your subscription is active", the card or UPI id used, and
"Update Payment Method", which takes a ₹5 authorisation by card, UPI or bank
mandate (E21). The page never returns the person (E9), which is why it opens
in a new tab: the app's tab is left as it was, with nothing to save. With no
live subscription the route answers `302 /`; without a session, `302 /` too;
and when Razorpay does not answer, `302 /?refused=payment-unavailable`, the
page that exists today, in the new tab (accepted by the owner on
2026-12-15). The warning of section 4 uses the same link, and a screen
reader is told, as the link's description, that it "Opens in a new tab"
(S1a).

Razorpay documents a card change through its script
(`subscription_card_change`), which the app does not load, and its update call
works for cards only (E46). Whether Hosted Checkout accepts a card change was
not tried; if it does, a later change could bring the person back.

**Where a customer finds an invoice.** "Invoice" opens
`GET /api/v1/billing/invoice/<invoice id>` in a new tab. The server checks
that the invoice is one of the account's rows, reads it from Razorpay and
answers `302` to its `short_url`. The server never stores that address: it
leads to a page that shows the person's details. As built in R4, as for the
payment method: an invoice that is not one of the account's, or no session,
is answered `302 /`; when Razorpay does not answer,
`302 /?refused=payment-unavailable`. Q9 found the page readable (E65).

### 6. Events from Razorpay

**The endpoint.** `POST /api/v1/razorpay/webhook`, made in Razorpay's
dashboard for the live and the test mode separately. Razorpay requires port 80
or 443 (E31).

**The signature check.** The body is read raw, at most 256 KiB. The header
`X-Razorpay-Signature` must equal the hexadecimal HMAC-SHA256 of the raw body
keyed with `RAZORPAY_WEBHOOK_SECRET` (E31), compared in constant time. A
missing or wrong signature is answered `400 { "error": "bad-signature" }`.

**Which events matter, and what is done with them.** An event is only a reason
to sync one account; its contents are never written. The server looks for a
subscription id in the event, in this order:

| Event | Where the subscription id is |
| --- | --- |
| `subscription.authenticated`, `.activated`, `.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `.updated`, `.paused`, `.resumed` | `payload.subscription.entity.id` |
| `invoice.paid`, `invoice.expired` | `payload.invoice.entity.subscription_id` |
| `payment.captured`, `payment.failed` | `payload.payment.entity.invoice_id`, then the invoice's `subscription_id` (one read) |
| `refund.processed` | `payload.refund.entity.payment_id`, then the payment's `invoice_id`, then the invoice's `subscription_id` |

The subscription and invoice event names are Razorpay's documented ones
(E33). The payment and refund events and the payload paths are from
Razorpay's documentation of event payloads (E56); no event could be received in
the test account (E32), so they are checked on the real host before launch. An id
the server does not have, an event with none, or an event of another kind is
answered `200` and nothing more.

**It answers before it syncs.** Once the signature checks, the server answers
`200` and queues the rest: the reads that find an event's subscription (for
payment and refund events), the match to an account, the `razorpay` event
record and the account's sync all run after the answer, in the account's
queue. Razorpay counts no answer within
5 seconds as a failure, retries for 24 hours, and then switches the endpoint
off and emails the owner (E31). A sync can take longer than 5 seconds when
Razorpay limits our calls, and answering `500` during an outage of Razorpay's
API would risk the endpoint being switched off. A sync that fails is not
retried by the event; the triggers of section 3 cover it. The event's type is
recorded (`razorpay` `{ type }`, checked to be lowercase words joined by
dots, as `stripeEventTypeOf` does today).

**Why the design does not depend on events.** Razorpay delivers each event at
least once, possibly more, in any order (E31), and a missed one is lost after
24 hours. A first payment, a renewal and a failed renewal are also found by the
return, the check-in, the 7-minute timer or the hourly sweep: within an hour
of paid-until at most, and at once when the person opens the app. A refund of
the current period made before its paid-until is the exception: without its
event it is found only by `account sync`, which the owner runs after a refund
(section 9). The owner kept the webhook in AO
(A30); it stays as the fastest way to learn of a renewal or a refund.

**Development and tests without events to localhost.** Razorpay refuses
`localhost`, `ngrok.io` and other common tunnels as webhook addresses, and its
command-line tool cannot forward events (E32).

*   The everyday suite's stand-in signs and sends events to the server
    itself (section 11).
*   The real suite runs with no webhook: everything it checks comes back
    through the return, the check-in and `account sync`.
*   A developer who wants real events uses a host of their own on port 443, or
    a `zrok` tunnel, which Razorpay suggests (E32). Neither is needed to build
    or test any slice.
*   The real host's endpoint is checked by hand before launch.

### 7. Data

**Changes, as additions only.** AO's rule stands: a later version of the file
only adds tables or columns, so the release before it still runs. `server/db.ts`
gains a second entry in `migrations`:

```text
razorpay_subscriptions  id (text, primary key)      -- Razorpay's subscription id, sub_…
                        account_id (text) -> accounts
                        plan_id (text)              -- which plan, so which currency
                        status (text)               -- as last read: created, authenticated, active,
                                                    -- pending, halted, paused, cancelled, completed, expired
                        expire_by (integer, null)   -- for a subscription not yet paid
                        created_at (integer)
                        read_at (integer, null)     -- when the server last read it
                        index on account_id

razorpay_subscriptions, added in version 3 (R4):
                        start_at (integer, null)    -- when it first charges, as Razorpay answered its creation;
                                                    -- paid-until for one made while paid time remains (Q6)

entitlements, added columns (null for grants and for Stripe's rows):
                        subscription (text, null)   -- the subscription the invoice billed
                        period_start (integer, null) -- the invoice's billing_start
                        paid_at (integer, null)     -- the invoice's paid_at
                        amount (integer, null)      -- amount_paid, in the currency's smallest unit
                        currency (text, null)       -- INR, later USD or GBP
                        refunded_at (integer, null) -- when the server found the payment fully refunded
                        period_end (integer, null)  -- version 3 (R4): the invoice's billing_end, never lowered

added in version 4 (R5), for `account show` (section 9):
razorpay_subscriptions  duplicate (integer, 0)      -- 1 once the server cancelled it as a second live subscription
accounts                sweep_failing_since (integer, null) -- the first pass of the sweep that could not sync the account,
                                                    -- kept through the run of failures
                        sweep_failure (text, null)  -- that pass's reason, as the server's log has it, at most 300 characters
```

An entitlement row from Razorpay keeps AO's meaning: `reference` is the
invoice id and `paid_until` the invoice's `billing_end`, or its
`period_start` once refunded (section 3). Paid-until is still the latest
`paid_until` over all of an account's rows (`paidUntil` in `server/plan.ts`,
unchanged).

**What replaces the Stripe customer column.** Nothing on `accounts`. Razorpay
makes no customer for a card subscription, and a renewal payment can carry
a customer id made for a different subscription (E14), so a Razorpay customer cannot key an
account. The key is the subscription id the server stores before the person
leaves (section 1). `accounts.stripe_customer` stays in the file, unused and
written by nothing, because the migration rule does not drop columns.
`charge_failed_at` keeps its meaning (the latest renewal failed), written by
the new sync's rule. `will_not_renew` changes meaning: AO has it as "the
current subscription is set to cancel"; here it is 1 when the account has no
live subscription (section 3).

**What the server stores about a subscription**: its id, its account, its plan,
its status as last read, its `expire_by`, when it was made and when it was
last read; and for each paid invoice, the row above. All of it is Razorpay's
ids, times, amounts and fixed words.

**What it never stores**: the person's phone number or email address as
Razorpay holds them; any card, UPI id or bank detail; a Razorpay customer id;
a payment id; the checkout's signature or error fields; any `short_url` of a
subscription or an invoice, since those pages show the person's details; the
body of an event.

**Events in `account_events`.** `EventKind` in `server/events.ts` gains
`razorpay` (an event's type, or `invoice-without-period`), `subscription`
(`{ status }`), `refund` (`{ until }`) and `cancelled`
(`{ why: "by-person" | "lapsed" | "duplicate" | "owner" }`), and loses
`stripe`. R5 adds `sweep-failing` (`{}`), once at the start of a run of the
sweep's failed syncs of the account. Details stay numbers and fixed words. `payment` (`{ until }`) is
kept.

### 8. What leaves the browser, and what goes to Razorpay

This replaces the payment rows of AO section 12. With them, it is the
published list that the network test enforces (AO goal G9; G10 here).

| Request | Carries |
| --- | --- |
| Navigation to `/api/v1/billing/checkout` | The session cookie; the browser's default referrer (the app's page address without its `#` part) |
| `GET /api/v1/billing/pay.js`, from the hand-off page | The session cookie, which the browser adds because of the cookie's path; the server does not read it; the referrer `<PUBLIC_URL>/api/v1/billing/checkout` |
| The hand-off page's form POST to Razorpay's Hosted Checkout | `key_id`, `subscription_id`, `amount`, `currency`, `recurring`, `name`, `description`, `callback_url`, `cancel_url`, all set by our server; the referrer `<PUBLIC_URL>/` (the browser's default policy sends only the origin across sites) |
| On Razorpay's pages | What those pages ask the person for: a phone number, an email address, card details or a UPI app, their bank's check |
| Razorpay's POST to `/api/v1/billing/return/<subscription>` | `razorpay_payment_id`, `razorpay_subscription_id` and `razorpay_signature`, or the `error[...]` fields; the referrer `https://api.razorpay.com/`; no cookie |
| Razorpay's navigation to `/api/v1/billing/cancelled/<subscription>` | Nothing added; no cookie is needed |
| `GET /api/v1/billing/plan` (new, Q16) | The session cookie |
| `POST /api/v1/billing/cancel` (new, Q16) | The session cookie and the `Origin` header the browser adds; no body |
| New-tab navigations to `/api/v1/billing/payment-method` and `/api/v1/billing/invoice/<invoice id>` | The session cookie; no referrer (`noreferrer`) |
| Navigations from those to Razorpay's subscription and invoice pages | What Razorpay's page asks for, for "Update Payment Method" |

No request carries a file name, text, finding, hash, project name or anything
of a document.

**What our server sends Razorpay**: the subscription's creation fields of
section 1 (a plan id, numbers, `false`, and `notes.account`, the random
account id); reads and cancels by Razorpay's own ids; and, through the
person's browser, the hand-off page's form. Never an email address, a name or a
phone number.

**What Razorpay itself collects**, on its own pages (E34, E35, E36):

*   the phone number and email address the person types, which it asks for
    before anything else and to which it sends a one-time code;
*   card details or a UPI id, and the name on a foreign card;
*   what its bank partners and fraud checks see: Razorpay's checkout page
    loads frames from Stripe (`js.stripe.com`, `m.stripe.network`) and from
    hCaptcha, on Razorpay's page, not ours.

**What cannot be deleted there.** Razorpay copies the phone number and email
address onto the subscription, every invoice and every payment. None of those
can be edited, and the Customers API has no delete. A Razorpay customer, when
one exists (UPI subscriptions make one), can be blanked; card subscriptions
have none (E34). So nothing our server or the owner can do removes them;
only Razorpay's support can, if it agrees (the message's question on erasure).

**What the product's privacy wording must therefore say** (the owner's
policy page; proposed wording for the owner to adapt):

> Payments are handled by Razorpay Payments Private Limited. When you pay,
> Razorpay's page asks for your phone number and email address and your card
> or UPI details. Razorpay keeps these with your subscription and its
> payments, under its own privacy policy and India's rules for payments. We do
> not receive your card or UPI details. We keep a record of your subscription
> and payments (dates and amounts) with your account. If you ask us to delete
> your account, we delete everything we keep and ask Razorpay to erase your
> phone number and email address from its records; Razorpay decides what it
> may erase.

### 9. The owner's commands

`pnpm account <command>`, as AO section 13, with these changes. `end`,
`delete` and `sync` need the Razorpay settings, and `sync --all` the plan's
id too; the others need the database only. As built in R5.

*   **`account show <email>`**: as today, with the line `Stripe:` replaced by
    one line per subscription, newest first, from the database:
    `Razorpay:   sub_… active, made 2026-12-14 08:12 UTC, read 2026-12-14 09:00 UTC`.
    A subscription cancelled as a duplicate says so:
    `sub_… cancelled as a duplicate, made …` (from `duplicate`, section 7).
    Then the payments: each
    row's period, amount and currency, and "refunded" where it applies. The
    renewal line reads as today. While the hourly sweep cannot sync the
    account (section 4), a line
    `Sweep:      not synced since 2026-12-15 09:00:00 UTC; last: <why>`, the
    time of the run's first failed pass and the last pass's reason. It makes
    no call to Razorpay.
*   **`account grant <email> --until <day>`**: the grant ends at the end of
    `<day>` in India, midnight IST as the next day begins, the instant a
    Razorpay period ending that day ends (E11). So the app's [last day paid]
    is `<day>` and a plan paid for during the grant starts the day after, in
    a browser in India. (Corrected in R5: it ended at 23:59:59 UTC, which a
    browser in India read as the day after.) A browser east of India reads
    a grant's last day, as it reads a paid period's, one day late; this is
    not solved. Before it gives the grant it warns, and asks unless `--yes`:
    as AO has it for an account with no paid time; and, decided by the
    owner on 2026-12-15, for each live subscription, that Razorpay will
    still charge it on its own date, or on the day it starts for one made
    to start later, which it names, so the person may pay for days the
    grant covers. It answers
    `<address> is paid until the end of <day> in India (<time> UTC).`, or,
    when the account was already paid until later,
    `<address> is paid until <time> UTC, later than this grant, which ends at the end of <day> in India (<time> UTC).`
*   **`account uncount`**: unchanged.
*   **How `end` and `delete` find what to cancel.** They run outside the
    server's queue and the database may be behind, so they first read from
    Razorpay every stored subscription that is not in a final state
    (`cancelled`, `completed`, `expired`), and then cancel every one that is
    live **or `created`**: an unfinished subscription can still be paid until
    its `expire_by`. An account with no stored subscription makes no call to
    Razorpay, as an account with no Stripe customer does today. The Razorpay
    client is made only when a call is needed, as `stripe: () => Stripe` is
    today, so a command on a grant-only account needs no Razorpay settings.
*   **`account end <email>`**: for a refund. Cancels those subscriptions at
    once in Razorpay with their unpaid invoices, then ends every entitlement as
    today (paid-until set to one second more than 7 days before now), and
    records `cancelled` `{ why: "owner" }` and `end`. When Razorpay does not
    cancel, nothing is ended, as today. It then says "Refund the payment in
    Razorpay's dashboard (Transactions, Payments) if you have not." It makes no
    refund itself.
*   **`account delete <email> [--yes]`**: as today, with Razorpay in place of
    Stripe:
    1.  It names the account and asks, as today.
    2.  It cancels those subscriptions at once, with their unpaid invoices.
        When Razorpay cannot be reached it deletes nothing and exits 1, so no
        subscription that may still charge is left without its account.
    3.  It deletes the account's rows in every table, `razorpay_subscriptions`
        included, in one transaction.
    4.  It prints what it removed, the reminder to delete the Auth0 users as
        today, and: "Razorpay keeps the phone number and email address given on
        its payment page, on these subscriptions and their payments: sub_…,
        sub_…. No call removes them. To ask Razorpay to erase them, write to
        Razorpay's support from the dashboard naming these subscriptions."
    If a new subscription appears for the account while the command is
    cancelling (a checkout started meanwhile), it deletes nothing and tells
    the owner to run it again.
*   **`account sync <email>`** (new): runs `syncAccount` for the account,
    reading every paid invoice's payment (not only recent ones), and prints
    what changed. The owner runs it after a refund in the dashboard, or to
    answer "I paid but the app says free".
*   **`account sync --all`** (new, Q17): first lists every subscription of
    each plan the server is set with (`GET /v1/subscriptions?plan_id=…`,
    100 at a time, E15). Any subscription whose `notes.account` names an
    existing account and that the server does not have is stored for it,
    with Razorpay's `created_at` as the time it was made, oldest first, so
    the duplicate rule still keeps the earliest made. Then it syncs every
    account that has a subscription, one at a time, in the account's queue,
    reading every paid invoice's payment as `account sync <email>` does. It
    is the remedy after a database restore (AO, Backups): without it, a
    subscription made after the last replicated change would be unknown to
    the server. Subscriptions whose note names no account here are counted
    and left alone (corrected in R5: they were to be listed; the test
    account holds hundreds, of databases long gone). It prints what it
    found, then per account the subscriptions it stored again and what the
    sync changed, in the lines of `account sync`, or why it was not synced,
    and goes on; it ends with a count and exits 1 when an account was not
    synced. When Razorpay does not answer the list, nothing is stored or
    synced. A `429` is retried as for every call (section 3).

The commands run in their own process, outside the server's per-account
queue. A command and the server syncing one account at the same moment can
interleave; section 3 says why the result is still right after the next
sync.

### 10. Settings, and Razorpay's library or plain calls

**Settings** (`server/config.ts`), replacing `STRIPE_*`:

| Setting | Meaning |
| --- | --- |
| `RAZORPAY_KEY_ID` | The API key's id, `rzp_test_…` or `rzp_live_…`; it is also put in the hand-off page's form. A value with another start is refused at start |
| `RAZORPAY_KEY_SECRET` | The API key's secret: Basic authentication on every call, and the key of the checkout's signature |
| `RAZORPAY_WEBHOOK_SECRET` | The secret set on the webhook endpoint in Razorpay's dashboard |
| `RAZORPAY_PLAN_ID` | The rupee plan. Section 12 adds one per currency |
| `RAZORPAY_API_BASE` | Optional. Razorpay's API address when it is not `https://api.razorpay.com`: the stand-in's |
| `RAZORPAY_CHECKOUT_URL` | Optional. Where the hand-off page posts; `https://api.razorpay.com/v1/checkout/embedded` by default, the stand-in's in tests. Its origin is the hand-off page's `form-action` |

The first four are required: the server does not start without them, as it
does not without `STRIPE_*` today. Since `docs/designs/sign-up-only.md`, they
are required unless the server is started with `PAYMENT=off`. The real suite,
which receives no events, passes a random `RAZORPAY_WEBHOOK_SECRET` of its own. `readStripeAccess`
becomes `readRazorpayAccess` (the key id, the key secret and the API base),
which the `account` command reads only when a call is needed.

**Plain HTTPS calls, not Razorpay's library** (Q15). The server makes about
ten different calls to Razorpay. The owner decided on 2026-12-14 (Q15) to call them with
Node's own `fetch` from one module, `server/razorpay.ts`, because:

*   the server needs its own handling of a `429` with `Retry-After`, its own
    time limit per call, and a different address for the stand-in, all in
    one place, whatever a library does;
*   the library, `razorpay` 2.9.8 on npm, brings `axios` (its manifest, read
    with `npm view` on 2026-12-14) as a second HTTP
    client into a server that has none, for calls that are each a URL and a
    JSON body;
*   the server checks every answer it reads with its own narrow checks, as it
    does for Auth0's answers, so a library's types would not be relied on;
*   the two signature checks are a few lines of `node:crypto`.

How the library handles a different address and rate limits was not checked
in this design. This departs from the owner's earlier choice of libraries in
AO A26, and is recorded under Departures. Should the library ever be wanted,
only `server/razorpay.ts` changes.

`server/razorpay.ts` is the only file that knows Razorpay's addresses, field
names and signatures, as `server/auth.ts` is for Auth0.

### 11. Tests

**The stand-in.** `server/standins/razorpay.ts` replaces
`server/standins/stripe.ts`: a small HTTP server on `127.0.0.1:4175` under
Playwright and a free port in unit tests. Like the Stripe stand-in, it lives
under `server/` because the server's unit tests use it. It imitates what the
test account showed, including where that differs from Razorpay's
documentation:

*   **The API calls the server makes**: create, read, list by plan and cancel
    a subscription; list a subscription's invoices; read a payment and an
    order's payments; cancel an invoice; read a plan. Basic authentication
    with its own key.
*   **Refusals as Razorpay words them**: an unknown field on create, or a
    filter by `customer_id` or `notes` on the list, is answered
    `400 BAD_REQUEST_ERROR` "… is/are not required and should not be sent"
    (E9, E15); a second cancel "Subscription is not cancellable in cancelled
    status." (E18); cancelling a paid invoice is refused (E19).
*   **The fields it records** of each create, for the test that only the
    fields of section 1 were sent (G10).
*   **Hosted Checkout**: `POST /v1/checkout/embedded` shows a page with the
    form's `name` and amount and three buttons: **Pay**, **Fail** and **Cancel
    Payment**. Pay marks the subscription paid and posts the three signed
    fields to `callback_url`; Fail posts the unsigned `error[...]` fields with
    no subscription id (E6); Cancel Payment goes to `cancel_url` by GET with
    nothing added (E7). Without `amount` and `currency` it shows "₹NaN", as
    Razorpay does (E3). The page is opened as `http://localhost:4175` while the
    app is `http://127.0.0.1:4173`: two different sites, so the return carries
    no session cookie, as in production. (`127.0.0.1` on two ports would be one
    site, and the test would pass for the wrong reason.)
*   **The subscription's page**, `short_url`: for a paid subscription, "Update
    Payment Method", which records a ₹5 authorisation and, if a test asks,
    pays the newest unpaid invoice (since Q8 is open).
*   **A first payment not yet confirmed** (Q10): if a test asks, a paid
    subscription reads `created` and its paid invoice `issued`, with no
    period, until the test confirms it, so the return comes back
    `confirming` and the app's check-ins find the payment later.
*   **What Razorpay does that a careless server would trust**: on a first
    payment, `current_start` is the payment time and `current_end` midnight IST
    a month on; card subscriptions have no customer; a renewal's invoice is
    issued with its dates before it is paid; a failed renewal still moves
    `current_start` and `current_end` on and leaves the subscription `active`
    (E13, E23); a refund leaves the invoice `paid` (E16); a cancel with
    `cancel_at_cycle_end: true` answers `200` and changes nothing (E17); a
    `created` subscription past its `expire_by` refuses payment but reads
    `created` for a while before `expired` (E29); several live subscriptions
    for one person are allowed (E20).
*   **A charge that takes time to settle**: a renewal's payment is `created`
    first and becomes `captured` or `failed` after a delay a test sets in
    seconds (Razorpay's took about six minutes, E22), or at once on a
    control. A renewal for which the test sets no delay is charged at once.
*   **Controls under `/test/`**, for a test to: renew a subscription (paying
    or failing, with chosen invoice dates); set its status (`pending`,
    `halted` and the rest, which Razorpay's test mode cannot reach); refund a
    payment fully or in part; answer the next requests `429` with a
    `Retry-After`, or not at all; and send a signed event of any type to the
    server's webhook.

**The everyday suite.** `pnpm test`, no network. Server unit tests beside the
code (AO section 11) and browser tests:

*   **Unit**: `server/razorpay.test.ts` (the checkout signature against a
    known vector, a wrong one, one of another length; the webhook signature;
    `429` then success, `429` three times, a time-out); `server/paidTime.test.ts`
    (paid invoices only; `current_end` moved without payment changes nothing;
    an issued invoice with dates changes nothing; a full refund ends the
    period at its start and the account does not become free; a partial one
    keeps it; `charge_failed` set from a failed payment while `active`, and
    from `pending`; cleared by a later payment; `will_not_renew`; a lapsed
    account's live subscription cancelled with its unpaid invoices; a second
    live subscription cancelled; the settling timer; two syncs at once give
    the result of the later read; an invoice without `billing_end`);
    `server/billing.test.ts` (rewritten: checkout stores the subscription
    before answering, sends only the fields of section 1, reuses an unfinished
    one, sends a paid account back, cancels a lapsed account's old one first,
    answers `payment-unavailable`; the hand-off page's exact content and its
    policy; `pay.js`; every row of the return's table; a return with a cookie
    and one without behave alike; the recovery of a signed unknown
    subscription; the 10-second rule; the cancelled route; `plan`, `cancel`,
    `payment-method` and `invoice`); `server/razorpayWebhook.test.ts` (a bad
    signature, each event shape, an unknown subscription, `200` before the
    sync ends, a repeat and events out of order); `server/account.test.ts`
    (the check-in's three new sync conditions); `server/commands.test.ts`
    (`show`, `end`, `delete` and `sync` against the stand-in, Razorpay not
    answering); `server/db.test.ts` (the second migration on a file of the
    first version); `server/app.test.ts` (`form-action 'none'` on every
    response but the hand-off page).
*   **Browser**: `tests/e2e/account-paid.spec.ts` rewritten for CUJs 1 to 7
    and 10, with the stand-in's Pay, Fail and Cancel Payment; the warnings
    with the browser's clock moved; the lapse and the server's cancel, seen
    through the check-in of a lapsed account (the sweep itself is tested in
    `paidTime.test.ts`). Back from Razorpay's page goes to the app's page,
    not the hand-off page (E61). A new `tests/e2e/account-plan.spec.ts`
    for CUJs 8 and 9 and the payments list. `tests/e2e/network.spec.ts`
    checks every row of section 8, that the only requests to another origin
    are the form POST and navigations to the stand-in, and that the hand-off page
    loads nothing but `pay.js`.

**The real suite** (`pnpm test:real`, AO section 11) against the business's
Razorpay test account, with the test key (the suite refuses a key id that
does not start `rzp_test_`). It needs no webhook, no clock and no tool of
Razorpay's. In one test, on one test user, as today:

1.  Pays on the real Hosted Checkout with the test card 4718 6091 0820 4366
    (E37), choosing **Failure** on Razorpay's demo bank page: comes back to
    `/?payment=failed`, still free.
2.  Starts again (the same subscription is reused) and chooses **Cancel
    Payment**: comes back to `/?payment=cancelled`.
3.  Starts again and pays, demo bank **Success**: comes back as paid, at
    once; `account show` lists the subscription `active` and a paid-until
    equal to the invoice's `billing_end`; the hand-off page was served with the
    real policy and the form went through.
4.  Cancels in "Your plan": the subscription reads `cancelled` with the test
    key, paid-until is unchanged, S3, the "paid until the end of" warning, shows with the
    browser's clock moved.
5.  Refunds the payment with the test key's refund call and runs
    `account sync`: paid-until is the period's start.
6.  `account end`: lapsed; the pay page shows. Pays by UPI with the test id
    `success@razorpay` (on Hosted Checkout UPI is a field for a UPI id, not a
    QR code; E60), or by the test card should Razorpay refuse UPI for an
    unregistered website, saying so in the run's log: paid again.
7.  `account delete`: the UPI subscription reads `cancelled`, the server keeps
    nothing, the session is refused, and the command printed the subscription
    ids for an erasure request.

**By hand, from `tests/real/README.md`**: a renewal. In Razorpay's test
dashboard, "Charge this now" on the test subscription, then
`account sync` about six minutes later: paid-until moves a month (E22). The
dashboard's notice "Charge attempt failed" after a success is wrong and is
ignored (E22). It can be done once per period per subscription.

**Only the stand-in can show**: a failed renewal, `pending`, `halted`, the 7
days, the lock and the server's cancel (E23, E24: test mode cannot produce
them); a charge settling; a `429`; Razorpay not answering; events, duplicates
and out of order (E32); a second live subscription; a partial refund.

**Keeping them in step**: as in AO, a journey that fails in the real suite
where it passes against the stand-in means the stand-in is wrong, and it is
corrected in the same change. What the real host shows in its first month
(Q3, Q10) is written back into the stand-in.

**What neither suite shows**, for the pass on the real host: live mode
(fees, real one-time codes, UPI AutoPay in live, renewal timing); the
webhook on the real domain; a real card and a real UPI app.

### 12. Dollars and pounds, for later

Built only after Q2 passes. What is designed now, so nothing built for
rupees has to be undone:

*   **One plan per currency** (E27). Settings `RAZORPAY_PLAN_ID_USD` and
    `RAZORPAY_PLAN_ID_GBP` join `RAZORPAY_PLAN_ID`. Each subscription already
    records its plan, and each payment its currency (section 7).
*   **How a plan is chosen.** The person chooses. Our server is told nothing
    that could place them (no IP lookup, which would be a new outbound use of
    their address). Before the app leaves for payment (from "Upgrade", "Pay
    for the plan" and the pay page alike), it shows three choices in a small
    dialog of its own:
    "Indian rupees (cards, UPI and bank mandates in India)", "US dollars
    (cards)", "Pounds sterling (cards)", with one preselected from the
    browser's time zone (`Asia/Kolkata` suggests rupees, `Europe/London`
    pounds, an American zone dollars; anything else, none). The choice
    navigates to `billing/checkout?currency=usd`, and the server fills the pay
    page's form from that plan. UPI and bank mandates are rupees only (E27),
    which the words say. The server's auto-posting hand-off page does not change.
*   **What the person sees**: Razorpay's page with the amount in their
    currency, card only.
*   **What must be proved first**, in the test account, after activation:
    a USD plan is accepted; a USD subscription is paid through Hosted
    Checkout with an international test card (Razorpay documents Hosted
    Checkout as India only, E50); its invoice is in USD with `billing_start`
    and `billing_end`; one "Charge this now" renewal settles in USD; the
    return's signature is the same; Razorpay's page asks foreign customers
    for the same details (Razorpay warns businesses outside India that an
    international payment fails with a dummy email or phone, E34; whether
    that applies to an Indian business is unconfirmed). And from the accountant: whether these sales are exports of
    services, how the customer's location is evidenced, UK VAT from the first
    sale, and US sales tax.
*   **If Hosted Checkout refuses foreign customers**, the fallback of Q1 (a
    hand-off page on a separate origin with Razorpay's script) is the way, for
    dollars and pounds only.

### Goals, journeys, plan and tests

| Goal | Journeys | Plan | Tests |
| --- | --- | --- | --- |
| G1 | 1, 7 | 1, 8 | `app.test.ts`, `billing.test.ts` (the hand-off page); `network.spec.ts`; real suite step 3 |
| G2 | 1, 7 | 1, 2, 3 | `account-paid.spec.ts`; real suite steps 3, 6 |
| G3 | 1, 2, 3 | 2 | `billing.test.ts` (the return's table, with and without a cookie); `razorpay.test.ts` |
| G4 | 1 to 4 | 2 | `account-paid.spec.ts`; real suite steps 1 to 3 |
| G5 | 5, 11 | 3, 7 | `paidTime.test.ts`; real suite steps 3, 5 |
| G6 | 1, 4, 7 | 1, 3 | `billing.test.ts`, `paidTime.test.ts`; real suite step 2 |
| G7 | 6 | 3, 4 | `paidTime.test.ts`, `account-paid.spec.ts` (stand-in only) |
| G8 | 8, 9 | 5 | `account-plan.spec.ts`; `billing.test.ts`; real suite step 4 |
| G9 | all | 3, 6 | Every browser test runs with no event sent unless the test sends one |
| G10 | 1 | 1, 8 | `billing.test.ts` (the create's fields); `network.spec.ts` |
| G11 | all | 11 | The suites themselves |
| G12 | 12 | 7, 12 | `paidTime.test.ts` (a row keeps its plan and currency) |
| G13 | 11 | 9 | `commands.test.ts`; real suite steps 5, 7 |

## Every user-facing sentence

"Kept" means it is in the app today, word for word. The owner approved every
new and changed sentence on 2026-12-14, with the decisions of Q12, Q13 and
Q14, except S32, which still depends on Q6. In the words:

*   [date] is a date written as the app writes dates today ("14 January
    2027").
*   [last day paid] is the day of paid-until minus one second (Q13): for a
    period paid until midnight IST on 14 January 2027, "13 January 2027".
*   [lock date] is the day of the lock date (paid-until plus 7 days), as
    today: "21 January 2027" in the same example. The lock falls as that day
    begins, so "before [lock date]" and "on [lock date]" stay true.

| # | Where | Words | Status |
| --- | --- | --- | --- |
| S1 | Paid warning, a failed charge (`PlanNotice.tsx`) | "Your payment failed. [Change payment method] before [lock date]" | Changed, approved. It was "Your payment failed. [Update your card] before [lock date]", the link to Stripe's portal; the link now opens Razorpay's page in a new tab. Its words "Change how you pay" became "Change payment method" (owner, 2026-12-16) |
| S1a | The link of S1, for a screen reader only (its description) | "Opens in a new tab" | New, approved by the owner on 2026-12-15 |
| S2 | Paid warning, renewal not confirmed | "We can't confirm your renewal. Connect before [lock date] to keep working." | Kept words; shown from 2 days after paid-until, not from paid-until (Q12), approved |
| S3 | Paid warning, plan will not renew | "Your plan is paid until the end of [last day paid]. You lose access to your projects 7 days after the plan ends." | Changed (Q13), approved. It was "Your plan ends on [paid-until]. You lose access to your projects 7 days after the plan ends." |
| S4 | Pay page (lapsed) | "Your plan has lapsed"; "Your paid time and the 7 days after it have ended, so your projects are locked until the plan is paid."; "Signed in as [address]"; "Pay for the plan"; "Sign out"; "Code: lapsed" | Kept |
| S5 | Page `payment-unavailable` | "We can't reach our payment provider"; "Nothing was charged. Try again shortly."; "Back to the app" | Kept |
| S6 | Free note and not-added message | "You have used your 10 free documents." "Upgrade"; "Not added: you have used your 10 free documents." "Upgrade" | Kept |
| S7 | Account menu | "Free plan"; "Paid plan"; "Upgrade"; "Manage plan"; "Sign out" | Kept; "Manage plan" now opens "Your plan" |
| S8 | Return, paid (notification area, notice) | "Your payment went through. Your plan is paid until the end of [last day paid], and then renews." | New, approved |
| S9 | Return, confirming (notice) | "Razorpay has not yet confirmed your payment. This can take a few minutes; the app checks again by itself." | New, approved |
| S10 | Confirming, after 10 minutes (notice) | "We could not confirm your payment yet. If you paid, your plan starts as soon as Razorpay confirms it; you don't need to pay again." | New, approved |
| S11 | Return, failed (failure) | "Your payment did not go through. Try again, or pay another way." with the action "Try again" | New, approved |
| S12 | Return, left (notice) | "You left Razorpay's page before paying. Nothing was charged." | New, approved |
| S13 | Hand-off page (ours, while posting) | Title "LocalGuard AI: payment"; "Taking you to Razorpay to pay…"; button "Continue to Razorpay" | New, approved |
| S14 | Hand-off page, reached with Back | "The payment was not finished." "Back to LocalGuard AI" | New, approved |
| S15 | Razorpay's page, from our form | Seller "LocalGuard AI"; description "Monthly plan" | New, approved (Razorpay shows them) |
| S20 | "Your plan", renewing | Heading "Your plan"; "Your plan is paid until the end of [last day paid], and then renews." | New, approved |
| S21 | "Your plan", ending (cancelled or grant) | "Your plan is paid until the end of [last day paid]. You lose access to your projects 7 days after the plan ends." | New place for S3's words, approved |
| S22 | "Your plan", a failed charge | "Your last payment failed. Change payment method before [lock date]." | New, approved. Its words "Change how you pay" became "Change payment method" (owner, 2026-12-16) |
| S23 | "Your plan" | "Change payment method" (opens Razorpay's page in a new tab) | New, approved. Its words "Change how you pay" became "Change payment method" (owner, 2026-12-16) |
| S24 | "Your plan" | "Cancel plan" | New, approved |
| S25 | "Your plan", nothing live | "Resubscribe" once the account has paid; "Subscribe" when it never has, as on a grant alone | Changed by the owner on 2026-12-16 ("Resubscribe"); it was "Pay for the plan", S4's words. "Subscribe" is the planning session's, for the owner to confirm |
| S26 | "Your plan" | "Payments"; a table with the columns "Date", "Total", "Status" and "Actions"; each row the day paid, the amount written as "₹1,299.00", "Paid" or "Refunded", and "Invoice"; "Close" | Changed by the owner on 2026-12-16: it was "[day paid]: [amount], for [from] to [until]" with "Refunded" where it applied. "Date", "Total", "Status", "Actions" and "Paid" are new, for the owner to approve |
| S27 | "Your plan", per payment (Q9 found a readable invoice, E65) | "Invoice" | New, approved |
| S28 | "Your plan" | "No payments yet." | New, approved |
| S29 | "Your plan", no answer | "We can't reach our server. Try again shortly." | Kept words (the sign-in page's), new place |
| S30 | Cancel question | Heading "Cancel your plan?"; "Nothing more will be charged. You can use the app until the end of [last day paid]. Your projects lock 7 days after that, on [lock date], unless you pay again."; "Cancel plan"; "Keep plan" | New, approved |
| S31 | Cancel, Razorpay not answering | "We can't reach our payment provider. Your plan is unchanged. Try again shortly." | New, approved |
| S32 | "Pay for the plan" before paid-until, only if Q6 finds that `start_at` does not work | "Your plan is paid until the end of [last day paid]. A new plan is charged today and runs for a month from today." with "Pay now" and "Not now" | Not used: Q6's try found that `start_at` works (E63) |
| S33 | Nowhere (it was on the pay page, in "Your plan" and in the free documents' note) | "Payment is in Indian rupees, by an Indian card, UPI or bank mandate." | Removed from everywhere by the owner on 2026-12-16 (Q14) |
| S34 | After cancelling (notice) | "Your plan is cancelled. It is paid until the end of [last day paid]." | New, approved |
| S35 | "Your plan", in the box of a round "i" beside "Resubscribe" or "Subscribe", only while paid time remains; also the "i" button's name for a screen reader | "Your new plan starts on [first day of the new plan]. Razorpay takes ₹5 now to confirm how you pay, and returns it." | New, approved by the owner on 2026-12-15; moved into the "i" by the owner on 2026-12-16 (it was a line under the button). [first day of the new plan] is the day after [last day paid] |

Razorpay's own pages are in Razorpay's words, which the app does not set.
The restore question before leaving the app ("Leave without your restored
results?") is kept, and asked before "Upgrade" and "Pay for the plan" as
today; "Change payment method" and "Invoice" open a new tab and do not ask.

## Alternatives Considered

The gateways are from the comparison of 2026-12-14, which started from the
RBI's register of authorised payment aggregators. Its working notes are
outside the repository; the facts used here are in the appendix.

### Other gateways

#### A1. Cashfree

*   **Pros**: Documents recurring card charges on international Visa and
    Mastercard cards in dollars and pounds; a payment link that carries a
    subscription and a return address, with no script; a Simulate call that
    sets a test payment's outcome; fees of 1.95–2% plus ₹7.5 per mandate
    charge.
*   **Cons**: Does not retry failed card or bank-mandate renewals at all; no
    cancel at the end of the period; its payments carry no period dates, so
    paid time would be worked out from charge dates; no list by customer, and
    missed events cannot be replayed; and creating a subscription requires the
    customer's email and phone from the merchant's server, which breaks G10.
    UPI AutoPay is switched on by an account manager. An RBI penalty in March
    2026.
*   **Reason for Rejection**: Rejected by author on 2026-12-14, after the
    comparison ranked it second: the email and phone requirement and the
    missing period dates weaken the server's design most.

#### A2. PayU

*   **Pros**: Authorised for all three kinds of aggregation since May 2025;
    hosted page by form POST with a return.
*   **Cons**: Foreign cards are charged in rupees only, on demand; in its
    standard flow the merchant's server must send each pre-debit notice and
    each charge itself; its mandate events show no signature; the form needs
    the customer's name, email and phone.
*   **Reason for Rejection**: Fails dollars and pounds outright, and has the
    largest gaps of the four.

#### A3. Paytm Payment Gateway

*   **Pros**: Cards, UPI, bank mandates and wallet; hosted page by form POST.
*   **Cons**: Rupees only; subscriptions for enterprise customers on request;
    documentation contradicts itself on whether it renews by itself; barred
    from onboarding new merchants from November 2022 to August 2025.
*   **Reason for Rejection**: Cannot charge dollars or pounds; not a candidate
    on its own.

#### A4. The rest of the register, Stripe and a merchant of record

*   PhonePe and Pine Labs take subscriptions by UPI only; Easebuzz and Airpay
    have no card mandates; CCAvenue publishes no API for its subscriptions;
    PayGlocal takes international cards only; Adyen onboards India through an
    account manager. Stripe is closed to new Indian businesses (E55). Paddle,
    a merchant of record, would be the seller and take on tax abroad.
*   **Reason for Rejection**: Each fails one of the screen's criteria; a
    merchant of record is a non-goal by the owner's decision.

### How to pay with Razorpay

#### A5. The subscription's own page (`short_url`) and an "I have paid" step

*   **Pros**: Razorpay's documented page for a subscription's first payment;
    no form of ours, no policy change.
*   **Cons**: It never returns the person: after paying they stay on
    Razorpay's page, its "Yes, exit" only closes a dialog, and Create
    Subscription refuses every return field (E9). The app would need a page
    where the person, back by their own means, presses "I have paid" while the
    server reads Razorpay until the subscription shows paid. The project open
    before paying would be lost unless the person found the tab again.
*   **Reason for Rejection**: Hosted Checkout returns the person with a signed
    answer (E2, E4), which makes this step unnecessary. Kept as the second
    fallback if both Hosted Checkout and A6 are refused.

#### A6. Razorpay's script on a page of a separate origin

*   **Pros**: Razorpay's documented way to take a subscription's first payment
    and return (`checkout.js` with `callback_url` and `redirect: true`), with
    the same signed POST back (E5). The script would run on a page of the
    business's that is not the app.
*   **Cons**: Razorpay's script, and the third-party frames it loads, run on a
    page of ours; a second origin to host, certify and give its own policy.
*   **Reason for Rejection**: Not needed while Hosted Checkout works (Q1). It
    is the recommended fallback if Razorpay says Hosted Checkout is not
    supported for subscriptions, subject to the owner's approval.

#### A7. A billing service on top of Razorpay (Chargebee or Zoho Billing)

*   **Pros**: Chargebee gives a hosted checkout that returns, a hosted portal,
    retries for a set time followed by cancellation, a clock for tests and a
    tool that forwards events to a developer's machine.
*   **Cons**: Chargebee's Razorpay connection is a private beta, and Chargebee
    says Razorpay mandates through it are for Indian cards in rupees only, so
    dollars and pounds would be lost; its webhooks use a password, not a
    signature; it costs about 0.75–0.8% of billing on top of Razorpay's fees.
    Zoho Billing needs the customer's email and name for its checkout, opens
    its portal by an emailed invitation, and costs ₹2,999–3,499 a month.
*   **Reason for Rejection**: Less to build, but rupees only, a beta
    dependency, a cost per sale, and a second party holding customer data.

#### A8. Razorpay's cancel at the end of the cycle

*   **Pros**: The usual way a plan ends: it renews no more and nothing changes
    until then.
*   **Cons**: In the test account it left no trace in the API (status,
    `has_scheduled_changes` and every date unchanged), could not be undone by
    any call tried, and did not stop a renewal charged afterwards (E17). The
    server could not show the person that their plan will end, or be sure it
    will.
*   **Reason for Rejection**: Cancelling at once gives the person the same
    paid time, because paid time comes from paid invoices (E18), and its
    effect can be read back.

#### A9. Reading paid time from the subscription

*   **Pros**: One read per account: `status` and `current_end`, as Razorpay's
    own guidance suggests combining with invoices.
*   **Cons**: `current_start` and `current_end` moved forward on renewals that
    failed, and the next period's invoice is issued with its dates before it is
    paid (E13). A server reading them would extend paid time for nobody's
    money, and the 7 days would never start.
*   **Reason for Rejection**: Paid time comes only from paid, unrefunded
    invoices (section 3).

#### A10. Razorpay's own library

*   **Pros**: Razorpay maintains it; fewer lines in our server.
*   **Cons**: Brings `axios`; our rate-limit, time-limit and stand-in handling
    are needed anyway (section 10).
*   **Reason for Rejection**: Rejected by the owner on 2026-12-14, accepting
    the drafter's recommendation (Q15).

#### A11. Taking card details on our own page (server-to-server)

*   **Pros**: No page of Razorpay's at all.
*   **Cons**: Our server would receive raw card numbers, with the card
    industry's security duties; cards and rupees only (E51).
*   **Reason for Rejection**: Card data must never reach us (HLD).

#### A12. Answering events `500` until the sync succeeds (as AO does for Stripe)

*   **Pros**: Razorpay sends the event again later.
*   **Cons**: Razorpay switches an endpoint off after 24 hours of failures,
    and a sync slowed by Razorpay's rate limit can pass its 5-second limit
    (E31).
*   **Reason for Rejection**: The design does not depend on events (section 6).

## Risks and Mitigations

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Hosted Checkout is undocumented for subscriptions (E1, E2) | Razorpay changes or stops it, and nobody can pay | Ask support (Q1). The fallback, A6, changes only the hand-off page; the return and the rest are the same. The real suite would show a change in test mode |
| A failed renewal behaves differently in live mode (Q3) | The "payment failed" warning shows late or not at all | The lock does not depend on it: paid-until and our clock decide, and S2 still warns. The first month on the real host is watched and the stand-in corrected |
| Card renewals stop in live mode for subscriptions set up this way (`token_recurring_status=rejected`, E49) | Every renewal fails | Ask support (the message's question on Hosted Checkout asks what `token_recurring_status` means); one live renewal is watched before any announcement. A failure locks no one early: the 7 days apply |
| Razorpay holds settlements | Money is held for weeks; reserves of up to 75 days on international payments are documented (E41) | Not a risk to users' access. The owner keeps the business's records ready for Razorpay's checks and watches the first settlements |
| Razorpay's page redirects the form's POST to another host | Chrome's `form-action` blocks it and nobody can pay | The real suite runs with the real policy and would fail; the fix is one origin added to the hand-off page's `form-action` |
| A person's phone and email stay at Razorpay after deletion (E34) | An erasure request cannot be completed by us | The privacy wording says so; `account delete` prints the ids for Razorpay's support (the message's question on erasure) |
| `billing_start` and `billing_end` are not in Razorpay's field tables (E12) | Razorpay drops them and paid time cannot be read | They were on every paid invoice seen. A missing one writes no row and is reported (section 3); ask support |
| Two live subscriptions for one person (E20) | Charged twice | The per-account queue and reuse of an unfinished one; a second live one found is cancelled; the owner refunds |
| The server's memory queue and timers are lost on a restart | A sync is delayed | Every sync is also triggered by the check-in and the hourly sweep |
| A stored subscription Razorpay does not recognise, as when the server is set with a key of the other mode | Every sync of that account fails, and the account keeps what it last had | It is not counted as ended, which would hide the wrong key and could let the account be charged twice (owner, 2026-12-15; section 3). The live host starts with an empty database, so no test-mode subscription is read with the live key (issue 145, item 19) |
| Razorpay's rate limit (E30) | Syncs fail for a while | Retries after `Retry-After`; nothing is written from a failed sync; the next trigger reads again; the plan panel reads only our database |
| The return arrives with a cookie in tests but not in production | A bug that needs the cookie passes the tests | The stand-in's page is on another site (`localhost` against `127.0.0.1`), and the route never reads the cookie |
| Hosted Checkout refuses UPI from a website Razorpay does not have registered (E60) | Nobody can pay by UPI on the real host | The product's website is registered with Razorpay before launch, and one UPI payment is made on the real host (Before launch, items 14 and 23) |
| Our 10-second limit, 1-hour expiry and the return's wait are guesses (Q10, Q18) | People see "still confirming" more than needed | Measured on the real host; each is one constant |
| UPI rules for revoke and pause (Q7, E44) | The business breaks an NPCI rule | Both are now in the message to support, and the accountant is asked (issue 145, items 20 and 21) |
| Razorpay's checkout loads third parties' frames (E36) | A person's browser talks to Stripe and hCaptcha on Razorpay's page | It is on Razorpay's page, not ours; the privacy wording names Razorpay as the processor |
| The rupee plan's GST treatment | The price shown is wrong by 18% | The accountant answers before the plan is made (Q4) |
| A customer abroad cannot pay | Lost sales abroad | Razorpay's own refusal on its page (Q14, reversed 2026-12-16); section 12 once Q2 passes |

## Before launch

What only the owner can do. Each is an item of GitHub issue 145, the owner's
before-launch list, which the planning session updated on 2026-12-14 for this
design.

The first release opens with payment off (`docs/designs/sign-up-only.md`), so
this list is for the payment release.

| Issue 145 | What | Settles |
| --- | --- | --- |
| Item 14 | **Razorpay's verification of the business** (KYC): the company's documents, its bank account, and the account `activated` (E54). Subscriptions switched on in live mode; UPI AutoPay and eMandate confirmed for the account in live mode, with their price (the message's question on UPI AutoPay and eMandate) | — |
| Item 15 | **The four policy pages** on the product's website: Terms and Conditions, Privacy Policy, Refund and Cancellation Policy, and Shipping Policy, which Razorpay requires before it activates international payments (E40). The privacy page carries the wording of section 8 | — |
| Item 16 | **International payments** requested in the dashboard (Account & Settings, International payments), with a purpose code chosen with the accountant; then the dollar and pound check repeated | Q2 |
| Item 17 | **The live plan** in rupees, at the owner's price, its id set as `RAZORPAY_PLAN_ID` | Q4 |
| Item 18 | **The live webhook endpoint** at `<PUBLIC_URL>/api/v1/razorpay/webhook` with the events of section 6 and its own secret as `RAZORPAY_WEBHOOK_SECRET`; one event checked in `account show`, which also checks E56 | — |
| Item 19 | **Live keys** in the host's secret store, never in a file; and, if Razorpay's dashboard offers it, the live key limited to the server's outgoing IP address (Razorpay's documentation of this was not part of the evidence). The live host starts with an empty database (section 3, owner on 2026-12-15) | — |
| Item 20 | **Razorpay's support answers** to the owner's message of twelve questions: Hosted Checkout for subscriptions (with `token_recurring_status`); dollars and pounds; failed renewals; cancel at the end of the cycle; customer ids; erasure; UPI and eMandate in live mode; the subscription's page; `expire_by`; webhooks on a tunnel; whether cancelling revokes a UPI AutoPay mandate and whether pause must be offered; what "Update Payment Method" does after a failed renewal. Each answer goes into the question it settles | Q1, Q2, Q3, Q7, Q8 |
| Item 21 | **The accountant's answers**: GST on the rupee price and whether it includes it; whether Razorpay's invoice can serve as a GST invoice; registration; whether NPCI's "support pause" binds the merchant; and, before section 12, exports, UK VAT and US sales tax | Q4, Q7, Q9 |
| Item 22 | **Razorpay's own messages to the customer**, switched on once the owner has read each in test mode; the brand name and logo on Razorpay's pages set in its dashboard | Q5 (decided) |
| Item 23 | **One real payment on the real host**, the payment part of issue 145's item 2: pay by card and by UPI, the return as paid, the event in `account show`, "Change payment method", cancel, a refund in the dashboard, `account sync`, `account end`, `account delete`; then the first live renewal watched and recorded | Q3, Q10, Q18 |
| Item 24 | **Stripe removed**: the Stripe items leave `server/README.md`'s checklist when the Razorpay build lands, and the Stripe sandbox may then be closed | — |

Issue 145 also now has its item 2 without Stripe's settings (the payment
provider's live mode is items 14 to 24), its item 7 recording the decision
for `account sync --all` (Q17), and its item 13 pointing to this design.

## Detailed Implementation Plan

### Build order

Five slices, each one pull request that leaves `pnpm test` passing, and each
of which runs the real suite where it changes payment (AO section 11). A
sixth, for dollars and pounds, waits for Q2.

1.  **R1. The server pays and syncs with Razorpay.** Razorpay in place of
    Stripe on the server: `server/razorpay.ts`, `server/paidTime.ts` (section
    3 without the timer, the sweep, the duplicate rule and the lapse cancel;
    checkout cancels a lapsed account's old subscription itself), the second
    migration, the settings, the hand-off page and its policy, the
    return and cancelled routes, the webhook, the check-in's conditions, the
    stand-in, and `show`, `end`, `delete` and `sync <email>` against Razorpay.
    The app is not
    changed: "Upgrade" already navigates to `billing/checkout`, and the app
    ignores `?payment=` until R2. `billing/portal` stays, for R1 only, as a
    `302` to the live subscription's `short_url`, so "Manage plan" and the
    warning's link still go somewhere; with no live subscription it answers
    `302` to `billing/checkout`, as the portal route does today for an
    account with no customer, and `/?refused=payment-unavailable` when
    Razorpay does not answer. `syncAccount` in R1 cancels no invoice; the
    checkout's lapse cancel, `end` and `delete` do. Every Stripe file,
    setting, test and the `stripe` dependency go. *Proves*: CUJs 1 and 7 end to end against the
    stand-in (paid at once on return), the return's table and its attacks in
    unit tests, G5 in `paidTime.test.ts`, and the real suite's steps 1 to 3, 6
    and 7. This is the largest slice, as AO's payment slice was; it cannot be
    smaller without keeping Stripe and Razorpay side by side.
2.  **R2. The app's side of coming back.** `?payment=` read once, the notices
    S8 to S12 in the notification area and on the pay page, the "confirming"
    check-ins, S1's new link in a new tab through `billing/payment-method`.
    *Proves*: CUJs 2 to 4 in the browser.
3.  **R3. Renewals, failures and the lock.** The settling timer, the hourly
    sweep, the lapse cancel, the duplicate rule, the cancelling of an ended
    subscription's invoices, the background enforcement at check-in, Q12's
    warning delay. *Proves*: CUJs 5 and 6 and G7 against the
    stand-in: the sweep in unit tests, the lapse cancel in the browser through
    a lapsed account's check-in.
4.  **R4. Managing the plan.** `billing/plan`, `billing/cancel`,
    `billing/invoice/<id>`, "Your plan" and its sentences, "Pay for the plan"
    after a cancel (Q6), `billing/portal` removed. *Proves*: CUJs 8 and 9 and
    G8; the real suite's steps 4 and 5; the network test's new rows.
5.  **R5. The owner's tools and the documents.** `account sync --all`, the
    full `show` (with an account whose sync in the sweep keeps failing), the checklists and READMEs, the proposed `AGENTS.md` line.
    *Proves*: G13 in `commands.test.ts`. Built in R5, with `grant`'s
    warning and a grant's day in India time (section 9), and the fourth
    migration (entry 13).
6.  **R6, later. Dollars and pounds** (section 12), after Q2.

The table lists the entries of each slice.

| Slice | Entries |
| --- | --- |
| R1 | 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 40, 41 |
| R2 | 2, 16, 18, 19, 20, 21, 22, 23, 24, 25, 28, 31, 32, 40 |
| R3 | 3, 7, 10, 11, 15, 16, 18, 20, 31, 33, 35, 40 |
| R4 | 2, 3, 4, 18, 19, 26, 27, 28, 31, 32, 33, 35, 40 |
| R5 | 3, 11, 18, 35, 38, 40, 42 (entry 11 gains `grant`'s warning, owner on R4's questions) |

Entry 39, the pointer notes in `accounts-and-offline.md`, is made in the
pull request of this design, not in a slice.

### Target Files to Create, Modify and Delete

Paths are from the repo's root. "Section" is a section of the Technical Plan
above.

**Server**

#### 1. `server/razorpay.ts` (Create)

*   **Type / Scope**: TypeScript module; the only file that speaks Razorpay's
    API. R1.
*   **Proposed Changes**: `razorpayClient({ keyId, keySecret, apiBase })`
    with one function per call of section 3 and 1 (`createSubscription`,
    `subscription`, `invoicesOf`, `invoice`, `payment`, `orderPayments`,
    `cancelSubscription`, `cancelInvoice`, `plan`; `subscriptionsOfPlan`, used
    only by `account sync --all`, came with R5, and with it a subscription's
    `created_at`),
    each checking the fields it reads and returning a narrow type. One
    `request` function with Basic authentication, a 10-second limit and the
    `429` handling of section 3, throwing `RazorpayUnavailable` for anything
    that is not an answer. `checkoutSignatureValid({ paymentId, subscriptionId },
    signature, keySecret)` and `signatureValid(message, signature, secret)`,
    the webhook's check over the raw body, on which the checkout's builds;
    both in constant time.

#### 2. `server/billing.ts` (Modify: rewritten)

*   **Type / Scope**: Routes under `/api/v1/billing`.
*   **Proposed Changes**: R1: `checkout` (section 1), `pay.js`,
    `return/:subscription` and `cancelled/:subscription` (section 2), and
    `portal` as R1's temporary redirect. `syncCustomer`, `stripeClient`,
    `customerOf`, `storedCustomer` and `voidEndedInvoices` go. R2:
    `payment-method`. R4: `plan`, `cancel` (with `requireOwnOrigin`),
    `invoice/:id`; `portal` goes; checkout's `start_at` and ₹5 amount, and
    the return's `paid` for a subscription that starts later (Q6).

#### 3. `server/paidTime.ts` (Create)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: R1: `syncAccount` with the reads and writes of
    section 3, the per-account queue (`inAccountQueue(accountId, task)`),
    `liveSubscriptionsOf`, and a `thorough` option that reads every paid
    invoice's payment, for `account sync`. R3: the settling timer,
    `sweepAccounts` and `startSweeping`, the lapse cancel, the duplicate rule,
    cancelling an ended subscription's invoices. Checkout's own cancel of a
    lapsed account's subscriptions, R1's, goes: the sync it starts with does
    it. R4: `cancelPlan`, used by
    `billing/cancel`; `startsLater`, and `unfinished` leaving out a
    subscription that starts later. R5: the recovery of `sync --all`
    (`findLostSubscriptions`), the duplicate's mark, and the sweep's failing
    sync kept for `account show` and cleared by a sync that succeeds.

#### 4. `server/payPage.ts` (Create)

*   **Type / Scope**: TypeScript module. R1.
*   **Proposed Changes**: `payPage(fields)`, the HTML of section 1 with each
    value escaped, and `payScript`, the script's text. It shows S13 and S14
    only; S32 and S33 are the app's (entries 20, 23 and 26).

#### 5. `server/razorpayWebhook.ts` (Create)

*   **Type / Scope**: Route. R1.
*   **Proposed Changes**: `POST /api/v1/razorpay/webhook` as section 6.

#### 6. `server/stripeWebhook.ts` and `server/stripeWebhook.test.ts` (Delete)

*   R1.

#### 7. `server/account.ts` (Modify)

*   **Type / Scope**: Route, the check-in.
*   **Proposed Changes**: R1: `syncInWindow` becomes the first two check-in
    rows of section 3's table, through `syncAccount` with the same 5-second
    limit; the Stripe client is replaced by Razorpay's. R3: the third row,
    which starts the sync after answering.

#### 8. `server/headers.ts` (Modify)

*   **Type / Scope**: TypeScript module. R1.
*   **Proposed Changes**: `securityHeaders(modelHost?, formAction?)`, with the
    one changed line of section 1.

#### 9. `server/app.ts` (Modify)

*   **Type / Scope**: The application.
*   **Proposed Changes**: R1: makes the Razorpay client, mounts
    `billingRoutes` with it and `razorpayWebhookRoutes` at `/v1/razorpay`; the
    headers middleware keeps a `Content-Security-Policy` a route set.

#### 10. `server/index.ts` (Modify)

*   **Type / Scope**: Program entry.
*   **Proposed Changes**: R3: starts
    `sweepAccounts` hourly, and once at start, after the database is open; stops it on
    the stop signal.

#### 11. `server/commands.ts` and `server/cli.ts` (Modify)

*   **Type / Scope**: The owner's commands.
*   **Proposed Changes**: R1: `show`'s Razorpay lines, `end`, `delete` and
    `sync <email>` as section 9, with `stripe: () => Stripe` replaced by
    `razorpay: () => RazorpayClient`. R3: the payments in `show`, a line
    each with its period, amount and currency, subscription and "refunded",
    so that a payment landing at the moment of a cancel (section 4) can be
    found. R5: `sync --all`, a duplicate's mark in `show`, a sweep's
    failing sync of an account in `show` (owner, 2026-12-15), `grant`
    warning the owner when the account has a live subscription, which
    Razorpay still charges on its own date (owner, 2026-12-15, on R4's
    questions), and the usage text. Built in R5, which also moved a grant's
    end to the end of its day in India (section 9). `runAccount` takes the
    plan's id as a function of its own, read only by `sync --all`.

#### 12. `server/config.ts` (Modify)

*   **Type / Scope**: Settings. R1.
*   **Proposed Changes**: `RazorpayAccess` and `RazorpaySettings` with the
    settings of section 10 in place of `StripeAccess` and `StripeSettings`;
    `readRazorpayAccess`; the key id's start checked. R5 (added; this entry
    was not listed for R5): `readRazorpayPlanId`, for `account sync --all`.
    R6: the plans per currency.

#### 13. `server/db.ts` (Modify)

*   **Type / Scope**: The database. R1.
*   **Proposed Changes**: A second entry in `migrations` with the table and
    columns of section 7. `firstTables` is not changed. R4 (added; this
    entry was not listed for R4): a third entry with `entitlements.period_end`
    and `razorpay_subscriptions.start_at` (section 7). R5 (added; this entry
    was not listed for R5): a fourth entry with
    `razorpay_subscriptions.duplicate`, `accounts.sweep_failing_since` and
    `accounts.sweep_failure` (section 7), which `account show` needs.

#### 14. `server/events.ts` (Modify)

*   **Type / Scope**: The support log. R1.
*   **Proposed Changes**: The kinds of section 7; `RazorpayEventType` and
    `razorpayEventTypeOf` in place of the Stripe ones. R5 (added; this entry
    was not listed for R5): `sweep-failing`.

#### 15. `server/record.ts` and `server/plan.ts` (Check)

*   R4 (added, owner on 2026-12-15): `record.ts`'s `will_not_renew` holds
    for a grant that ends last only while no subscription is live.
*   R1 and R3: no change is expected. `will_not_renew` and `charge_failed`
    are read from `accounts` as today, and paid-until from `entitlements`. A
    test confirms each claim with Razorpay's rows.

#### 16. `server/standins/razorpay.ts` (Create) and `server/standins/stripe.ts` (Delete)

*   **Type / Scope**: Test helper, a small HTTP server.
*   **Proposed Changes**: R1: everything section 11 lists except the
    statuses `pending` and `halted` and the settling delay; this includes the
    subscription's page (for R1's temporary portal redirect) and the control
    that renews a subscription, paying or failing, with chosen invoice dates.
    The status control is in R1 too: the checkout's rule for a live
    subscription with no paid invoice needs it. R2: the subscription's page can
    pay the newest unpaid invoice when a test asks; and a first payment can be
    held back from confirmation until a test confirms it, for CUJ 2. R3: the settling delay's
    `created` payments on renewal, and a control that settles them at once.
    R4: a subscription made with `start_at` (no invoice until it starts; its
    checkout takes ₹5 and refuses the plan's amount, E63; a start 10 years or
    more ahead refused, E64), an invoice's own page (E65), and controls that
    issue an invoice without charging it, refuse a subscription's next cancel
    (E57) and list its invoices.

#### 17. `server/testing.ts` (Modify)

*   **Type / Scope**: Test helpers. R1.
*   **Proposed Changes**: Starts the Razorpay stand-in in place of Stripe's;
    `razorpaySettings(base)`; a helper that pays through the stand-in's
    checkout page from a test without a browser (posting the form as the page
    would) and returns the subscription id.

#### 18. Server unit tests (Modify and Create)

*   **Type / Scope**: Vitest tests beside the code.
*   **Proposed Changes**: The tests of section 11, in the slice that adds the
    behaviour each tests: R1 `razorpay.test.ts`, `paidTime.test.ts`,
    `billing.test.ts`, `razorpayWebhook.test.ts`, and changes to
    `account.test.ts`, `commands.test.ts`, `config.test.ts`, `db.test.ts`,
    `app.test.ts`; R2 `billing.test.ts` for `payment-method`; R3
    `paidTime.test.ts`, `account.test.ts` and `commands.test.ts` for the
    payments in `show`; R4 `billing.test.ts`; R5 `commands.test.ts` (G13,
    `show`'s new lines, `grant`'s warning and its day in India) and
    `db.test.ts` (the fourth migration).

**The app**

#### 19. `app/account/client.ts` (Modify)

*   **Type / Scope**: The app's only calls to the server.
*   **Proposed Changes**: R2: `paymentMethodAddress`; `rupeesOnly`, S33's
    words, which the free note, the pay page and later "Your plan" share;
    the comments name Razorpay. R4: `plan()` and `cancelPlan()`, each returning a fixed word for
    no answer as `claim` does, and `invoiceAddress`; `portalAddress` goes. R1 and R3: no change.

#### 20. `app/account/PlanNotice.tsx` (Modify)

*   **Type / Scope**: React component. R2 (S1's link, S3's words, S33) and R3
    (S2's delay, Q12).
*   **Proposed Changes**: R2: S33 beside "Upgrade" (Q14); S3 in its new
    words (Q13), with [last day paid] computed as paid-until minus one second.
    S1's link opens `paymentMethodAddress` in a new tab
    in place of a `TripLink` to the portal.

#### 21. `app/account/paymentReturn.ts` (Create)

*   **Type / Scope**: TypeScript module. R2.
*   **Proposed Changes**: Reads `?payment=` once and removes it from the
    address; gives the notice for each word (S8 to S12) as a message for the
    notification area; for `confirming`, asks the gate to check in every
    30 seconds for 10 minutes, a dismissal of S9 included, and then gives
    S10 unless S9 was dismissed. With it, R2 creates
    `app/account/dates.ts`: a date as the app writes it, and [last day paid],
    which `PlanNotice.tsx` and the notices share.

#### 22. `app/account/useAccount.ts` and `app/account/AccountGate.tsx` (Modify)

*   **Type / Scope**: React hook and component. R2.
*   **Proposed Changes**: Hold the payment return's notice and offer it to the
    app through the gate's context; run the "confirming" check-ins; turn the
    notice to S8 when a check-in answers paid. As built in R2, `AccountGate`
    calls `usePaymentReturn` with the gate and its `check`, so
    `useAccount.ts` is not changed.

#### 23. `app/account/GatePage.tsx` (Modify)

*   **Type / Scope**: React component. R2.
*   **Proposed Changes**: The pay page shows the payment return's sentence in
    its card, under its own text, and S33 (Q14).

#### 24. `app/Home.tsx` and `app/ProjectView.tsx` (Modify)

*   **Type / Scope**: React components. R2.
*   **Proposed Changes**: The payment return's notice joins the messages each
    already gives the notification area.

#### 25. `app/account/state.ts` (Modify)

*   **Type / Scope**: TypeScript module. R2.
*   **Proposed Changes**: The comment on `refusals` names Razorpay; nothing
    else. `payment-unavailable` keeps its page.

#### 26. `app/account/PlanDialog.tsx` (Create)

*   **Type / Scope**: React component. R4.
*   **Proposed Changes**: "Your plan" as section 5, with S20 to S31, S34 and
    S35 (S33 removed by the owner on 2026-12-16) (S32 is not used, Q6). It is a dialog like `app/AskDialog.tsx`; meets WCAG 2.2 AA (a labelled
    dialog, focus moved into it and back, every action reachable by keyboard);
    and its links to Razorpay say they open a new tab to a screen reader. As
    built in R4: S34 is said by the gate (`AccountGate.tsx`), which also
    checks in after the cancel, and `AskDialog` gains the name of its
    declining button for "Keep plan".

#### 27. `app/account/AccountMenu.tsx` (Modify)

*   **Type / Scope**: React component. R4.
*   **Proposed Changes**: "Manage plan" opens `PlanDialog` in place of
    `leaveFor(portalAddress)`.

#### 28. `app/README.md` (Modify)

*   **Type / Scope**: Documentation. R2, R4.
*   **Proposed Changes**: The payment return and "Your plan"; the comment
    lines that name Stripe.

**Tests and their setup**

#### 29. `tests/e2e/account.ts` and `tests/e2e/setup.ts` (Modify)

*   **Type / Scope**: Test helpers and global setup. R1.
*   **Proposed Changes**: The Razorpay stand-in's port, key, secrets and
    origin (`http://localhost:4175`) in place of Stripe's, in
    `accountSettings`, which `playwright.config.ts` already passes to the
    server; the global setup starts the stand-in with the server's webhook
    address. `account()`, which runs the CLI, passes `RAZORPAY_KEY_ID`,
    `RAZORPAY_KEY_SECRET` and `RAZORPAY_API_BASE` as well as
    `DATABASE_PATH`. `customerOf` and `paidUntilAgo`'s Stripe calls are
    replaced by `subscribedAs(email, invoices)`, which pays a subscription
    for the account through the stand-in and gives it invoices with chosen
    periods, paid or failed, and by `subscriptionOf(email)`, which reads
    the `Razorpay:` line of `account show`.

#### 30. `playwright.config.ts` (Check)

*   **Type / Scope**: Test configuration. R1.
*   **Proposed Changes**: None expected: it spreads `accountSettings` from
    `tests/e2e/account.ts`, which entry 29 changes.

#### 31. `tests/e2e/account-paid.spec.ts` and `tests/e2e/account-free.spec.ts` (Modify)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**:
    *   R1, `account-paid.spec.ts`: journey 4 of AO and the other tests that
        pay, clicking **Pay** on the stand-in's page; the portal test
        asserting R1's temporary redirect to the stand-in's subscription page
        (which does not return); "an account whose subscription has not
        ended" rewritten to expect `302 /`; journey 6 and "the three
        warnings" rewritten with `subscribedAs`: a failed renewal's warning
        and the lock come from invoices the stand-in gives, and the "will not
        renew" warning from a grant; the restore-tab test through portal,
        checkout and **Pay**; the "payment-unavailable" test.
    *   R1, `account-free.spec.ts`: "Upgrade" then **Pay** on the stand-in,
        where today's stand-in completes at once.
    *   R2: CUJs 2 to 4, with S9 dismissed both before a confirmation and
        through the 10 minutes. R3: CUJs 5 and 6, the lapse cancel. R4: the "will
        not renew" warning after a cancel; the portal test goes.

#### 32. `tests/e2e/account-plan.spec.ts` (Create) and `tests/e2e/network.spec.ts` (Modify)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**: R4: CUJs 8 and 9, the payments list, the cancel
    question, Razorpay not answering, and the dialog by keyboard. The network
    test's rows of section 8: in R1 the hand-off page, `pay.js`, the form
    POST, the return and the cancelled route (today's test, which expects
    `[checkout, return, portal, return]` as GETs with the cookie, is
    rewritten); in R2 `payment-method`; in R4 `plan`, `cancel` and
    `invoice`. R5 (added): in `account-plan.spec.ts`, a grant's day read in
    a browser set to India's time zone, in "Your plan", in the warning of
    the last 7 days and in S35; `tests/e2e/account.ts` gains `grantEnd`, a
    grant's end as the command gives it.

#### 33. `tests/real/` and `playwright.real.config.ts` (Modify)

*   **Type / Scope**: The real suite.
*   **Proposed Changes**: R1: `settings.ts` reads `RAZORPAY_KEY_ID`,
    `RAZORPAY_KEY_SECRET` and `RAZORPAY_PLAN_ID` from the settings file in
    place of Stripe's, refusing a key id that does not start `rzp_test_`;
    `setup.ts` no longer starts Stripe's tool or a clock, and passes a
    random `RAZORPAY_WEBHOOK_SECRET`; `payment.spec.ts` rewritten with steps 1 to 3, 6 and 7 of
    section 11; `README.md` says what the owner adds to the settings file and
    the renewal checked by hand. R3: the renewal by hand in `README.md`,
    with what `account sync` and `account show` say at each step. R4:
    steps 4 and 5. R5: `README.md` gains `account sync --all` run by hand
    against the test account.

**Build, rules and documents**

#### 34. `package.json` and `pnpm-lock.yaml` (Modify)

*   **Type / Scope**: Dependencies. R1.
*   **Proposed Changes**: `stripe` removed. Nothing added (Q15).

#### 35. `server/README.md` (Modify)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: R1: "Payment" rewritten for Razorpay; the settings
    table; what the owner sets in Razorpay's dashboard for the test account
    (the plan, the keys, no webhook needed); "The Stripe API version" removed.
    R3: the sync's changes in Razorpay, the settling timer, the sweep, the
    check-in's third row, `show`'s payments and the stand-in's settling.
    R4: "Your plan". R5: the commands, "Backups" with `account sync --all`,
    and "Before launch" with this document's list in place of "Stripe, live
    mode". Built in R5; "Before launch" names issue 145's items 14 to 24.

#### 36. `.env.example` (Modify)

*   **Type / Scope**: Settings. R1.
*   **Proposed Changes**: The settings of section 10 with test values
    (`rzp_test_replace-me`), in place of `STRIPE_*`.

#### 37. `tools/secrets/scan.ts`, `tools/README.md` (Modify)

*   R1. Razorpay's key secret has no fixed form of its own, so the check finds
    it beside the setting that names it (`RAZORPAY_KEY_SECRET` or
    `RAZORPAY_WEBHOOK_SECRET` with 16 or more letters or digits), and finds a
    key id of either mode (`rzp_live_` or `rzp_test_` and 14 letters or
    digits), which is public but names the business's account. The Stripe
    patterns stay, as a guard that costs nothing. The main defence for
    Razorpay's secrets is still that they are read only from the environment
    (AO, Non-Functional Requirements).

#### 38. `README.md` (Modify)

*   **Type / Scope**: Documentation. R1, R5.
*   **Proposed Changes**: The list of what leaves the browser gains section
    8's rows; Stripe is replaced by Razorpay. R5: the server's line names
    `account sync --all`.

#### 39. `docs/designs/accounts-and-offline.md` (Modify)

*   **Type / Scope**: Design document. In the pull request of this design.
*   **Proposed Changes**: A note at its top and at the head of sections 2, 3,
    5, 7, 11, 12 and 13, saying that payment is now designed in this document
    and that the Stripe text is kept as the record of what was built first.
    Nothing else.

#### 40. `docs/designs/payments-razorpay.md` (Create)

*   **Type / Scope**: This document. Each slice corrects it where the code
    shows it wrong, and says so where it does, as AO's slices did.

#### 41. `.fallowrc.json` (Check)

*   R1. `server/standins/razorpay.ts` falls under the existing `server` zone;
    no change is expected.

#### 42. `AGENTS.md` (Proposed, for the owner)

*   **Type / Scope**: Project rules. R5. The owner decides policy.
*   **Proposed Changes**: The line "The account calls and what each may carry
    are listed in `docs/designs/accounts-and-offline.md`, section 12." gains
    ", and for payment in `docs/designs/payments-razorpay.md`, section 8".
    Proposed in R5's pull request.

Not changed, and why: the engine, the record's claims and keys
(`app/account/keys.ts`, `app/account/record.ts`), the service worker (`/api/`
is never saved, and the hand-off page is under `/api/`), the counting of documents
and the account folders. `docs/PRD.md`, `docs/HLD.md` and
`docs/Implementation-Plan.md` are the owner's to edit (Departures).

### Verification Plan

*   **Compilation/Build**: `pnpm build`, `pnpm build:server`, `pnpm typecheck`.
*   **Unit Tests**: `vitest run --coverage`, with section 11's server tests.
*   **Static Analysis**: `pnpm exec fallow audit` and the folder rules, as
    today; nothing under `server/` imports the app or the engine.
*   **E2E/Integration**: `pnpm test:coverage` against the Node server and the
    Razorpay stand-in.
*   **Real services**: `pnpm test:real` against the business's Razorpay test
    account, run by every slice that changes payment; the renewal by hand
    from `tests/real/README.md`.
*   **The outside checker**: unchanged. This design does not touch how
    outputs are written, so no leak fixture is owed.
*   **Manual**: "Before launch", item 11, on the real host.

--------------------------------------------------------------------------------

## Appendix: Evidence

**Sources.** *Observed*: in the business's Razorpay test account on
2026-12-14, with a test key, by the investigation the owner commissioned
(its notes are outside the repository; test-mode object ids are left out
here). *Documented*: Razorpay's documentation, read on 2026-12-14 in its
Markdown form (each address below also answers with `.md` added). *Confirmed*
means Razorpay's documentation says so, or it was observed and nothing
contradicts it; *unconfirmed* means neither, or the two disagree. Where the
observation and the documentation disagree, the observation is used, and the
entry says so.

| # | Fact | Source | Status |
| --- | --- | --- | --- |
| E1 | Hosted Checkout is an HTML form POST to `https://api.razorpay.com/v1/checkout/embedded`, "a standard redirection-based integration", documented with `order_id`, `callback_url` and `cancel_url`; `subscription_id` is not documented | Documented: [hosted](https://razorpay.com/docs/payments/payment-gateway/web-integration/hosted/), [integration steps](https://razorpay.com/docs/payments/payment-gateway/web-integration/hosted/integration-steps/) | Confirmed for orders only |
| E2 | Hosted Checkout with `subscription_id`, `amount`, `currency` and `recurring=1` takes the authorisation payment of a subscription; the subscription becomes `active` with a paid invoice and a card mandate, as when paid on its own page; Razorpay's checkout answers the POST with its own page | Observed | Unconfirmed by Razorpay (Q1) |
| E3 | Without `amount` and `currency` that page shows "₹NaN" and one-off methods only; with them and `recurring=1` it shows the amount and offers UPI | Observed | Confirmed |
| E4 | After a successful payment Razorpay's page POSTs `razorpay_payment_id`, `razorpay_subscription_id` and `razorpay_signature` to `callback_url`, form-encoded, with `Referer: https://api.razorpay.com/` and no query; being cross-site, a `SameSite=Lax` cookie does not come with it | Observed | Confirmed |
| E5 | The signature is the hexadecimal HMAC-SHA256 of `payment_id\|subscription_id` keyed with the key secret | Observed on Hosted Checkout; documented for Standard Checkout: [subscriptions integration guide](https://razorpay.com/docs/payments/subscriptions/integration-guide/) | Confirmed |
| E6 | A failed payment also POSTs to `callback_url`, with `error[code]`, `error[description]`, `error[source]`, `error[step]`, `error[reason]` and `error[metadata]` (a payment id and an order id); none is signed, and there is no subscription id | Observed | Confirmed; why it is unsigned is asked of support, not yet answered |
| E7 | "Cancel Payment" sends the browser to `cancel_url` by GET with no parameters | Observed on a form with an order; the investigation's summary states the same for the subscription form without a separate record of it | Confirmed for orders; checked for subscriptions by the real suite in R1 |
| E8 | `http://127.0.0.1:<port>/…` was accepted as `callback_url` and `cancel_url` | Observed | Confirmed |
| E9 | The subscription's own page (`short_url`) keeps the customer on Razorpay's site after paying; its "Yes, exit" only closes the dialog; Create Subscription refuses `callback_url`, `redirect_url`, `return_url` and similar with "… is/are not required and should not be sent" | Observed; documented: no such field in [create subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) | Confirmed |
| E10 | Hosted Checkout shows the `name` the form sends as the seller, asks for card number, expiry, CVV and name, then Razorpay's one-time code page and the bank's page, all in the same tab | Observed | Confirmed |
| E11 | After the first payment: `status: active`; `current_start` is the payment time; `current_end` is midnight IST on the same day of the next month; `customer_id` is null for a card; the email and phone typed are copied onto it | Observed | Confirmed |
| E12 | A paid invoice carries `billing_start` and `billing_end` equal to the subscription's `current_start` and `current_end` for the period it paid, so `billing_end` falls at midnight IST; an unpaid one has them null. They appear in Razorpay's sample answers but not in its field tables | Observed; documented by sample only: [fetch invoices](https://razorpay.com/docs/api/payments/subscriptions/fetch-invoices/) | Confirmed by observation; undocumented as fields |
| E13 | The next period's invoice is issued with its dates before it is paid; `current_start` and `current_end` moved forward on renewals that failed | Observed (documentation says to combine with `current_end`; the observation wins) | Confirmed |
| E14 | A card subscription creates no Razorpay customer; renewal payments carried the customer id made for another subscription with the same email and phone | Observed | Confirmed; why is asked of support, not yet answered |
| E15 | Subscriptions can be listed by `plan_id` (100 at a time) but not by `customer_id` or `notes` (`400`) | Observed; documented: [fetch subscriptions](https://razorpay.com/docs/api/payments/subscriptions/fetch-subscriptions/) | Confirmed |
| E16 | A full refund leaves the invoice `paid` with the same amount and period, and the subscription `active`; the payment shows `refund_status: full` | Observed | Confirmed |
| E17 | Cancel with `cancel_at_cycle_end: true` answers `200` but changes nothing readable; it cannot be undone by any call tried; a renewal charged afterwards was captured | Observed (documentation describes it as a cancel at the cycle's end: [cancel subscription](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/)) | Confirmed by observation; whether a real cycle end honours it is unknown |
| E18 | Cancel at once: `status: cancelled`, `ended_at` now, `current_end` and `paid_count` kept; a second cancel is refused; the subscription's page then refuses payment | Observed | Confirmed |
| E19 | `POST /v1/invoices/<id>/cancel` cancels an issued subscription invoice; deleting one is refused; the subscription stays as it was | Observed; documented for invoices: [cancel invoice](https://razorpay.com/docs/api/payments/invoices/cancel/) | Confirmed |
| E20 | Several live subscriptions for the same person, card and UPI id are allowed | Observed | Confirmed |
| E21 | A paid subscription's page shows its state, the card or UPI id used, and "Update Payment Method", which takes a ₹5 authorisation by UPI, card or eMandate | Observed (not completed) | Partly confirmed (Q8) |
| E22 | A dashboard "Charge this now" on a card subscription is captured about six minutes later, the payment reading `created` meanwhile; the dashboard's "Charge attempt failed" notice is wrong; one press per period | Observed | Confirmed |
| E23 | "Charge as failure" was ignored and the charge captured; the only failures came from pressing for a later period too soon, and left the subscription `active`; `pending` and `halted` were never reached for cards | Observed | Confirmed in test mode; live unknown (Q3) |
| E24 | On a desktop, UPI is offered as a QR code only; in test mode the payment completes by itself in about 15 seconds; a UPI subscription makes a Razorpay customer; a UPI renewal cannot be completed in test mode | Observed | Confirmed |
| E25 | A failed renewal is retried on T+1, T+2 and T+3, then the subscription is `halted`; Razorpay never cancels by itself; invoices keep being issued while halted | Documented: [payment retries](https://razorpay.com/docs/payments/subscriptions/payment-retries/), [states](https://razorpay.com/docs/payments/subscriptions/states/) | Unconfirmed: not reproduced (E23) |
| E26 | Plans in USD, GBP or EUR are refused ("Currency provided is not supported"); an international test card on a rupee subscription is refused (`international_transaction_not_allowed`); USD and GBP orders are accepted. Documentation says card subscriptions work in supported currencies | Observed; documented: [subscriptions FAQ](https://razorpay.com/docs/payments/subscriptions/faqs/), [international payments](https://razorpay.com/docs/payments/international-payments/) | Refused today; after activation unknown (Q2) |
| E27 | One plan has one currency; UPI and eMandate are rupees only | Documented: [create plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan/), [subscriptions FAQ](https://razorpay.com/docs/payments/subscriptions/faqs/) | Confirmed |
| E28 | `total_count` may be at most 1200 for a monthly plan (1201 refused); the documentation gave 10, 30 and 100 years in different places | Observed | Confirmed |
| E29 | `expire_by` stops a later payment (the customer sees "Something went wrong"); the subscription still read `created` for about 11 minutes before `expired` | Observed | Confirmed |
| E30 | One answer of 105 was `429` "Too many requests" with `Retry-After: 2` | Observed | Confirmed |
| E31 | Events: `X-Razorpay-Signature` is the HMAC-SHA256 of the raw body keyed with the webhook secret; delivery is at least once, in no set order, with an event id header; no answer in 5 seconds or a non-2xx is a failure; retried for 24 hours, then the webhook is switched off and the owner emailed; ports 80 and 443 only | Documented: [webhooks](https://razorpay.com/docs/webhooks/), [best practices](https://razorpay.com/docs/webhooks/best-practices/), [validate and test](https://razorpay.com/docs/webhooks/validate-test/) | Confirmed by documentation; not observed |
| E32 | `localhost`, `ngrok.io` and other tunnels are refused as webhook addresses; Razorpay suggests `zrok` or a staging host; its command-line tool cannot forward events | Documented: [validate and test](https://razorpay.com/docs/webhooks/validate-test/), [CLI](https://razorpay.com/docs/cli/) | Confirmed |
| E33 | Subscription events: `authenticated`, `activated`, `charged`, `completed`, `updated`, `pending`, `halted`, `cancelled`, `paused`, `resumed`; invoice events: `invoice.paid`, `invoice.partially_paid`, `invoice.expired` | Documented: [subscription webhooks](https://razorpay.com/docs/payments/subscriptions/subscribe-to-webhooks/), [invoice webhooks](https://razorpay.com/docs/webhooks/invoices/) | Confirmed by documentation |
| E34 | Razorpay's page asks for a phone number and email address before anything else and copies them onto the subscription, its invoices and payments, which cannot be edited; a customer can be blanked but not deleted; the Customers API has no delete. For businesses outside India collecting from India, Razorpay warns that an international payment fails with a dummy email or phone | Observed; documented: [customers](https://razorpay.com/docs/api/customers/), [international payments](https://razorpay.com/docs/payments/international-payments/) | Confirmed |
| E35 | The checkout sends a one-time code to the phone number given; `customer_notify: false` does not stop it | Observed | Confirmed |
| E36 | Razorpay's checkout page loads frames from `js.stripe.com`, `m.stripe.network` and `hcaptcha.com` | Observed | Confirmed |
| E37 | Test cards: Indian Visa 4718 6091 0820 4366; international Mastercard 5104 0155 5555 5558 | Documented: [test cards](https://razorpay.com/docs/payments/payments/test-card-details/); observed | Confirmed |
| E38 | With `customer_notify` true, Razorpay messages the customer when a subscription's link is made, when it starts, on each charge, on a failed charge (with "Update Card"), when it is halted, cancelled, updated or completed | Documented: [notifications](https://razorpay.com/docs/payments/subscriptions/notifications/) | Confirmed by documentation; not observed |
| E39 | Create Subscription needs only `plan_id` and `total_count` (or `end_at`); `notes` takes up to 15 pairs | Documented: [create subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) | Confirmed |
| E40 | International cards need a verified account and a website with Terms and Conditions, Privacy, Refund and Cancellation, and Shipping policy pages, approved by banking partners, and a purpose code | Documented: [international cards](https://razorpay.com/docs/payments/international-payments/international-debit-credit-cards/), [purpose codes](https://razorpay.com/docs/payments/international-payments/purpose-codes/) | Confirmed by documentation |
| E41 | Payouts in rupees, T+2 working days domestic and T+7 international; reserves of up to 100% of a payment for up to 75 days are described; settlement holds are reported by merchants on complaint sites | Documented: [settlements](https://razorpay.com/docs/payments/settlements/), [reserves](https://razorpay.com/docs/payments/settlements/reserves/); third-party reports | Confirmed by documentation; holds anecdotal |
| E42 | Fees: 2% plus GST domestic; recurring cards 0.9% plus platform fees; international cards 3% plus 1% plus conversion; UPI AutoPay on request | Documented: [pricing](https://razorpay.com/pricing/) | Confirmed; how the 2% and 0.9% combine is unconfirmed |
| E43 | RBI: a mandate's registration and first charge need a second factor; later charges up to ₹15,000 need none; the bank sends a notice at least 24 hours before each charge | RBI, E-mandate Framework 2026: [rbi.org.in](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13374) | Confirmed |
| E44 | NPCI: at most one attempt and three retries per UPI AutoPay debit; merchants must support pause and must offer a revoke on their own site, sent through UPI | NPCI UPI Consolidated Circular, 18 Sep 2026, section 14 and para 12.8: [npci.org.in](https://www.npci.org.in/uploads/UPI_Consolidated_Circular_f9c023a0ef.pdf) | Confirmed; how it applies to us is Q7 |
| E45 | Cardholders can pause or cancel a mandate at their bank, UPI users in their UPI app | Documented: [subscriptions FAQ](https://razorpay.com/docs/payments/subscriptions/faqs/) | Confirmed by documentation |
| E46 | A subscription can be updated for cards only, not UPI or eMandate; a card change by the merchant uses the script's `subscription_card_change` | Documented: [update subscription](https://razorpay.com/docs/api/payments/subscriptions/update-subscription/), [payment retries](https://razorpay.com/docs/payments/subscriptions/payment-retries/) | Confirmed by documentation |
| E47 | A subscription with a future `start_at` takes a ₹5 authorisation, refunded by itself, and starts charging at `start_at` | Documented: [workflow](https://razorpay.com/docs/payments/subscriptions/workflow/), [create subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) | The authorisation and its refund confirmed in R4 (E63); the charge at `start_at` not observed |
| E48 | A UPI debit completes by 9 PM IST on the debit day and may slip a day; an eMandate takes one to two days | Documented: [subscriptions FAQ](https://razorpay.com/docs/payments/subscriptions/faqs/) | Confirmed by documentation |
| E49 | The return's intermediate address carried `token_recurring_status=rejected`; the subscription renewed regardless | Observed | Unexplained; asked of support, not yet answered |
| E50 | Hosted Checkout is described as available in India only | Documented: [hosted](https://razorpay.com/docs/payments/payment-gateway/web-integration/hosted/) | Confirmed by documentation; what it means for foreign customers is Q2 |
| E51 | Server-to-server authorisation of a subscription takes the raw card number, expiry and CVV from the merchant, for cards and rupees only | Documented: [S2S subscriptions](https://razorpay.com/docs/payments/payment-gateway/s2s-integration/subscriptions/) | Confirmed by documentation |
| E52 | The Hosted Checkout page shows no "Test Mode" mark in test mode | Observed | Confirmed |
| E53 | `GET /v1/orders/<id>/payments` lists an invoice's payments through its order; `GET /v1/payments?invoice_id=` returns an empty list | Observed | Confirmed |
| E54 | Subscriptions must be switched on, in test and live mode, before create calls work; an account goes through `under_review` to `activated` | Documented: [subscriptions](https://razorpay.com/docs/payments/subscriptions/), [set up](https://razorpay.com/docs/payments/set-up/) | Confirmed by documentation |
| E55 | Stripe: Indian businesses "are not able to sign up for a new Stripe account through our website" | Stripe: [support](https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india) | Confirmed |
| E56 | Payment events `payment.captured` and `payment.failed` carry the payment under `payload.payment.entity`, with its `invoice_id`; refund events, such as `refund.processed`, carry the refund under `payload.refund.entity`, with its `payment_id` | Documented: [payment webhooks](https://razorpay.com/docs/webhooks/payments/), [refund webhooks](https://razorpay.com/docs/webhooks/refunds/); read by the drafter on 2026-12-14, after the test-account investigation (their sample payloads have these paths) | Confirmed by documentation; not observed, since no event could be received; checked on the real host (Before launch, item 6) |
| E57 | After a first payment on Hosted Checkout the invoice read `paid` within about 2.5 seconds of the post back, while the subscription read `created` until about 4 seconds, then `authenticated`, then `active`; a cancel in that time was refused with "Request failed because another subscription operation is in progress" | Observed in slice R1, 2026-12-15 | Confirmed |
| E58 | A subscription still `created` can be cancelled at once; its issued invoice stays issued until it is cancelled too | Observed in slice R1, 2026-12-15 | Confirmed |
| E59 | Hosted Checkout asks for the phone number and the email address on its own page, beside the card or UPI fields; a failure posts back only the `error[...]` fields; "Cancel Payment" comes back by GET with nothing added and no referrer, for a subscription too | Observed in slice R1, 2026-12-15 | Confirmed |
| E60 | Hosted Checkout offers UPI as a field for a UPI id, not a QR code; the test id `success@razorpay` pays at once. A payment by UPI from a hand-off page at `http://127.0.0.1:4192` was refused with "Payment blocked as website does not match registered website(s)", while cards from it were taken; from the real suite's page at `http://localhost:4184` UPI was taken | Observed in slice R1, 2026-12-15 | Confirmed; why one local address is taken and not the other is not known (the account's registered websites decide); the real host is checked before launch |
| E61 | In Chrome, Back from Razorpay's page goes to the app's page, not to the hand-off page: a form submitted before its page has finished loading replaces the page's history entry | Observed in slice R1, 2026-12-15 (the browser tests, against the stand-in) | Confirmed for Chrome |
| E62 | Right after a first payment on Hosted Checkout, the invoice read `paid` without `billing_end` for about 3 seconds, then with it | Observed in slice R3, 2026-12-15, during the return's reads | Confirmed once |
| E63 | A subscription made with `start_at` three weeks ahead has no invoice. Hosted Checkout, posted as the hand-off page posts, shows "Amount payable is ₹1,299" with the plan's amount, and when paid posts back an unsigned failure: "The amount does not match with the expected amount for the transaction. It might have been tampered." With `amount` 500 it shows ₹5 and takes card and UPI; the signed return checks; the subscription reads `created`, then `authenticated` within about 5 seconds, with `charge_at` at `start_at` and still no invoice; the ₹5 payment is `authorized`, never captured, names no invoice, and reads fully refunded within about 5 minutes, for the card payment and the UPI one alike. Its own page says "Your subscription is active. Next due on" the day of `start_at`, with "Update Payment Method". A subscription made without `start_at` reads `start_at` null until paid | Observed in slice R4, 2026-12-15 | Confirmed; the charge at `start_at` and live mode not observed |
| E64 | `start_at` 10 years or more ahead is refused: "start_at must be less than 10 year/s from now."; 30 seconds and 3,650 days ahead are taken | Observed in slice R4, 2026-12-15 | Confirmed |
| E65 | A paid subscription invoice's `short_url` opens on Razorpay's invoices site with no sign-in: "This receipt is created for a Test Mode payment." (in Test Mode), the seller's name and address, the invoice's number, the amount paid, the day paid, the plan's name and description, sub-total and total, "Download Invoice" (a PDF) and "Print Invoice"; no period and, for the test plan, no tax lines; "Issued to" empty for a card subscription. It opens unchanged after the subscription is cancelled and after a full refund | Observed in slice R4, 2026-12-15 | Confirmed |

The comparison's facts about other gateways (A1 to A4, A7) come from each
provider's own pages, read on 2026-12-14; they are summarised, not relied
on, by this design.

--------------------------------------------------------------------------------

*Drafted from the owner's brief of 2026-12-14*
