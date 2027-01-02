# The runbook

How LocalGuard AI is set up, released and kept running on its host
(`docs/designs/hosting.md`). Each step says who does it, the command or the
page, and what to see.

Every name of the real set-up (the project, the network, the service account,
the buckets) lives in `deploy/names.env`, which git ignores. Copy
`deploy/names.example.env` to it and fill it in. In this file, `<NAME>` means
the value of that line of `deploy/names.env`. The repository is public: no
real name, address or secret is ever written into a tracked file.

Slice D1 wrote: a second machine's `gcloud` configuration, the project's
set-up, the pack, and the proof. Slice D2 wrote: the first host, secrets and
settings, the model, releases, going back, the emergency release and the
`account` command. Slice D3 wrote the check through Cloudflare and the
release in use. Slice D4 wrote the alerts, the rebuilt host and the monthly
line; slice D5 the documents outside `deploy/`. "Sign-in: Auth0 and Google"
was written on 2026-12-19, after the slices, when it was set up.

Every command below runs from the repository's folder, on an owner's own
machine unless it says "on the host". That machine needs the Google Cloud
SDK (`gcloud`), `rclone` for the model, and the repository's own tools:
Node 24, which runs `app/account/keys.ts` as it is, and `pnpm install` done. A command on the host runs in a shell
opened as "The first shell on a host" says, with `sudo`.

## A second machine: the `gcloud` configuration

An owner, once on each machine. `gcloud` keeps a named set of settings for
each account, a configuration. Every command in `deploy/` names this one and
never uses the machine's default, which may belong to another account.

```sh
gcloud config configurations create localguard --no-activate
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud auth login
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud config set project <PROJECT>
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud config set disable_usage_reporting true
```

`gcloud auth login` opens the browser: sign in as your own
`@localguardai.com` user. See: `CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud
config list` names that user and the project, and `gcloud config list` with no
prefix still shows the machine's own default.

Put `GCLOUD_CONFIG=localguard` in `deploy/names.env`.

Google asks for the sign-in again after some hours: a command then stops with
"Reauthentication failed. cannot prompt during non-interactive execution".
The owner runs `CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud auth login`
again, and the command is run again (slice D2, 2026-12-18).

**The first shell on a host** makes an SSH key. The host uses OS Login, so
`gcloud compute ssh` makes a key pair at `~/.ssh/google_compute_engine`, with no
passphrase, and stores its public half on your Google user's own login
profile, not in the project. No role is needed beyond the project's Owner,
which includes OS Login's administrator access and the login proxy's.

```sh
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud compute ssh <machine> \
  --project <PROJECT> --zone <ZONE> --tunnel-through-iap
```

Copies through the login proxy are slow, about 110 KB a second, while
`gcloud`'s own Python lacks NumPy; it says so on each command. Optional:

```sh
"$(gcloud info --format='value(basic.python_location)')" -m pip install numpy
```

## The project, once

An owner, or Claude with an owner present, from the repository's folder:

```sh
bash deploy/gcp/project
```

It switches on Compute Engine, the login proxy, Secret Manager, Cloud Storage
and Cloud Monitoring; makes the network `<NETWORK>` with the subnet `<SUBNET>`
in `<REGION>` and one firewall rule, port 22 from the login proxy's range
`35.235.240.0/20`; removes Google's `default` network and its four rules when
no machine uses it; and makes the service account `<SERVICE_ACCOUNT>` with no
role. See, with the `localguard` prefix:

```sh
gcloud compute networks list --project <PROJECT>
gcloud compute firewall-rules list --project <PROJECT>
gcloud iam service-accounts list --project <PROJECT>
```

They list only `<NETWORK>`, only `<NETWORK>-ssh-from-login-proxy`, and
`<SERVICE_ACCOUNT>` beside Google's default Compute account.

Running it again changes nothing. A `gcloud crashed (ConnectionError)` midway
is the network; run it again.

## A host

```sh
bash deploy/gcp/host <name>
bash deploy/gcp/host <name> --delete
```

The first makes the machine; the second removes it and its disk, after
`gcloud` names it and asks.

It makes an `e2-micro` in `<ZONE>` on `<SUBNET>`, Debian 13, a 30 GB standard
disk, an ephemeral outside address, the service account with access to the
whole platform, and OS Login. With Google's default access the service
account can read no secret and write no object, whatever its grants (slice
D1, item 8). It refuses while any machine has the service account, naming it.

On the host, `systemctl start` on a service whose condition fails reports
success: it exits 0 and the service stays inactive. A
command that must know whether a service runs asks
`systemctl is-active <service>`.

## Secrets

An owner, the first time:

```sh
bash deploy/gcp/secrets
```

It makes the four secrets of the design's section 4, `session-secret`,
`oidc-client-secret`, `record-private-key` and `tunnel-token`, with no value,
and lets the host's service account read each, that secret only. See: the
four listed. Running it again changes nothing.

Then each value, once, by the owner, in their own terminal. Each is typed or
pasted at a prompt that does not show it, and goes nowhere else. A value an
owner keeps in a file outside the repository may be given on the input
instead, as `bash deploy/gcp/secrets --set <name> < <file>`; the file is
never printed. Not for `record-private-key`, which takes the key file's path
(below), never its contents. In slice D2 the owner left the tunnel's token in such a file
and the values were given that way.

```sh
bash deploy/gcp/secrets --set session-secret
bash deploy/gcp/secrets --set oidc-client-secret
bash deploy/gcp/secrets --set record-private-key
bash deploy/gcp/secrets --set tunnel-token
```

- `session-secret`: at least 32 random characters, such as the output of
  `openssl rand -base64 48` copied straight into the prompt.
- `oidc-client-secret`: the Auth0 application's client secret, from its
  **Settings** page. In slice D2 it came from the real suite's settings file
  outside the repository, which holds the same development application's.
- `record-private-key` asks for the path of the current key pair's private
  file (`server/README.md`, "The two real key pairs"), not its contents; a
  path starting `~/` is taken from your home folder. The reserve pair's
  private half never goes to Secret Manager.
- `tunnel-token`: the token of the live tunnel (`deploy/cloudflare.md`),
  184 characters starting `eyJhIjoi`. A value that does not start so, or
  holds anything but base64 characters, is refused, since a copied token can
  carry stray characters; its length is not checked.

`--set` refuses a secret that has a value. To change one, see "Changing a
secret or a setting".

## The settings

