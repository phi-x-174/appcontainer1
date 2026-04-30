# appcontainer

AEM Assets Dashboard deployed as an Adobe App Builder hosted SPA. Launches from
Unified Shell (CM stage: `https://experience-stage.adobe.com`). All AEM API
calls are made from the browser with an IMS token supplied by the shell.

The UI was migrated from `experiments/2026/assets_extension` — see
`src/scripts/` for the vanilla ES-module source. No bundler, no transpilation:
the contents of `./src/` are shipped as-is (EDS-style zero-build).

## Local dev

Serve `./src/` with any static file server on `https://localhost:9080` (self-
signed cert is fine). There is no `npm install` step for running locally —
the app has no runtime JS dependencies.

Running outside Unified Shell: the app boots standalone and falls back to mock
mode. Open the ⚙ config panel to paste an IMS token + API key to hit a real
AEM author instance.

Running inside Unified Shell (recommended for live-mode verification):

1. Open `https://experience-stage.adobe.com/?devMode=true`
2. Add a custom app pointing at `https://localhost:9080`
3. Accept the self-signed cert
4. Shell forwards the IMS token automatically

## Deploy

Deployment uses `scripts/register_extension.py` — a pure-stdlib Python
replacement for `aio app deploy`. It does exactly what `aio` does for a
static excshell SPA (TVM → S3 upload → `/endpoints` registration) with
**zero third-party dependencies**. See `docs/DEPLOYMENT.md` for the full
breakdown.

```sh
# One-shot deploy of ./src to the workspace described in the creds JSON:
scripts/register_extension.py --creds secrets/<workspace>.json --env stage deploy
```

Static files land at `https://<namespace>.stage.adobeio-static.net/` (stage
TVM) or `https://<namespace>.adobeio-static.net/` (prod TVM). Register that
URL as a custom app in Experience Cloud to surface it in the author instance
shell.

### Why no `aio`

`aio app deploy` pulls ~1000 transitive npm packages, and the resulting CVE
surface was not acceptable for a project that ships a single `index.html`
plus a handful of ES modules. `register_extension.py` hand-rolls the four
things `aio` actually does (TVM credential exchange, S3 SigV4 upload,
Developer Console `/endpoints` PUT, AppRegistry status read-back) using
only the Python standard library: `urllib`, `hmac`, `hashlib`,
`xml.etree`, `mimetypes`. See the module docstring in
`scripts/register_extension.py` for the subtleties (stage vs prod TVM,
`Production`-only catalog listing, `error_code 942`, etc.).

The GitHub Actions workflows (`.github/workflows/deploy_{stage,prod}.yml`)
still use `adobe/aio-apps-action` for now — migrating CI to call
`register_extension.py` directly is the next step.

## Configuration

- `app.config.yaml` — hosts only the `src` bundle; no runtime actions.
- `.aio` — project metadata (do not commit; already gitignored).
- `.env` — runtime credentials (do not commit).
- `secrets/` — Console "Download All" JSON files (gitignored).
