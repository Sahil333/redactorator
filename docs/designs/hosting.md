# Hosting: the first public host

*   **Author:** Sahil Chaddha
*   **Status:** Built. Reviewed twice on 2026-12-18 and revised after each, then built in slices D1 to D5 between 2026-12-18 and 2026-12-19; each slice corrected this design against what was built. What is left before the announcement is under "Still open before the announcement".
*   **Date:** 2026-12-18

--------------------------------------------------------------------------------

## Overview

LocalGuard AI (the repo's Redactorator) is a browser app that removes or
replaces personal data in documents. Documents never leave the browser. A
small Node server (`server/`) handles accounts and sign-in, and serves the
built app and the files of the detection model.

The server has been built and tested without a host
(`docs/designs/accounts-and-offline.md`, goal G10). This design chooses the
host and says how the service is set up, released, backed up and watched for
its first public release, which runs with payment switched off
(`docs/designs/sign-up-only.md`).

The shape:

*   The app is at `https://app.localguardai.com`. `localguardai.com` stays a
    landing page on GitHub Pages.
*   One free-tier Google Cloud machine in a US region runs the Node server
    and its one SQLite file.
*   Cloudflare's free plan sits in front of the whole site. It reaches the
    server through a Cloudflare Tunnel, so the server accepts no connection
    from the internet.
*   The model's files, about 666 MB, live in Cloudflare's R2 file store and
    are served at `/models/` on the app's own address.
*   Mail for the domain, and the sign-in codes Auth0 sends, go through
    Google Workspace.
*   The budget is 5,000 rupees a month. The plan costs about 800 with tax.

The owners are two developers. One of them, or Claude under their eyes, does
every step by hand or by a command kept in the repo. There is no deployment
service and no continuous integration.

Words used throughout:

*   **The server** is the Node program in `server/`. **The host** is the
    Google Cloud machine it runs on.
*   **The tunnel** is a program on the host, `cloudflared`, that dials out to
    Cloudflare and carries each request back to the server over that
    connection.
*   **A release** replaces the built app the server serves and, when its code
    changed, the server itself (`server/README.md`, "Releasing").
*   **The model's pieces** are the 86 files the app downloads once to detect
    personal data, each at most 8 MB.
*   **The record** is a signed note the server gives the app at each
    check-in. It says the account may use the app until a date at most 38
    days ahead. The app checks it with a public key built into the app, and
    opens from it when the server cannot be reached
    (`server/README.md`, "The record").
*   **The saved copy** is the copy of the app a browser keeps through its
    service worker, so the app opens offline. **The emergency release** is a
    build that removes that worker from every browser
    (`server/README.md`, "The emergency release").
*   **The login proxy** is Google's Identity-Aware Proxy, through which an
    owner opens a shell on the host, and copies a file to it, without the
    host being reachable from the internet.
*   **The accounts folder** is the folder on the host that holds the
    accounts file. Only the restore command creates it.
*   **A slice** is one piece of the build, done by one session and ending in
    one pull request. The slices are D1 to D5 (Detailed Implementation
    Plan). Goals are H1 to H15.
*   **The owners** are the two people who run the service.

## The Problem

**No host has been chosen, and the server's notes stop short of one.**
`server/README.md` says how to build, release and back up, in terms that fit
any host. It does not say where a build is made, how a release reaches the
host, how the server is kept running, or how a secret becomes a setting.

**The server must not be reachable directly.** It speaks plain HTTP
(`server/index.ts:15`) and trusts whatever header `CLIENT_IP_HEADER` names
(`server/clientIp.ts:10-15`). On a public address, sign-in codes and session
cookies could cross the internet unencrypted, and anyone could send a made-up
address to escape or misdirect Auth0's attack protection.

**Serving the model from Google Cloud would use most of the budget.** Each new
person downloads about 666 MB once. Google charges 0.12 dollars a GiB for
outgoing data after the first free GiB, so 500 new people in a month would
cost about 38 dollars, and the cost grows with every sign-up.

**A proxy in front of the site can break promises the app makes.** The app's
privacy promise is that every request goes to its own address and nothing is
added to its pages. Its release design depends on three files reaching every
browser fresh, so that a bad release can be withdrawn. A proxy with the wrong
setting can inject a script, set a cookie, or keep a stale copy of one of
those files, and no test in the repo would notice, because the tests run
against the Node server alone.

**One file holds every account.** A lost disk loses every account's address
and sign-in link. People who sign in again get a new account id, and their
projects sit in a browser folder the app no longer shows, which reads to them
as lost work (`server/README.md`, "Backups: Litestream"). The server also
creates an empty accounts file whenever it starts and finds none
(`server/db.ts:95-96`), and so does the `account` command
(`server/cli.ts:9`). A backup program that then copies the empty file would
replace the backup with nothing.

**Nothing tells the owners when it breaks.** The server only logs. The backup
program is separate; if it stops, backups stop silently.

**One step still depends on someone else's clock.** Google Workspace limits
how much a new account may send while it is in its trial. The trial began on
2026-12-18 and runs 14 days unless the owner starts paying sooner.

## Goals

*   **H1. The app is served at `https://app.localguardai.com`.** The files
    under `/assets/` and the model's pieces come from Cloudflare's copies.
    The few files that must stay fresh, and every account call, reach the
    one server.
*   **H2. The server accepts no connection from the internet.** Every request
    reaches it through Cloudflare and the tunnel. The address it passes to
    Auth0 for a sign-in is the person's own.
*   **H3. The host runs with payment off:** `PAYMENT=off` and no Razorpay
    setting.
*   **H4. The model is served from R2 at `/models/` on the app's own
    address.** The browser sees one origin. A release that names a piece R2
    lacks cannot be placed on the host.
*   **H5. Cloudflare changes no page and no header the app relies on.** Each
    feature that could change a page or add a request is switched off and
    written down. A check after each release compares what comes through
    Cloudflare with what the server itself sends.
*   **H6. The files that withdraw a bad release are never kept by
    Cloudflare:** `index.html`, `sw.js` and `model-files.json`. A rule says
    so, the check after each release proves it, and the emergency release is
    rehearsed through Cloudflare.
*   **H7. A release is one command kept in the repo,** and so is going back.
    A second person can follow the runbook for both, and for the model's
    pieces.
*   **H8. No secret is in the repo, and none is on the host's disk.**
*   **H9. The accounts file is copied off the host continuously,** to a store
    that is not public and that keeps what was overwritten or deleted for 7
    days. Each change is copied within about a second. If copying stops, the
    alert opens about 22 minutes later and its email reaches the owners a
    minute or two after, as measured (Found, D4, item 2). No command but the restore can
    bring an accounts file into being on a host.
*   **H10. The service can be rebuilt on a new host within 6 hours of an
    owner starting,** the owners' stated limit for downtime, from the repo's
    commands and the newest backup. This is done once for real before the
    service is announced, while every account is a test account.
*   **H11. The owners are told when the server stops answering, when backups
    stop, when the model rule stops sending downloads to R2, and when
    spending passes a set amount.**
*   **H12. Mail works on the domain:** an address people can write to,
    sign-in codes sent from the domain, and a Google account on the domain
    that owns the Google Cloud billing account.
*   **H13. The running cost stays under 5,000 rupees a month,** and the
    design says what each part costs.
*   **H14. Adding payment later adds to this set-up and removes nothing from
    it.** Razorpay's keys and its webhook are additions. Whether the payment
    release starts from an empty accounts file is that release's question
    (`server/README.md`, "For the payment release").
*   **H15. The repo holds no project id, service account name, bucket name
    or network address of the real set-up.** The repository is public. The
    domain's own names and the addresses on it, such as
    `app.localguardai.com` and `ops@localguardai.com`, are public and do
    appear.

## Non-Goals

*   **Payment.** The host is set up with payment off. Razorpay's keys, its
    webhook and registering the domain with Razorpay belong to the payment
    release.
*   **Auth0's production tenant and the two real signing keys.**
    `server/README.md` already describes both. This design says where they
    fall in the order, and how Auth0's mail is sent.
*   **The Terms and Privacy pages, the app's links to them, and the landing
    page's wording.** Separate launch work.
*   **Billing.** The owner looks after the Google Cloud billing account: its
    trial, its payment method, its spending alert and who else may see it
    (owner, 2026-12-18).
*   **A limit of our own on sign-in.** The accounts design removed one and
    says it is not added back
    (`docs/designs/accounts-and-offline.md`, "No limit of our own on
    sign-in"). The first revision of this design proposed one at Cloudflare;
    the owner dropped it on 2026-12-18.
*   **More than one server, or a server that grows by itself.** The design is
    one machine and one file. A failure is handled by rebuilding (H10), not
    by a standby.
*   **A second machine of any kind:** no staging host and no drill machine.
*   **Continuous integration and automatic deployment.** Tests run on a
    developer's machine, and a person runs each release.
*   **Terraform or another infrastructure tool.** The set-up is small enough
    for plain commands.
*   **Alerts that reach a phone.** Alerts are emails. An alert at night waits
    until an owner reads mail.
*   **A backup outside Google.** The backup shares the Google project with
    the host.
*   **Making the app load faster.** The design measures what one person
    downloads on a first visit, as the launch checklist asks, and changes
    nothing in the app.

## Open Questions

### Done on 2026-12-18

These exist. No script in this design makes them again.

*   **Google Workspace** on the domain, Business Starter: the two owners'
    users, both administrators, and a third user, `no-reply@`, with no admin
    role and in no group. Two-step sign-in is required for every user.
    `ops@` and `hello@` are groups that deliver to both owners and accept
    mail from outside.
*   **Cloudflare**, opened as `ops@`, free plan. The domain's name servers
    moved from GoDaddy. The records: four addresses for the landing page set
    to bypass Cloudflare's proxy; Workspace's mail record; the sender rule
    written directly as `v=spf1 include:_spf.google.com ~all`; the mail
    signing record; the mail policy record with its reports sent to `ops@`.
    A Zero Trust team exists, which is Cloudflare's name for the part of an
    account that holds tunnels, with the card Cloudflare asks for before it
    will make one.
*   **Google Cloud**: the organisation of the Workspace domain; a billing
    account of type Individual in rupees; one project linked to it; a
    spending alert at 1,000 rupees a month that emails `ops@`. The
    organisation allows a machine an outside address, forbids service
    account keys, and requires bucket-wide access; the design fits all
    three.

The billing account's type cannot be changed. When the company exists, a
second billing account of type Business is opened and the project is moved
to it; Google's page says the move causes no downtime.

### Decided by the owner

Each was put as a choice with its costs. Alternatives Considered records the
options not taken. All were decided on 2026-12-18: the first eleven while
drafting, the next four after the first review, two during slice D1, and the
last three after the second review.

*   **The host is the free machine in a US region,** not a paid machine in
    Mumbai.
*   **A release is built on a developer's machine and copied to the host,**
    not built by Google's build service or on the host.
*   **Secrets are kept in Google's Secret Manager and read when the server
    starts,** not in a file on the host.
*   **Backups go to Google's storage in the same project,** not to a store
    outside Google.
*   **Alerts come from Google's own monitoring, by email,** not from an
    outside service.
*   **Google Workspace is opened on the domain now.** This reverses the mail
    plan of 2026-12-17 (a free Google identity, mail forwarded by Cloudflare,
    Amazon SES) and gives up the free year of Workspace that Google's startup
    programme offers new sign-ups. It does not affect that programme's Cloud
    credits.
*   **Auth0 sends sign-in codes through Workspace's outgoing mail,** not
    Amazon SES. There is no AWS account.
*   **The host keeps its own copy of the model's pieces as a fallback,** with
    an alert when the model rule stops working.
*   **The landing page stays on GitHub Pages.** Moving it to Google Cloud
    was considered and dropped (Alternatives, V).
*   **The app's first-visit download is measured once, on the real host,**
    not on a local build beforehand, as the launch brainstorm had it.
*   **Applying for Google's startup credits is not part of this design.**
*   **Billing is the owner's to look after** (Non-Goals).
*   **A third Workspace user, `no-reply@`, sends the sign-in codes.** A group
    has no password, so it cannot sign in to send mail.
*   **The host installs security updates and restarts by itself** at a fixed
    hour.
*   **Google's own alerts replace the two hourly scripts on the host** that
    the first draft had.
*   **The host uses OS Login** for the login proxy's shell, so an owner's
    SSH key is kept on their own Google user and not in the project's
    metadata (during slice D1).
*   **Backups are watched through Litestream's own heartbeat, sent to the
    server,** not through writes to the bucket (after slice D1, which found
    that an idle Litestream writes nothing). Section 9.
*   **No limit on code requests at Cloudflare** (Non-Goals).
*   **The rebuild is practised once for real, on the live host, before the
    service is announced.** There is no separate drill machine. This
    replaces the owner's choice, earlier the same day, of a drill machine
    with no tunnel and no backup program.
*   **Any program on the host can read every secret, and that is accepted.**
    A Google Cloud machine hands its identity to whatever runs on it. The
    host runs only the three programs of this design.

### Decided in drafting, for the owner to confirm

*   **Which US region:** South Carolina (`us-east1`). The three free regions
    cost the same; this one can be changed by a rebuild.
*   **The set-up commands are plain shell scripts in a new `deploy/`
    folder,** which read the real names from files that are never committed.
*   **Four of the server's five libraries are built into the server's files.**
    Only the SQLite driver, which has a compiled part, is installed on the
    host. This changes how the server is built (`server/vite.config.ts`),
    not what it does.
*   **Alerts go to `ops@` only.** It delivers to both owners.
*   **The host keeps its outside address** (Alternatives, W).
*   **Three things are not watched:** the host's disk and memory, a damaged
    accounts file, and a sign-in code that is not delivered. Section 9 says
    what stands in for each.

### Found when building (slice D1)

The design relied on twelve things that had not been tried. Slice D1 tried
each on a throwaway machine on 2026-12-18; `deploy/README.md`, "The proof",
has the commands. What was found, and what each finding changed:

1.  **Holds.** The server builds with every library inside it but the SQLite
    driver (`ssr.noExternal: true`, `ssr.external: ["better-sqlite3"]`), and
    `pnpm test` passes. The build writes three files, not two: `index.mjs`,
    `cli.mjs` and a part they share under `assets/`. The driver, version
    13.2.0, carries its compiled part for each system inside its own package,
    so nothing is compiled anywhere: `npm ci --omit=dev --ignore-scripts`
    from the pack's own lockfile took 2 seconds on the host, and the driver
    loads. The lockfile names two packages, the driver and
    `node-addon-api`, which it lists. The repo's `neverBuiltDependencies`
    line does not matter for the pack.
2.  **Holds.** A request for `/models/<x>` on a name with the model rule
    returns the R2 object `models/<x>`; the host's log shows no request for
    it. Found beside it: a request for a piece R2 does not hold yet is
    answered 404, and under the model cache rule Cloudflare answered the
    next request for it from its own copy (`HIT`) and told the browser to
    keep it for 4 hours (`max-age=14400`, from Browser Cache TTL). How long
    Cloudflare itself keeps it was not watched. A purge clears Cloudflare's
    copy, not a browser's. A piece must be in R2 before any address that
    names it is asked for (section 6).
3.  **Holds.** An uptime check that accepts only 401 and requires
    `signed-out` in the answer passes from all six of Google's regions.
4.  **Holds.** Auth0's development tenant sent a test mail through
    `smtp-relay.gmail.com`, signed in as `no-reply@` with an app password; the
    user's only second step is a passkey, and Google allowed the app password.
    SPF, DKIM and DMARC all passed. The mail arrived in the recipient's spam
    folder, which a domain with no sending history can expect (Risks).
5.  **The list of features, as found**, is section 5's, corrected. Cloudflare
    marks an answer under the "bypass" rule `DYNAMIC`, never `BYPASS`. Under
    an "eligible for cache" rule, a file the server sends `no-cache` is
    marked `MISS` and then `REVALIDATED`, and Cloudflare replaced its
    `Cache-Control` with `max-age=14400`, the zone's Browser Cache TTL. D3
    sets that to respect the server's headers and sees the check pass; D1
    did not try it (section 5).
6.  **Does not hold.** With no account changing, Litestream 0.5.21 wrote
    nothing to the bucket after the hourly compaction that followed its
    start: its "snapshot every hour" writes only when there is something new.
    The alert on no write for 2 hours could be made, and it opened at 06:11,
    2 hours 11 minutes after the last write, and emailed `ops@`, with nothing
    wrong. The owner rejected both "if not"s, since a backup program with
    nothing to copy should not have to write. Litestream has no health
    address, but it has a heartbeat: it asks a URL every minute while every
    change is copied, idle included, and stops asking when a change cannot
    reach the bucket or when it stops. Tried on the host: with
    `storage.googleapis.com` blocked in `/etc/hosts` and one change made, the pings stopped for the 4 minutes the
    change could not be copied and came back by themselves. The owner chose
    to send that heartbeat to the server, which Google's uptime check reads
    (section 9).
7.  **Holds.** With the server, Litestream and `cloudflared` running, the
    host used 455 MB of its 964 MB and had 508 MB available. Installing the
    driver: 563 MB used, 401 MB available. The system's own updates, with
    the server and Litestream running, before `cloudflared` was installed:
    650 MB used, 313 MB available; `cloudflared` uses about 47 MB, which
    leaves about 265 MB. No swap is needed.
8.  **Holds, with the whole platform's access.** As the server's user, with
    only `curl` and the metadata address, the host read the one secret
    granted to it and wrote, listed and deleted in the one bucket granted to
    it; listing the project's secrets was refused. With Google's default
    access for the machine both the read and the write were refused, so
    `--scopes=cloud-platform` stays. The bucket grant is
    `roles/storage.objectUser`; the secret grant
    `roles/secretmanager.secretAccessor`.
9.  **Holds.** A tunnel token is 184 characters of base64 that begin
    `eyJhIjoi` and decode to JSON with the keys `a`, `s` and `t`.
10. **Holds.** `gcloud compute scp` and `gcloud compute ssh` through the
    login proxy work with the project's Owner role and nothing more, on a
    host with OS Login. The first use makes an SSH key on the developer's
    machine. A pack of 21 MB took 195 seconds, because `gcloud`'s own Python
    lacks NumPy; `deploy/README.md` gives Google's way to add it, not tried.
11. **Holds.** With the accounts folder absent, the server and `cli.mjs` each
    stop with "Cannot open database because the directory does not exist",
    as the server's user and as root, and create nothing. Litestream's
    `replicate` creates no folder, no file and no object. A service with the
    folder condition stays inactive on `systemctl start` and on
    `systemctl try-restart`, and `try-restart` restarts a running one. Found
    beside it: `systemctl start` reports success when the condition stops
    the service, so go-live asks `systemctl is-active` (section 10, entry 14).
12. **Does not hold.** Debian's automatic updates install from Debian's own
    sources only; with Node a version behind and the newer one published,
    they updated three Debian packages and left Node as it was. Node joins
    the runbook's monthly line (section 3).

### Found when building (slice D2)

Slice D2 built the first live host on 2026-12-18 with the commands of
section 10, steps 1 to 3. What it found:

1.  **The scripts merge before the host is built.** `deploy/release` builds
    only a commit on `origin/main`, and its own scripts are what it runs, so
    the slice's scripts had to be on main before the first release. The
    owner merged them first (pull request 183); the live run's evidence and
    its fixes came in a pull request after it. A later change to the host's
    scripts is released the same way.
2.  **The tunnel's route is HTTP.** With the service type HTTPS, every
    request through Cloudflare was a 502 and `cloudflared` logged "tls: first
    record does not look like a TLS handshake" (`deploy/cloudflare.md`).
3.  **The `gcloud` sign-in expires after some hours.** A command then stops
    with "Reauthentication failed"; the owner signs in again
    (`deploy/README.md`).

### Found when building (slice D3)

Slice D3 set Cloudflare on `app.localguardai.com` on 2026-12-19, in the
owner's browser, and ran the check of section 5 against the live address.
What it found:

1.  **Holds.** With Browser Cache TTL set to respect the server's headers and
    the three cache rules of section 5, `/`, `/sw.js` and
    `/model-files.json` are marked `DYNAMIC` with the server's `no-cache`;
    an asset is `MISS`, then `HIT`. With the model rule, the marker answers
    200 and `DYNAMIC`, and a piece comes from R2 (`MISS`, then `HIT`, R2's
    `etag`, none of the server's headers). Before D3, `/sw.js`,
    `/favicon.svg` and `/workbox-*.js` were kept (`REVALIDATED`): Cloudflare
    keeps files of known types by default, and the browser was told
    `max-age=14400` by the zone's Browser Cache TTL.
2.  **Does not hold.** Switching off Bot Preference Sync, the managed
    `robots.txt`, does not give back the server's own answer: Cloudflare's
    page says a free zone whose server has no `robots.txt` is sent the
    content signals text anyway, and it was. The owner accepted Cloudflare's
    text rather than have the app serve a `robots.txt` of its own, and the
    check does not ask for `/robots.txt`.
3.  **Found beside it.** Always Use HTTPS was off, so the app's address
    answered over plain HTTP. The owner chose to switch it on (section 5).
4.  **The places of the switches** in the dashboard as it was that day are
    in `deploy/cloudflare.md`. Network Error Logging is on the zone's
    **Network** page, as D1 wrote. The list of cache rules summarises an
    expression with `not (…)` without its brackets, so it reads wrongly;
    the rule itself works as written.
5.  **Holds: the proof on the live host**, after the check's pull request
    was merged (185), on 2026-12-19:
    *   `deploy/release` of `a53bce9`, which also brought slice D2's later
        fixes to the host: placed, switched from `eee2969a33e0`, the check
        passed, and `a53bce950879` was recorded as
        `redactorator-live-release`. Its check, run by `deploy/release`,
        completed the first host's step 4 (section 10).
    *   In the owner's browser, signed in, with the worker active and 24
        files in its cache: `deploy/release --emergency` passed the check
        and was recorded; a reload left no worker and no cache, with the
        project still listed, and another reload registered none. The
        tab's own second reload, which `server/README.md` expects, was not
        watched for.
        `deploy/release --to a53bce950879` passed the check and was
        recorded again; a reload registered the worker, with its 24 files.
        This is the rehearsal `server/README.md`, "Before launch", asks
        for, through Cloudflare.
    *   A script in the signed-in page fetched every piece
        `model-files.json` names, twice over: 86 pieces, 665 MB, each with
        the right size and SHA-256, all through the app's address. The
        first pass filled Cloudflare's copy, so the second was all `HIT`.
        The server's log on the host, read from before the first pass to
        after the second, held no `/models/` request, so the first pass's
        misses went to R2. The app's own download was not used: that
        browser held the model, and deleting it would have deleted the
        owner's copy.
    *   A made-up tunnel token in a staged file made `pnpm test:tools` exit
        1, naming the file, the line and "a Cloudflare tunnel token".

### Found when building (slice D4)

Slice D4 made the checks and alerts of section 9 on 2026-12-18 (UTC; the
19th in India), made each fire once, and practised the rebuild of section
10 on the live host with the owner present. `deploy/README.md`, "The
alerts" and "A rebuilt host", has the times. What it found:

1.  **"Two checks in a row fail" is written as time.** Google runs each
    check every 5 minutes from six regions, each with several checkers. An alert opens
    when no region's check has passed for 10 minutes, and closes, with a
    second email, when one passes again (entry 9).
2.  **Holds.** Each alert fired once and its email reached `ops@`: the
    model rule switched off, opened 12½ minutes after; Litestream stopped,
    22 minutes after, since the server answers 200 for 10 minutes after the
    last heartbeat; the server stopped, 12 minutes after, with the backups'
    alert beside it, since its answer comes from the server. Each closed
    within about 3 minutes of being put back. Ten minutes is the shortest
    wait the rule allows, so CUJs 6 and 7's "about 10 minutes" is 12 to 13
    in practice, and H9's "about 20 minutes" for backups is 22, with the
    email a minute or two after. Slice D5 changed H9 and the CUJs to say
    what was measured, as the owner asked on 2026-12-19 in the brief
    for slice D5.
3.  **`gcloud` has alert policies outside its alpha and beta commands** in
    the SDK the owner has (580), but lists email destinations only in them.
    The script uses Monitoring's REST address for both (entry 9).
4.  **Holds: the rebuild, practised once,** as section 10 gives it, with
    the scripts on main: 7 minutes 25 seconds from the delete to the
    passing check (H10). Claude ran each step with the owner present, who
    said yes to the delete. The runbook is finished; no second owner has
    yet followed it alone. Before the delete, the restore's own `litestream
    restore` was tried on the old host into a temporary folder, and after
    it a second trial restore read what Litestream wrote on the new host;
    both matched the live file. Litestream, started on the restored file,
    found the database behind the backup and went on from the backup's
    last position.
5.  **An outage shorter than about 10 minutes opens no alert.** The app
    was unreachable for about 6 minutes of the rebuild; the checks recorded
    it, and within every 10 minutes some region's check passed.
6.  **Found beside it.** After a rebuild the names file has a new
    `HOST_NAME`, and both owners' copies must change with it (section 10).

### Found when building (slice D5)

Slice D5 changed documents only, on 2026-12-19, and ran no command against
the real set-up. What it found:

1.  **Holds.** Every heading `server/README.md`, the root `README.md` and
    `docs/designs/accounts-and-offline.md` name in `deploy/README.md`,
    `deploy/cloudflare.md` and this design exists, read on paper. Two
    names are short forms that were already in use: "Before launch" for
    `server/README.md`'s "Before launch: the pass on the real host", and,
    in this design, "The proof" for the runbook's "The proof (slice D1)".
    "For the payment release", which goal H14 names, is a bold label in
    "Before launch", not a heading.
2.  **Holds, with one line added.** `deploy/README.md` names every command
    under `deploy/`: the scripts of `deploy/gcp/`, `deploy/release`,
    `deploy/models`, and on the host `install`, `place`, `switch`,
    `host/common`, and `restore`, `go-live` and `account` by the names they
    are installed under. The three start scripts were named only as "a start
    script"; slice D5 named them in "What is on the host".
3.  **`server/README.md`, "Before launch", ticked only what this design,
    the runbook or a slice's pull request records as done:** the key pairs, what a log in front of the
    server holds, the SQLite driver on the host, the backup and its
    practised restore, and the emergency release through Cloudflare. Every
    other line stays open.

### Found after the slices (2026-12-19)

Step 8 of the order of work was done differently from how section 12 gives
it. The runbook's "Sign-in: Auth0 and Google" has each step.

1.  **No second Auth0 tenant.** The tenant the host had used since slice D2
    was made the production one. A tenant's name cannot be changed, and
    Auth0's Free plan lists one tenant. So no setting and no secret on the
    host changed, and `deploy/gcp/settings` and
    `deploy/gcp/secrets --replace oidc-client-secret` were not run.
2.  **The Privacy Policy and Terms are pages of the landing site**
    (`privacy.html`, `terms.html`, pull request 198), which the home page
    links to. They name the brand only; the courts are Bengaluru's.
3.  **Google sign-in uses our own Google client.** The Google app is
    published and its branding verified, so Google's sign-in page names
    LocalGuard AI. The domain verified itself in Search Console from
    Workspace's record.
4.  **The code email has its own sender.** With Auth0's default there,
    Workspace's relay refused every code ("Mail relay denied") although the
    provider's test mail went through. It is now `no-reply@localguardai.com`.
5.  **"Trust token endpoint IP header" is on the application's Credentials
    tab.** With it on, Auth0's log of an emailed-code sign-in holds the
    person's own address, and the host's as the caller.
6.  **The code email has the product's own wording.** Its subject is "Your
    LocalGuard AI sign-in code" and its body is
    `deploy/auth0/code-email.html`, in the app's colours. The one thing it
    fetches when opened is the logo, from the landing site. Auth0's default
    said "Welcome" and loaded a font from Auth0's servers.
7.  **Google's sign-in screen has the logo.** `deploy/google/consent-logo.png`
    was uploaded on the Branding page: first as a square tile, which showed
    as a box on Google's dark screen, then as the rounded tile the owner
    chose. A change to verified branding is a
    draft: the verified name stayed on Google's screen while Google checked
    the logo, which took about a minute, and the logo showed once
    "Publish branding" was pressed. No form, video or review by a person
    was asked for, the app using only `openid` and `email`.
8.  **The real test suite has an application of its own.** The owners chose
    a second application in the live tenant, `LocalGuard AI tests`, over a
    second tenant. The suite's two sign-in tests passed against it; the two
    `localhost` callback addresses and the password connection were then
    taken off the live application, whose Google sign-in still reached
    Google's page. The test user stays in the live tenant's user list, and
    the password connection stays in the tenant, on for that application
    only (the runbook, "The real test suite's own application").

### Still open before the announcement

Gathered on 2026-12-19 from this design's order of work and "Found when
building", and the "Not verified" lists of the slices' pull requests. Gaps
the owners accepted, such as those under "What is not watched", are not
repeated. Each row says who does it and where it comes from.

| What | Who | From |
| --- | --- | --- |
| A lawyer's read of the Terms, and whether a named grievance officer has to be published; the drafts' liability cap, 30-day and 14-day promises and age rule confirmed | the owners | pull request 198 |
| What Auth0's Free plan keeps when the trial of paid features ends, about 2027-01-02 | the owners | the runbook, "Sign-in: Auth0 and Google" |
| `ops@` added as a second administrator of the Auth0 account, which is under one owner's personal address | an owner | section 1; the runbook, "Sign-in: Auth0 and Google" |
| The pass on the real host: `server/README.md`, "Before launch", each line through Cloudflare, both ways of signing in by hand, and the first-visit download measured | the owners | section 12, step 9; "Performance" |
| Workspace out of its trial, which began on 2026-12-18 and runs 14 days unless the owner pays sooner; the relay sends fewer codes until then | the owner | section 12, step 10; The Problem; section 2 |
| `no-reply@` has two-step sign-in with a passkey on one laptop and no backup codes; its password and codes where both owners can reach them | an owner | section 12, step 1; section 1; Found, D1, item 4 |
| Slice D1's test mail landed in spam with SPF, DKIM and DMARC passing, and so did the provider's test mail on 2026-12-19; where codes land is checked in the pass | the owners, in step 9 | Found, D1, item 4; Risks; the runbook, "Sign-in: Auth0 and Google" |
| A browser opening the production app offline from a record the live host signed has not been seen | the owners, in step 9 | pull request 184 (slice D2), "Not verified"; `server/README.md`, "Before launch" |
| The app's own model download button has not been used against R2; a script in the page fetched every piece instead | the owners, in step 9 | Found, D3, item 5 |
| After the emergency release, the tab's own second reload was not watched for | the owners, in step 9 | Found, D3, item 5 |
| A browser tab opened during a release still finding its files after `deploy/release --to` (CUJ 4) has been shown only with `curl` | the owners, in step 9 | pull requests 184 and 186, "Not verified" |
| A rebuild long enough to open the alerts, and their closing by themselves once the new host answers, has not been seen; nor each alert email's exact subject and minute | the owners | pull request 190, "Not verified" |
| `shellcheck` has not been run on the host's scripts; they were checked with `bash -n` and run on the live host | a developer | pull request 184, "Not verified" |
| The monthly line's upgrade of Node, Litestream or `cloudflared` on the live host has not been done, and a second owner has not followed the runbook alone | the owners | Found, D4, item 4; `deploy/README.md`, "Once a month" |
| Issue 145's items 5 (gaps in the network test) and 6 (signing out does not end Auth0's own sign-in) are in no design | the owners decide | Additional Resources |
| Issue 177, moving the account database off SQLite, has no design; until one exists the host keeps SQLite and Litestream as this design gives them | the owners decide | GitHub issue 177 |

## Critical User Journeys (CUJs)

### CUJ 1: A person's first visit

*   **Given**: the service is live. A person in India opens
    `https://app.localguardai.com` for the first time and signs in.
*   **When**: the app loads, and they choose to download the model.
*   **Then**: the app's hashed files come from Cloudflare's copies, and the
    model's pieces come from R2 through the same address. The page itself,
    the sign-in and the account calls travel to the host. The host's log
    shows no request for `/models/`.

### CUJ 2: Releasing the app

*   **Given**: a commit on main, checked out, on which an owner ran
    `pnpm test` and it passed. The release command does not check this.
*   **When**: an owner runs `deploy/release`.
*   **Then**: it refuses if the working folder has uncommitted changes or
    the commit is not on `origin/main`. Otherwise it builds, copies the pack
    to the host, places it beside the release in use, switches to it, checks
    it through Cloudflare, and records the commit as the one in use. A tab
    that was open shows "A new version is ready".

### CUJ 3: Withdrawing a bad release

*   **Given**: a release whose saved copy misbehaves in browsers.
*   **When**: an owner runs `deploy/release --emergency`.
*   **Then**: every browser that opens the app online gets the new
    `index.html` and `sw.js` at once, because Cloudflare keeps no copy of
    either.

### CUJ 4: Going back

*   **Given**: a release that is wrong in some other way, and the release
    before it still on the host.
*   **When**: an owner runs `deploy/release --to <the earlier release>`.
*   **Then**: nothing is built or copied. The host switches back, and a tab
    opened during the release left still finds that release's files.

### CUJ 5: The host is lost

*   **Given**: the host's disk is gone.
*   **When**: an owner deletes what is left of the old host, makes a new
    one, checks out the commit recorded as in use and runs `deploy/release`,
    then on the host runs the restore, reads what it prints, and runs
    go-live.
*   **Then**: the service answers again within 6 hours of the owner
    starting. Accounts made up to the last copied change sign in as before.
    If copying had been working, that is within about a second of the loss.

### CUJ 6: Something stops

*   **Given**: the server, the tunnel or the backup program has stopped.
*   **When**: about 12 to 13 minutes pass, or for backups about 22 minutes,
    as measured (Found, D4, item 2), and the email follows a minute or two
    after the alert opens.
*   **Then**: `ops@` gets an email naming the check that failed. One check
    covers Cloudflare, the tunnel and the server together; the email does
    not say which of the three it was.

### CUJ 7: The model rule breaks

*   **Given**: the Cloudflare rule that sends `/models/` to R2 stops
    matching.
*   **When**: a new person downloads the model.
*   **Then**: the host serves the pieces from its own copy, so the download
    works. About 12 to 13 minutes after the rule stopped matching the alert
    opens, as measured (Found, D4, item 2), and a minute or two after that
    `ops@` gets an email saying the model rule's check failed.

### CUJ 8: Changing a secret or a setting

*   **Given**: a secret may have leaked, or a setting has to change.
*   **When**: an owner runs `deploy/gcp/secrets --replace <name>`, or edits
    the settings file on their machine and runs `deploy/gcp/settings`.
*   **Then**: the new value is stored, the old secret value is destroyed,
    and the service that uses it is restarted. No file on the host held
    either value. Replacing the session secret signs everyone out.
    Replacing the record's signing key is not done this way (section 4).

## Technical Plan (Architecture)

### At a glance

```text
  a person's browser
        │  https://app.localguardai.com
        ▼
  ┌──────────────────────── Cloudflare (free plan) ────────────────────────┐
  │  /models/*  ──rule──▶  R2 bucket (public: model pieces, one marker)     │
  │  /assets/*  ── kept at Cloudflare after the first request               │
  │  everything else ── never kept ──▶ the tunnel                           │
  └───────────────────────────────┬────────────────────────────────────────┘
                                  │ the tunnel (dialled out by the host)
                                  ▼
  ┌──────────── Google Cloud: one free machine, us-east1 ───────────────────┐
  │  cloudflared ──▶ Node server on 127.0.0.1 ──▶ accounts.sqlite           │
  │                                   │                                      │
  │  Litestream ── copies each change ▼                                      │
  │                         private bucket (the backup, nothing else)        │
  │  start scripts ◀── Secret Manager (4 secrets), the project's settings    │
  └─────────────────────────────────────────────────────────────────────────┘
        ▲ a release: one command on a developer's machine, through the login proxy

  Google's monitoring: three uptime checks, the budget
  Google Workspace:    mail for the domain, and the relay Auth0 sends codes through
  GitHub Pages:        the landing page at localguardai.com
```

### 1. Accounts and who owns them

| Provider | Holds | Opened as |
| --- | --- | --- |
| Google Workspace | mail, the owners' accounts, the sending user, the shared addresses | the domain's organisation; both owners are administrators |
| Google Cloud | the host, secrets, backups, monitoring | the Workspace organisation; the billing account belongs to one owner's Workspace user |
| Cloudflare | DNS, the tunnel, R2, the rules | `ops@localguardai.com`, with a personal address as its recovery address |
| Auth0 | sign-in | `ops@localguardai.com` |
| GoDaddy | the domain's registration | as today |

*   Each account has two-step sign-in. Its recovery codes are kept by both
    owners (for `no-reply@`, not yet: slice D1 found it has a passkey on one
    laptop and no backup codes), outside the repo and outside the host.
*   Cloudflare's recovery address is personal because Cloudflare serves the
    domain's mail records: if its account is locked, mail to the domain may
    not arrive.
*   Cards are personal until the company exists. When it does, each
    account's legal name, tax details and card change. Google Cloud's
    billing account is replaced, not changed (Open Questions, "Done").

### 2. DNS and mail

**DNS is at Cloudflare; the registration stays at GoDaddy.**

| Name | Record | Through Cloudflare's proxy |
| --- | --- | --- |
| `localguardai.com` | four addresses, to GitHub Pages (exists) | no, so GitHub can renew its certificate |
| `app` | made by the tunnel | yes |
| `models` | the R2 bucket's own address | yes |
| mail records | Workspace's MX, SPF, DKIM and DMARC (exist) | not applicable |

**Mail.** Each owner has a mailbox. `ops@` (provider accounts and alerts)
and `hello@` (the address the landing page shows) are groups.

**Sign-in codes.** The Workspace user `no-reply@localguardai.com` exists
only to send them. Auth0's production tenant sends through Workspace's mail
relay (`smtp-relay.gmail.com`), signing in as that user.

*   The relay is set to require a sign-in. Its other way, allowing a sender
    by network address, is ruled out: Auth0's addresses are shared by all of
    Auth0's customers, so any of them could send as the domain.
*   The relay allows 10,000 messages a day for a user, and fewer while a
    Workspace account is in its trial. So the announcement waits until the
    trial is over.
*   The codes and the owners' own mail share the domain's sending
    reputation. A separate sending user does not change that; what it does
    is keep the cap, and a suspension, away from an owner's own account.
*   A script can ask Auth0 for codes directly, without passing our server or
    Cloudflare, up to Auth0's own limits. The accounts design accepted this.
    What it costs here is new: enough requests in a day use up the relay's
    cap, and emailed-code sign-in then fails until the next day (Risks).

### 3. The host

| | |
| --- | --- |
| Machine | Google's free-tier `e2-micro`: 1 GB of memory, a shared processor |
| Region | `us-east1` |
| Disk | 30 GB standard, the free allowance |
| System | Debian 13, the image family `debian-13` |
| Network | a network made for this project, with one subnet in the region. Google's default network, which arrives with SSH open to every address, is removed if the project has one |
| Outgoing address | one ephemeral external IPv4 address, for the tunnel, Auth0, Secret Manager and backups |
| Incoming | one firewall rule on that network: port 22 from the login proxy's range, `35.235.240.0/20`. No other rule admits anything |
| Identity | one service account, with the machine's access set to the whole platform so that the account's roles are what limit it. With Google's default access the account can read no secret and write no object, whatever its roles (Found, item 8) |
| Shell | OS Login: an owner's SSH key is kept on their own Google user, and access follows their role in the project (owner, 2026-12-18) |
| Swap | none; during the system's updates 313 MB was measured free before `cloudflared` ran, about 265 MB with its 47 MB taken off (Found, item 7) |

**The identity** may read the four secrets and may read, write and delete in
the private bucket. Each grant is made on the one secret or the one bucket,
by the script that makes it, never on the whole project. It cannot write a
log entry or a figure to Google; nothing on the host needs to. Only one
machine may have this identity at a time: the command that makes a host
refuses while another machine holds it.

**What runs.** Each is a service that restarts 10 seconds after it stops.

| Service | Runs | As | Starts |
| --- | --- | --- | --- |
| `litestream` | Litestream's start script, then the backup program | the server's user, since both use the accounts file | first |
| `redactorator` | the start script, then the Node server | the server's user, which has no login | after `litestream` |
| `cloudflared` | the tunnel's start script, then the tunnel | its own user | after `redactorator` |

*   The order is an order only. No service requires or pulls in another, so
    starting one never starts a second.
*   `litestream` and `redactorator` each carry a condition: they do not
    start unless the accounts folder exists.
*   A new host has all three installed and none enabled. Nothing starts
    until an owner runs go-live (section 10).
*   Separate users protect files from each other, not secrets (section 4).

**Updates.** The system installs Debian's updates by itself each day;
Google's Debian image comes with that switched on. The install adds a
restart at 03:30 India time when an update needs it. Node comes from its
publisher's package source for version 24, which Debian's updates do not
cover (Found, item 12). Litestream, `cloudflared` and Node are installed at a
version written in the install script; the runbook has a monthly line to look
for new ones. After a
restart the enabled services start in order by themselves.

**Where things are on the disk:**

| Path | Holds |
| --- | --- |
| `/opt/redactorator/releases/<id>/` | one release (section 7). `<id>` is the commit's first 12 hex digits, or those followed by `-emergency` |
| `/opt/redactorator/current` | a link to the release in use; `APP_DIR` is its `dist` folder |
| `/var/lib/redactorator/accounts/` | the accounts folder, owned by the server's user, holding `accounts.sqlite`. Made by the restore command and by nothing else |
| `/var/lib/redactorator/data/` | `REDACTORATOR_DATA`. The fallback copy of the model's pieces is under `models/published/<file's hash>/<number>`, the same shape as the address `/models/<file's hash>/<number>` (`server/models.ts:12-18`) |
| `/etc/litestream.yml` | Litestream's settings, which name the bucket and the heartbeat's port as variables that its start script fills from the project's settings |
| `/var/log/redactorator-switch.log` | one line for each switch. Nothing reads it but a person |
| `/run/redactorator/` | memory only: the record's signing key while the server runs |
| `/usr/local/sbin/redactorator-restore`, `redactorator-go-live`; `/usr/local/bin/redactorator-account` | the three commands an owner runs on the host, with `sudo`: links into the release in use, so each release brings its own |

The system's own log is capped at 500 MB.

### 4. Settings and secrets

**Not secret:** `HOST=127.0.0.1`, `PORT`, `HEARTBEAT_PORT` (entry 30), `APP_DIR`,
`DATABASE_PATH=/var/lib/redactorator/accounts/accounts.sqlite`,
`REDACTORATOR_DATA`, `PUBLIC_URL=https://app.localguardai.com`,
`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `CLIENT_IP_HEADER=CF-Connecting-IP`,
`RECORD_KEY_ID`, `RECORD_PRIVATE_KEY=/run/redactorator/record.pem`, and
`PAYMENT=off`. No Razorpay setting is present (H3).

**Where the settings live.** In one place: a value attached to the Google
Cloud project, which every machine in the project can read from Google's
metadata address and which outlives any machine.

*   An owner keeps the list above, with its real values, in
    `deploy/settings.env` on their machine. The file is never committed and
    holds no secret.
*   `deploy/gcp/settings` writes that file to the project, adding the
    private bucket's name and the model store's address
    (`https://models.localguardai.com`) from the names file. It refuses a
    file that sets `SESSION_SECRET`, `OIDC_CLIENT_SECRET`, `TUNNEL_TOKEN`,
    any `RAZORPAY_` name, `BACKUP_BUCKET` or `MODEL_STORE_URL`, or lacks a
    setting of the list above, or sets `PAYMENT` to anything but `off` or
    `DATABASE_PATH` to anything but the path above (entry 7). If the host
    exists, it then restarts the server and Litestream.
*   The start scripts and the `account` wrapper read the settings from there
    each time they run. There is no settings file on the host, and a
    rebuilt host gets the same values.
*   Both owners keep a copy of `deploy/settings.env` and `deploy/names.env`.
    The project holds the copy that counts.

**Secret**, in Secret Manager under fixed names:

| Name | Secret | Used by |
| --- | --- | --- |
| `session-secret` | the session secret | the server, as `SESSION_SECRET` |
| `oidc-client-secret` | Auth0's client secret | the server, as `OIDC_CLIENT_SECRET` |
| `record-private-key` | the record's current private key | the server, written to `/run/redactorator/record.pem` |
| `tunnel-token` | the tunnel's token | `cloudflared`, as `TUNNEL_TOKEN` |

Secret Manager's free allowance is six active secret versions. Four are
used; replacing a secret destroys the old version, so the count stays at
four. Razorpay's two, later, use the rest.

Backups need no secret: Litestream writes to Google's storage with the host's
own identity.

**The start script** is what the server's service runs, as the server's
user. It asks Google's metadata address for the settings and for a
short-lived token, fetches the three server secrets from Secret Manager's
own address with that token, writes the signing key into the memory-only
folder, and replaces itself with the Node server, with the settings and the
two other secrets in the server's environment only. The token is passed to
`curl` on its input, never on a command line. It uses no `gcloud` command,
which would need a home folder the server's user does not have. If a fetch
fails, it names the secret, not its value, and exits; the service tries
again every 10 seconds, and the uptime check reports the gap.

**The tunnel's start script** does the same for the tunnel's token and
starts `cloudflared`, which reads the token from its environment.
`cloudflared`'s own installer is not used, because it writes the token into
a file.

**What keeps a secret off the disk** (H8): no swap; the services write no
memory dump when they crash; the signing key's folder is memory only; no
secret is in a service file or a command line.

**What does not protect a secret.** Any program on the host can ask the
metadata address for the host's identity, and with it read all four secrets
and delete backups. Running the services as different users does not change
that. The owner accepted this (Open Questions). What limits the harm of a
deleted backup is the 7 days the bucket keeps (section 8).

**The record's keys.** The two real key pairs are made by an owner
(`server/README.md`, "The two real key pairs"). The current pair's private
half goes to Secret Manager. The reserve pair's private half never goes to
the host or to Secret Manager; both owners keep it. Both public halves are
committed to `app/account/keys.ts` before the first release; they were, on
2026-12-18, as `record-1` (current) and `record-2` (reserve). Until the list
was filled a production build opened only with the server's answer, never
offline (issue 145, item 1). The release command refuses while the list is
empty.

**If the current signing key leaks,** it is not replaced like the other
secrets, because the app accepts only the public keys built into it. The
reserve pair takes over: its private half is stored as `record-private-key`
and `RECORD_KEY_ID` is changed to its id, in that order, by the two commands
of CUJ 8. Every app already holds the reserve's public half, so nothing
breaks. A release then removes the leaked public half and adds a new
reserve (`server/README.md`, "The two real key pairs").

### 5. Cloudflare in front

**The tunnel.** `cloudflared` on the host connects out to Cloudflare. One
public name, `app.localguardai.com`, is sent to `http://127.0.0.1:<PORT>`;
the port set in Cloudflare's dashboard must be the settings' `PORT`. The leg
from the browser to Cloudflare is HTTPS; the leg from Cloudflare to the host
is inside the tunnel. The server sees every connection as coming from the
host itself, so the person's address comes from the header Cloudflare sets
and replaces, `CF-Connecting-IP`. That header can be trusted only because
nothing else can reach the server (H2).

**The model rule.** A Cloud Connector rule matches requests to
`app.localguardai.com` whose path starts with `/models/` and sends them to
the R2 bucket. Cloudflare requires such a bucket to be public and to have an
address of its own in the same zone, here `models.localguardai.com`. The app
never uses that address; the host does, to fetch its fallback copy. Each
piece is stored under the name `models/<file's hash>/<number>`, matching the
path the app asks for.

**The marker.** The bucket also holds one small file,
`models/only-in-r2.txt`, that the host does not have. A request for it
through the app's address gets the file when the model rule works, and "not
found" from the server when it does not. Real pieces cannot show this,
because the host's fallback copy answers with the same bytes.

**What Cloudflare keeps a copy of.** Three cache rules. Cloudflare applies
every cache rule that matches a request, a later one winning where two set the
same thing, so the three are written not to overlap (`deploy/cloudflare.md`
has their expressions):

| Path | Kept by Cloudflare | Why |
| --- | --- | --- |
| `/assets/*` | yes | every file there is named by a hash of its contents |
| `/models/*`, except the marker | yes | every piece is named by a hash. The marker is left out so that each check of it reaches the model rule |
| everything else | never | `index.html`, `sw.js`, `model-files.json` and the other files with fixed names must reach each browser fresh (H6), and `/api/*` must never be kept. The server already sends these `no-cache` or `no-store`; the rule means H6 does not rest on Cloudflare's defaults |

**The zone's Browser Cache TTL respects the server's headers.** Its default
is 4 hours, and under an "eligible for cache" rule Cloudflare then sends the
browser `max-age=14400` in place of the server's `no-cache` (Found, item 5).
Hashed files are sent for a year by the server, so they are not affected.

**What Cloudflare must not do** (H5). Each is switched off, or stays off, for
the zone. Slice D1 read the list from the dashboard on 2026-12-18 (Found,
item 5); it is read again whenever the zone is set up, since Cloudflare adds
features. On the free plan as found:

*   **On, to switch off:** Email Address Obfuscation and Automatic HTTPS
    Rewrites, which change a page; Replace insecure JavaScript libraries,
    which changes a script's address in a page; Network Error Logging, which
    adds `NEL` and `Report-To` to every answer and with them a request to
    Cloudflare; the browser integrity check, which can answer with a block
    page; the managed `robots.txt` (AI Crawl Control, content signals), which
    answers `/robots.txt` with Cloudflare's own text; Browser Cache TTL, set to
    respect the server's headers (above). With the managed `robots.txt` off,
    Cloudflare still answers `/robots.txt` with its content signals text,
    since the server has none; no browser of the app asks for it, and the
    owner accepted it (Found, D3, item 2).
*   **Off, to switch on:** Always Use HTTPS, so that `http://` on the app's
    address is sent to `https://` and the app never runs over plain HTTP,
    where its `Secure` session cookie is not kept (Found, D3, item 3).
*   **Off, to keep off:** Rocket Loader, Speed Brain (speculation rules),
    Cloudflare Fonts, Early Hints, Real User Monitoring and Web Analytics,
    Zaraz, AI Labyrinth, WebMCP, Bot Fight Mode, Continuous script
    monitoring, Hotlink Protection, Leaked credentials detection (seen in
    D3), Always Online, Crawler Hints, Precursor,
    every managed transform (among them "Remove visitor IP headers", which
    would remove `CF-Connecting-IP`), Shared Dictionary Compression,
    Development Mode.
*   **Not on the free plan:** Markdown for Agents, Polish, Automatic
    Platform Optimization, Prefetch URLs.
*   **Always on, to watch:** the Cloudflare managed ruleset ("on by
    default") and the DDoS protections, which can block a request but change
    no page; the rule below covers the paths that matter.
*   **Seen and left alone:** Onion Routing and IP Geolocation, which add
    nothing a browser of the app receives.

**No security rule challenges or blocks `/api/*` or `/models/*`.** A
challenge arrives as an answer the app does not expect. On the hourly
check-in the app reads that as "no answer" and carries on
(`app/account/client.ts:66-75`). On a call that counts a document, shows the
plan or signs someone in, a 403 reads as being turned away
(`app/account/client.ts:154`), and the person would be stopped for no
reason.

**The check after each release.** The release command runs it; an owner can
also run it alone (`deploy/release --check`). For `/`, `/sw.js`,
`/model-files.json`, every other file at the top of the release's `dist`
folder, one file under `/assets/` and the account call `/api/v1/account`,
it asks twice through `https://app.localguardai.com` and once on the host,
straight from the server, and fails unless:

*   the status and the bytes through Cloudflare are the server's;
*   the security policy header and the two `Cross-Origin-` headers the
    server sends (`server/headers.ts`) arrive with the same values;
*   no answer through Cloudflare carries `Set-Cookie`, `NEL`, `Report-To` or
    `Speculation-Rules`;
*   the `Cache-Control` the server sends arrives unchanged;
*   every answer outside `/assets/` is marked `cf-cache-status: DYNAMIC`, on
    both requests, the marker included (Found, item 5). Any other marking
    (`HIT`, `MISS`, `EXPIRED`, `REVALIDATED`, `BYPASS`) fails;
*   the file under `/assets/` is marked `HIT` on the second request, which
    shows Cloudflare keeps it (H1) (slice D3);
*   the marker is found: it answers 200.

The check shows that Cloudflare changes no byte and no header the app relies
on, and keeps no copy it should not. It cannot show that a browser makes no
extra request; the switched-off list is what stands for that.

**For the payment release** (H14). Razorpay's webhook will be a path under
`/api/`, which no rule challenges or keeps. The host's outgoing address is
ephemeral; if Razorpay's live key is to be tied to one address (issue 145,
item 19), the address is reserved then, at about the same price.

### 6. The model's pieces

*   **Two homes.** The pieces live in the R2 bucket, which serves them, and
    on the host's disk, as the fallback the owner chose.
*   **Which pieces a release needs** is fixed in the code: the build writes
    `model-files.json` from the model's spec (`vite.config.ts:46-54`), with
    each piece's address, size and hash. The files themselves are on the
    developer's machine, under the data folder's `models/published/`.
*   **Uploading is one command,** `deploy/models`, run before the release of
    an app that names a new piece. It sends every file under that folder,
    and the marker, to R2 with `rclone`. It never overwrites and never
    deletes. It runs before any address naming a new piece is asked for:
    a 404 for a missing piece is answered from Cloudflare's copy afterwards,
    and, while the zone's Browser Cache TTL is its default, a browser that
    got it keeps it for 4 hours; a purge of that address clears Cloudflare's
    copy only (Found, item 2).
*   **The host fetches its own copy.** When a release is placed on the host,
    the host reads that release's `model-files.json` and fetches each piece
    it lacks from R2's own address, checking its size and hash. If a piece
    cannot be fetched or is wrong, the release is not placed. This is what
    holds H4. The pieces are uploaded from a developer's machine once.
*   **Old pieces are never deleted** by a release, because a saved copy of an
    older app may still ask for them. When they may go is issue 145, item 8.
*   **The fallback is watched** (section 9), because it is silent: a request
    that reaches the host is served, at Google's price for outgoing data.

The fallback is what makes the marker, its uptime check and its cache-rule
exception necessary. The owner chose it knowing a broken rule would
otherwise stop new downloads.

The app checks every piece it downloads by size and hash
(`engine/fetch/download.ts:63`), so a wrong or cut-short piece shows as a
failed download and never as a wrong model.

### 7. Releases

`server/README.md`, "Releasing", stays the description of what a release is.
This design adds how it is carried out: one command on a developer's
machine, which is the only way a release reaches a host.

**The built server.** `server/vite.config.ts` is changed so that `hono`,
`@hono/node-server`, `jose` and `openid-client` are built into the server's
files: `index.mjs`, `cli.mjs` and a part they share. `better-sqlite3` stays outside: its native part, prebuilt
for each system inside its package, loads from `node_modules`.

**The pack** is one file, `redactorator-<id>.tar.gz`. Unpacked, it is the
release's folder:

| In the folder | Holds |
| --- | --- |
| `dist/` | the built app |
| `server/` | the built server, `index.mjs`, the built `account` command, `cli.mjs`, and the part they share, under `assets/` |
| `package.json`, `package-lock.json` | name the SQLite driver alone, at the version the repo's own package file gives, with a lockfile made for it on the developer's machine (`deploy/README.md`, "The pack") |
| `node_modules/` | made on the host by installing from that lockfile: the driver, with its compiled part for Linux inside it, and the one package it lists |
| `host/` | the host's commands and service files (`deploy/host/`) |
| `COMMIT` | the release's id |

**`deploy/release`**, with the commit to release checked out:

1.  Refuses if the working folder has uncommitted changes; if the commit is
    not on `origin/main`; if `app/account/keys.ts` lists no key; or if the
    commit does not contain `adf1f4b`, the commit where the server learned
    `PAYMENT=off`. That last rule is the one in
    `docs/designs/sign-up-only.md`, Rollback: never a release from before
    payment could be switched off. It does not run the tests; that they
    passed on this commit is the owner's word.
2.  Runs `pnpm build` and `pnpm build:server`, and makes the pack.
3.  Copies the pack to the host through the login proxy.
4.  On the host, runs the pack's own commands straight from the pack file:
    `install`, if the host has never had one; then `place`; then, from the
    placed release, `switch`.
5.  Once the host has gone live (go-live enabled the server), runs the check
    of section 5. On a host that has not (section 10, step 2), it says so and
    checks and records nothing. A server that is enabled but does not answer
    within a minute fails the check.
6.  If the check passed, records the release's id as the one in use, in a
    second value attached to the project. A rebuilt host is given this
    release.

`--emergency` builds with `--mode remove-worker` and gives the release the id
`<commit>-emergency`, so it never collides with the normal release of the
same commit.

`--to <id>` goes back, or forward, to a release the host already holds:
steps 1, 4 (the switch only), 5 and 6, with nothing built or copied.

`--check` is steps 5 and 6 alone, for the release in use. It refuses
nothing of step 1, since it builds and switches nothing.

**On the host**, the commands the release runs:

| Command | Does | Never |
| --- | --- | --- |
| `install` | makes the two users and every folder except the accounts folder; installs Node, Litestream and `cloudflared`; writes `/etc/litestream.yml`; puts the service files and the three owner commands in place; switches on the system's updates and caps its log | makes the accounts folder; enables or starts a service |
| `place` | refuses if less than 5 GB of disk is free, saying what uses it. Unpacks into `/opt/redactorator/releases/<id>/`, installs the SQLite driver there from the lockfile, checks that it loads, and fetches the model pieces the release names and the host lacks (section 6). If any step fails it removes the folder it made | touches the release in use, the link or a service |
| `switch` | copies the `assets/` files of the release in use into the release being switched to, keeping the existing file where two share a name; puts changed service files and owner commands in place; replaces the `current` link; restarts each running service whose files changed, and the server if the built server or the driver changed; writes a log line | starts a service that is not running |

Because `switch` copies asset files forward every time, going back needs no
special step: a tab opened during the release being left still finds its
files.

A build made on a laptop is only as clean as that laptop. The refusals of
step 1 and the recorded id are the guard, and they cover the state of git,
not the tests.

### 8. Backups

*   Litestream copies each change to `accounts.sqlite` to the private bucket
    in the same region, under `accounts/`, within about a second, with a
    full copy each hour in which something changed, kept for 7 days. When
    nothing changes, Litestream writes nothing (Found, item 6) (`server/README.md`, "Backups:
    Litestream", with Google's storage in place of the S3 settings shown
    there).
*   The bucket holds the backup and nothing else. It refuses public access
    by policy. It keeps every deleted or overwritten object for 7 days
    (Google's "soft delete", set by the script, not left to the default), so
    a backup that is overwritten or deleted by mistake can be brought back.
*   No machine but the live host writes to the bucket, and only one
    Litestream may copy the file (`server/README.md:590`). The owners, as
    the project's administrators, can write there too; no command of this
    design does.
*   **Restore** is the restore command of section 10.
*   **The restore is practised** in the rebuild of section 10, before the
    service is announced.

Backups run from the moment the live host's services first start. No account
exists on a host that is not being copied.

What can be lost: if the disk is lost while copying works, about a second of
changes. If copying has stopped and nobody acts on the alert, everything
since it stopped.

The backup shares the Google project and billing account with the host. If
the project is deleted, suspended, or locked for an unpaid bill, the accounts
file and its backup are lost or out of reach together. The owners accepted
this.

### 9. Watching it

All four alerts are emails to `ops@`. The email destination and the spending
alert exist already. The three alerts on the checks email again when they
close.

| What is watched | How | Alert when |
| --- | --- | --- |
| The server answers | Google's uptime check asks `https://app.localguardai.com/api/v1/account` every 5 minutes with no cookie, and expects 401 and the word `signed-out`. One request passes through Cloudflare, the tunnel and the server | two checks in a row fail: no region's check passed for 10 minutes (Found, D4, item 1) |
| The model rule works | a second uptime check asks for the marker of section 5 every 5 minutes and expects it | as above |
| Backups are being copied | Litestream's heartbeat: every minute while every change is copied, it asks the server on the host for `http://127.0.0.1:<HEARTBEAT_PORT>/heartbeat`, an address that is not reachable through the tunnel. A third uptime check asks `https://app.localguardai.com/api/v1/backups` every 5 minutes; the server answers 200 if a heartbeat came in the last 10 minutes and 503 if not (Found, item 6; entry 30) | as above |
| Spending | Google's billing budget, 1,000 rupees a month (exists; the owner's) | 50, 90 and 100 per cent of it |

Nothing runs on the host for any of these.

**What is not watched.**

*   **The host's disk and memory.** Google's free figures for a machine do
    not include either, and the program that reports them is heavy for 1 GB
    of memory. What stands in: the system's log is capped; a release is not
    placed when little disk is left; a full disk makes the server's writes
    fail, and Litestream's heartbeat should stop once it cannot sync, though
    D1 did not try a full disk; a server that runs out of memory is restarted, and
    if it does not come back the uptime check fails.
*   **A damaged accounts file.** With no cookie, the server answers "signed
    out" before it reads the file (`server/session.ts:47-49`), so the uptime
    check does not exercise it. A person who cannot sign in would have to
    tell us.
*   **A sign-in code that is not delivered.** Auth0 answers "sent" before
    the mail goes. The pass on the real host checks it by hand, and `hello@`
    is where a person would say so.
*   **Spending outside Google.** Workspace is a fixed price. Cloudflare's
    plan has no charge to exceed while the pieces fit R2's free 10 GB; the
    runbook's monthly line includes looking at it.

The watcher lives in the same Google project as the host. If the project is
suspended, the alerts stop with it. An alert at night waits until an owner
reads mail. The owners accepted both.

### 10. Building a host, and the rebuild

**Two commands on the host that an owner runs, and no others.**

| Command | Does | Refuses when |
| --- | --- | --- |
| `redactorator-restore` | makes the accounts folder; brings the accounts file back from the bucket with Litestream, as the server's user; then runs `redactorator-account show` for an address the owner gives, the check `server/README.md` already names for a restore | the accounts folder exists |
| `redactorator-restore --new` | for the first host ever: makes the accounts folder and has the `account` command create the empty file | the accounts folder exists, or the bucket's `accounts/` holds any object |
| `redactorator-go-live` | enables and starts the three services, in order, and checks each with `systemctl is-active` | the accounts folder, or the accounts file in it, does not exist. It takes no option |

**Why an empty file cannot be copied over the backup.** Until the restore
has run there is no accounts folder. The server and the `account` command
create a file, but not a folder, so neither can bring an accounts file into
being, and Litestream's `replicate` creates neither (Found, item 11). The two services that use the file will not
start without the folder. Placing and switching a release start nothing on a
host where nothing runs. `--new` refuses when a backup exists.

**The first host.**

1.  In Cloudflare's dashboard, the live tunnel, without its route. On a
    developer's machine: `deploy/gcp/bucket`, `deploy/gcp/secrets` (and
    each secret set, the tunnel's token among them), `deploy/gcp/settings`,
    `deploy/gcp/host`, `deploy/models`. Auth0's tenant allows the app's
    callback address (section 12, step 4).
2.  `deploy/release`. It installs, places and switches. Nothing is running,
    so it starts nothing and skips the check.
3.  On the host: `redactorator-restore --new`, then `redactorator-go-live`.
    Then, in Cloudflare's dashboard, the tunnel's route to the server's
    `PORT`, of type HTTP (Found when building, D2, item 2).
4.  In Cloudflare's dashboard, the rules and switches on `app`
    (`deploy/cloudflare.md`); then `deploy/release --check`, which also
    records the release as in use (entry 21).

**A rebuilt host.**

1.  `deploy/gcp/host <old name> --delete`. Until this is done the command
    that makes a host refuses, so two Litestreams never copy to one place
    and a host thought lost cannot come back.
2.  `deploy/gcp/host <new name>`, with `HOST_NAME` in the names file set to
    the new name first: the release, `deploy/gcp/settings` and
    `deploy/gcp/secrets --replace` reach the host by that name.
3.  Check out the commit recorded as in use, and run `deploy/release`, with
    `--emergency` if the recorded id ends in `-emergency`.
4.  On the host: `redactorator-restore`. Read what it shows. Then
    `redactorator-go-live`.
5.  `deploy/release --check`.

The tunnel's token and the settings are the same, so nothing changes at
Cloudflare or Auth0. Both owners change `HOST_NAME` in their own copy of the
names file. Two things do not come back: asset files of releases
older than the one in use, which a tab left open for days might still ask
for, and the switch log.

**The rebuild, practised once.** Before the service is announced, with only
the owners' test accounts on the host, an owner, or Claude with an owner
present, does the five steps above for real: deletes the live host and
builds another. They then sign in
through the browser as a test account that existed before, see that a change
made after go-live appears in the bucket, and write the time taken, from
step 1 to the passing check, into the runbook. It must be under 6 hours
(H10). The time includes the build on the developer's machine and the
host's fetch of 666 MB of pieces.

This practises every step of a real rebuild, Litestream starting on a
restored file among them. It cannot be repeated later without a few minutes
of downtime for real users. Done on 2026-12-18 in 7 minutes 25 seconds
(Found, D4, item 4).

**Running the `account` command.** `redactorator-account` runs the built
command of the release in use as the server's user, with the settings read
from the project (`server/README.md`, "The account command").

### 11. What goes in the repo

A new `deploy/` folder:

| Path | Holds |
| --- | --- |
| `deploy/README.md` | the runbook: every step in order, who can do it, and what to see |
| `deploy/gcp/` | scripts of `gcloud` commands: the project's services, network and identity; a host; the secrets; the bucket; the settings; the checks and alerts |
| `deploy/host/` | the service files, the two start scripts, Litestream's settings, and the install, place, switch, restore, go-live and account commands |
| `deploy/release` | the release command of section 7, with the check of section 5 |
| `deploy/models` | the upload command of section 6 |
| `deploy/cloudflare.md` | the Cloudflare settings as a list to follow in its dashboard, with the feature list of section 5 |
| `deploy/names.example.env`, `deploy/settings.example.env` | the names and settings a real set-up needs, with no real value |

The scripts on a developer's machine read `deploy/names.env`;
`deploy/gcp/settings` also reads `deploy/settings.env`. Both are listed in
`.gitignore` and never committed (H15). The secrets check
(`tools/secrets/`) learns the form of a Cloudflare tunnel token, so one
pasted into a tracked file fails `pnpm test:tools`, which `pnpm test` runs.

Cloudflare's settings are a list to follow by hand, not a script: there are
about fifteen, they are set once, and a script would need a Cloudflare token
with wide powers on a developer's machine.

### 12. The order of work

Steps in **bold** are outside this design and are placed here because others
depend on them. The set-ups under "Done on 2026-12-18" come before step 1.

| Step | What | Slice |
| --- | --- | --- |
| 1 | An owner confirms `no-reply@` has two-step sign-in and that its password and backup codes are where both owners can reach them. On 2026-12-18 it had two-step sign-in with a passkey on one laptop and no backup codes, so this step is still open | |
| 2 | Prove the twelve items now under "Found when building" | D1 |
| 3 | **Make the two real signing key pairs, and commit their public halves to `app/account/keys.ts`** (issue 145, item 1) | |
| 4 | Build the first host (section 10) and send `app.localguardai.com` to its tunnel. Auth0's settings are the development tenant's until step 8, and that tenant is told the new address is allowed. After this step the app answers at its address, with the model served from the host's copy | D2 |
| 5 | Make the model rule and the cache rules; switch off the features of section 5; add the check to the release command, and release once with it | D3 |
| 6 | The three uptime checks and their alerts, each made to fire once on purpose. Then the rebuild, practised once (issue 145, item 3: backups and a practised restore) | D4 |
| 7 | The server's and the repo's documents | D5 |
| 8 | **The Privacy page, then Auth0's production tenant** (items 11 and 12: an email provider for Auth0, and the sign-in settings repeated on the production tenant), sending through Workspace's relay. `deploy/gcp/settings` and `deploy/gcp/secrets --replace oidc-client-secret` put its values on the host | |
| 9 | **The pass on the real host** (items 2 and 4): the launch checklist in `server/README.md`, each line done through Cloudflare, with both ways of signing in checked by hand | |
| 10 | Announce, once Workspace is out of its trial | |

Before step 8 every account on the host is a test account of the owners',
made through the development tenant. Those rows stay in the file and belong
to nobody afterwards. The address is not told to anyone before step 10.
Nothing stops a stranger who guesses it from signing up after step 8; from
step 4 on, any account that exists is being backed up.

### 13. What it costs each month

| Item | Rupees a month |
| --- | --- |
| The host, free tier | 0 |
| Its outgoing address | about 310 |
| Outgoing data from the host | about 0; the first GiB is free and the app's files are kept by Cloudflare |
| Secret Manager, 4 secret versions | 0 |
| The private bucket: the backup, its writes, and 7 days of what was deleted | under 20 |
| Monitoring: three uptime checks and three alerts | 0. Google says it will charge for alerts no sooner than 2027-09-01, and not for alerts on uptime checks |
| Cloudflare: plan, tunnel, R2, rules | 0 |
| Auth0 | 0 |
| Google Workspace, 3 users | 360: Business Starter at 120 a user |
| Tax at 18 per cent on Google's charges, as an Individual account with no GSTIN | about 120 |
| **Total** | **about 800** |

If the model rule breaks and downloads fall back to the host, each costs
about 7 rupees until it is fixed.

### Goals, journeys, plan and slices

| Goal | Journey | Plan | Holds after |
| --- | --- | --- | --- |
| H1 | CUJ 1 | 2, 5, 6 | D3 |
| H2 | CUJ 1 | 3, 5 | D2 |
| H3 | | 4 | D2 |
| H4 | CUJ 1, 7 | 5, 6 | D2 for the refusal, D3 for the rule |
| H5 | | 5 | D3 |
| H6 | CUJ 3 | 5, 7 | D3 |
| H7 | CUJ 2, 3, 4 | 7, 11 | D2 for the commands, D4 for the finished runbook |
| H8 | CUJ 8 | 4 | D2 |
| H9 | CUJ 5, 6 | 8, 9, 10 | D2 for the copying and the guard, D4 for the alert |
| H10 | CUJ 5 | 10 | D4 |
| H11 | CUJ 6, 7 | 9 | D4 |
| H12 | | 1, 2 | step 8 |
| H13 | | 13 | nothing to build; the table of section 13 is checked against the first month's bill |
| H14 | | 4, 5 | D2 |
| H15 | | 11 | every slice |

## Alternatives Considered

"Rejected by author" means the owner's decision, made in the session that
drafted and reviewed this design on 2026-12-17 and 2026-12-18. That session
is the only record; no issue or pull request holds them. Where the reason
given is "the owner chose", the owner picked between the options as laid out
here and gave no further reason.

Providers other than Google Cloud were not weighed. The owner fixed Google
Cloud on 2026-12-17, for its startup credits.

### Where the model is served from

#### Alternative A: serve the model from Google Cloud

*   **Pros**: No second place for the pieces; the route the tests cover is
    the one that ships.
*   **Cons**: About 320 GB for 500 new people at 0.12 dollars a GiB is about
    38 dollars a month, and it grows with every sign-up.
*   **Reason for Rejection**: Rejected by author: it would take most of the
    budget and has no ceiling.

#### Alternative B: keep the pieces on the host and let Cloudflare hold copies

*   **Pros**: No R2 bucket and no rule; one home for the pieces.
*   **Cons**: Cloudflare drops copies it has not been asked for recently, and
    each miss is fetched from the host at Google's price, through one small
    machine. The cost has no ceiling either.
*   **Reason for Rejection**: Rejected by author: R2 charges nothing for
    outgoing data, so the cost is known.

#### Alternative C: host the model on Hugging Face

*   **Pros**: Free, and built for model files.
*   **Cons**: A third party would see every first visit and sets its own
    limits. The app's list of allowed addresses would name a company the
    privacy promise does not mention.
*   **Reason for Rejection**: Rejected by author: the app's promise is that
    every request goes to its own address.

#### Alternative D: Cloudflare for the model only, on a second address

*   **Pros**: Cloudflare would see model downloads and nothing about
    sign-in.
*   **Cons**: The app's security policy, its isolation headers and its
    network test would all change to allow a second origin, and the app's
    own files would come from the host.
*   **Reason for Rejection**: Rejected by author: the owner chose Cloudflare
    in front of the whole site, which needs no change to the app.

#### Alternative E: a routing script at Cloudflare for `/models/`

*   **Pros**: Full control over the answer's headers and its "not found".
*   **Cons**: Cloudflare's free plan allows a script 100,000 requests a day
    and answers with an error after that, about 1,160 full downloads. It is
    code that no test in the repo covers.
*   **Reason for Rejection**: Rejected by author as the main route. Kept as
    the fallback if the rule of section 5 does not behave as its page
    implies.

#### Alternative F: no copy of the model on the host

*   **Pros**: A broken rule is loud: the server answers "not found" and a
    check fails within minutes. No charge can build up. The marker, its
    uptime check, its cache-rule exception and the host's fetch of the
    pieces would all go.
*   **Cons**: While the rule is broken, nobody new can download the model.
*   **Reason for Rejection**: Rejected by author: the owner chose to keep the
    fallback. Its silence is covered by the marker's check of section 9.

### In front of the server

#### Alternative G: a public address, a certificate and a firewall on the host

*   **Pros**: No extra program on the host, and a direct way in if
    Cloudflare is down.
*   **Cons**: The server would have to speak HTTPS or sit behind another
    proxy, and a firewall limited to Cloudflare's addresses admits every
    Cloudflare customer. A made-up `CF-Connecting-IP` could reach the
    server.
*   **Reason for Rejection**: Rejected by author: the tunnel closes both
    gaps with no change to the server's code.

#### Alternative AB: a limit at Cloudflare on requests for a sign-in code

*   **Pros**: Slows a script that asks our server for codes.
*   **Cons**: Auth0's own page asks for codes without passing our server, so
    the script can go round it. The accounts design removed such a limit
    for that reason. Cloudflare's free plan counts over 10 seconds only.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, after the
    second review.

### The host

#### Alternative H: a small machine in Mumbai

*   **Pros**: Account calls from India stay in India, and account data is
    stored there.
*   **Cons**: About 620 rupees a month for a machine that is free in the US;
    calls from the US and Europe get slower instead.
*   **Reason for Rejection**: Rejected by author: only account calls and a
    few small files travel to the host, and the extra time on each was
    accepted.

#### Alternative I: a machine with 2 GB of memory in Mumbai

*   **Pros**: Room for a build on the host and for three programs side by
    side.
*   **Cons**: Roughly 1,250 rupees a month, a quarter of the budget.
*   **Reason for Rejection**: Rejected by author: nobody has measured a need
    for the memory.

#### Alternative J: a container service that starts and stops by itself

*   **Pros**: No machine to keep patched.
*   **Cons**: Such services keep files in memory and may run several copies,
    and the server's design is one SQLite file written by one process
    (`docs/designs/accounts-and-offline.md`, section 3).
*   **Reason for Rejection**: Rejected by author: it would mean redesigning
    the server's storage.

#### Alternative W: no outgoing address; outgoing traffic through Google's NAT

*   **Pros**: Saves the address's 310 rupees a month, and the host has no
    public address at all.
*   **Cons**: Google's NAT charges by the hour and for each gigabyte that
    passes, and it is one more part to set up and prove.
*   **Reason for Rejection**: Not taken in drafting, for the owner to
    confirm (Open Questions): it saves at most about 300 rupees when over
    4,000 of the budget is unspent.

#### Alternative X: a swap file on the disk

*   **Pros**: Room if three programs do not fit in 1 GB.
*   **Cons**: Memory written to swap can hold the secrets, which breaks H8.
*   **Reason for Rejection**: Dropped after the first review. If more room
    is needed, swap is kept in memory and compressed.

#### Alternative AC: a rule on the host that lets only named users reach Google's metadata address

*   **Pros**: A program running as another user could not take the host's
    identity, so it could not read the secrets.
*   **Cons**: A firewall rule on the host to write and prove, and the three
    programs are the only things the host runs.
*   **Reason for Rejection**: Rejected by author on 2026-12-18: the risk was
    accepted.

### Releases

#### Alternative K: build in Google's build service

*   **Pros**: Every release is built on Linux from a named commit, and the
    SQLite driver's compiled part matches the host by construction. Free at
    this size.
*   **Cons**: One more service, a build file in the repo, and an image with
    Node, Python and `uv` to keep working.
*   **Reason for Rejection**: Rejected by author: the owner chose a build on
    a developer's machine. The guard against a dirty build is the refusal in
    section 7.

#### Alternative L: build on the host

*   **Pros**: Nothing to copy; everything matches the host.
*   **Cons**: The build may not fit in 1 GB of memory, and it competes with
    the live server for a shared processor.
*   **Reason for Rejection**: Rejected by author: a build must not be able to
    slow or stop the live server.

#### Alternative AD: release packs kept in the private bucket, fetched by the host

*   **Pros**: A rebuilt host finds the release there with no developer's
    machine involved.
*   **Cons**: A developer's machine would write to the backup's bucket; each
    upload would mix release packs with the backup; the host would install, as root, a file nothing had checked.
*   **Reason for Rejection**: Dropped after the second review. It was in the
    first revision only.

#### Alternative AE: two commands for a release, one on each machine

*   **Pros**: Each command is simpler.
*   **Cons**: An owner on two machines for every release, a separate command
    for going back, and a record on the host of which release was in use,
    lost with the host.
*   **Reason for Rejection**: Dropped after the second review.

### Secrets and settings

#### Alternative M: a settings file on the host, readable only by root

*   **Pros**: No outside service at start; the simplest thing to understand.
*   **Cons**: The secrets are on the disk and in every copy of it, and a
    rebuild means typing them in again from wherever one owner keeps them.
*   **Reason for Rejection**: Rejected by author: the owner chose Secret
    Manager.

#### Alternative AF: the settings attached to each machine, written to a file at install

*   **Pros**: The server's service loads a plain file.
*   **Cons**: Two copies that drift; no way to change a setting on a running
    host; a rebuilt host gets whatever the developer's file held that day.
*   **Reason for Rejection**: Dropped after the second review, for the
    settings attached to the project.

### Backups

#### Alternative N: a private R2 bucket, outside Google

*   **Pros**: The backup survives the loss of the Google project.
*   **Cons**: An access key that can read every account's address sits on
    the host, and the accounts file rests at a second company.
*   **Reason for Rejection**: Rejected by author: the owner chose Google's
    storage, written with the host's own identity, and accepted that it
    shares the project's fate.

### Alerts

#### Alternative O: an outside uptime service, with alerts to phones

*   **Pros**: It keeps working when Google or Cloudflare is what broke, and
    it reaches a phone at night.
*   **Cons**: One more provider account, and a free plan that has to be
    chosen and can change.
*   **Reason for Rejection**: Rejected by author: the owner chose Google's
    own monitoring by email.

#### Alternative Y: two hourly scripts on the host that write to Google's log

*   **Pros**: Each script can read exactly what it wants: the newest
    backup's time, the server's own count of model requests.
*   **Cons**: Two scripts, two timers and a permission to write logs on the
    host, and an alert on each that also has to notice when its script
    stops.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, after the
    first review: Google's own alerts do the same with nothing on the host.

#### Alternative AG: an alert when the private bucket gets no write for 2 hours

*   **Pros**: Nothing on the host or in the server; Google counts the
    writes itself.
*   **Cons**: Slice D1 found that an idle Litestream writes nothing, so the
    alert fires on every quiet stretch. Keeping it would need a longer wait
    or an hourly write made only for the alert.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, after slice
    D1: a backup program with nothing to copy should not have to write.

#### Alternative AH: Litestream's heartbeat sent to an outside ping service

*   **Pros**: Litestream's own mechanism, used as its makers intend; nothing
    added to the server.
*   **Cons**: One more provider account, and alerts from outside Google,
    which Alternative O's choice ruled out.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, for the
    heartbeat sent to the server.

#### Alternative AI: an alert on the bucket seeing no request at all

*   **Pros**: Nothing on the host or in the server. During D1's quiet hours
    Google counted 6 to 16 successful listings of the bucket each half hour
    and no write; a few of those listings were an owner's own.
*   **Cons**: That habit is not documented and could change; an owner
    listing the bucket counts as a request.
*   **Reason for Rejection**: Rejected by author on 2026-12-18 as a
    workaround, when Litestream has a heartbeat of its own.

### Practising the rebuild

#### Alternative Z: a separate drill machine

*   **Pros**: The rebuild can be practised at any time without touching the
    live host.
*   **Cons**: With its own tunnel and backup path, it needs a second tunnel,
    a fifth secret, a temporary address and changes at Auth0. With neither,
    which the owner first chose, it cannot start the server and never
    practises Litestream starting on a restored file, the riskiest step.
    Either way it needs a second identity and a flag that, left off, makes a
    second live host.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, after the
    second review, for one real rebuild before the announcement.

### Mail and accounts

#### Alternative P: a free Google identity, mail forwarded by Cloudflare, and Amazon SES

*   **Pros**: No monthly cost, and it keeps the free year of Workspace that
    Google's startup programme offers new sign-ups. This was the plan of
    2026-12-17.
*   **Cons**: Three pieces to run in place of one. Replies and notices from
    the domain need a sending service of their own. Account recovery for
    every provider would depend on Cloudflare forwarding mail.
*   **Reason for Rejection**: Rejected by author on 2026-12-18: the owner
    chose to open Workspace now and give up the free year.

#### Alternative Q: Amazon SES for the sign-in codes

*   **Pros**: Built for automatic mail, with no daily cap once an account is
    out of its starting limits, and a sending reputation apart from the
    owners' own mail.
*   **Cons**: An AWS account and card. Every new account starts limited to
    200 emails a day and to verified addresses; AWS answers a request to
    lift that within 96 hours and can refuse.
*   **Reason for Rejection**: Rejected by author: with Workspace on the
    domain, the owner chose its mail relay and no AWS account. It stays the
    known other way if the relay cannot be used; it can (Found, item 4).

#### Alternative R: a mailbox from GoDaddy, or another sending service's free plan

*   **Pros**: Cheap or free.
*   **Cons**: GoDaddy's mailbox allows 500 messages a day through its
    outgoing server. The free plan of the sending service that was checked
    stops at 100 emails a day.
*   **Reason for Rejection**: Rejected by author: one busy day of sign-ins
    could pass either limit.

#### Alternative S: each provider account in one owner's own name

*   **Pros**: Nothing has to exist first.
*   **Cons**: Recovery goes to one person's inbox, and moving an account to
    the company later may mean opening a new one.
*   **Reason for Rejection**: Rejected by author: with Workspace, a shared
    address on the domain costs nothing more.

#### Alternative AA: send the codes as one owner's own Workspace user

*   **Pros**: No third paid user.
*   **Cons**: The daily cap, and a suspension for abuse, would fall on that
    owner's own account, which also holds provider sign-ins and alerts.
*   **Reason for Rejection**: Rejected by author on 2026-12-18: the owner
    chose a third user.

### How the set-up is done

#### Alternative T: clicking through each provider's console

*   **Pros**: No scripts to write.
*   **Cons**: Nothing can be reviewed, repeated or handed to the second
    owner, and a rebuild would have nothing to run.
*   **Reason for Rejection**: Rejected by author, for Google Cloud. For
    Cloudflare's settings it was accepted, as a written list.

#### Alternative U: Terraform

*   **Pros**: The whole set-up described in one place, with a record of what
    exists.
*   **Cons**: A tool, a state file that holds names and must be kept
    somewhere safe, and a way of working neither owner uses today.
*   **Reason for Rejection**: Rejected by author: about a dozen resources do
    not need it.

### The landing page

#### Alternative V: move the landing page from GitHub Pages to Google Cloud

*   **Pros**: Everything the owners run would be in one place, released one
    way.
*   **Cons**: GitHub Pages is free, needs no upkeep and stays up when the
    host is down. Serving the page from the host ties its uptime to the
    app's; serving it from a storage bucket or Firebase Hosting adds a
    piece to set up and prove.
*   **Reason for Rejection**: Rejected by author on 2026-12-18, after the
    three ways to do it were laid out.

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security and privacy

*   **What each company in the path sees.** Cloudflare ends the browser's
    HTTPS connection, so it sees every account call: session cookies, email
    addresses and sign-in codes. It never sees a document, because documents
    do not leave the browser. Google holds the accounts file and its backup,
    in the US. Google Workspace carries the sign-in codes. Auth0 handles
    sign-in. The Privacy page, which is separate launch work, has to name
    all four and say where account data is stored.
*   **What the logs hold.** The server's own log holds no query string,
    cookie or network address (`server/README.md`, "Before launch"), and it
    stays on the host. Cloudflare keeps its own request log, with network
    addresses, on its side; the launch checklist's line on what a proxy in
    front logs is answered with that.
*   **The host cannot be reached from the internet.** It is on a network
    with one rule, for the login proxy. A shell on it, and a release to it,
    need a Google account that the organisation allows through that proxy,
    with two-step sign-in.
*   **Secrets are not on the disk** (section 4). Any program on the host can
    still read them, which the owner accepted.
*   **A release is whatever an owner's machine sends.** The host installs it
    as root. What stands in front is the owner's Google account and the
    refusals of section 7.
*   **The backup's bucket holds only the backup,** no machine but the live
    host writes to it, and what is overwritten or deleted there can be
    brought back for 7 days.
*   **The repo names nothing real but the domain** (H15), and the secrets
    check refuses a tunnel token in a tracked file.

### Performance

*   **Account calls and a few small files go to the US and back** from
    India, which takes longer than a host in India would. It has not been
    measured. The hashed files and the model's pieces come from Cloudflare.
*   **One small machine.** The server's work is one check-in per open app
    per hour and the sign-ins. Nobody has measured where that stops fitting;
    the uptime check is what would show it.
*   **First visit.** How much one person downloads is measured once on the
    real host, signed out, signed in and with the model, as the launch
    checklist asks.

### Rollout and rollback

*   The order of work is section 12. The address is told to nobody until
    its last step.
*   A release is undone by `deploy/release --to` (section 7), never to a
    release from before payment could be switched off.
*   The host is undone by deleting it. Its backup, its secrets and its
    settings are separate and stay.
*   Moving the host to another region, or to a larger machine, is a real
    rebuild (section 10).

## Risks and Mitigations

### What a person sees when a part fails

| What fails | A person who has the app open or saved | A person arriving new |
| --- | --- | --- |
| Cloudflare | the saved copy opens; account calls get no answer, and the app goes on from the saved record, for up to 38 days from its last check-in | nothing loads |
| The tunnel, the host or the server | the same | Cloudflare's own error page |
| The model rule | nothing changes | the model downloads from the host's copy |
| R2, with the rule working | nothing, if they have the model | the model download fails and can be tried again |
| Auth0 | nothing, while their session lasts | sign-in fails |
| The mail relay, or its daily cap | nothing | the app says a code was sent and none arrives; Google sign-in still works |
| The host's disk is full | account calls that write fail | sign-in fails |
| Secret Manager, when the server restarts | as for the server, until Secret Manager answers; the service tries every 10 seconds | as for the server |

### Risks

| Risk | What happens | Mitigation |
| --- | --- | --- |
| The Google project is deleted, suspended, or locked for an unpaid bill | The accounts file and its backup are lost or out of reach together; alerts stop too | Accepted by the owner, who looks after billing |
| An alert arrives at night | The outage lasts until an owner reads mail | Accepted by the owner |
| An empty accounts file is copied over the backup | Every account is lost | Only the restore makes the accounts folder; the two services will not start without it; `--new` refuses when a backup exists; the bucket keeps 7 days of what was overwritten |
| Two hosts at once | Two Litestreams on one backup, two ends of one tunnel | The command that makes a host refuses while another machine has the identity |
| An item D1 found not to hold is relied on anyway | The step that relies on it does not work | "Found when building" says what changed for items 6 and 12 |
| The model rule breaks after launch | Downloads fall back to the host at about 7 rupees each | The marker's uptime check emails `ops@` |
| Cloudflare adds a feature that edits pages, or one is switched on by mistake | A script or cookie the app's promise rules out reaches users | The check after each release (section 5). It runs only when a release is made or an owner runs it; the runbook's monthly line includes running it |
| A release is built from a commit whose tests were not run | Untested code goes live | The build refuses uncommitted changes and commits not on main, and records its id. Running the tests is the owner's step |
| A program on the host is taken over | It can read every secret and delete backups | Accepted by the owner. The host accepts no connection, runs three programs, and updates itself; deleted backups can be brought back for 7 days |
| A script asks Auth0 for sign-in codes in bulk | The relay's daily cap is used up, and emailed-code sign-in fails until the next day; Google could suspend the sending user | Auth0's own limits and attack protection. The sending user is nobody's own account. Google sign-in still works. Amazon SES remains possible |
| The sign-in codes are marked as spam | Mail from the owners' own addresses suffers too; people do not find their code. Slice D1's test mail went to spam with SPF, DKIM and DMARC all passing | The domain's SPF, DKIM and DMARC records. The reports come to `ops@`. The pass on the real host checks where codes land |
| The accounts file is damaged and nothing says so | People cannot sign in until someone tells us | Not watched (section 9). The backup holds 7 days of copies to restore from |
| One owner is unreachable | Nobody else can change billing | Every other account is under the shared address, and both owners hold its recovery codes. Billing is the owner's to share |
| The host is not updated | A known fault in the system stays open | Security updates install by themselves; the runbook's monthly line covers what they do not |
| The free machine, or a free allowance, is withdrawn | A monthly cost appears | The spending alert. The whole design fits a paid small machine inside the budget |

--------------------------------------------------------------------------------

## Additional Resources

*   `docs/designs/sign-up-only.md`: the release this host first runs.
*   `docs/designs/accounts-and-offline.md`: the server's design, its goal
    G10 and its backup requirement.
*   `server/README.md`: "Releasing", "The emergency release", "The record",
    "Backups: Litestream" and "Before launch".
*   GitHub issue 145, "Before launch: what is still needed": items 1, 2, 3,
    4, 11 and 12 are placed in the order of work, each with what it asks.
    Item 8 (old release files and model pieces are never removed) is left as
    it is. Items 5 (gaps in the network test) and 6 (signing out does not
    end Auth0's own sign-in) are open and are in no design.
*   Provider pages read on 2026-12-17 and 2026-12-18. Those read on the
    18th: Google's pages on monitoring prices
    (`cloud.google.com/stackdriver/pricing`), on creating a billing account
    and on moving a project between billing accounts
    (`docs.cloud.google.com/billing/docs/how-to/`), and on Workspace's mail
    relay; Cloudflare's page on rate limiting rules
    (`developers.cloudflare.com/waf/rate-limiting-rules/`). Read on the
    17th: Google Cloud's free tier, network, Secret Manager and storage
    prices; Cloudflare's pages on R2 prices, Cloud Connector, the tunnel,
    default cache behaviour and its Zero Trust sign-up; Litestream's
    settings reference; Google's page on Gmail sending limits; Auth0's
    prices and its page on outside mail providers.

## Future Improvements

*   **A backup outside Google**, if the accounts file becomes worth more
    than the simplicity of one project.
*   **Alerts to a phone**, if an outage at night starts to matter.
*   **An alert on the host's disk and memory, and a check that exercises the
    accounts file**, if either gap bites.
*   **A way to practise the rebuild again without downtime**, once there are
    real users.
*   **A host in India**, if account calls feel slow to users there.
*   **Removing old releases' files and old model pieces** (issue 145,
    item 8).
*   **For the payment release:** Razorpay's keys as two more secrets, its
    webhook, a reserved outgoing address if the key is tied to one, and the
    domain registered with Razorpay.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Build order

Five slices, D1 to D5. Each ends in a pull request for its files in the
repo. The commands in those files act on real accounts, so an owner runs
them, or Claude runs them with an owner present who has signed in.

On the developer's machine `gcloud` keeps a named set of settings for each
account, which it calls a configuration. One exists for this project, made
by hand on 2026-12-18. Every `gcloud` command in these scripts names it and
never uses the machine's default one; the runbook says how to make it on a
second machine.

Already there, and not to be made again: the Google Cloud project, its link
to billing, the spending alert and its email destination to `ops@`; the
Cloudflare zone and its records; the Zero Trust team. Since slice D1 also:
the project's services, network and service account; the R2 bucket and its
address; Workspace's SMTP relay setting, which requires a sign-in and TLS.
The R2 write key and the owner's `rclone` remote are left to D2.

1.  **D1, the proof.** Done on 2026-12-18; "Found when building" holds its
    results. It settled the twelve items. What it makes, and deletes when done unless marked as kept:
    *   the project's network and identity, with `deploy/gcp/project`
        (kept);
    *   the change to `server/vite.config.ts`, with the repo's tests run on
        it (kept; item 1);
    *   a throwaway machine, with `deploy/gcp/host`, which needs nothing
        that a later slice makes;
    *   a throwaway secret and a throwaway bucket, each granted to the
        identity by a `gcloud` command written into the runbook (item 8),
        and an alert on that bucket receiving no write (item 6);
    *   on the machine, by hand, with each command written into the
        runbook: a pack made by hand, copied through the login proxy
        (item 10); Node and the install of the SQLite driver from the
        pack's package file (item 1); the server started from a shell with
        no accounts folder, to see it refuse (item 11), and then with one,
        using a throwaway signing key made by the command in
        `server/README.md`, a random session secret and made-up Auth0
        values, which the server accepts because it fetches the provider's
        settings on first use (`server/README.md`, "Sign-in"); Litestream
        copying to the throwaway bucket for quiet hours (item 6; about two and a
        half were watched);
        the memory used at rest, during the install and during a system
        update (item 7); the system's updates run once, to see whether
        Node is among them (item 12);
    *   a throwaway tunnel and the name `proof.localguardai.com` (item 9);
    *   the R2 bucket and its own address, and the key that may write to
        that bucket only, made in Cloudflare's dashboard by an owner and
        put in the owner's own `rclone` settings (the bucket and its
        address made and kept; the owner left the key to D2); one piece and
        the marker uploaded by hand, and the model rule and the three
        cache rules on the throwaway name, with a fourth for a test file
        (items 2 and 5);
    *   an uptime check on the throwaway name (item 3);
    *   Auth0's development tenant set to send through the relay as
        `no-reply@`, one test mail sent, and its mail setting put back
        (item 4);
    *   the list of Cloudflare's features, read from its dashboard
        (item 5).

    Its pull request changes this design: the table becomes a list of what
    was found. If an item fails and its "if not" is the owner's choice, the
    slice stops and asks.
2.  **D2, the host.** Every command of sections 7 and 10 except the check
    and the recording of the release in use, and the first host built with
    them up to step 3 of "The first host". Cloudflare's dashboard gets the
    live tunnel and `app`'s name; Auth0's development tenant gets the
    address `https://app.localguardai.com` added where it lists allowed
    addresses. After it, the app answers at its address with the model
    served from the host's copy, and H2, H3, H8, H14, the refusal of H4 and
    the copying and the guard of H9 hold. D2 also builds the server's backup
    heartbeat (entry 30).
3.  **D3, Cloudflare and the check.** The model rule and cache rules on the
    app's address, the features switched off, the check added to the
    release command, and the secrets check's new pattern. After it, H1 and
    H4 to H6 hold.
4.  **D4, watching and the rebuild.** The three uptime checks and their
    alerts, each made to fire once, and the rebuild practised once with its
    time written into the runbook. After it, H7 and H9 to H11 hold.
5.  **D5, the documents.** `server/README.md`, the root `README.md` and the
    accounts design, made true to the built host; this design's alert
    times, status and list of what is still open; and one line in
    `deploy/README.md` naming the start scripts. Done on 2026-12-19.

H12 holds after step 8 of the order of work. H15 is checked in every slice.

### Target Files to Create/Modify

All scripts are shell scripts with no file extension, run with `bash`. Each
script run on a developer's machine starts by reading `deploy/names.env`
and stops, naming the file, if it is missing. Each script run on a host
reads what it needs from Google's metadata address. Each script that makes
something changes nothing when what it would make is already there.

**Set-up on Google Cloud**

#### 1. `deploy/names.example.env` (Create) — D1

*   **Type / Scope**: Example of the names the scripts need.
*   **Proposed Changes**: Each with a made-up value and one line saying what
    it is: the `gcloud` configuration; the project id; the region and zone;
    the network's and subnet's names; the host's name; the service
    account's name; the private bucket's name; the address alerts go to;
    the app's address; the R2 bucket's name, its own address, and the name
    of the `rclone` remote that reaches it.

#### 2. `.gitignore` (Modify) — D1

*   **Type / Scope**: Ignore rules.
*   **Proposed Changes**: Add `deploy/names.env` and `deploy/settings.env`,
    so the real names are never committed (H15).

#### 3. `deploy/gcp/project` (Create) — D1

*   **Type / Scope**: Script of `gcloud` commands, run once for a project.
*   **Proposed Changes**: Switches on the services the design uses (Compute
    Engine, Secret Manager, Cloud Storage, Cloud Monitoring, the login
    proxy). Makes the network, its subnet in the region, and its one
    firewall rule: port 22 from `35.235.240.0/20`. Removes Google's default
    network and its rules if they exist and no machine uses them. Makes the
    host's service account, with no role. It does not make the spending
    alert.

#### 4. `deploy/gcp/host` (Create) — D1

*   **Type / Scope**: Script of `gcloud` commands; makes or deletes one
    machine.
*   **Proposed Changes**: Takes a machine name. Refuses if any machine in
    the project already has the host's service account, naming it. Makes an
    `e2-micro` in the named zone on the project's network, with the image
    family `debian-13`, a 30 GB standard disk, an ephemeral external
    address, the service account, access set to the whole platform, and OS
    Login. It attaches nothing else to the machine. With `--delete` it removes the named
    machine and its boot disk, nothing else. It makes no firewall rule.

#### 5. `deploy/gcp/secrets` (Create) — D2

*   **Type / Scope**: Script of `gcloud` commands.
*   **Proposed Changes**: With no option, makes the four secrets under the
    names of section 4 and lets the service account read each
    (`roles/secretmanager.secretAccessor` on the one secret). With
    `--set <name>` it asks for the value at the terminal without showing
    it; for `record-private-key`, which is several lines, it takes the path
    of the key file an owner made. With `--replace <name>` it does the
    same, then destroys the earlier version and, if the host exists,
    restarts the service that uses the secret, through the login proxy. A
    value is never an argument and never printed.

#### 6. `deploy/gcp/bucket` (Create) — D2

*   **Type / Scope**: Script of `gcloud` commands.
*   **Proposed Changes**: Makes the private bucket in the host's region,
    with public access refused by policy, access set for the whole bucket
    and not per object, and deleted or overwritten objects kept for 7 days.
    Lets the service account read, write and delete in it
    (`roles/storage.objectUser` on the one bucket).

#### 7. `deploy/gcp/settings` (Create) — D2

*   **Type / Scope**: Script of `gcloud` commands.
*   **Proposed Changes**: Reads `deploy/settings.env`. Refuses if it sets
    `SESSION_SECRET`, `OIDC_CLIENT_SECRET`, `TUNNEL_TOKEN` or any name
    beginning `RAZORPAY_`, `BACKUP_BUCKET` or `MODEL_STORE_URL`, which
    come from the names file; if it lacks a setting of section 4's list; if
    `PAYMENT` is not `off`; or if `DATABASE_PATH` is not the path section 4
    gives, which the services' condition and the restore's guard name.
    Writes its
    contents, with the private bucket's name and the model store's address
    added from the names file, as one value attached to the project, named
    `redactorator-settings`. Google allows a value of at most 262,144
    characters. If the host exists, restarts the server and Litestream
    through the login proxy, each only if it is running: Litestream reads
    the bucket's name and `HEARTBEAT_PORT` from the settings too
    (entry 19).

#### 8. `deploy/settings.example.env` (Create) — D2

*   **Type / Scope**: Example of the settings that are not secret.
*   **Proposed Changes**: Every setting of section 4's first list, `PORT`
    included, with `PAYMENT=off` and no Razorpay line, and made-up values
    where a real one would name the tenant.

#### 9. `deploy/gcp/watch` (Create) — D4

*   **Type / Scope**: Script of `gcloud` commands.
*   **Proposed Changes**: Uses the email destination that exists, found by
    the alert address in the names file. Makes the three uptime checks of
    section 9 and an alert on each. `gcloud` lists email destinations only
    in its alpha and beta commands, which an owner's machine may not have,
    so the script uses Monitoring's REST address for the destination and
    the alerts, with a token from `gcloud auth print-access-token` given to
    `curl` on its input (slice D4 found `gcloud` 580 has alert policies
    outside them). Each check asks every 5 minutes from every region, with
    10 seconds to answer. Each alert counts the check's passes per region
    over 10 minutes, takes the largest, and opens when it is below 1; it
    emails when it opens and when it closes. Running it again changes
    nothing that is there. It does not make or change the spending alert.

**On the host**

#### 10. `deploy/host/install` (Create) — D2

*   **Type / Scope**: Script run once on a new machine, as root, by the
    release command.
*   **Proposed Changes**: As section 7's table says. The users: the
    server's, with no login, and the tunnel's. The folders: those of
    section 3, except the accounts folder. Node 24 from its publisher's
    package source; Node, Litestream and `cloudflared` each at a version
    written in the script. `/etc/litestream.yml` copied as it is (entry 19).
    The system's own
    security updates with a restart at 03:30 India time. The system's log
    capped at 500 MB. No swap: it refuses a machine that has some. The
    three owner commands at the paths section 3 gives, as links into
    `/opt/redactorator/current/host/`. It changes nothing in Google Cloud
    and needs no setting.

#### 11. `deploy/host/place` (Create) — D2

*   **Type / Scope**: Script run on the host, as root, by the release
    command, given the pack's path.
*   **Proposed Changes**: As section 7's table says. The driver is
    installed with `npm ci --omit=dev --ignore-scripts` in the release's
    folder; nothing is compiled (Found, item 1). The check that it
    loads is one `node` line that opens a database in memory. Model pieces
    are fetched with `curl` from the model store's address in the project's
    settings, to the path section 3 gives, each checked against the size
    and hash in the release's `model-files.json`; a piece already there
    with the right size is not fetched again.

#### 12. `deploy/host/switch` (Create) — D2

*   **Type / Scope**: Script run on the host, as root, by the release
    command, given a release's id.
*   **Proposed Changes**: As section 7's table says. Restarting "if
    running" is systemd's `try-restart`, which does nothing to a stopped
    service. Whether the built server or the driver changed is judged by
    comparing the two releases' `server/` folders and lockfiles; a changed
    start script, or the scripts' shared `common`, restarts its service too,
    and a changed `litestream.yml` is put in place and restarts Litestream.
    The log line: the time, the id left, the id entered.

#### 13. `deploy/host/restore` (Create) — D2

*   **Type / Scope**: Command run on the host by an owner, as root;
    installed as `redactorator-restore`.
*   **Proposed Changes**: As section 10's table says. Plain: makes the
    folder, runs Litestream's restore into it as the server's user, asks
    the owner for an address and runs `redactorator-account show` for it.
    If the restore fails it removes the folder it made. With `--new`: lists
    the bucket's `accounts/` with the host's identity and refuses if
    anything is there; makes the folder; runs a `redactorator-account`
    command that only reads, which creates the empty file.

#### 14. `deploy/host/go-live` (Create) — D2

*   **Type / Scope**: Command run on the host by an owner, as root;
    installed as `redactorator-go-live`.
*   **Proposed Changes**: Refuses if the accounts folder or the file in it
    does not exist. Enables and starts `litestream`, `redactorator` and
    `cloudflared`, in that order, and prints each one's state as
    `systemctl is-active` gives it, failing if one is not active:
    `systemctl start` reports success even when a condition kept the service
    from starting (Found, item 11).

#### 15. `deploy/host/account` (Create) — D2

*   **Type / Scope**: Command run on the host by an owner, as root, since
    it runs a command as another user; installed as
    `redactorator-account`.
*   **Proposed Changes**: Reads the settings from the project. Refuses if
    the accounts folder does not exist. Runs the built `account` command of
    the release in use as the server's user, passing its arguments through.

#### 16. `deploy/host/start` (Create) — D2

*   **Type / Scope**: The server's start script.
*   **Proposed Changes**: As section 4 describes: the settings and a token
    from the metadata address; three fetches from Secret Manager with
    `curl`, the token given on `curl`'s input; the key written to
    `/run/redactorator/record.pem` readable by the server's user only; then
    `exec node` on `/opt/redactorator/current/server/index.mjs` with the
    settings and the two other secrets in its environment. If a fetch fails
    it says which, without a value, and exits.

#### 17. `deploy/host/start-tunnel`, `deploy/host/start-litestream` and `deploy/host/common` (Create) — D2

*   **Type / Scope**: The tunnel's and Litestream's start scripts, and what
    the host's scripts share.
*   **Proposed Changes**: `start-tunnel` fetches `tunnel-token` the same
    way and starts `cloudflared` with it as `TUNNEL_TOKEN`.
    `start-litestream` reads the settings and starts `litestream
    replicate` with them in its environment (entry 19); it reads no secret.
    `common`, sourced by every script on the host, reads the metadata
    address, the settings and a secret, and holds the paths of section 3.
    It refuses settings whose `DATABASE_PATH` is not the one section 4
    gives. `start-litestream` and `common` were added in slice D2.

#### 18. `deploy/host/redactorator.service`, `deploy/host/cloudflared.service`, `deploy/host/litestream.service` (Create) — D2

*   **Type / Scope**: Three service files.
*   **Proposed Changes**: Each runs as the user section 3 names, restarts
    10 seconds after it stops, and writes no memory dump. The order of
    section 3 is given with `After=` only: no `Requires=`, `Wants=` or
    `BindsTo=`. `litestream` and `redactorator` carry
    `ConditionPathIsDirectory=/var/lib/redactorator/accounts`. The server's
    service has the memory-only folder made for it and runs the start
    script; Litestream's runs `start-litestream`. The two that use the
    accounts file carry `UMask=0077`, so the file and what Litestream
    writes beside it are the server's user's alone (slice D1 found the file
    made with mode `0644`). Litestream's own package installs a `litestream.service` of its
    own, which runs as root with no condition; this file replaces it.

#### 19. `deploy/host/litestream.yml` (Create) — D2

*   **Type / Scope**: Litestream's settings, installed as they are.
*   **Proposed Changes**: One database,
    `/var/lib/redactorator/accounts/accounts.sqlite`, copied to the private
    bucket under `accounts/` with Litestream's Google Cloud Storage type, a
    snapshot interval of an hour (a full copy each hour in which something
    changed), and 168 hours kept, as `server/README.md` gives.
    No key: the host's identity is used. `heartbeat-url` names the server's
    heartbeat address on `127.0.0.1` (entry 30), with `heartbeat-interval:
    1m`. The bucket's name and the heartbeat's port are written
    `${BACKUP_BUCKET}` and `${HEARTBEAT_PORT}`, which Litestream fills from
    its environment by default; `start-litestream` puts the project's
    settings there. So the file is the same on every host, and a changed
    setting needs only a restart (owner, 2026-12-18; the first revision had
    the install fill in a template, which a later change of setting would
    have left stale).

**Releasing**

#### 20. `server/vite.config.ts` (Modify) — D1

*   **Type / Scope**: The server's build.
*   **Proposed Changes**: The four plain libraries are built into
    `index.mjs`, `cli.mjs` and the part they share; `better-sqlite3` stays
    outside. The file's
    opening comment is corrected to say so. Nothing in `server/*.ts`
    changes.

#### 21. `deploy/release` (Create, then Modify) — D2, then D3

*   **Type / Scope**: Script run on a developer's machine.
*   **Proposed Changes**: D2 writes steps 1 to 4 of section 7, `--emergency`
    and `--to`. The pack's package file and lockfile are made by the recipe
    D1 recorded. The pack is copied to a temporary folder on the host and
    removed from both machines afterwards. D3 adds steps 5 and 6 and
    `--check`: the check as section 5 gives it, with the list of files
    taken from the host's own `current/dist`, the server's own answers
    fetched on the host from `127.0.0.1`, and the accepted markings as D1
    recorded them. The release in use is recorded as a value attached to
    the project, named `redactorator-live-release`.

#### 22. `deploy/models` (Create) — D2

*   **Type / Scope**: Script run on a developer's machine.
*   **Proposed Changes**: Sends every file under the data folder's
    `models/published/` to the R2 bucket under `models/`, and the marker,
    with `rclone copy` to the remote the names file gives, set never to
    overwrite. It has no option and deletes nothing.

#### 23. `deploy/cloudflare.md` (Create, then Modify) — D1, D2, D3

*   **Type / Scope**: A list to follow in Cloudflare's dashboard.
*   **Proposed Changes**: D1 writes: the R2 bucket and its own address (the
    write key is left to D2); how a tunnel and its public name are made; the feature list
    as found. D2 adds the live tunnel and `app`'s name, with the port that
    must match `PORT`. D3 adds the model rule on the app's address, the
    three cache rules, each feature of section 5 with where its switch is
    and the state it must be in, and the rule that no security rule covers
    `/api/*` or `/models/*`. Each line has a box to tick and what to see
    afterwards. The DNS records that exist are listed as they are, to check
    against; the domain's names are public.

#### 24. `tools/secrets/scan.ts` and `tools/secrets/scan.test.ts` (Modify) — D3

*   **Type / Scope**: The secrets check and its test.
*   **Proposed Changes**: A new kind beside the existing ones: a Cloudflare
    tunnel token, in the form D1 recorded. The test gains three cases in
    the shape of the file's existing ones: a made-up token of that form is
    reported; a string of the same length without the form is not; and the
    token's start as the runbook writes it, `eyJhIjoi` alone, is not.

**The runbook and the documents**

#### 25. `deploy/README.md` (Create, then Modify) — D1 to D5

*   **Type / Scope**: The runbook.
*   **Proposed Changes**: The order of work of section 12, each step with
    who can do it, the command or the page, and what to see. D1 adds the
    proof, the recipe for the pack, and how the `gcloud` configuration is
    made. D2 adds the first host, a release, going back, the emergency
    release, the model, changing a secret or a setting, the signing key's
    own path, and the `account` command. D3 adds the check. D4 adds the
    alerts, the rebuilt host with the time its practice took, and the
    monthly line: new versions of Litestream, `cloudflared` and Node, the
    check of section 5, Cloudflare's usage, and the disk. D5 names the
    three start scripts in "What is on the host".

#### 26. `docs/designs/hosting.md` (Modify) — D1

*   **Type / Scope**: Design document.
*   **Proposed Changes**: "To confirm when building" becomes what was
    found, and any section the findings change is corrected. Done in D1.

#### 27. `server/README.md` (Modify) — D5

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: The slice reads "Releasing", "Backups:
    Litestream", "Before launch" and "Settings" whole, and every other
    section that mentions a host, a release, a backup, a restore or a
    secret, and corrects every line this design makes untrue. Each place
    is found by its heading. As done in D5:
    *   **Files:** `vite.config.ts` builds `index.mjs`, `cli.mjs` and a
        shared part, with every library inside but the SQLite driver.
    *   **The emergency release:** released with `deploy/release
        --emergency`, and rehearsed through Cloudflare in D3.
    *   **Settings:** where the host's settings and secrets live, and the
        runbook's sections for setting and changing them.
    *   **The two real key pairs:** only the current private half goes to
        the host; the reserve stays with the owners; the two commands that
        switch to it.
    *   **The account command:** `sudo redactorator-account` on the host.
    *   **Releasing:** the one command, `--to` and the check through
        Cloudflare, pointing to `deploy/README.md`; the host installs the
        driver alone; what restarts the server; going back never past the
        first release with payment off.
    *   **Backups:** Google's storage with no keys in place of the S3
        settings, the accounts file's path, `deploy/host/litestream.yml` as
        it is, an idle hour writing nothing, the three uptime checks and
        their measured times, and the restore command with the rebuild as
        practised in place of the hand-run steps, pointing to
        `deploy/README.md`. The heartbeat's own lines, written by D2
        (entry 30), are kept as they were.
    *   **Before launch:** each line about the host says where it is done
        and whether it has been, ticked only where this design, the
        runbook or a slice's pull request records it; the tunnel token
        added to the secrets check's kinds.

#### 28. `README.md` (Modify) — D5

*   **Type / Scope**: The repository's own notes.
*   **Proposed Changes**: "Subdirectories & System Boundaries" gains a
    `deploy` entry pointing to `deploy/README.md`. Its `tools` entry lists
    the kinds the secrets check knows, so the tunnel token is added there.
    `tools/README.md` already had it from D3.

#### 29. `docs/designs/accounts-and-offline.md` (Modify) — D5

*   **Type / Scope**: Design document.
*   **Proposed Changes**: A pointer line to this design at each place that
    says the host is decided later, found by searching for the words and
    not by line number: "Choosing the host", the note on the SQLite
    driver's binary, and what a provider in front logs. The slice searches
    the file for any other and lists what it found in its pull request.
    D5 added six: those three, the second note on the driver's binary
    (section 2), the row of "Departures from the PRD and the HLD" that
    leaves a network in front for later, and the Risks row that measures
    the download before a host is chosen. Each is a sentence beginning
    "Since"; nothing else in that design changed.

#### 30. The server's backup heartbeat (Create and Modify in `server/`) — D2

*   **Type / Scope**: The server, its settings and its tests.
*   **Proposed Changes**: Added after slice D1 (Found, item 6). The server
    takes Litestream's heartbeat, a `GET` each minute, on a second address
    that only the host can reach: its own port on `127.0.0.1`, which the
    tunnel never points to. The heartbeat cannot share the app's port,
    because every request through the tunnel also arrives from `127.0.0.1`
    and anyone could send one. The server keeps the time of the last
    heartbeat in memory. A public path under `/api/v1/` answers 200 when one
    came in the last 10 minutes and 503 when none did, with no time and no
    other detail; the third uptime check reads it. After a server restart,
    the answer is 200 until 10 minutes pass with no heartbeat. D2 designed
    the rest and the owner agreed it on 2026-12-18:
    *   **The setting** is `HEARTBEAT_PORT`, optional. Set, the server opens
        a second listener on `127.0.0.1` at that port, whatever `HOST` is,
        and refuses to start if it equals `PORT`. That listener answers
        `GET /heartbeat` with 204 and keeps the time; any other request is a
        404. Heartbeats are not written to the request log, which would gain
        1,440 lines a day. Unset, there is no second listener and no public
        answer, so local runs and the browser tests are unchanged.
    *   **The public path** is `GET /api/v1/backups`: 200
        `{ "backups": "copying" }` or 503 `{ "backups": "stopped" }`, sent
        `no-store` like every answer under `/api/`.
    *   **The account calls** of `docs/designs/accounts-and-offline.md`,
        section 12, and the network test do not change: they list what the
        browser sends, and the app never asks for this path.
    *   **The tests** are unit tests beside the server's code
        (`server/listen.test.ts`), over real sockets, since no browser
        observes the path. `server/index.ts` starts both listeners through
        `server/listen.ts`, so the tests run the same wiring.
    *   **Litestream** is told by two lines at the top of its settings:
        `heartbeat-url: http://127.0.0.1:${HEARTBEAT_PORT}/heartbeat` and
        `heartbeat-interval: 1m`. It pings, with a `GET`, only when every
        database has copied within the last interval, and takes any 2xx as
        an answer (Litestream 0.5.21's `store.go` and `heartbeat.go`).

Not a file of this design: `app/account/keys.ts`, which an owner changes in
step 3 of the order of work.

### Verification Plan

Shell scripts are not covered by the repo's tests, so each slice is verified
by running it and by one more person reading it.

*   **Every slice:** `pnpm test` still passes. Each new script is read by
    the owner who did not write it before it is run on a real account.
    `bash -n` finds no syntax error in any script. No tracked file holds
    the project id, a service account's name, a bucket name or a network
    address of the real set-up.
*   **D1:** each of the twelve items is shown working, or is recorded as
    not holding with what was chosen in its place. Everything not marked
    "kept" is deleted, and a listing of the project's machines, buckets,
    secrets, checks and alerts, and of Cloudflare's tunnels, names and
    rules, shows it gone.
*   **D2:**
    *   `https://app.localguardai.com/api/v1/account` answers 401 with
        `signed-out`, and the server's log on the host holds "Payment is
        off (PAYMENT=off)".
    *   A scan of the host's outside address from a developer's machine,
        every TCP port, finds none open, and the project has no network
        named `default`.
    *   The host has no swap; the signing key's folder is memory only; no
        service file or process's command line holds a secret setting's
        name. The secrets' values are not searched for, since a search
        would handle them.
    *   An object appears in the bucket within a minute of a test account
        being made.
    *   Before the restore was run on the new host: the `account` wrapper
        refused, and starting each of the two services by hand left it
        stopped.
    *   `redactorator-restore` and `redactorator-restore --new` both refuse
        on the running host, and `deploy/gcp/host` with a second name
        refuses.
    *   One release, one `--to` back with a tab opened during the release
        left still loading its files, and one `--emergency`.
    *   A release whose `model-files.json` is edited to name a piece R2
        does not hold is not placed, and the release in use is untouched.
    *   `deploy/gcp/settings` with a changed setting shows the server
        restarted with it, and refuses a file that sets a secret.
    *   The host is restarted once on purpose, and the three services come
        back.
    *   The backup heartbeat's path answers 200 while Litestream runs, and
        503 within 10 minutes of Litestream being stopped; a request for the
        heartbeat's own address through `https://app.localguardai.com` does
        not reach it.
*   **D3:** the check passes after a release. It fails with the model rule
    switched off, and fails with one switched-off feature switched on. The
    emergency release is rehearsed through Cloudflare
    (`server/README.md`, "Before launch"). A model download in a browser
    shows no `/models/` request in the host's log. A made-up tunnel token
    in a tracked file fails `pnpm test:tools`.
*   **D4:** each of the three alerts this design makes is made to fire once
    on purpose and its email arrives at `ops@`: the server stopped, the
    model rule switched off, and Litestream stopped for over 20 minutes. The
    spending alert is the owner's and is not tested here. The rebuild is
    done once and timed, with the sign-in and the new object in the bucket
    that section 10 names.
*   **D5:** every heading the three documents point to exists, and
    `deploy/README.md` names every command in `deploy/`. Both checked on
    paper (Found, D5, items 1 and 2). `pnpm test:tools` passes.
*   **By hand, before the service is announced:** the launch checklist in
    `server/README.md`, and the checks by hand of
    `docs/designs/sign-up-only.md`, section 5.