An owner copies `deploy/settings.example.env` to `deploy/settings.env`, which
git ignores, puts in the real Auth0 issuer and client id, and runs the
command below. Both are on the Auth0 application's **Settings** page: the
client id as it is, and the issuer as `https://<its Domain>/`, with the
final `/`. There is one tenant ("Sign-in: Auth0 and Google"), so these do
not change. Each value is written bare, with no quotes:

```sh
bash deploy/gcp/settings
```

It refuses a file that sets a secret, a Razorpay setting, `BACKUP_BUCKET` or
`MODEL_STORE_URL`; one that lacks a setting the host needs; a value in
quotes; one without `PAYMENT=off`; and a `DATABASE_PATH` other than the one
the example gives.
It attaches the file, with `BACKUP_BUCKET` and `MODEL_STORE_URL` added from
`deploy/names.env`, to the project as the value `redactorator-settings`. See:
`gcloud compute project-info describe --project <PROJECT>
--format="value(commonInstanceMetadata.items.redactorator-settings)"` prints
them. Both owners keep a copy of `deploy/settings.env`; the project's is the
one that counts.

## Sign-in: Auth0 and Google

Set up on 2026-12-19 by an owner, with Claude driving the owner's browser.
Nothing here is done by a script. A secret is typed or pasted by the owner
only.

**One tenant.** The Auth0 tenant the host has used since slice D2 was the
development one. It was made the production one, and no second tenant was
made: a tenant's name cannot be changed, and Auth0's Free plan lists one
tenant. So `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `oidc-client-secret` did not
change, and nothing changed on the host. Below, `<TENANT DOMAIN>` is the
host name in `OIDC_ISSUER`.

### The tenant

In Auth0's dashboard, **Settings** → **General**:

1. **Friendly Name**: `LocalGuard AI`. **Support Email**:
   `hello@localguardai.com`. Save.
2. **Environment Tag**: **Production**, then confirm in the dialog. See: the
   tenant's badge at the top left reads PRODUCTION.

### The application

**Applications** → `LocalGuard AI`, a Regular Web Application:

1. **URLs** → **Allowed Callback URLs** holds
   `https://app.localguardai.com/api/v1/auth/callback`.
2. **Credentials** → **Client Authentication Methods**: **Client Secret
   (Post)**.
3. **Credentials** → **Advanced** → **Trust token endpoint IP header**: on.
   The switch is here, not under the application's Advanced Settings.
4. **Connections**: `google-oauth2` and `email` on.

See, after a sign-in with an emailed code: **Monitoring** → **Logs** → the
`Success Exchange` entry. In its raw data `ip` is the person's own address
and `client_ip` is the host's outgoing address. A Google sign-in's
`Success Exchange` shows the host's address in both, which is as it should
be: the server passes a person's address on only with the emailed-code
calls (`server/auth.ts`), and the browser's own visit to Auth0 is the
`Success Login` entry.

### Google sign-in with our own Google client

In Google Cloud's console, in the project, under **Google Auth Platform**,
signed in as an owner's Workspace user. If the console says "You need
additional access", the browser has opened it as another Google account:
switch account at the top right.

1. **Get started**. App name: `LocalGuard AI`. User support email:
   `hello@localguardai.com`, offered because the owner manages that group.
   Audience: **External**. Contact: `ops@localguardai.com`. The last step
   asks the owner to agree to Google's API services user data policy; that
   is the owner's to tick.
2. **Branding**. Application home page: `https://localguardai.com`. Privacy
   policy: `https://localguardai.com/privacy.html`. Terms of Service:
   `https://localguardai.com/terms.html`. Authorised domains:
   `localguardai.com` and `auth0.com`, since Auth0's redirect address is on
   the second. App logo: `deploy/google/consent-logo.png`, the app's tab
   icon at 120 pixels: a rounded dark tile with see-through corners.
   Google's page shows the image as a plain square, on a light or a dark
   screen as the person has set, so a square tile shows as a box and a
   bare outline vanishes on one of the two. Google keeps the see-through
   corners; its own preview paints them white. Once a logo is verified it
   can be changed and not removed. Save. See: "Branding changes saved."
3. **Clients** → **Create client**. Type: **Web application**. Name:
   `Auth0`. Authorised redirect URI:
   `https://<TENANT DOMAIN>/login/callback`. The owner clicks **Create**:
   Google shows the client's id and its secret at that moment.
4. In Auth0, **Authentication** → **Social** → `google-oauth2`: the owner
   pastes the client id and the client secret, and saves. See: the next
   Google sign-in's log has `Success Login` with no "Warning During Login"
   about Auth0's development keys before it.
5. In Google Search Console, as the same user: **Add a website** → **Domain**
   → `localguardai.com`. See: "Ownership auto verified", from the record
   Workspace put in DNS when mail was set up. No new record is needed.
6. Back in Google Auth Platform, **Audience** → **Publish app** → **Confirm**.
   See: "In production". Until this, only the people listed under **Test
   users** can sign in with Google, and the button is disabled while the
   Branding page has no privacy policy link.
7. **Branding** → **Verify branding**. It took about a minute. Then
   **Publish branding**, within the 7 days the result lasts. See: "Your
   branding has been verified and is being shown to users." Until then
   Google's sign-in page names the redirect address's domain, `auth0.com`,
   not the app. Google's check wants the home page to name the app as the
   consent screen does, to link to the privacy policy, and both to be on
   the verified domain.
   A later change to the Branding page, such as a new logo, is saved as a
   draft: Google's screen keeps the verified branding until the change is
   verified and published the same way.

### Emailed codes through Workspace's relay

1. The relay's setting, as step 1 of "Mail through Workspace's relay (item
   4)" below. It was left in place by slice D1.
2. Signed in as `no-reply@localguardai.com`, the owner makes an app password
   at `https://myaccount.google.com/apppasswords`.
3. In Auth0, **Branding** → **Email Provider** → **Use my own email
   provider** → **SMTP Provider**. From:
   `LocalGuard AI <no-reply@localguardai.com>`. Host:
   `smtp-relay.gmail.com`. Port: `587`. Username:
   `no-reply@localguardai.com`. Password: the app password, typed by the
   owner. Save, then **Send test email**. See: it arrives.
4. In Auth0, **Authentication** → **Passwordless** → **Email** →
   **Configure** → **From**: `LocalGuard AI <no-reply@localguardai.com>`.
   Save. This field is the code email's own sender and is not the
   provider's. Left at Auth0's default, an address at `auth0.com`, the
   relay refuses every code: the log shows `Failed Sending Notification`
   after each `Code/Link Sent`, with "550-5.7.0 Mail relay denied".
