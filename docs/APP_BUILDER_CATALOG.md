# How an App Builder app becomes visible in the Experience Cloud catalog

Findings from reverse-engineering `aio app deploy --publish` and the
Experience Cloud App Builder Catalog, captured so we don't have to re-derive
them.

## The short version

Three datastores are involved, in this order:

1. **Developer Console `/endpoints`** — the workspace-scoped map of
   registered extension points. Written by `PUT /console/organizations/{org}/projects/{p}/workspaces/{w}/endpoints`.
2. **AppRegistry** (`appregistry[-stage].adobe.io/myxchng/v1/...`) — the
   org-scoped registry the Experience Cloud catalog reads from. **Written
   server-side as a side-effect of the PUT above, but only when the target
   workspace is named exactly `Production`.** No public write API.
3. **Exchange admin** (`exchange[-stage].adobe.com/manage/apps/ec/ABD/list/private`)
   — where an org admin flips an AppRegistry entry from `PENDING` to
   `APPROVED`. The catalog only lists `APPROVED` entries.

All three must be populated for a tile to appear. Missing any one produces
the "No Apps available — You haven't been assigned access to any apps yet"
empty state, regardless of IMS role.

## What `aio app deploy --publish` actually does

Despite the name, it makes **exactly one HTTP call related to publishing**:

```
PUT https://developers[-stage].adobe.io/console/organizations/{orgId}/projects/{projectId}/workspaces/{workspaceId}/endpoints
Authorization: Bearer <ims-token>
x-api-key: aio-cli-console-auth[-stage]
Content-Type: application/json

{
  "endpoints": {
    "dx/excshell/1": {
      "view": [{
        "href": "https://<ns>.adobeio-static.net/index.html",
        "metadata": {
          "services": [{"name": "...", "code": "..."}, ...],
          "profile": {
            "client_id": "firefly-app",
            "scope": "ab.manage,additional_info.job_function,additional_info.projectedProductContext,additional_info.roles,additional_info,AdobeID,adobeio_api,adobeio.appregistry.read,audiencemanager_api,creative_cloud,mps,openid,read_organizations,read_pc.acp,read_pc.dma_tartan,read_pc,session"
          }
        }
      }]
    }
  }
}
```

That's it. It does **not**:
- call AppRegistry (`myxchng/...`) directly
- prompt for `name` / `title` / `description` / `icon` / `supportEmail` / `notes`
- read any of those from `.aio` or `app.config.yaml`
- upload an icon

AppRegistry's `name`, `title`, `description`, `icon`, and `publisher` are
populated by the **Developer Console backend** from the project's own
metadata — set in the Console UI at project creation time, not via CLI.

Source: `adobe/aio-cli-plugin-app` — `src/commands/app/deploy.js`
(`publishExtensionPoints`), `src/lib/app-helper.js`
(`buildExcShellViewExtensionMetadata`), and `aio-lib-console`
`updateEndPointsInWorkspace`.

## The "Production workspace" rule

The side-effect that writes to AppRegistry is gated on **workspace name ==
`Production`** (the auto-created, reserved workspace). A PUT to any other
workspace — including one named `Stage` — succeeds, but silently skips the
AppRegistry side-effect. You'll see:

- `GET /console/.../endpoints` → returns your payload (confirms the PUT worked)
- `GET https://appregistry-stage.adobe.io/myxchng/v1/org/{imsOrg}/xtn/dx/excshell/1?auth=true` → `[]`
- Catalog at `experience-stage.adobe.com/#/custom-apps/` → "No Apps available"

This is not documented anywhere we could find — it's a backend behaviour
inferred by observation. The Developer Console UI reinforces it: the
**"Submit for approval"** button (when it exists in the UI) only appears on
the Production workspace. See
https://developer.adobe.com/app-builder/docs/get_started/app_builder_get_started/publish-app
("navigate to the **Production** workspace and select Submit for approval").

## Approval

Once a Production-workspace PUT creates a `PENDING` AppRegistry entry, an
org admin has to approve it:

- **Prod:** https://exchange.adobe.com/manage/apps/ec/ABD/list/private
- **Stage:** https://stage.exchange.adobe.com/manage/apps/ec/ABD/list/private
  (note `stage.exchange.adobe.com`, not `exchange-stage.adobe.com` — the
  latter does not resolve)

Find the app by `xrInfo.appId` (UUID returned in the AppRegistry GET
response) and approve it.

