# Cloudflare: the settings, by hand

Cloudflare's settings are a list to follow in its dashboard, not a script
(`docs/designs/hosting.md`, section 11). An owner does each step, signed in as
`ops@localguardai.com`, ticks its box, and checks what it says to see. Names in
angle brackets come from `deploy/names.env`; the real names are never written
here.

Slice D1 wrote the R2 bucket and its address; how a tunnel and its public
name are made; and the list of Cloudflare's features as found. D2 added the
R2 write key, the live tunnel and `app`'s name. D3 added the rules on `app`
and the features' switches.

## What exists, to check against

Made on 2026-12-18, before this list. Under **DNS** → **Records**:

| Name | Record | Proxy |
| --- | --- | --- |
| `localguardai.com` | four `A` records to GitHub Pages | DNS only |
| `localguardai.com` | `MX` to Google Workspace | DNS only |
| `localguardai.com` | `TXT` `v=spf1 include:_spf.google.com ~all` | DNS only |
| `google._domainkey` | `TXT`, Workspace's mail signing key | DNS only |
| `_dmarc` | `TXT`, the mail policy, its reports to `ops@localguardai.com` | DNS only |
| `localguardai.com` | `TXT`, Google's site verification | DNS only |
| `models` | R2, the bucket's own address (slice D1) | proxied |
| `app` | `CNAME` to `<tunnel id>.cfargotunnel.com`, made by the live tunnel's route (slice D2) | proxied |

A Zero Trust team exists, with a card on file. R2 is switched on for the
account (slice D1): free up to 10 GB stored, 1 million writes and 10 million
reads a month, then charged to the card on file. Switching it on asked for a
one-time code from the card's bank.

## R2: the store for the model's pieces (kept)

- [x] **R2 Object Storage** → **Create bucket**. Name: `<R2_BUCKET>`. Location:
      automatic, which chose Asia-Pacific. Default storage class: Standard.
      See: the bucket's page. Done in slice D1.
- [x] In the bucket, **Settings**: leave the Public Development URL
      disabled. **Custom Domains** → **Add** `models.localguardai.com`, the
      minimum TLS version as offered. See: the domain's status reads Active,
      and under **DNS** → **Records** a record `models` of type R2, proxied.
      Done in slice D1.
- [x] **R2 Object Storage** → **Manage API tokens** → **Create API
      token**. Name: `models upload`.
      Permission: **Object Read & Write**. **Apply to specific buckets only**:
      `<R2_BUCKET>`. No expiry. See: an access key id and a secret access key,
      shown once.
- [x] Put the two values straight into `rclone` on your own machine, and
      nowhere else (not in a file in the repo, not in a chat):

      ```sh
      brew install rclone
      rclone config
      ```

      New remote, named `<RCLONE_REMOTE>`. Storage: `s3`. Provider:
      `Cloudflare`. `env_auth`: false. Type the access key id and the secret
      when asked. Endpoint: `https://<account id>.r2.cloudflarestorage.com`,
      the S3 address the bucket's settings page shows without the bucket's
      name. In the advanced settings set `no_check_bucket` to true, since a
      key for one bucket may not list buckets. See:
      `rclone lsf <RCLONE_REMOTE>:<R2_BUCKET>` prints nothing and no error.

      Done on 2026-12-18. The owner left the two values in a file outside
      the repository, and the remote's section was written from it straight
      into `rclone`'s own settings file, mode `0600`, with the same keys as
      above; the endpoint's account id is the `a` of the tunnel's token.

## A tunnel and its public name

How each tunnel is made: the throwaway one of slice D1, and the live one of
D2. Cloudflare's own installer is not used, because it writes the token into a
file on the host.

- [ ] **Networking** → **Tunnels** → **Create Tunnel** → **Cloudflared**.
      Name it. See: a page of install commands, each ending in a long token.
