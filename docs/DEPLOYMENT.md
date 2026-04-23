# Deploying with `scripts/register_extension.py`

A pure-stdlib Python replacement for `aio app deploy`. No npm, no
`@adobe/aio-*` dependencies at deploy time — the only runtime inputs are
Python 3.9+ and a Developer Console credentials JSON.

## Why this exists

`aio app deploy` pulls ~1000 transitive npm packages. This script
reimplements the four things `aio` actually does during a static-SPA deploy:

1. Exchanges the workspace's OpenWhisk (Runtime) auth key for temporary AWS
   credentials via Adobe's Token Vending Machine (TVM).
2. Uploads the static web root to the namespace-scoped prefix in the
   adobeio-static S3 bucket (ListObjects → DeleteObjects → PutObject).
3. Registers the excshell extension point against the workspace by `PUT`ing
   to the Developer Console `/endpoints` resource (which has the server-side
   side-effect of creating a `PENDING` entry in AppRegistry, **only** for
   workspaces named literally `Production`).
4. Optional read-back of AppRegistry approval state.

This project is set up for **EDS-style zero-build deployment** — the app
under `./src` is shipped as-is, no bundler, no transpilation, no hashed
filenames. `deploy` defaults to `--web-dist src`.

## Prerequisites

1. **Python 3.9+** on PATH. Stdlib only — no `pip install`.
2. **Credentials JSON** from the Console workspace:
   Developer Console → your project → workspace → **Download All**. Save it
   somewhere gitignored (this repo uses `secrets/`, already in `.gitignore`).
3. The workspace must have both of these attached in Console:
   - **OAuth Server-to-Server** credential subscribed to **I/O Management API**
     (for the endpoint registration call).
   - **Runtime** namespace (**Add service → Runtime**). The script checks
     this and exits with a clear message if the creds JSON's
     `runtime.namespaces[0]` is empty.
4. A static `./src/` tree with `index.html` at its root. No build step.

## Subcommands

Global options (required for all subcommands):

- `--creds PATH` — path to the workspace JSON.
- `--env {prod,stage}` — Adobe Developer Console environment (default
  `prod`). This controls IMS host and Console API host. **It does not
  control which S3 bucket / static host gets used** — see `--tvm` on
  `deploy`.

### `env` — print `export` lines