5. In the same dialog, **Subject**: `Your LocalGuard AI sign-in code`.
   **Body**: the whole of `deploy/auth0/code-email.html`, pasted over what
   is there. Save. The file is the copy we keep: change the wording there
   first, then paste it again. Both addresses in it are `hello@`.
   When it is opened the email fetches one thing, the logo beside the
   title: `email-logo.png` at this repo's root, which the landing site
   serves at `https://localguardai.com/email-logo.png`. It fetches no
   font and nothing from another company's servers. A mail app that
   blocks images shows the title without the logo. See the image at that
   address before pasting a body that names it.
6. The body says the code works for 3 minutes. So does the app's sign-in
   page (`codeMinutes` in `app/account/SignIn.tsx`), and the dialog's
   **OTP Expiry** is `180` seconds. Change one and the other two change
   with it.

See: a code asked for on the app's page arrives under that subject, and the
log has `Code/Link Sent` with no failure after it.

### The real test suite's own application

The real test suite (`tests/real/README.md`) signs in with a password and
comes back to `localhost`, neither of which the live application allows.
It has an application of its own in the same tenant, made on 2026-12-19:

1. **Applications** → **Create Application**. Name: `LocalGuard AI tests`.
   Type: **Regular Web Application**.
2. **URLs** → **Allowed Callback URLs**:
   `http://localhost:4173/api/v1/auth/callback` and the same on port 4184.
3. **Connections**: `Username-Password-Authentication`, `google-oauth2`
   and `email`, all on. A new application has them on already.
4. **Settings** → **Advanced Settings** → **Grant Types**: tick
   **Passwordless OTP**. Save.
5. The owner copies the application's client secret, on its
   **Credentials** tab, into the suite's settings file. The file's
   `OIDC_CLIENT_ID` is this application's id.

See: `REAL_PORT=4184 pnpm exec playwright test -c playwright.real.config.ts
--project=sign-in` passes, 2 tests.

Then, on the live application `LocalGuard AI`:

6. **URLs** → **Allowed Callback URLs**: remove both `localhost`
   addresses. Save. See: one address is left, the live one.
7. **Connections**: switch `Username-Password-Authentication` off. See:
   `google-oauth2` and `email` are on, and nothing else.

See: `https://app.localguardai.com/api/v1/auth/google` goes to Auth0's
`/authorize` and on to Google's own page, with no error.

The owners chose this over a second tenant. What it costs: the test user
sits among real users, the suite's sign-ins are in the live tenant's log
and count against its limits, and a check done by hand through the test
application sends a real email and uses the product's own Google client.

### Still as it was, and to change before the announcement

- The provider's test email landed in the recipient's spam folder, as slice
  D1's did.
- The Auth0 account is under one owner's personal address, not `ops@`.
  **Invite a Member**, in the tenant's menu, adds a second administrator.
- The tenant showed 15 days left of Auth0's trial of paid features. What
  the Free plan keeps when it ends was not found on Auth0's pages.

## The private bucket

```sh
bash deploy/gcp/bucket
```

Makes `gs://<BACKUP_BUCKET>` in `<REGION>`, with public access refused,
access set for the whole bucket and 7 days of soft delete, and lets the
service account read, write and delete in it. It prints the bucket's
settings. Running it again changes nothing.

## The model

On the machine that holds the model, with the `rclone` remote of
`deploy/cloudflare.md`:

```sh
bash deploy/models
```

It copies every file under `<the data folder>/models/published/` to
`<R2_BUCKET>` under `models/`, and the marker `models/only-in-r2.txt`. It
skips a file already there with the same content, stops on one with other
content, and deletes nothing. The data folder is `REDACTORATOR_DATA`, or
`~/redactorator-data/phase-6`. Run it before releasing an app that names a
new piece: the host fetches its own copy from `<MODEL_STORE_URL>` when the
release is placed, and the release is not placed if a piece is missing.
See, at the end: `Files under models/ in the bucket:`, the number of files
under the data folder's `models/published/` and one more, the marker; 90 in
slice D2, whose first upload took 18 minutes.

A second owner who uploads makes a write key of their own the same way
(`deploy/cloudflare.md`) and names their remote as `RCLONE_REMOTE` says.

## The first host

