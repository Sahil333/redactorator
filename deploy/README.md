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
set-up, the pack, and the proof. Later slices add the first host, releases,
the model, secrets and settings, the check, the alerts and the rebuild.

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

## The pack

A release travels as one file, `redactorator-<id>.tar.gz`, unpacked on the
host into the release's folder (design, section 7). D2's `deploy/release`
makes it; this is the recipe it follows, proven by hand in slice D1.

On the developer's machine, from a clean checkout of the commit:

```sh
pnpm build
pnpm build:server
release=$(mktemp -d)
cp -R dist "$release/dist"
mkdir "$release/server" && cp -R server/.build/. "$release/server/"
git rev-parse --short HEAD > "$release/COMMIT"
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
  and the developer's user out of the pack. Without them GNU `tar` on the host prints a warning a file
  and the files belong to the developer's user id.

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
`gcloud` makes alert policies only in its alpha and beta commands: a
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
