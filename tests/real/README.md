# tests/real

## Overview

The real suite (`docs/designs/accounts-and-offline.md`, Technical Plan, section 11): the sign-in
journey against the owner's real Auth0 development tenant, and the payment journeys against the
owner's Stripe sandbox in test mode, where the everyday browser tests use the stand-ins in
`server/standins/`. It is the check on those stand-ins: when a test here fails where the same
journey passes against a stand-in, the stand-in is wrong and is corrected in the same change.

`pnpm test:real` runs it. It is not part of `pnpm test`. A change to sign-in or payment runs it
before it is finished. It needs a network, and it can fail for reasons outside the code: a rate
limit or a changed page at Auth0 or Stripe. Read a failure before acting on it.

## What the owner sets up once

In a free Auth0 development tenant, used for nothing else:

- An application of the type **Regular Web Application**. Its only **Allowed Callback URL** is
  `http://localhost:4173/api/v1/auth/callback`; its token endpoint authentication method is
  **Post**, Auth0's default.
- Three connections switched on for that application: `Username-Password-Authentication`,
  `google-oauth2` (Auth0's own development keys will do) and passwordless `email`.
- In `Username-Password-Authentication`, one test-only user with a password. Its address must be
  verified: the server accepts a new password sign-in only when Auth0 reports the address
  verified. Mark it verified in the dashboard (User Management, the user, "Email verified").
- The tenant's setting "Non-Verifiable Callback URI End-User Confirmation" may stay on: the test
  passes the confirmation screen Auth0 then shows for a return to `localhost`.

For payment, in Stripe:

- A sandbox in test mode, used for nothing else, with a product and one price of $15.00 USD a month,
  and the retry, cancel and portal settings `server/README.md` lists under "What the owner sets in
  Stripe's dashboard". No webhook endpoint is needed: the suite uses Stripe's command-line tool.
- Stripe's command-line tool, `stripe`, installed and signed in to that sandbox (`stripe login`).

The product has no passwords. The test user exists only because a test cannot sign in with Google,
which blocks automated browsers, or with an emailed code, which needs a mailbox the test can read.

## The settings file

`~/redactorator-data/phase-8/real.env`, outside the repository, so every checkout on the machine
reads it and none can commit it. One `NAME=value` a line. The password is everything after the
first `=`, exactly as written, with no quotes, comments or spaces stripped, so a password holding
`#`, quotes or spaces needs no escaping. The other values lose spaces at either end:

| Setting | What it holds |
| --- | --- |
| `OIDC_ISSUER` | The tenant's address as its discovery document gives it, `https://<tenant>.auth0.com/` |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The application's client id and secret |
| `REAL_TEST_USER_EMAIL`, `REAL_TEST_USER_PASSWORD` | The test-only user |
| `STRIPE_SECRET_KEY` | The sandbox's secret key; it must be a test-mode key (`sk_test_…`), or the run stops |
| `STRIPE_PRICE_ID` | The id of the $15 monthly price |

When the file is missing, or a value is blank, `pnpm test:real` stops before it starts anything
and names the file or the settings, never a value. The tests read the password from the file as
they run; nothing writes it anywhere, and the suite records no trace, screenshot or video.
Playwright's output goes to `redactorator-real-results` in the system's temporary folder, outside
the repository; delete it after a run, with `.test-data/real/`.

## What a run does

The global setup, `setup.ts`, builds the app (with the browser tests' record key) and the server,
empties `.test-data/real/`, and starts:

- `stripe listen`, forwarding the events of subscriptions, invoices and Checkout sessions to
  `http://127.0.0.1:4173/api/v1/stripe/webhook` (the server listens on `127.0.0.1` alone); the
  setup takes the webhook's signing secret from what the tool prints, and prints nothing of it;
- a new Stripe test clock, on which the server makes the test user's customer;
- the server on `127.0.0.1:4173` with `PUBLIC_URL=http://localhost:4173`, the tenant's and Stripe's
  settings, the signing secret, the clock, a new database and a new session secret.

`REAL_PORT` moves all of this from 4173 to another port, for a run while another checkout holds
4173; the Auth0 application must then also allow `http://localhost:<port>/api/v1/auth/callback`.
The setup does this itself, not through Playwright's `webServer`, which starts before any global setup and
so could not be given the secret or the clock. Its teardown stops the server and the tool and
deletes the clock, which deletes the customer on it. The browser opens the app as
`http://localhost:4173`, the address the tenant allows to come back to. The tests run one at a time,
with service workers blocked: `sign-in.spec.ts` first, while the test user is a free account, then
`payment.spec.ts`.

`sign-in.spec.ts`:

- The test user opens `/api/v1/auth/start`, which sends the browser to Auth0's own page (the app
  links to it nowhere since it has its own sign-in page), types the address and the password there,
  passes the confirmation screen, and reaches the app as a free account. They sign out, sign in again,
  and reach the same account: `pnpm account show` lists one linked identity and two sign-ins.
- A sign-in whose `state` on the way back is not the one the server sent is refused with "Sign-in
  did not finish", and no session is set.

`payment.spec.ts`, one journey in steps, logging the dates and statuses Stripe reports at each, never
an id:

1. The test user chooses Upgrade, pays on Stripe's real Checkout page with Stripe's test card
   `4242 4242 4242 4242`, and comes back to the app as paid. Their customer is on the test clock.
2. Stripe's event reaches the webhook through the tool and changes nothing further.
3. Moving the clock past the renewal moves paid-until by one period.
4. With Stripe's test card that fails every charge as the default, moving the clock past the next
   renewal leaves paid-until where it was, marks the failed charge, and the app, seen at the clock's
   time, shows "Your payment failed. Update your card before …".
5. Moving the clock past the end of the retries leaves the subscription cancelled by Stripe, and the
   lock date passed by the clock. The server voids the cancelled subscription's unpaid invoice, and
   Stripe's portal then offers nothing to pay. The server keeps real time while the clock runs ahead, so it still
   answers `paid`; the pay page itself is checked by the everyday suite.
6. Paying again from checkout starts a new subscription.
7. Cancelling in Stripe's real portal sets the plan not to renew, and the app, seen in its last 7
   days, shows "Your plan ends on …. You lose access to your projects 7 days after the plan ends."
8. `pnpm account delete` deletes the account: Stripe deletes the customer, which cancels its
   subscription set to end, the command says one live subscription was cancelled, the server keeps
   nothing of the account, and the browser's session cookie is refused, so the app shows the
   sign-in page. Stripe still lists the deleted customer's cancelled subscriptions, and answers a
   second delete with `404 resource_missing`; its reference says neither, and the first run
   (2026-12-13) found both, so the stand-in now does the same.

What the first full run recorded (2026-12-12): Stripe accepted a Checkout session for a customer on
the test clock. At a failed renewal the invoice stays `open` and the subscription becomes `past_due`.
Stripe tried 9 times and cancelled the subscription about 7 days after the renewal, leaving the
invoice `open`, which the server now voids. Its portal cancels by setting `cancel_at` to the period's
end. Adaptive Pricing has since been turned off, so Checkout shows USD and offers more than one way
to pay; the test chooses Card.

While the test clock is still advancing, Stripe refuses changes to the objects on it ("Test clock
advancement underway"), so the void the cancellation's own event asks for can be refused. A later
sync, from a later event, voids the invoice. A later event did not always come (slice 7's second run
waited 60 seconds for none), so the test now asks the server to sync through
`/api/v1/billing/return` once the clock has stopped. Live mode has no clock.

## Checks done by hand

These need a person: Google blocks automated browsers, and an emailed code arrives in a mailbox.
No test sends a real email. Run them against the same tenant, with `pnpm test:real`'s server, or
`pnpm server` with the tenant's settings and `PUBLIC_URL=http://localhost:4173`, and the app opened
at `http://localhost:4173`.

First, in the tenant's application, Advanced Settings: switch on the grant type **Passwordless
OTP**, and under OAuth **Trust Token Endpoint IP Header** (`server/README.md`, "What to set up in
Auth0", says what to do if the dashboard does not show it). Without the first, every code is
refused and the page says "We can't reach our sign-in provider". Without the second, steps 1 to 3
work the same: Auth0 ignores the address the server sends and sees every request as coming from
the server, which here is this computer, so its attack protection counts the hand test's tries as
it would anyway. Only step 4 needs it.

1. **Google.** On the app's sign-in page, press "Continue with Google". The browser goes straight
   to Google, with no page of Auth0's between (the design's open question on the `connection`
   parameter). The app opens with the Google address in the account menu.
2. **The emailed code at the same address.** Sign out. Type the same address (or, for a Gmail
   address, another spelling of it: dots in the name, or a `+tag`) into "Email address" and press
   "Email me a code". The card asks for the code, with the address. Type the code from the email
   and press "Sign in". The account menu shows the address of the first sign-in, and
   `pnpm account show <address>` lists two linked identities on one account.
3. **The code's faults, as Auth0 answers them** (its documentation names no error words, so the
   server reads them from Auth0's answer; the design's open question). Each on the card:
   - A wrong code (change one digit): "That code did not work. Check it against our newest email,
     or send a new code."
   - "Send a new code" is greyed for 30 seconds, then sends a second email. The first code then
     fails, and the second signs in.
   - A code left for longer than its lifetime (three minutes, unless the email connection's settings
     say otherwise), then typed: "That code has run out. Send a new code and use the newest email."
     If the page says "That code did not work" instead, note it: Auth0 words an expired code as a
     wrong one, and the design's open question is answered that way.
   - Three wrong codes, then the right one: "That code has run out. …", as above.
4. **The IP address** (only once Trust Token Endpoint IP Header is on). In Auth0's dashboard,
   Monitoring, Logs, open the log of a code sent in step 2. Run locally the server sends
   `127.0.0.1`, so the log's `ip` should be `127.0.0.1` and its `client_ip` this computer's public
   address. With the setting off, both are the public address. If codes fail only once the setting
   is on, Auth0 is refusing a loopback address in the header; note it, as the real host sends the
   person's public address.
5. **Whether Auth0 reports an emailed-code user as verified** (the design's open question). In
   Auth0's dashboard, open the user the emailed code made and note its "Email verified". The server
   treats a finished emailed code as proof of the address whatever this flag says; the answer is
   recorded in the design's open questions.