In this order (the design's section 10). An owner says yes before each
command that makes something in Google Cloud for the first time.

0. Before anything: the two record key pairs made and their public halves on
   `origin/main` (`server/README.md`, "The two real key pairs"), and the
   scripts of `deploy/` on `origin/main`, since `deploy/release` builds only
   a commit there. On the Auth0 tenant, the application's
   **Allowed Callback URLs** gain
   `https://app.localguardai.com/api/v1/auth/callback`; sign-in through the
   app's address fails without it.
1. The live tunnel in Cloudflare's dashboard, without its route yet
   (`deploy/cloudflare.md`); then `bash deploy/gcp/bucket`,
   `bash deploy/gcp/secrets` and each `--set`, `bash deploy/gcp/settings`,
   `bash deploy/gcp/host <HOST_NAME>`, `bash deploy/models`. In slice D2
   the host was made before the secrets' values and the settings, which
   works as well: nothing on it reads them until the release.
2. `bash deploy/release`. On a new host it installs, then places and
   switches; nothing runs, so it starts nothing.
3. On the host: `sudo redactorator-restore --new`, then
   `sudo redactorator-go-live`. The second prints `active` for
   `litestream`, `redactorator` and `cloudflared`.
4. In Cloudflare's dashboard, the tunnel's route (`deploy/cloudflare.md`).
   See: `https://app.localguardai.com/api/v1/account` answers 401 with
   `signed-out`, and `https://app.localguardai.com/api/v1/backups` answers
   200.
5. In Cloudflare's dashboard, the rules and switches on `app`
   (`deploy/cloudflare.md`, slice D3). Then `bash deploy/release --check`
   (below), which records the release as in use.

## A rebuilt host

When the host is lost, or to move it (the design's section 10). An owner,
or Claude with an owner present, who says yes before the delete. Nothing
changes at Cloudflare or Auth0: the tunnel's token, the secrets and the
settings stay in the project.

Before, if the old host still answers: `<APP_URL>/api/v1/backups` answers
200, which says Litestream's heartbeat came in the last 10 minutes, so every
change up to then was copied. The newest object under the
backup shows when the accounts file last changed; with nothing changing,
Litestream writes nothing, so it may be hours old:

```sh
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud storage ls -l -r "gs://<BACKUP_BUCKET>/accounts/**" \
  --project <PROJECT> | grep -v '^TOTAL' | sort -k2 | tail -3
```

Note an account that exists, and what `sudo redactorator-account show
<email>` prints for it on the host. Keep this section open where you can
read it: step 3 checks out an older commit, whose runbook may not have it.
Then:

1. `bash deploy/gcp/host <the old name> --delete`. `gcloud` names the
   machine and asks. Until this is done the next step refuses, so two
   Litestreams never copy to one backup.
2. Put a new name in `HOST_NAME` in `deploy/names.env` first, since the
   release, `deploy/gcp/settings` and `deploy/gcp/secrets --replace` reach
   the host by it; then `bash deploy/gcp/host <HOST_NAME>`.
3. Check out the commit recorded as in use (`redactorator-live-release`, as
   "The check through Cloudflare" shows; the first 12 hex digits), and run
   `pnpm install`, then `bash deploy/release`, with `--emergency` if the
   recorded id ends in `-emergency`. It installs, places and switches, starts nothing, and says
   the host has not gone live. Check out the branch you were on again once
   step 5 has passed, and run `pnpm install` there too.
4. On the host: `sudo redactorator-restore`. It brings the newest backup
   back and asks for an address: give the one noted before, and see the same
   account. Then `sudo redactorator-go-live`, which prints `active` three
   times.
5. `bash deploy/release --check`. It passes and records the release again.

Then: sign in through `<APP_URL>` as the account noted before. A sign-in
writes a `signed-in` event to the accounts file (`redactorator-account show`
lists it), and a new object appears under the backup within a minute.
`<APP_URL>/api/v1/backups` answers 200. The alerts opened while the host was
gone close by themselves once it answers. Both owners change `HOST_NAME` in
their own copy of `deploy/names.env`.

**Practised once** (slice D4, 2026-12-18 in UTC, the 19th in India), on the
live host, with the owner present and only the owners' test accounts on it.
Before: `/api/v1/backups` answered 200, the newest object was 5 minutes old,
and the release recorded was noted for step 3. As a trial of step 4, the
restore's own `litestream restore` was run on the old host into a temporary
folder, as the server's user: the file passed SQLite's `integrity_check` with
the live file's counts, and was removed. Each step as written, by Claude, the
owner saying yes to the delete; step 3's `pnpm install` was left out, since
the lockfile at the recorded commit was the same as at the branch's, and
step 4's address was given on the restore's input:

| Step | From | To | Took |
| --- | --- | --- | --- |
| 1. The old host deleted | 21:38:56 | 21:39:56 | 1 min 0 s |
| 2. `HOST_NAME` changed, the new host made | 21:40:03 | 21:40:40 | 37 s |
| 3. `deploy/release` of the recorded commit: build, copy, install, place with 86 pieces fetched, switch | 21:40:42 | 21:44:09 | 3 min 27 s |
| 4. `redactorator-restore`, then `redactorator-go-live` | 21:44:19 | 21:45:01 | 42 s |
| 5. `deploy/release --check`, passed and recorded | 21:45:43 | 21:46:21 | 38 s |
| **From the delete to the passing check** | 21:38:56 | 21:46:21 | **7 min 25 s** |

Well under the 6 hours of goal H10. It was fast because the commands were
ready and the `gcloud` sign-in fresh; a person starting cold adds the time to
sign in again and to read this section.

- The restore printed the noted account exactly as `show` had printed it on
  the old host: its id, `free`, never paid, no documents counted, and five
  events, newest a `signed-in` by Google.
- `go-live` printed `active` three times. On the restored file Litestream
  logged `detected database behind replica`, read the backup's last
  position, and went on numbering its copies from there.
- The owner signed in through the app's address as that account at
  21:50:29; the event was in the file and a new object under the backup at
  21:50:30. A second trial restore, of the backup as Litestream wrote it on
  the new host, matched the live file's counts and passed `integrity_check`.
- The app answered again at 21:45:01, about 6 minutes after the delete
  began. Within every 10 minutes some region's check passed, so no alert
  opened; an outage shorter than about 10 minutes opens none. The server's
  and the backups' checks each recorded failures from every region; the
  marker, which R2 serves, never failed. A
  rebuild that takes longer opens "The server answers" and
  "Backups are being copied", and they close once the new host answers.
- Nothing changed at Cloudflare or Auth0: the tunnel took the new host's
  connection with the same token.

## What is on the host

- `/opt/redactorator/releases/<id>/`: each release; `/opt/redactorator/current`
  links to the one in use. `<id>` is the commit's first 12 hex digits, with
  `-emergency` for an emergency release.
- `/var/lib/redactorator/accounts/accounts.sqlite`, mode `0600`, in a folder
  of mode `0700`, both the server's user's. Only `redactorator-restore` makes
  the folder.
- `/var/lib/redactorator/data/models/published/`: the host's copy of the
  model's pieces.
- `/etc/litestream.yml`; the three services in `/etc/systemd/system/`, each
  running its start script of the release in use (`host/start`, `host/start-litestream`, `host/start-tunnel`); the switch log,
  `/var/log/redactorator-switch.log`.
- The owner's commands, links into the release in use:
  `/usr/local/sbin/redactorator-restore`, `redactorator-go-live`, and
  `/usr/local/bin/redactorator-account`.

The start scripts read the settings and the secrets each time a service
starts; nothing of either is written to the disk but the record's key, in
the memory-only `/run/redactorator/`.

## The account command

On the host, as `server/README.md`, "The account command", gives it, with
`sudo redactorator-account` in place of `pnpm account`:

```sh
sudo redactorator-account show <email>
```

It runs the release in use's command as the server's user, with the
project's settings. It refuses on a host with no accounts folder.

## A release

The `production-release` agent (`.claude/agents/production-release.md`)
runs this part, "Going back" and the check, with the looks at the host and
the live address that follow a release, and reports. Ask Claude Code for a
release, or run the commands yourself:

With the commit to release checked out, on `origin/main`, after
`pnpm test` passed on it:

```sh
bash deploy/release
```

It refuses uncommitted changes, a commit not on `origin/main`, an
`app/account/keys.ts` with no key, and a commit from before `adf1f4b`. It
builds, makes the pack, copies it through the login proxy, and on the host
places it beside the release in use and switches; then it runs the check
(below) and, if it passes, records the release as in use. See:
`Switched from <the id left> to <the id>`, and the services it restarted if
running: the server when the built server, the driver, its start script or
its service file changed; Litestream when its start script, service file or
settings changed; the tunnel when its start script or service file changed;
all three when `host/common` changed. A release that changes none of these
restarts nothing. A tab that
was open shows "A new version is ready".

Then `The check passed. Recorded <id> as the release in use`.

If placing fails (little disk, a model piece the store lacks or that is
wrong), the release in use is untouched and the message says why. If the
check fails, the new release is in use but not recorded: put right what the
check names, or go back with `--to`.

## Going back

```sh
bash deploy/release --to <id>
```

Switches to a release the host holds, from the release's own `switch`.
Nothing is built or copied. The ids are the folders in
`/opt/redactorator/releases/`, and the switch log has each change. The asset
files of the release left are copied into the one entered, so a tab opened
during the release left still finds its files. It then checks and records
the release, as a release does.

## The emergency release

```sh
bash deploy/release --emergency
```

The same as a release, built with `--mode remove-worker`
(`server/README.md`, "The emergency release"), with the id
`<commit>-emergency`.

## The check through Cloudflare

```sh
bash deploy/release --check
```

Run by every release, `--to` and `--emergency` once the host has gone live
(`redactorator-go-live` enabled the server), and alone at any time; alone it builds and switches nothing, and
refuses nothing about the checkout. It shows that Cloudflare changes no byte
and no header the app relies on and keeps no copy it should not (the
design's section 5). Through the login proxy it reads the release in use and
asks the server on the host, at `127.0.0.1`, for `/`, every file at the top
of the built app, the smallest file under `/assets/` and `/api/v1/account`.
It asks for each twice through `<APP_URL>`, as a browser
would, and fails unless, each time:

- the status and the bytes are the server's;
- `Cache-Control`, `Content-Security-Policy`, `Cross-Origin-Opener-Policy`
  and `Cross-Origin-Embedder-Policy` have the server's values;
- there is no `Set-Cookie`, `NEL`, `Report-To` or `Speculation-Rules`;
- `cf-cache-status` is `DYNAMIC`, outside `/assets/`; the file under
  `/assets/` is `HIT` the second time.

It also asks twice for the marker, `/models/only-in-r2.txt`, which only the
model store holds: it must answer 200, `DYNAMIC`, with none of those four
headers.

Each failure is one line naming the path, what came through Cloudflare, and
the part of `deploy/cloudflare.md` to look at, or, when no answer came, the
tunnel and the server. A release with no file under `/assets/` fails it.
After a switch the server may be restarting: the check first waits up to a
minute for it to answer on the host. If it never answers, the check stops,
records nothing, and points to the server's log on the host
(`journalctl -u redactorator`). When it passes, the release in
use is recorded as the project's value `redactorator-live-release`: the
id of the release, so with `-emergency` after an emergency release. A
rebuilt host is given that commit, released with `--emergency` if the id
ends so (the design's section 10). See it:

```sh
CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud compute project-info describe --project <PROJECT> \
  --format="value(commonInstanceMetadata.items.redactorator-live-release)"
```

`gcloud` prints the project's address when it records the value
(`Updated [https://www.googleapis.com/compute/v1/projects/<PROJECT>]`); like
every real name, it is never copied into the repository.

On a host that has not gone live, nothing is checked or recorded and it
says so: run it again after `redactorator-go-live`. It cannot see an
extra request a browser makes; the switched-off list of
`deploy/cloudflare.md` stands for that.

## Changing a secret or a setting

```sh
bash deploy/gcp/secrets --replace <name>
```

Asks for the new value as `--set` does, destroys the earlier versions, and
restarts the service that uses the secret if it is running: the server for
the first three, the tunnel for `tunnel-token`. Replacing `session-secret`
signs everyone out.

For a setting, edit `deploy/settings.env` and run `bash deploy/gcp/settings`.
It restarts the server and Litestream if they are running.

**If the record's current signing key leaks** (the design's section 4), the
reserve pair takes over: `--replace record-private-key` with the reserve's
private file, then `RECORD_KEY_ID` set to the reserve's id in
`deploy/settings.env` and `bash deploy/gcp/settings`, at once, since the
server signs with the new key under the old id in between. A release then
removes the leaked public half from `app/account/keys.ts` and adds a new
reserve.

## The alerts

An owner, or Claude with an owner's yes, once for the project (the design's
section 9):

```sh
bash deploy/gcp/watch
```

It finds the email destination that exists for `<ALERT_EMAIL>` (in the
console, **Monitoring** → **Alerting** → **Edit notification channels**,
"Ops mailbox") and stops if there is none or more than one. It makes three
uptime checks, each asking `<APP_URL>` over HTTPS every 5 minutes from every
region Google offers, with 10 seconds to answer:

| Check and alert | Asks for | Passes when |
| --- | --- | --- |
| The server answers | `/api/v1/account`, with no cookie | 401, with `signed-out` in the answer |
| The model rule works | `/models/only-in-r2.txt`, the marker only R2 holds | 200, with `only in the model store` |
| Backups are being copied | `/api/v1/backups` | 200, with `copying`: Litestream's heartbeat reached the server in the last 10 minutes |

and an alert of the same name on each. An alert opens when no region's check
has passed for 10 minutes, two checks in a row, and emails `<ALERT_EMAIL>`;
it closes once a check passes again and emails again. Running it again
changes nothing that is there, and says so for each. It does not make or
change a budget: the spending alert is the owner's. See, at the end: the
three checks and the three alerts listed.

What each email means and what to do:

- **The server answers.** Cloudflare, the tunnel or the server stopped; the
  email cannot say which. On the host: `systemctl is-active redactorator
  cloudflared`, then `journalctl -u <service>`. Stopping the server also
  opens "Backups are being copied", since that answer comes from the server.
- **The model rule works.** The marker is not found, so Cloudflare's model
  rule no longer sends `/models/` to R2 and new downloads come from the host's
  copy. In Cloudflare's dashboard, **Rules** → **Cloud Connector**: the rule
  `app models to R2` is there and on (`deploy/cloudflare.md`).
- **Backups are being copied.** Litestream sent no heartbeat for 10 minutes:
  it stopped, or a change could not reach the bucket. On the host:
  `systemctl is-active litestream`, then `journalctl -u litestream`. Changes
  made meanwhile are copied once it runs again.

The results are in the console under **Monitoring** → **Uptime checks**, and
the open and closed alerts under **Monitoring** → **Alerting**.

**Each alert made to fire once** (slice D4, 2026-12-18 in UTC, the 19th in
India, which is 5½ hours ahead). "Opened" and "Closed" are Monitoring's own
times; the owner saw each opening and closing email reach `ops@` within a
minute or two of them, and did not note the exact minutes:

| Alert | The fault | Fault at | Alert opened | Fault to opening | Put back | Closed |
| --- | --- | --- | --- | --- | --- | --- |
| The model rule works | the rule switched off in Cloudflare's dashboard | 20:23:18, the first 404 | 20:35:43 | 12 min 25 s | 21:06 | 21:07:58 |
| Backups are being copied | `sudo systemctl stop litestream` on the host | 20:20:00 | 20:42:16 | 22 min 16 s | 21:07:21 | 21:10:07 |
| The server answers | `sudo systemctl stop redactorator` on the host | 21:14:11 | 21:26:14 | 12 min 3 s | 21:27:03 | 21:28:42 |

The first two ran at the same time. Litestream's took longer because the
server answers 200 for 10 minutes after the last heartbeat, and the alert
then waits 10 more. Stopping the server also opened "Backups are being
copied", at 21:26:14, closed at 21:30:24. While the model rule was off the
marker answered 404. The owner's first switch back on, at
about 21:00, did not take; the marker answered 200 again from 21:06.

## The stats panel

The sales funnel in one dashboard (`docs/designs/sales-funnel.md`). An owner
does steps 1 and 2 in Cloudflare's dashboard; the rest is an owner, or Claude
with an owner's yes.

1. **Web analytics** → `localguardai.com` → **Manage site** → **Enable with JS
   Snippet installation**. Never one of the two "Enable" choices above it: they
   add the script to every page Cloudflare carries, which is the app's and not
   the website's. The `token` in the script it shows goes in the website's
   pages. The site's tag, in the address of its analytics page
   (`siteTag~in=`), is `CLOUDFLARE_SITE_TAG`. Done on 2026-12-30.
2. **My Profile** → **API Tokens** → **Create Token**, with the one permission
   Account, Account Analytics, Read.
3. `deploy/gcp/secrets` makes the new secret, then
   `deploy/gcp/secrets --set cloudflare-analytics-token` stores the token.
4. `STATS_PANEL`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_SITE_TAG` in
   `deploy/settings.env`.
5. `deploy/gcp/panel`, which lets the host write metrics, makes the dashboard
   and prints its address. Running it again brings the dashboard to what the
   script says, so a change made in the console is lost.
6. A release, then `deploy/gcp/settings`, which restarts the server.

After a release that adds or renames a step, as the one with the visitors' five
steps does, an owner runs `deploy/gcp/panel` once more.

See: numbers on the panel within a few minutes. If not, `journalctl -u
redactorator | grep panel` says why. The visitors' steps
(`visitor-opened` to `visitor-signed-in`) stay at 0 until a release whose app sends them.
They count browsers, and anyone can send made-up ones, so a sudden jump is not
to be believed (`docs/designs/sales-funnel.md`).

## Once a month

An owner, on a day of their choosing:

- **New versions.** Look at the releases of Node 24 (`deb.nodesource.com`),
  Litestream (`github.com/benbjohnson/litestream/releases`) and
  `cloudflared` (`github.com/cloudflare/cloudflared/releases`) against the
  versions written at the top of `deploy/host/install`. Debian's own updates
  install by themselves and do not cover these three. `install` runs only on
  a new host, so a newer version is first a change to the version at the top
  of `deploy/host/install` (for Litestream and `cloudflared` with the
  SHA-256 their release page gives), in a pull request, which a rebuilt host
  then gets. On the live host, as root: for Node, `apt-get update && apt-get
  install -y nodejs=<the version>`, then `systemctl try-restart
  redactorator`; for the other two, the `.deb` downloaded from the address
  `install` names, checked with `sha256sum -c` against the new SHA-256,
  `dpkg -i` on it, then `systemctl try-restart` on `litestream` or
  `cloudflared`. If `dpkg` asks about `/etc/litestream.yml`, keep the
  installed one: it is ours (`deploy/host/litestream.yml`). Not yet done on the live host.
- **The check.** `bash deploy/release --check`, since Cloudflare adds
  features and none is checked between releases.
- **Cloudflare's usage.** In Cloudflare's dashboard, **R2**: the model's
  bucket stays inside the free 10 GB, and nothing on the account is billed.
- **The disk.** On the host, `df -h /`. `place` refuses a release with less
  than 5 GB free, and old releases and model pieces are never removed
  (issue 145, item 8).
- **The alerts.** In the console, **Monitoring** → **Uptime checks**: the
  three pass. Nothing else tests that an email would still arrive.

## The pack

A release travels as one file, `redactorator-<id>.tar.gz`, unpacked on the
host into the release's folder (design, section 7). `deploy/release` makes
it, with the host's scripts under `host/`; this is the recipe it follows,
proven by hand in slice D1. `deploy/host/install` installs Node as below, and
`deploy/host/place` the driver.

On the developer's machine, from a clean checkout of the commit. The build
takes the commit id as `VITE_BUILD`, which each version a user approves
records (docs/designs/phased-workbench.md, section 8):

```sh
VITE_BUILD=$(git rev-parse --short=12 HEAD) pnpm build
pnpm build:server
release=$(mktemp -d)
cp -R dist "$release/dist"
mkdir "$release/server" && cp -R server/.build/. "$release/server/"
cp -R deploy/host "$release/host"
git rev-parse --short=12 HEAD > "$release/COMMIT"
version=$(node -p 'require("./package.json").dependencies["better-sqlite3"]')
printf '{"name":"redactorator-release","private":true,"type":"module","dependencies":{"better-sqlite3":"%s"}}\n' \
  "$version" > "$release/package.json"
(cd "$release" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund)
COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata --uid 0 --gid 0 \
  -C "$release" -czf "redactorator-$(cat "$release/COMMIT").tar.gz" .
```

- `server/` holds `index.mjs`, `cli.mjs` and `assets/`, a part the two share.
  Every library but the SQLite driver is built into them.
- The lockfile names the driver and `node-addon-api`, which the driver lists.
  The repository's own `package.json` is not used.
- The `tar` options are macOS's (`bsdtar`); with GNU `tar` on Linux they are
  `--owner=0 --group=0 --no-xattrs`. They keep macOS's own file attributes
  and the developer's user out of the pack. Without them GNU `tar` on the
  host prints a warning for each file, and the files belong to the
  developer's user id.
- `place` takes only an id of 12 hex digits, with `-emergency` or not.

On the host, as root, Node first, from its publisher's package source:

```sh
install -d -m 0755 /etc/apt/keyrings
curl -fsSL -o /etc/apt/keyrings/nodesource.asc \
  https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key
printf 'Types: deb\nURIs: https://deb.nodesource.com/node_24.x\nSuites: nodistro\nComponents: main\nSigned-By: /etc/apt/keyrings/nodesource.asc\n' \
  > /etc/apt/sources.list.d/nodesource.sources
apt-get update && apt-get install -y nodejs
```

Debian's cloud image has no `gpg`, so the key is kept as the text file the
publisher serves, which `apt` reads as it is.

Then, on the host, as root, in the release's folder:

```sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
node -e 'new (require("better-sqlite3"))(":memory:")'
```

The driver ships a compiled part for each system inside its own package
(`prebuilds/linux-x64.node`), so nothing is compiled on the host and the host
needs no compiler. `--ignore-scripts` stops npm from trying to compile it
anyway. The second line fails if the driver does not load.

## The proof (slice D1)

Slice D1 tried each thing the design relies on, on a throwaway machine, and
removed what it made. Its results are in the design's "Found when building".
These are the commands it ran, so that the proof can be repeated. `<P>` is
`<PROJECT>`. Every `gcloud` command runs with
`CLOUDSDK_ACTIVE_CONFIG_NAME=localguard`, and the service account is set
first:

```sh
SA=<SERVICE_ACCOUNT>@<PROJECT>.iam.gserviceaccount.com
```

### The machine and the pack (items 1, 10)

```sh
bash deploy/gcp/host proof-1
bash deploy/gcp/host proof-2
gcloud compute scp redactorator-<id>.tar.gz proof-1:/tmp/ \
  --project <P> --zone <ZONE> --tunnel-through-iap
```

The second refuses, naming `proof-1`, which has the identity. Then, on
`proof-1`, Node as in "The pack", and the pack unpacked into
`/opt/proof/release` and its driver installed as there.

### A secret and a bucket (item 8)

```sh
gcloud secrets create proof-secret --project <P> --replication-policy=automatic
head -c 32 /dev/urandom | base64 | gcloud secrets versions add proof-secret --project <P> --data-file=-
gcloud secrets add-iam-policy-binding proof-secret --project <P> \
  --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --condition=None
gcloud storage buckets create gs://<P>-proof-backup --project <P> --location=<REGION> \
  --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=7d
gcloud storage buckets add-iam-policy-binding gs://<P>-proof-backup \
  --member="serviceAccount:$SA" --role=roles/storage.objectUser
```

On the host, as the server's user, with only `curl` and the metadata address:
a token from
`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token`,
given to `curl` on its input (`curl -K -`, a line `header = "Authorization:
Bearer …"`), then
`GET https://secretmanager.googleapis.com/v1/projects/<P>/secrets/proof-secret/versions/latest:access`
and an upload, a list and a delete under
`https://storage.googleapis.com/…/b/<P>-proof-backup/o`. Each answers 200 or
204. Listing every secret in the project answers 403.

To see that the machine's access matters, it was stopped and given Google's
default access, then the whole platform again:

```sh
gcloud compute instances stop proof-1 --project <P> --zone <ZONE>
gcloud compute instances set-service-account proof-1 --project <P> --zone <ZONE> \
  --service-account="$SA" --scopes=default
gcloud compute instances start proof-1 --project <P> --zone <ZONE>
```

The same three, with `--scopes=cloud-platform`, put the access back.
`set-service-account` without `--scopes` keeps the access the machine had.

### A value attached to the project

```sh
gcloud compute project-info add-metadata --project <P> \
  --metadata-from-file=redactorator-proof-settings=proof-settings.env
```

On the host, as the server's user:
`curl -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/project/attributes/redactorator-proof-settings`
prints the file. A value of 262,145 characters is refused: "maximum size
262144 character(s)".

### No accounts file before the restore (item 11)

On the host, with `/var/lib/redactorator/accounts` absent, as the server's
user and as root:

```sh
env HOST=127.0.0.1 PORT=8787 APP_DIR=… DATABASE_PATH=/var/lib/redactorator/accounts/accounts.sqlite … \
  node /opt/proof/release/server/index.mjs
DATABASE_PATH=/var/lib/redactorator/accounts/accounts.sqlite node /opt/proof/release/server/cli.mjs show nobody@example.com
litestream replicate -config <a file naming that path>
```

The first two stop with "Cannot open database because the directory does not
exist"; Litestream runs and creates nothing. A service with
`ConditionPathIsDirectory=/var/lib/redactorator/accounts` stays inactive on
`systemctl start` and on `systemctl try-restart`.

### Litestream and its alert (item 6)

Litestream 0.5.21 from its publisher's release, checked by its published
SHA-256:

```sh
curl -fsSLO https://github.com/benbjohnson/litestream/releases/download/v0.5.21/litestream-0.5.21-linux-x86_64.deb
echo "af7f16bf7d5783e464c4d52375c46081ad0b91dd69430f2defeae30fb96c26fd  litestream-0.5.21-linux-x86_64.deb" | sha256sum -c
dpkg -i litestream-0.5.21-linux-x86_64.deb
```

`/etc/litestream.yml`:

```yaml
dbs:
  - path: /var/lib/redactorator/accounts/accounts.sqlite
    replica:
      url: gs://<P>-proof-backup/accounts
snapshot:
  interval: 1h
  retention: 168h
```

The package's own service, with a drop-in that sets `User=redactorator`,
`RestartSec=10` and the folder condition. It needs no key: it uses the host's
identity.

The alert, made with Monitoring's REST address (`POST
https://monitoring.googleapis.com/v3/projects/<P>/alertPolicies`), since
slice D1 found `gcloud` making alert policies only in its alpha and beta
commands (slice D4 found them outside those in `gcloud` 580): a
`conditionAbsent` of `7200s` on

```text
resource.type="gcs_bucket" AND resource.labels.bucket_name="<P>-proof-backup"
AND metric.type="storage.googleapis.com/api/request_count"
AND metric.labels.method="WriteObject" AND metric.labels.response_code="OK"
```

aligned with `ALIGN_SUM` over `300s` and summed, sent to the existing email
destination for `ops@localguardai.com`. With no account changing, Litestream
wrote nothing after the compaction at the first full hour, and the alert
opened 2 hours 11 minutes after that write and emailed `ops@`. The design
replaced it with Litestream's heartbeat (below).

**Litestream's heartbeat.** Added to `/etc/litestream.yml` for the test, with
a listener on the host that writes the time of each request to a file:

```yaml
heartbeat-url: http://127.0.0.1:9999/ping
heartbeat-interval: 1m
```

Idle, it asked every minute. To see it stop, a line
`127.0.0.9 storage.googleapis.com` was added to `/etc/hosts` and one row
written to the accounts file: the pings stopped while Litestream logged
`monitor error … write ltx file`, and started again by themselves within a
minute of the line being removed. With the bucket blocked and nothing
changing, the pings went on: the heartbeat says that nothing is left
uncopied.

### The system's updates (items 7, 12)

Debian's cloud image comes with unattended upgrades switched on, for Debian's
own sources only. To see whether Node is among them, Node was put one version
back and the updates run by hand:

```sh
apt-get install -y --allow-downgrades nodejs=<the version before>
unattended-upgrade -v
```

Memory was sampled every half second with `free -m` during the driver's
install and the updates.

### The tunnel's token (item 9)

First the secret, with no value, granted to the service account as
`proof-secret` was:

```sh
gcloud secrets create proof-tunnel-token --project <P> --replication-policy=automatic
gcloud secrets add-iam-policy-binding proof-tunnel-token --project <P> \
  --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor --condition=None
```

Then an owner, in their own terminal, after making the tunnel in
Cloudflare's dashboard (`deploy/cloudflare.md`). The token is typed or pasted
at a prompt that does not show it, and goes nowhere else:

```sh
bash -c 'read -rs -p "Tunnel token: " token && printf %s "$token" |
  CLOUDSDK_ACTIVE_CONFIG_NAME=localguard gcloud secrets versions add proof-tunnel-token \
  --project <P> --data-file=-'
```

`bash -c` keeps `read -p` working when the terminal's shell is zsh, where
`-p` means something else.

Then on the host, a throwaway start script did what D2's will: it read the
token from Secret Manager with the metadata token and `curl`, put it in
`TUNNEL_TOKEN`, and ran `cloudflared --no-autoupdate tunnel run` as its own
user. `cloudflared` 2026.12.2 came from its publisher's release, checked by
the SHA-256 the release page gives, as Litestream's was. Four connections
registered and the tunnel read Healthy.

### Cloudflare in front (items 2, 5)

A new name is not in a developer's resolver at once; `curl --resolve
proof.localguardai.com:443:<an address Cloudflare gives for it>` reaches it
anyway. Each path was asked for three times through Cloudflare, reading
`cf-cache-status`, `Cache-Control`, `Age`, `Set-Cookie`, `NEL`, `Report-To`
and `Speculation-Rules`, and the SHA-256 of each top-level file and one asset
was compared with the same file asked of the server on the host at
`127.0.0.1`: every one matched. `deploy/cloudflare.md` has the markings found.

The marker and one piece were uploaded through the bucket's page in the
dashboard, since the R2 key waits for D2. The marker came back through
`https://proof.localguardai.com/models/only-in-r2.txt`, the piece through the
same name and through `https://models.localguardai.com/`, with its SHA-256
as `model-files.json` gives it.

### The uptime check (item 3)

```sh
gcloud monitoring uptime create "D1 proof (throwaway): signed-out answer" --project <P> \
  --resource-type=uptime-url --resource-labels=host=proof.localguardai.com,project_id=<P> \
  --protocol=https --path=/api/v1/account --request-method=get --validate-ssl=true \
  --status-codes=401 --matcher-content=signed-out --matcher-type=contains-string \
  --period=5 --timeout=10
```

Its results are the metric `monitoring.googleapis.com/uptime_check/check_passed`:
true from all six regions.

### Mail through Workspace's relay (item 4)

The owner, in the Workspace admin console, as an administrator:

1. **Apps** → **Google Workspace** → **Gmail** → **Routing** → **SMTP relay
   service** → **Configure**. Name: `Auth0`. Allowed senders: **Only
   addresses in my domains**. Authentication: **Require SMTP
   Authentication** on, **Only accept mail from the specified IP addresses**
   off. Encryption: **Require TLS encryption** on. Save. See: the setting
   listed; it can take up to an hour to apply.

Signed in as `no-reply@localguardai.com`:

2. `https://myaccount.google.com/apppasswords`: make an app password named
   `Auth0 development`. See: 16 letters, shown once. They go only into
   Auth0's form in the next step.

In Auth0's dashboard, on the development tenant:

3. Note how **Branding** → **Email Provider** is set now, to put it back.
4. **Use my own email provider** → **SMTP**. From:
   `no-reply@localguardai.com`. Host: `smtp-relay.gmail.com`. Port: `587`.
   Username: `no-reply@localguardai.com`. Password: the app password. Save,
   then **Send test email** to an owner's own address. See: it arrives, and
   in Gmail's **Show original** SPF, DKIM and DMARC each read PASS.
5. Put the setting of step 3 back, and delete the app password. The relay
   setting of step 1 stays: the production tenant sends through it.

In slice D1 the mail arrived with SPF, DKIM and DMARC all PASS, in the
recipient's spam folder.

### Removing it

```sh
bash deploy/gcp/host proof-1 --delete
gcloud secrets delete proof-secret --project <P>
gcloud secrets delete proof-tunnel-token --project <P>
gcloud storage rm -r gs://<P>-proof-backup --project <P>
gcloud compute project-info remove-metadata --project <P> --keys=redactorator-proof-settings
gcloud monitoring uptime delete <the check's id> --project <P>
```

and a `DELETE` of the alert policy at Monitoring's REST address; then the
Cloudflare steps of `deploy/cloudflare.md`, "Removing the throwaway set-up".
What is left, listed with `gcloud compute instances list`, `disks list`,
`storage buckets list`, `secrets list`, `monitoring uptime list-configs`, the
alert policies, the project's metadata keys, `networks list`,
`firewall-rules list` and `iam service-accounts list`: no machine, disk,
bucket, secret, check, alert or metadata key; the network, its one firewall
rule, the host's service account, and Google's default Compute service
account, which switching on Compute Engine made and which has no role.