- [ ] Copy only the token, the long string after `--token` (or after
      `service install`), and store it in Secret Manager from your own
      terminal with the command `deploy/README.md` gives for that tunnel. The
      token goes nowhere else: not into a file, a note or a chat. Do not run
      the install command.
- [ ] Once `cloudflared` runs on the host the tunnel reads Healthy. Open it →
      **Add route** → **Published application**: subdomain, the domain
      `localguardai.com`, service URL `http://127.0.0.1:<PORT>`, the
      server's `PORT`. See: "Route added successfully" and a `CNAME` for the
      subdomain to `<tunnel id>.cfargotunnel.com`, proxied. The tunnel's
      page shows the token masked, with a button to rotate it.

## The live tunnel and `app.localguardai.com` (slice D2)

- [x] A tunnel named `app`, made as above. Its token goes into the secret
      `tunnel-token` from your own terminal, at a prompt that does not show
      it:

      ```sh
      bash deploy/gcp/secrets --set tunnel-token
      ```

      Done on 2026-12-18 from a file the owner left outside the repository,
      given on the command's input (`deploy/README.md`, "Secrets"). The file
      held three stray bytes after the token, which were left out; the
      command now refuses anything but the token's own characters.

- [x] Once the host runs `cloudflared` (`redactorator-go-live`), the tunnel
      reads Healthy. **Add route** → **Published application**: subdomain
      `app`, domain `localguardai.com`, service URL
      `http://127.0.0.1:<PORT>`, the `PORT` of `deploy/settings.env`, never
      its `HEARTBEAT_PORT`. The service's type is **HTTP**: the server speaks
      plain HTTP, and with **HTTPS** every request is a 502 while
      `cloudflared`'s log says "tls: first record does not look like a TLS
      handshake" (found on 2026-12-18). See: a `CNAME` `app` to
      `<tunnel id>.cfargotunnel.com`, proxied, and

      ```sh
      curl -s -o /dev/null -w '%{http_code}\n' https://app.localguardai.com/api/v1/account
      ```

      prints `401`.

## The rules and switches on `app.localguardai.com` (slice D3)

In this order. Browser Cache TTL comes first: while it is at its default, a
browser keeps for 4 hours whatever answer Cloudflare marks as kept, a 404
for the marker included (`docs/designs/hosting.md`, found in slice D1,
item 2). Each `curl` "See" runs from any machine, with no sign-in; the
dashboard's own needs the owner's sign-in, and the check needs `gcloud`.

