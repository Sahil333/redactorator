# tests/real

## Overview

The real suite (`docs/designs/accounts-and-offline.md`, Technical Plan, section 11): the sign-in
journey against the owner's real Auth0 tenant, through an application of the suite's own, and the
payment journeys against the
business's Razorpay account in Test Mode (`docs/designs/payments-razorpay.md`, Technical Plan,
section 11), where the everyday browser tests use the stand-ins in
`server/standins/`. It is the check on those stand-ins: when a test here fails where the same
journey passes against a stand-in, the stand-in is wrong and is corrected in the same change.

`pnpm test:real` runs it. It is not part of `pnpm test`. A change to sign-in or payment runs it
before it is finished. It needs a network, and it can fail for reasons outside the code: a rate
limit or a changed page at Auth0 or Razorpay. Read a failure before acting on it.

## What the owner sets up once

In the Auth0 tenant, an application of the suite's own, named `LocalGuard AI tests`. Since
2026-12-19 the suite cannot use the live application, `LocalGuard AI`: that one allows no
`localhost` address and has no password connection (`deploy/README.md`, "Sign-in: Auth0 and
Google"). The owners chose a second application over a second tenant, so the suite shares the live
tenant: its test user sits among real users, its sign-ins are in the same log and count against the
same limits, and the checks done by hand below send real emails and use the product's own Google
client.

- The application is of the type **Regular Web Application**. Its **Allowed Callback URLs** are
  `http://localhost:4173/api/v1/auth/callback` and the same on port 4184, and no other; its token
  endpoint authentication method is **Post**, Auth0's default.
- Three connections switched on for that application: `Username-Password-Authentication`,
  `google-oauth2` and passwordless `email`. The first is switched on for this application only.
- In `Username-Password-Authentication`, one test-only user with a password. Its address must be
  verified: the server accepts a new password sign-in only when Auth0 reports the address
  verified. Mark it verified in the dashboard (User Management, the user, "Email verified").
- The tenant's setting "Non-Verifiable Callback URI End-User Confirmation" may stay on: the test
  passes the confirmation screen Auth0 then shows for a return to `localhost`.

For payment, in Razorpay's dashboard, in Test Mode:

- Subscriptions switched on, and a monthly plan in rupees.
- An API key in Test Mode. No webhook is needed: Razorpay sends no events to a developer's machine,
  and the suite gives the server a random webhook secret of its own.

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
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The client id and secret of `LocalGuard AI tests`, never the live application's |
| `REAL_TEST_USER_EMAIL`, `REAL_TEST_USER_PASSWORD` | The test-only user |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | The Test Mode API key's id and secret; the id must start `rzp_test_`, or the run stops |
| `RAZORPAY_PLAN_ID` | The id of the monthly rupee plan |

When the file is missing, or a value is blank, `pnpm test:real` stops before it starts anything
and names the file or the settings, never a value. The tests read the password from the file as
they run; nothing writes it anywhere, and the suite records no trace, screenshot or video.
Playwright's output goes to `redactorator-real-results` in the system's temporary folder, outside
the repository; delete it after a run, with `.test-data/real/`.

## What a run does

The global setup, `setup.ts`, builds the app (with the browser tests' record key) and the server,
empties `.test-data/real/`, and starts the server on `127.0.0.1:4173` with
`PUBLIC_URL=http://localhost:4173`, the tenant's and Razorpay's settings, a random webhook secret, a
new database and a new session secret. It masks subscription and invoice ids in the server's log
as it prints it.

`REAL_PORT` moves this from 4173 to another port, for a run while another checkout holds 4173; the
Auth0 application must then also allow `http://localhost:<port>/api/v1/auth/callback` (4184 is
allowed). The setup does this itself, not through Playwright's `webServer`, so it can stop
before starting anything when a setting is missing or the port is taken. Its teardown stops the
server. The browser opens the app as `http://localhost:4173`, the address the tenant allows to come
back to. The tests run one at a time, with service workers blocked: `sign-in.spec.ts` first, while
the test user is a free account, then `payment.spec.ts`.

`sign-in.spec.ts`:

- The test user opens `/api/v1/auth/start`, which sends the browser to Auth0's own page (the app
  links to it nowhere since it has its own sign-in page), types the address and the password there,
  passes the confirmation screen, and reaches the app as a free account. They sign out, sign in again,
  and reach the same account: `pnpm account show` lists one linked identity and two sign-ins.
- A sign-in whose `state` on the way back is not the one the server sent is refused with "Sign-in
  did not finish", and no session is set.

`payment.spec.ts`, one journey in the design's steps 1 to 7, logging the statuses and
dates Razorpay reports at each, never an id. On Razorpay's Hosted Checkout it types the phone number
`9000090000` and an address at `example.com`, and pays with Razorpay's Indian test card
`4718 6091 0820 4366`, through Razorpay's one-time code page ("Complete on bank's page") and its demo
bank page:

1. "Upgrade", then **Failure** on the demo bank page: back at `/?payment=failed`, still free, with
   one subscription stored, `created`.
2. "Upgrade" again, on the same subscription, then **Cancel Payment**: back at `/?payment=cancelled`.
3. "Upgrade" again, on the same subscription, then **Success**: back at `/?payment=paid`, paid at
   once with no event. The hand-off page was served with `form-action https://api.razorpay.com`.
   `pnpm account sync` reads the subscription `active`, and paid-until equals the paid invoice's
   `billing_end`.
4. "Manage plan", then "Cancel plan" in "Your plan", which asks first: the app says "Your plan is
   cancelled. It is paid until the end of …", the subscription reads `cancelled` with the test key,
   and paid-until is unchanged. The panel then offers "Resubscribe", whose "i" says when a new plan
   would start and that Razorpay takes ₹5. In a second tab whose clock is 3 days before paid-until, the app
   says "Your plan is paid until the end of …. You lose access to your projects 7 days after the
   plan ends."
5. The paid invoice's payment is refunded with the test key's refund call, then `pnpm account sync`:
   paid-until becomes the period's start, and `account show` lists the payment as refunded.
6. `pnpm account end`: nothing is left to cancel, and the app shows the pay page.
   "Pay for the plan" makes a new subscription, paid by UPI with the test id `success@razorpay`
   when Razorpay's page takes it, by the test card otherwise (below); back as paid.
7. `pnpm account delete --yes`: the new subscription reads `cancelled`, the command names both
   subscriptions for an erasure request, the server keeps nothing, and the browser's session is
   refused, so the app shows the sign-in page.

Each way back shows the app's notice in its notification area, word for word ("Your payment did not
go through…", "You left Razorpay's page…", "Your payment went through…" with the last day paid), and
the address no longer holds `?payment=`. A read of Razorpay made only for the run's log never fails
the run; one Razorpay does not answer is logged as such.

Test Mode leaves the suite's subscriptions in the account, each cancelled.

What the first runs recorded (2026-12-15):

- Hosted Checkout asks for the phone number and the email address on its own page, with the card or
  the UPI id, and shows no "Test Mode" mark.
- A failure posts back the `error[...]` fields only, unsigned and naming no subscription. "Cancel
  Payment" comes back by GET with nothing added and no referrer.
- After a success the invoice reads `paid` within about 2.5 seconds of the post back, while the
  subscription reads `created` until about 4 seconds, then `authenticated`, then `active`. A cancel
  in that time is refused with "Request failed because another subscription operation is in
  progress". The server counts a `created` subscription whose invoice is paid as live.
- A subscription still `created` can be cancelled at once; its issued invoice stays issued until it
  is cancelled too.
- Hosted Checkout offers UPI as a field for a UPI id, not a QR code; `success@razorpay` pays at once.
  It refused UPI from a hand-off page at `http://127.0.0.1:4192` ("Payment blocked as website does
  not match registered website(s)") and took it from the suite's page at `http://localhost:4184`.
  Should it refuse, the suite pays by card and says so in its log.

## Checks done by hand

These need a person: Google blocks automated browsers, an emailed code arrives in a mailbox, and a
renewal is charged from Razorpay's dashboard.
No test sends a real email. Run them through the suite's application, with `pnpm test:real`'s
server, or `pnpm server` with the settings file's values and `PUBLIC_URL=http://localhost:4173`, and
the app opened at `http://localhost:4173`. A code asked for here is a real email, sent through the
product's mail relay.

The suite's application has the grant type **Passwordless OTP** switched on (Settings, Advanced
Settings, Grant Types). **Trust Token Endpoint IP Header**, on the application's Credentials tab,
is off there; switch it on for step 4 (`server/README.md`, "What to set up in
Auth0"). Without the first, every code is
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
   - The second step says "It works for 3 minutes." A code left for longer than that, then typed: "That code has run out. Send a new code and use the newest email."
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
6. **A renewal** (the design's section 11; Razorpay's Test Mode has no clock and sends no events
   here). "Charge this now" charges before paid-until, when neither the check-in nor the hourly
   sweep reads Razorpay (they read only once paid-until has passed), so `pnpm account sync` is what
   finds it. With `pnpm server` and the Test Mode settings (the key, the plan and any webhook
   secret), sign in as the test user, choose "Upgrade" and pay with the test card (demo bank
   **Success**). Then:
   1. `pnpm account show <address>`: one `Razorpay:` line, the subscription `active`; one
      `Payment:` line, its period ending at midnight IST a month on (18:30 UTC the day before), the
      same time as `Paid until:`; `Renewal:    no failed charge; renews`.
   2. In Razorpay's dashboard, in Test Mode: Subscriptions, open that subscription (its id is on the
      `Razorpay:` line), and press **Charge this now**, confirming if the dashboard asks. It may
      say "Charge attempt failed" even after a success; that is wrong and is ignored.
   3. At once, `pnpm account sync <address>`: "synced; nothing changed.". The renewal's payment is
      still `created` while it settles, and the new invoice is issued with its dates but not paid,
      which moves nothing.
   4. About six minutes later, `pnpm account sync <address>` again: it says `Paid until:` changed,
      to a month after the first period's end. `pnpm account show <address>` now lists two
      `Payment:` lines on the one subscription, the newer for the next period, and still
      `no failed charge; renews`.
   5. In the app, reload the page: it stays on the paid plan, with no warning.
   6. `pnpm account delete <address> --yes` cancels the subscription.

   It can be done once per period per subscription. If step 4 still says nothing changed after ten
   minutes, open the subscription's invoices in the dashboard and note the newest one's status.
7. **`account sync --all` against the test account** (the design's section 9), as after a restore
   that lost every account. With the Test Mode key and plan, and `DATABASE_PATH` naming a file that
   does not exist yet, `pnpm build:server`, then `pnpm account sync --all`. It lists every
   subscription of the test plan, 100 a page, finds that each names an account this new database
   does not have, stores none and syncs no account: its two lines are
   `Razorpay lists <n> subscriptions of the plan: 0 stored here already, 0 stored again for the
   accounts their notes name, <n> naming no account here, left alone.` and
   `Synced 0 of 0 accounts.` Delete the file, with its `-wal` and `-shm`, after. Run in slice R5 on
   2026-12-15: 55 subscriptions (40 cancelled, 2 expired, 5 created, 7 active, 1 pending), one page,
   one call, no `429`, 1.7 seconds; Razorpay listed them newest first.
