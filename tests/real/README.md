# tests/real

## Overview

The real suite (`docs/designs/accounts-and-offline.md`, Technical Plan, section 11): the sign-in
journey against the owner's real Auth0 development tenant, where the everyday browser tests use
the stand-in in `server/standins/`. It is the check on that stand-in: when a test here fails where
the same journey passes against the stand-in, the stand-in is wrong and is corrected in the same
change.

`pnpm test:real` runs it. It is not part of `pnpm test`. A change to sign-in runs it before it is
finished. It needs a network, and it can fail for reasons outside the code: a rate limit or a
changed page at Auth0. Read a failure before acting on it.

Payment joins this suite with slice 5.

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

When the file is missing, or a value is blank, `pnpm test:real` stops before it starts anything
and names the file or the settings, never a value. The tests read the password from the file as
they run; nothing writes it anywhere, and the suite records no trace, screenshot or video.

## What a run does

`playwright.real.config.ts` builds the app and the server, empties `.test-data/real/`, and starts
the server on `127.0.0.1:4173` with `PUBLIC_URL=http://localhost:4173`, the tenant's settings, a
new database and a new session secret. The browser opens the app as `http://localhost:4173`, the
address the tenant allows to come back to. The tests run one at a time, with service workers
blocked.

`sign-in.spec.ts`:

- The test user clicks "Sign in", types the address and the password into Auth0's real page, passes
  the confirmation screen, and reaches the app as a free account. They sign out, sign in again,
  and reach the same account: `pnpm account show` lists one linked identity and two sign-ins.
- A sign-in whose `state` on the way back is not the one the server sent is refused with "Sign-in
  did not finish", and no session is set.

## Checks done by hand

These need a person: Google blocks automated browsers, and an emailed code arrives in a mailbox.
Run them against the same tenant, with `pnpm test:real`'s server, or `pnpm server` with the
tenant's settings and `PUBLIC_URL=http://localhost:4173`, and the app opened at
`http://localhost:4173`:

1. **Google.** Sign in with "Continue with Google". The app opens with the Google address in the
   account menu.
2. **The emailed code at the same address.** Sign out. Sign in with a code sent to the same address
   (or, for a Gmail address, another spelling of it: dots in the name, or a `+tag`). The account
   menu shows the address of the first sign-in, and `pnpm account show <address>` lists two linked
   identities on one account.
3. **Whether Auth0 reports an emailed-code user as verified** (the design's open question). In
   Auth0's dashboard, open the user the emailed code made and note its "Email verified". The server
   treats a finished emailed code as proof of the address whatever this flag says; the answer is
   recorded in the design's open questions.