The approval transition `PENDING → APPROVED` is **not exposed via any
public API** we could find. `aio` doesn't do it; there's no documented
`PATCH`/`POST` in `aio-lib-console`, `aio-cli-plugin-app`, or the Console
OpenAPI spec. The Exchange admin UI is the only known path. This is an
operational cost for any CI-driven publish flow — human approval must
remain in the loop.

## Catalog read path

The Experience Cloud App Builder Catalog is a React app that calls one
Runtime web action:

```
GET https://23294_80639.adobeio-static.net/api/v1/web/custom-apps-1.0.0/list?ims-org-id=<imsOrg>
Authorization: Bearer <ims-user-token>
x-api-key: exc_app
```

That action is a thin facade over AppRegistry — confirmed by searching the
open-source `adobe/uix-sdk`
(`packages/uix-host/src/extensions-provider/extension-registry.ts`), which
hits the same base URL:

```
GET {appregistry-base}/myxchng/v1/org/{imsOrg}/xtn/{ext}/{version}?auth=true&workspace={ws}
```

The catalog filters the response to `status == APPROVED`, which is why an
unapproved PENDING entry still doesn't produce a tile.

## `?localDevUrl=` is a red herring

`https://experience-stage.adobe.com/?devMode=true#/custom-apps/?localDevUrl=https://.../index.html`
is a per-user developer override — it loads a single app in the shell
iframe without any catalog involvement. It's what `aio app deploy` prints
as the "view in Experience Cloud shell" URL. It has **no effect** on
whether the app appears in the catalog for other users. We initially
suspected it might; it doesn't.

## Equivalent pure-Python implementation

`scripts/register_extension.py` implements everything except the manual
approval step:

| Step                          | aio command            | Python script                                    |
|------------------------------ |------------------------|--------------------------------------------------|
| TVM → S3 upload of web assets | `aio app deploy`       | `deploy` subcommand                              |
| `PUT /endpoints` with metadata| `aio app deploy --publish` | `register` / `deploy` (uses `CONSOLE_API_KEYS`)  |
| AppRegistry `PENDING` entry   | server-side side-effect of the PUT (if Production workspace) | same — no explicit call |
| `PENDING → APPROVED`          | manual in Exchange     | manual in Exchange                               |

The script now also uses `x-api-key: aio-cli-console-auth[-stage]` on the
endpoints PUT, matching aio exactly, so the side-effect behaviour is
identical.

For convenience an `aio` subcommand is also provided that loads all the
relevant env vars from the creds JSON and exec's the real `aio` CLI — this
is the escape hatch when you need something the Python script doesn't
cover (e.g. `aio console ws ls`, interactive project selection).

## Gotchas worth remembering

- **`--env stage` vs workspace name "Production".** `--env` picks the
  Adobe environment (prod IMS / stage IMS). It is unrelated to the
  workspace name. A project on `developer-stage.adobe.com` uses `--env
  stage` even when the workspace inside it is named `Production`. Picking
  `--env prod` against a stage credential produces a bare
  `{"error":"invalid_client","error_description":"invalid client_id parameter"}`
  from `ims-na1.adobelogin.com`, because prod IMS legitimately doesn't
  know the stage-issued client_id.
- **Stage static host has an extra segment.** Prod: `<ns>.adobeio-static.net`.
  Stage: `<ns>.stage.adobeio-static.net`. The "Download All" JSON's
  `workspace.app_url` field is sometimes missing the `.stage.` — trust the
  Console's App Builder CDN tab over the JSON.
- **System Admin is not enough on its own.** Being org System Admin
  doesn't bypass the AppRegistry `APPROVED` filter. The app still has to
  be submitted and approved.
- **Stage credential doesn't always have a secret.** Freshly-created S2S
  creds occasionally have `client_secrets: []` — if IMS returns 400 and
  the response body says `invalid_client`, regenerate the secret in
  Console and re-download.
- **PUT /endpoints is locked once an AppRegistry entry exists in
  PENDING / APPROVED / SUBMITTED state.** You'll get
  `HTTP 400 error_code 942: "App in DRAFT|REJECTED|RETRACTED status can
  only be updated"`. To change the registered URL or metadata after a
  first publish, retract the app in the Exchange admin UI (moves it to
  RETRACTED), then PUT, then resubmit. This isn't documented anywhere.