For manual aio invocations or to inspect what the script will use. The
output is shell-safe (`shlex.quote`'d).

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Production.json --env stage env
```

### `status` — check AppRegistry approval state

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Production.json --env stage status
```

Hits `appregistry[-stage].adobe.io/myxchng/v1/org/{imsOrg}/xtn/{ext}` and
prints the current `status`, `appId`, registered `href`, and where to
review approvals. `status=PUBLISHED` means the app is approved and
catalog-listable; `PENDING` means waiting for org-admin approval;
`DRAFT` / `REJECTED` / `RETRACTED` means `/endpoints` PUTs are writable
again but the app won't appear in the catalog.

Exits non-zero if the app is not yet approved, so it's usable in CI gates.

### `register` — only register an endpoint URL

PUTs a single entry into the workspace's `/endpoints` resource without
uploading anything. Use when the SPA is hosted elsewhere and you only
want to tell Experience Cloud where to find it.

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Production.json --env stage \
    register \
    --url https://development-302336-app1.adobeio-static.net/index.html \
    --dry-run
```

Options: `--url` (required), `--ext` (default `dx/excshell/1`),
`--op` (default `view`), `--dry-run`.

### `deploy` — upload + register (recommended)

End-to-end equivalent of `aio app deploy --no-publish`, without the build.

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Production.json --env stage \
    deploy --tvm prod
```

Options:

- `--web-dist PATH` (default `src`) — static web root to upload. Skips
  `.DS_Store`, `Thumbs.db`, `.git`, `*.swp`, `*~`.
- `--tvm {prod,stage}` — explicit TVM override. Defaults to the value of
  `--env`. **This is orthogonal to `--env`** — see below.
- `--ext`, `--op` — extension point and operation names.

Output is a five-step progress log ending with the registered URL:

```
[1/5] TVM: fetching temp AWS creds for namespace <ns> (tvm=prod)
      bucket=adobeio-prod-cna  expires=…
[2/5] S3: listing existing objects under <ns>/
[3/5] S3: deleting N old object(s)
[4/5] S3: uploading M file(s) from ./src
[5/5] Console: registering extension dx/excshell/1 → https://<ns>.adobeio-static.net/index.html
```

## `--tvm` vs `--env` (important)

The Developer Console env (`--env`) and the runtime TVM env (`--tvm`) are
**independent dimensions**:

| TVM env   | Bucket               | Served at                                      |
|-----------|----------------------|------------------------------------------------|
| `prod`    | `adobeio-prod-cna`   | `https://<ns>.adobeio-static.net/`             |
| `stage`   | `adobe-cna`          | `https://<ns>.stage.adobeio-static.net/`       |

A workspace created under stage Developer Console can have its runtime
bucket on either TVM. The creds JSON's `workspace.app_url` is the
authoritative record of which one — inspect it before your first deploy.

This repo's workspace `App1-302336-Production` is a stage-Console
workspace but its runtime is on **prod TVM**. Deploys must use
`--env stage --tvm prod`. `aio app deploy` figures this out from
internal workspace metadata; this script requires you to state it.

The registered endpoint URL is derived from `--tvm`, so it always matches
the bucket the upload went to. Registering a URL on a different host from
where the bundle was uploaded is the #1 reason an approved app still
"doesn't update" after deploy.

## Troubleshooting

**`HTTP 400 error_code 942: "App in DRAFT|REJECTED|RETRACTED status can
only be updated"`** — the app has a PUBLISHED (or PENDING / SUBMITTED)
AppRegistry entry and `/endpoints` PUTs are locked. The S3 upload still
succeeded; only the registration step failed. The script catches this
and prints a friendly message with the Exchange admin URL. To change the
registered URL you must retract the app in Exchange (→ RETRACTED) first.

**Deploy succeeded but the Shell loads the old bundle** — likely a
TVM/URL mismatch. Run `status` and compare the `view:` URL against what
your browser DevTools Network tab shows for the iframe's `index.html`
`Host`. If they differ, the last `/endpoints` PUT wrote the wrong host;
redeploy with the correct `--tvm` and (if the app is PUBLISHED) retract
and resubmit to refresh the AppRegistry `href`.

**`Workspace has no Runtime namespace…`** — the creds JSON's
`project.workspace.details.runtime.namespaces` is `[]`. In Console,
**Add service → Runtime**, re-download.

**`HTTP 403 on GET …/endpoints`** — the OAuth S2S credential isn't
subscribed to the **I/O Management API**. Add it in Console, re-download.

**`IMS 400 invalid_client` on stage creds** — you passed `--env prod` to a
stage-Console credential. `--env` picks the Adobe IMS environment, not a
workspace-name marker. Stage-Console credentials always want `--env stage`
regardless of whether the workspace is named `Production`.

## What this script does NOT do

- Build the bundle. The default layout ships `./src` as-is.
- Deploy runtime actions. This project has none.
- Set per-file `Cache-Control` headers (matches aio for configs without
  `htmlCacheDuration`).
- Invalidate CloudFront. `aio` doesn't either — the CDN refreshes via TTL.
- Automate the `PENDING → PUBLISHED` transition. That's manual in Exchange
  admin (`https://stage.exchange.adobe.com/` / `https://exchange.adobe.com/`);
  no public write API exists.

## Implementation notes

- **TVM**: `GET https://firefly-tvm(-stage).adobe.io/aws/s3/<ns>`, Basic auth
  of the OW namespace key, `x-Api-Key: firefly-aio-tvm`. Returns temp AWS
  creds + `params.Bucket`.
- **SigV4**: hand-rolled in `sigv4_request()`. Verified against AWS test
  vectors during development.
- **S3 ops**: `ListObjectsV2`, `DeleteObjects` (bulk XML), `PutObject`.
  Virtual-hosted style URLs. Region pinned to `us-east-1`.
- **Console API**: `GET`/`PUT /console/organizations/{org}/projects/{p}/
  workspaces/{w}/endpoints`, Bearer from `POST /ims/token/v3`
  (client_credentials grant), `x-api-key: aio-cli-console-auth[-stage]`
  (matches aio exactly — required so the Production-workspace →
  AppRegistry side-effect fires).
- **AppRegistry read**: `GET appregistry[-stage].adobe.io/myxchng/v1/org/
  {imsOrg}/xtn/{ext}?auth=true&workspace={workspaceName}`. Same Bearer +
  `x-api-key`. Response `status: "PUBLISHED"` means approved.

See `docs/APP_BUILDER_CATALOG.md` for the broader picture of how all the
datastores (endpoints / AppRegistry / Exchange) fit together.
