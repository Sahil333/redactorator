# The sales funnel and its panel

*   **Status:** Live since 2026-12-30, but for the visitors' five steps, which are built and not yet released. The owner chose the steps and asked for one panel on 2026-12-30. Those five are from `docs/designs/try-before-sign-in.md` (section 6): the app sends them, each once per browser, and the server counts them.
*   **Date:** 2026-12-30

## Overview

The owners want to see how many people land on `localguardai.com`, how many go
on to the app, how many sign up, and how many use it afterwards, in one place.
The place is a dashboard in Google Cloud Monitoring, which only people with
access to the project can open.

Everything here is a total. Nothing follows one person from step to step, so
the panel says "400 visits, 12 sign-ups" and never which visitor signed up.

## The steps

| Step | What is counted | Where it comes from |
| --- | --- | --- |
| `visited-site` | visits to the website: page views that came from another site or directly, without the ones Cloudflare takes for bots | Cloudflare Web Analytics, a script on the website's pages |
| `opened-app` | loads of the app's page by a link on the website | the server: a `GET /` whose `Referer` is the website |
| `visitor-opened` | browsers in which the app showed with nobody signed in | the app: `POST /api/v1/steps`, at most once per browser for each of these five |
| `visitor-added` | of those, browsers in which a first document was added | the same |
| `visitor-downloaded` | browsers in which a visitor got their first cleaned result: a file saved, or a text copied | the same |
| `visitor-limit` | browsers in which a document was refused because 3 were used | the same |
| `visitor-signed-in` | browsers in which a visitor had added a document and an account then signed in | the same |
| `started-sign-in` | codes sent by email, and departures to Google's sign-in | the server: `POST /api/v1/auth/code` answered 204, `GET /api/v1/auth/google` answered 302, but for one sent back with `?refused=` |
| `signed-up` | accounts made, and not deleted since | `accounts.created_at` |
| `used-app` | accounts that had the app open while online | the event `record`, written at each check-in |
| `came-back` | of those, accounts that did so 24 hours or more after signing up | the same |

Each is given for the last 7 and the last 30 days, today included, in UTC days.

What the numbers cannot say:

*   Ad blockers stop Cloudflare's script, so `visited-site` is low.
*   `opened-app` leaves out people who type the app's address, and people whose
    browser already keeps the app (the service worker answers those). It cannot
    leave out everyone who signs in with Google by any other rule: they land on
    `/` a second time, from Google's page.
*   `started-sign-in` counts a second code for one person twice.
*   People who never saw the website can sign up, so a later step can be larger
    than an earlier one.
*   The app checks in when it opens and each hour while a tab stays open, and the
    server cannot tell the two apart. So `used-app` and `came-back` include
    people who only left a tab open.
*   The visitors' steps count browsers, not people. Clearing the site's data
    counts again. A count that fails is lost, and a visitor can switch the
    counts off, so the totals err low.
*   Anyone can send made-up visitors' steps with a script, and nothing stops it.
    A sudden jump is not to be believed.
*   `signed-up` may fall once visitors can use the app, without anything being
    wrong, since nobody then needs an account to try it.
*   What people with an account do with documents is not counted.

## How it works

1.  **The server counts.** A middleware adds one to `funnel_days (day, step,
    count)` for `opened-app` and `started-sign-in`, and `POST /api/v1/steps` adds one for the
    visitor's step its body names. The table holds no address,
    account or time of day. A count that fails is logged and the request goes on.
2.  **The server reports.** With `STATS_PANEL=on`, at start and each hour, it
    works out every step for both windows, asks Cloudflare for the visits, and
    writes the totals to Monitoring as `custom.googleapis.com/funnel/total`, with
    the labels `step` and `window`. It takes Google's token from the machine's
    metadata address, as the host's scripts do.
3.  **The panel shows them.** `deploy/gcp/panel` lets the host's service account
    write metrics and makes or updates the dashboard.

`account stats` prints the server's own steps, without the website's visits.

**Failures.** When Cloudflare does not answer, or its settings are missing or wrong, the
other steps are still written. When Google does not answer, the hour is skipped
and logged. Neither touches the app. Cloudflare's documentation does not
describe the data set used here (`rumPageloadEventsAdaptiveGroups`), so it can
change without notice. The query was tried with the real token on 2026-12-30 and
accepted for both windows, with no visits yet to return.

## What leaves

*   **From the browser, on the website only:** Cloudflare's script, and what it
    reports to `cloudflareinsights.com`.
*   **From the app, for a visitor:** the name of a step, with no cookie and no
    identifier. Its content security policy is unchanged.
*   **From the server:** to Google, twenty-two totals an hour; to Cloudflare, the
    website's id and a date. No account, address or document id.

## Alternatives considered

*   **A page of our own for the owners.** It needs its own sign-in and is one
    more public address on the server that holds the accounts.
*   **PostHog or Google Analytics.** They show a funnel for each person, by an
    identifier the product promises not to use, and put a third party's script
    in the app.
*   **Counting website visits on our own server.** One source fewer, but no
    filter for bots, and the owner chose Cloudflare.
