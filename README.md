# appcontainer

AEM Assets Dashboard deployed as an Adobe App Builder hosted SPA. Launches from
Unified Shell (CM stage: `https://experience-stage.adobe.com`). All AEM API
calls are made from the browser with an IMS token supplied by the shell.

The UI was migrated from `experiments/2026/assets_extension` — see
`web-src/src/scripts/` for the vanilla ES-module source.

## Local dev

```sh
npm install
aio app run          # parcel on https://localhost:9080
```

Running outside Unified Shell: the app boots standalone and falls back to mock
mode. Open the ⚙ config panel to paste an IMS token + API key to hit a real
AEM author instance.

Running inside Unified Shell (recommended for live-mode verification):

1. Open `https://experience-stage.adobe.com/?devMode=true`
2. Add a custom app pointing at `https://localhost:9080`
3. Accept the self-signed cert
4. Shell forwards the IMS token automatically

## Deploy

Push to `main` → `.github/workflows/deploy_stage.yml` runs `aio app deploy
--no-publish` using the `*_STAGE` org secrets. Static files land at
`https://4136664-appcontainer-stage.adobeio-static.net/`. Register that URL as
a custom app in Experience Cloud to surface it in the author instance shell.

GitHub release → `deploy_prod.yml` (uses `*_PROD` secrets).

## Configuration

- `app.config.yaml` — hosts only the `web-src` bundle; no runtime actions.
- `.aio` — project metadata (do not commit; already gitignored).
- `.env` — runtime credentials (do not commit).
