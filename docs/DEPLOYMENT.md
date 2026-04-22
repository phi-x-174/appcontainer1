# Deploying with `scripts/register_extension.py`

A pure-stdlib Python replacement for `aio app deploy --no-publish`. No npm,
no `@adobe/aio-*` dependencies at deploy time — the only runtime inputs are
Python 3.9+ and a Developer Console credentials JSON.

## Why this exists

`aio app deploy` pulls ~1060 transitive npm packages. This script
reimplements the three things `aio` actually does during a static-SPA deploy:

1. Exchanges the workspace's OpenWhisk (Runtime) auth key for temporary AWS
   credentials via Adobe's Token Vending Machine.
2. Uploads `dist/dx-excshell-1/web-prod/` to the scoped prefix in
   `*.adobeio-static.net`'s S3 bucket (ListObjects → DeleteObjects → PutObject).
3. Registers the excshell extension point against the workspace by `PUT`ing
   to the I/O Management API's `/endpoints` resource.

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
4. A local build: the script uploads, it does not build. Produce
   `dist/dx-excshell-1/web-prod/` however you like. Options:
   - `aio app build` (uses parcel, pulls the npm deps you're avoiding at
     deploy time but still lighter than a full deploy).
   - Any equivalent bundler — `esbuild`, `parcel` directly, a `Makefile`. The
     script doesn't care how the bundle was produced, only that `index.html`
     sits at the root of the directory you point it at.

## Subcommands

Global options (required for all subcommands):

- `--creds PATH` — path to the workspace JSON.
- `--env {prod,stage}` — Adobe environment (default `prod`). This project
  uses `stage`.

### `env` — print `export` lines

For manual aio invocations or to inspect what the script will use. The
output is shell-safe (values are `shlex.quote`'d).

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Stage.json --env stage env
```

Example output:

```
export AIO_runtime_namespace=302336-app1-stage
export AIO_runtime_auth='<ow-uuid:ow-key>'
export AIO_CLIENT_ID=6742c376be21486bbe22a6cf4063376f
export AIO_CLIENT_SECRET='s8e-…'
export AIO_IMS_ORG_ID=2C5921CD69C6458D0A49420F@AdobeOrg
export AIO_CONSOLE_ORG_ID=302336
export AIO_PROJECT_ID=4566206088344893848
export AIO_WORKSPACE_ID=4566206088344898120
export AIO_ENV=stage
```

Source it with `eval "$(…)"` if you want the values in your current shell.

### `register` — only register an endpoint URL

PUTs a single entry into the workspace's `/endpoints` resource without
uploading anything. Use when the SPA is hosted elsewhere (e.g. a static CDN
you already manage) and you only want to tell Experience Cloud where to find
it.

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Stage.json --env stage \
    register \
    --url https://development-302336-app1-stage.adobeio-static.net/index.html \
    --dry-run
```

Options:

- `--url` (required) — public URL of `index.html`.
- `--ext` (default `dx/excshell/1`) — extension point name.
- `--op` (default `view`) — operation name; for excshell it's always `view`.
- `--dry-run` — print the merged payload without sending the PUT.

The script reads the current endpoints first and merges; other extension
points on the same workspace are preserved.

### `deploy` — upload + register (recommended)

End-to-end equivalent of `aio app deploy --no-publish`.

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Stage.json --env stage \
    deploy
```

Options:

- `--web-dist PATH` (default `dist/dx-excshell-1/web-prod`) — bundle to upload.
- `--ext`, `--op` — as above.

Output is a five-step progress log:

```
[1/5] TVM: fetching temp AWS creds for namespace 302336-app1-stage
      bucket=firefly-adobeio-static-stage  expires=2026-04-22T…
[2/5] S3: listing existing objects under 302336-app1-stage/
[3/5] S3: deleting N old object(s)
[4/5] S3: uploading M file(s) from …/dist/dx-excshell-1/web-prod
[5/5] Console: registering extension dx/excshell/1 → https://…/index.html
```

After a successful run, the app is reachable at
`https://<ns>.adobeio-static.net/index.html` and the extension is registered
against the workspace; the Experience Cloud custom-apps UI
(`https://experience-stage.adobe.com/?devMode=true#/custom-apps/`) will show
a launchable tile for the configured IMS org.

## Troubleshooting

**`Workspace has no Runtime namespace…`** — the creds JSON's
`project.workspace.details.runtime.namespaces` is `[]`. In Console, go to
the workspace → **Add service → Runtime**. Then click **Download All** again
to refresh the JSON; the `runtime.namespaces[0].auth` field must be populated.

**`HTTP 403 on GET …/endpoints`** — the OAuth S2S credential isn't
subscribed to the **I/O Management API**. Add it in Console, re-download.

**`HTTP 403 on PUT …amazonaws.com/…`** — the TVM returned creds scoped to a
different prefix than the namespace. Usually means the workspace JSON is
stale — re-download and try again. Token lifetime is ~10 minutes; long
debugging sessions need a fresh run.

**Tile doesn't appear in Experience Cloud** — verify with:

```sh
python3 scripts/register_extension.py \
    --creds secrets/App1-302336-Stage.json --env stage \
    register --url placeholder --dry-run
```

The `[1/2]` step prints the current endpoints. If `dx/excshell/1` is there
with the expected href, registration worked; visibility is governed by IMS
org membership and product-profile assignment, not by the registration.

## What this script does NOT do

- Build the bundle (run `aio app build` or your bundler of choice first).
- Deploy runtime actions. This project has none; if you add any, you'd need
  to extend the script or fall back to `aio app deploy` for that step.
- Set per-file `Cache-Control` headers. `aio` only sets them when
  `htmlCacheDuration` et al. are declared in `app.config.yaml`; this
  project's config doesn't declare them, so behaviour matches.
- Submit the app for public/org-wide approval in the App Builder Catalog
  (that's the `--publish` flow: a separate set of `/xr/api/v1/app` endpoints
  plus a manual admin approval step, not implemented here).
- Invalidate any CDN cache. `aio` doesn't either — adobeio-static picks up
  changes via short-TTL CDN refresh.

## Implementation notes

- **TVM host**: `https://firefly-tvm(-stage).adobe.io/aws/s3/<namespace>`;
  auth = HTTP Basic of the OW namespace key; `x-Api-Key: firefly-aio-tvm`.
- **SigV4**: hand-rolled in `sigv4_request()`. Verified against an AWS test
  vector (`AKIDEXAMPLE` / `wJalrXUtnFEMI…`) during development.
- **S3 ops used**: `ListObjectsV2`, `DeleteObjects` (bulk XML), `PutObject`.
  Virtual-hosted style URLs. Region is pinned to `us-east-1` (the TVM
  response doesn't include region; `aio-lib-web` also hardcodes this).
- **Console API**: `GET`/`PUT
  /console/organizations/{org}/projects/{project}/workspaces/{workspace}/endpoints`
  with a Bearer access token from `POST /ims/token/v3` (client credentials
  grant) plus the `x-api-key` header set to the same Client ID.

All three flows are in a single ~350-line file, `scripts/register_extension.py`.