All done on 2026-12-19, by Claude in the owner's signed-in browser, each
"See" checked as it was done. The check passed that day as a dry run, then
after the first real release with it (`deploy/README.md`, "The check
through Cloudflare").

- [x] **Browser Cache TTL.** **Caching** → **Configuration** → **Browser
      Cache TTL**: **Respect Existing Headers**. It is set for the whole
      zone; the landing page is not proxied, so it is not affected. See:

      ```sh
      curl -sI https://app.localguardai.com/sw.js | grep -i '^cache-control'
      ```

      prints `cache-control: no-cache`, the server's own, where it printed
      `max-age=14400`. The marking stays `REVALIDATED` until the cache rules
      exist.

- [x] **The three cache rules.** **Caching** → **Cache Rules** → **Create
      rule** beside **Cache Rules**, three times, in this order, each with
      **Edit expression** and placed **Last**. Cloudflare applies every rule
      that matches, a later one winning where two set the same thing, so the
      three are written not to overlap; the marker is left out of rule 2 so
      that every request for it reaches the model rule. Leave each rule's
      other settings as offered. The page has a second list, **Cache
      Response Rules**, which stays empty.

      | # | Name | Expression | Cache eligibility |
      | --- | --- | --- | --- |
      | 1 | app assets | `(http.host eq "app.localguardai.com" and starts_with(http.request.uri.path, "/assets/"))` | Eligible for cache |
      | 2 | app models | `(http.host eq "app.localguardai.com" and starts_with(http.request.uri.path, "/models/") and http.request.uri.path ne "/models/only-in-r2.txt")` | Eligible for cache |
      | 3 | app everything else | `(http.host eq "app.localguardai.com" and not starts_with(http.request.uri.path, "/assets/") and not (starts_with(http.request.uri.path, "/models/") and http.request.uri.path ne "/models/only-in-r2.txt"))` | Bypass cache |

      See: the list shows the three, in that order, each **Active**. Its
      summary of rule 3 drops the brackets of `not (…)` and reads wrongly;
      what counts is the expression, which the next line shows working:

      ```sh
      curl -sI https://app.localguardai.com/sw.js | grep -i '^cf-cache-status'
      ```

      run twice, prints `cf-cache-status: DYNAMIC` each time, where it
      printed `REVALIDATED`.

- [x] **The model rule.** **Rules** → **Cloud Connector** → **Cloudflare
      R2** → **Select**. R2 bucket `<R2_BUCKET>`, bucket custom domain
      `models.localguardai.com`, **Next**. Name it `app models to R2`,
      choose **Edit expression**, give the expression below and
      **Deploy**:

      ```text
      (http.host eq "app.localguardai.com" and starts_with(http.request.uri.path, "/models/"))
      ```

      See:

      ```sh
      curl -s https://app.localguardai.com/models/only-in-r2.txt
      ```

      prints `This file is only in the model store.`, where it was a 404
      from the server, marked `DYNAMIC`. For a real piece, take an
      `address` from `https://app.localguardai.com/model-files.json` and
      run, twice:

      ```sh
      curl -s -o /dev/null -D - https://app.localguardai.com<address> | grep -iE '^(cf-cache-status|etag|content-security-policy):'
      ```

      It prints `MISS`, then `HIT`, or `HIT` both times once Cloudflare
      holds the piece; either way with R2's `etag` and no
      `content-security-policy`, which the server adds to all it serves.
      If a 404 still comes back, **Caching** →
      **Configuration** → **Custom Purge** → **URL**:
      `https://app.localguardai.com/models/only-in-r2.txt`, then ask again
      (not needed on 2026-12-19).

- [x] **The features that must be off.** Each row of "The features", below,
      whose "As found" is "on" and whose "Must be" is "off": switch it off
      where the table says. See, for Network Error Logging:

      ```sh
      curl -sI https://app.localguardai.com/ | grep -iE '^(nel|report-to):'
      ```

      prints nothing, where it printed both.

- [x] **Always Use HTTPS on.** **SSL/TLS** → **Edge Certificates** →
      **Always Use HTTPS**. Until then `http://app.localguardai.com/`
      answered 200 over plain HTTP, where the session cookie, which is
      `Secure`, is not kept and the service worker does not register (owner,
      2026-12-19). It is set for the whole zone; the landing page, not
      proxied, already redirects by itself. See:

      ```sh
      curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://app.localguardai.com/
      ```

      prints `301 https://app.localguardai.com/`.

- [x] **The features that must stay off.** Each row whose "As found" is
      already its "Must be": open its page and see it so. Cloudflare adds
      features; a switch on these pages that is on and is not in the table
      is written into it and settled with the owner.

- [x] **No security rule on `/api/` or `/models/`.** **Security** →
      **Security rules**: no custom rule and no rate limiting rule whose
      expression covers `/api/*` or `/models/*` and whose action is to
      challenge or block. A challenge would reach the app as an answer it
      does not expect (`docs/designs/hosting.md`, section 5). On 2026-12-19
      the page listed no custom rule, no rate limiting rule and no managed
      rule of the zone's own; the free Cloudflare managed ruleset, always
      on, is not listed there but under **Security** → **Settings** ("The
      features").

- [x] **The check.** On a machine set up as `deploy/README.md`, "A second
      machine", says, with `deploy/names.env` filled in and `gcloud`
      signed in, from a checkout of `origin/main`:

      ```sh
      bash deploy/release --check
      ```

      See: `The check passed. Recorded <id> as the release in use`. When it
      fails, each line names a path and what is wrong with it, and, where
      Cloudflare is the cause, the part of this file to look at.

## Slice D1's throwaway set-up on `proof.localguardai.com`

Each step here is undone at the end of D1, in **Removing the throwaway
set-up** below.

- [x] A tunnel named `proof-throwaway`, made as above, its token stored as
      the secret `proof-tunnel-token`, with the public name
      `proof.localguardai.com` to `127.0.0.1:8787`.
- [x] **Rules** → **Cloud Connector** → **Cloudflare R2** → **Select**.
      Bucket `<R2_BUCKET>`, custom domain `models.localguardai.com`. Name it,
      choose **Edit expression**, and give:

      ```text
      (http.host eq "proof.localguardai.com" and starts_with(http.request.uri.path, "/models/"))
      ```

- [x] **Caching** → **Cache Rules**, four rules in this order. Cloudflare
      applies every rule that matches, and a later one wins where two set the
      same thing, so the first three are written not to overlap.

      | # | Name | Expression | Cache eligibility |
      | --- | --- | --- | --- |
      | 1 | proof assets | `(http.host eq "proof.localguardai.com" and starts_with(http.request.uri.path, "/assets/"))` | Eligible for cache |
      | 2 | proof models | `(http.host eq "proof.localguardai.com" and starts_with(http.request.uri.path, "/models/") and http.request.uri.path ne "/models/only-in-r2.txt")` | Eligible for cache |
      | 3 | proof everything else | `(http.host eq "proof.localguardai.com" and not starts_with(http.request.uri.path, "/assets/") and not (starts_with(http.request.uri.path, "/models/") and http.request.uri.path ne "/models/only-in-r2.txt"))` | Bypass cache |
      | 4 | proof test file | `(http.host eq "proof.localguardai.com" and http.request.uri.path eq "/proof-eligible.js")` | Eligible for cache |

      Rule 4 exists only for D1: it shows how Cloudflare marks a file it may
      keep when the server sends it `no-cache`. Each rule is made with
      **Edit expression**; on deploy, Cloudflare warns that no proxied record
      matches the name until the tunnel's route exists, and
      **Ignore and deploy rule anyway** is right.

## The features

The features that change a page, add a request or serve an old copy. Read
from the dashboard by an owner in slice D1, on 2026-12-18, on the free plan;
read again and set as "Must be" says in slice D3, on 2026-12-19, when the
places were written as the dashboard then showed them. "Found when
building", item 5, in the design has the reasons. The check of
`deploy/release` sees the headers and bytes some of them change; it cannot
see an extra request a browser makes, which is why the list is kept.

| Feature | Where | As found | Must be |
| --- | --- | --- | --- |
| Email Address Obfuscation | Security → Settings, "Client side abuse" | on | off |
| Automatic HTTPS Rewrites | SSL/TLS → Edge Certificates | on | off |
| Replace insecure JavaScript libraries | Security → Settings, "Web application exploits" | on | off |
| Network Error Logging (adds `NEL`, `Report-To`) | Network | on | off |
| Browser integrity check | Security → Settings, "DDoS attacks" | on | off |
| Managed `robots.txt` with content signals | AI Crawl Control → Preferences → **Enable Bot Preference Sync** | on | off. Cloudflare still answers `/robots.txt` with its content signals text, since the server has none; accepted by the owner on 2026-12-19 |
| Browser Cache TTL | Caching → Configuration | 4 hours | Respect Existing Headers |
| Always Use HTTPS | SSL/TLS → Edge Certificates | off | on (slice D3) |
| Rocket Loader | Speed → Settings | off | off |
| Speed Brain (speculation rules) | Speed → Settings | off | off |
| Cloudflare Fonts | Speed → Settings | off | off |
| Early Hints | Speed → Settings | off | off |
| Real User Monitoring; Web Analytics | Speed → Settings ("Enable RUM" offered, not taken); account → Web analytics | off; no site. On 2026-12-30 the site was found there, 12 days old, on automatic setup, adding its script to the app's page, where the content security policy blocked it | **Enable with JS Snippet installation**, for the website's pages alone (`docs/designs/sales-funnel.md`); no script on the app's page |
| Zaraz | account → Web tag management | no tool | none |
| AI Labyrinth | Security → Settings, "Bot traffic" | off | off |
| WebMCP | Agent Readiness → WebMCP | off, no tool pack | off |
| Bot Fight Mode | Security → Settings | off | off |
| Continuous script monitoring | Security → Settings | off | off |
| Hotlink Protection | Security → Settings | off | off |
| Leaked credentials detection | Security → Settings, "Fraud" | off (seen in D3) | off |
| Always Online | Caching → Configuration | off | off |
| Crawler Hints | Caching → Configuration | off | off |
| Development Mode | Caching → Configuration | off | off |
| Precursor | Security → Settings | off | off |
| Shared Dictionary Compression | Speed → Settings | off | off |
| Managed transforms, all seven ("Remove visitor IP headers" among them) | Rules → Settings | off | off |
| Markdown for Agents, Polish, APO, Prefetch URLs | Agent Readiness; Speed → Settings | Pro or Enterprise only | not available |
| Cloudflare managed ruleset; DDoS protections | Security → Settings | on, fixed | on; no rule may challenge `/api/*` or `/models/*` |
| Onion Routing; IP Geolocation | Network | on | left alone: nothing the app's browser receives |

How Cloudflare marks an answer, as found through the throwaway name in
slice D1, while Browser Cache TTL was its 4-hour default:

| Rule that matched | What the server sent | `cf-cache-status`, first then second request | `Cache-Control` the browser got |
| --- | --- | --- | --- |
| bypass | `no-cache`, `no-store` | `DYNAMIC`, `DYNAMIC` | as sent |
| eligible for cache | `no-cache` | `MISS`, `REVALIDATED` | `max-age=14400`, from Browser Cache TTL |
| eligible for cache | `public, max-age=31536000, immutable` | `MISS`, `HIT` | as sent |
| model rule and eligible | R2's object, no `Cache-Control` | `MISS`, `HIT` | `max-age=14400` |
| model rule and eligible | R2's 404 for a missing object | `MISS`, `HIT` | `max-age=14400` |
| model rule, marker left out of the cache rule | R2's object | `DYNAMIC`, `DYNAMIC` | none |

While Browser Cache TTL was its default, a browser that got such a 404
kept it for 4 hours; with the server's headers respected (slice D3), R2's
answers carry no `Cache-Control` for a browser to keep. How long Cloudflare's
own copy lasts was not watched; **Caching** → **Configuration** → **Custom
Purge** → **URL** removes it from Cloudflare at once, not from a browser.

## Removing the throwaway set-up

- [x] **Caching** → **Cache Rules**: delete the four `proof` rules.
- [x] **Rules** → **Cloud Connector**: delete the rule on
      `proof.localguardai.com`.
- [x] **Networking** → **Tunnels**: delete `proof-throwaway`.
- [x] **DNS** → **Records**: delete the `proof` record. Deleting a tunnel
      leaves its records; Cloudflare says so when it deletes it.
- [x] **R2** → `<R2_BUCKET>`: turn off **View prefixes as folders**, select
      every object D1 uploaded (the marker, the piece, and the two empty
      objects the dashboard makes for a folder), **Delete**. D2's
      `deploy/models` uploads both again.

See: no `proof` record, no tunnel, no cache rule, no Cloud Connector rule, and
an empty bucket. All done on 2026-12-18.
