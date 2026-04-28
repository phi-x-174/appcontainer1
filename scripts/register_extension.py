#!/usr/bin/env python3
"""
Pure-stdlib replacement for `aio app deploy` for an excshell App Builder app.

What `aio app deploy` actually does (and what this script does too):

  1. Token Vending Machine: GET https://firefly-tvm(-stage).adobe.io/aws/s3/<ns>
     with HTTP Basic auth = the OpenWhisk (Runtime) namespace auth key.
     Returns temporary AWS creds + a Bucket name.
  2. S3 ListObjectsV2 under prefix "<ns>/" (SigV4 w/ session token).
  3. S3 DeleteObjects (bulk) to wipe the prior upload under that prefix.
  4. For every file under the static web root (default: ./src — no build
     step, EDS-style), S3 PutObject with Content-Type set from mimetypes.
     Skips .DS_Store, Thumbs.db, .git, *.swp, *~.
  5. I/O Management: PUT /console/.../workspaces/.../endpoints to register
     the extension view URL (https://<ns>.adobeio-static.net/index.html).

Subcommands:
  env       Print `export …` lines for aio + this script.
  register  Just PUT the endpoints registration (no upload).
  status    Check AppRegistry approval status (PENDING / PUBLISHED / REJECTED).
  deploy    Full upload + register, same effect as `aio app deploy --no-publish`.
  aio       Exec aio with the right env vars loaded from the creds JSON.

A few subtleties learned the hard way:

- The TVM env (S3 bucket) is independent of the Console env (IMS + /endpoints
  API). A workspace created under stage Developer Console may have its
  runtime bucket on prod TVM or stage TVM — the registered `app_url` in the
  creds JSON is the only ground truth. `deploy` accepts `--tvm {prod,stage}`
  to override; default matches `--env`.
- stage TVM bucket `adobe-cna` is served at `*.stage.adobeio-static.net`;
  prod TVM bucket `adobeio-prod-cna` is served at `*.adobeio-static.net`.
  The registered endpoint URL is derived from `--tvm` so the PUT lands at
  the same host the upload went to.
- Approval status in AppRegistry appears as `PUBLISHED` (not `APPROVED`).
- Catalog listings + AppRegistry record creation only happen for workspaces
  literally named `Production`. Endpoints PUTs still succeed for other
  workspace names, but never surface in the Exchange catalog.
- error_code 942 on /endpoints means the AppRegistry entry is DRAFT/REJECTED/
  RETRACTED — approve or retract via https://stage.exchange.adobe.com/ first.

Zero third-party deps. Uses only: urllib, hmac, hashlib, base64, mimetypes,
xml.etree, datetime, os, json, argparse. SigV4 is hand-rolled — see sigv4().

All credentials come from a single Console "Download All" JSON via --creds.
"""

import argparse
import base64
import datetime as dt
import hashlib
import hmac
import json
import mimetypes
import os
import shlex
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from xml.etree import ElementTree as ET

IMS_HOSTS = {
    "prod":  "https://ims-na1.adobelogin.com",
    "stage": "https://ims-na1-stg1.adobelogin.com",
}
CONSOLE_HOSTS = {
    "prod":  "https://developers.adobe.io/console",
    "stage": "https://developers-stage.adobe.io/console",
}
TVM_HOSTS = {
    "prod":  "https://firefly-tvm.adobe.io",
    "stage": "https://firefly-tvm-stage.adobe.io",
}
TVM_API_KEY = "firefly-aio-tvm"
# aio-cli-plugin-app's defaults.CONSOLE_API_KEYS — the Console API accepts
# these CLI client ids for the /endpoints PUT (including the server-side
# side-effect that promotes a Production-workspace registration into
# AppRegistry as a PENDING app). Using the workspace's own client_id has
# worked on stage but isn't what aio does — match aio for reliability.
CONSOLE_API_KEYS = {
    "prod":  "aio-cli-console-auth",
    "stage": "aio-cli-console-auth-stage",
}
S3_REGION = "us-east-1"
ADOBEIO_STATIC_HOSTS = {
    "prod":  "adobeio-static.net",
    "stage": "stage.adobeio-static.net",
}
APPREGISTRY_HOSTS = {
    "prod":  "https://appregistry.adobe.io",
    "stage": "https://appregistry-stage.adobe.io",
}
DEFAULT_SCOPES = [
    "AdobeID", "openid", "read_organizations",
    "additional_info.projectedProductContext", "additional_info.roles",
    "adobeio_api", "read_client_secret", "manage_client_secrets",
]

# Hardcoded by aio-cli-plugin-app's buildExcShellViewExtensionMetadata.
# The App Builder Catalog UI reads this block to decide what to list.
EXCSHELL_PROFILE = {
    "client_id": "firefly-app",
    "scope": ",".join([
        "ab.manage", "additional_info.job_function",
        "additional_info.projectedProductContext", "additional_info.roles",
        "additional_info", "AdobeID", "adobeio_api",
        "adobeio.appregistry.read", "audiencemanager_api", "creative_cloud",
        "mps", "openid", "read_organizations", "read_pc.acp",
        "read_pc.dma_tartan", "read_pc", "session",
    ]),
}


# ---------- tiny HTTP helpers ----------

def http(method, url, headers=None, body=None, parse="json"):
    hdrs = dict(headers or {})
    data = body if isinstance(body, (bytes, bytearray)) else (
        json.dumps(body).encode() if body is not None else None)
    if data is not None and not isinstance(body, (bytes, bytearray)):
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req) as resp:
            raw = resp.read()
            if parse == "raw":
                return resp.status, dict(resp.headers), raw
            if not raw:
                return resp.status, {}
            if parse == "xml":
                return resp.status, ET.fromstring(raw)
            return resp.status, json.loads(raw.decode())
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        e.body = body
        raise


def _explain_endpoint_error(e, adobe_env):
    """Turn a Console /endpoints HTTPError into a friendly message."""
    body = getattr(e, "body", "") or ""
    code = None
    msg = None
    try:
        outer = json.loads(body)
        inner_raw = outer[0].get("message") if isinstance(outer, list) and outer else None
        if inner_raw:
            inner = json.loads(inner_raw)
            err = (inner.get("errors") or [{}])[0]
            code = err.get("error_code")
            msg = err.get("message")
    except Exception:
        pass

    print(f"\n✗ Endpoint registration failed (HTTP {e.code}).", file=sys.stderr)
    if code == "942":
        exchange = ("https://stage.exchange.adobe.com/" if adobe_env == "stage"
                    else "https://exchange.adobe.com/")
        print(
            "  error_code 942: your app is PENDING approval in App Registry,\n"
            "  and the /endpoints PUT is locked until it's approved or retracted.\n\n"
            "  The S3 upload succeeded — the new bundle is live at the static URL.\n"
            "  Only the Developer Console endpoint metadata PUT was blocked.\n\n"
            f"  Review / approve / retract at:\n    {exchange}\n",
            file=sys.stderr)
    elif code:
        print(f"  error_code {code}: {msg or '(no detail)'}", file=sys.stderr)
    else:
        print(f"  raw: {body[:500]}", file=sys.stderr)


# ---------- IMS token (for Console API only; TVM uses OW Basic auth) ----------

def ims_token(ims_host, client_id, client_secret, scopes):
    body = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "client_id": client_id, "client_secret": client_secret,
        "scope": ",".join(scopes),
    }).encode()
    req = urllib.request.Request(
        f"{ims_host}/ims/token/v3", data=body, method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read())["access_token"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")
        sys.exit(f"IMS {e.code} {e.reason} on POST {ims_host}/ims/token/v3\n"
                 f"client_id={client_id}\nscopes={','.join(scopes)}\n{detail}")


# ---------- SigV4 for S3 ----------

def _sign(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def _signing_key(secret, date_stamp, region, service):
    k_date    = _sign(("AWS4" + secret).encode(), date_stamp)
    k_region  = hmac.new(k_date,    region.encode(),  hashlib.sha256).digest()
    k_service = hmac.new(k_region,  service.encode(), hashlib.sha256).digest()
    return      hmac.new(k_service, b"aws4_request",  hashlib.sha256).digest()


def sigv4_request(method, host, path, query, headers, body, creds,
                  region=S3_REGION, service="s3"):
    """Return (url, headers) with SigV4 auth applied. body must be bytes."""
    body = body or b""
    amz_date   = dt.datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
    date_stamp = amz_date[:8]
    payload_hash = hashlib.sha256(body).hexdigest()

    h = {k.lower(): v for k, v in headers.items()}
    h["host"] = host
    h["x-amz-date"] = amz_date
    h["x-amz-content-sha256"] = payload_hash
    if creds.get("sessionToken"):
        h["x-amz-security-token"] = creds["sessionToken"]

    signed_keys = sorted(h)
    canonical_headers = "".join(f"{k}:{h[k].strip()}\n" for k in signed_keys)
    signed_headers = ";".join(signed_keys)

    canonical_querystring = "&".join(
        f"{urllib.parse.quote(k, safe='')}={urllib.parse.quote(str(v), safe='')}"
        for k, v in sorted((query or {}).items()))

    canonical_path = urllib.parse.quote(path, safe="/~")

    canonical_request = "\n".join([
        method, canonical_path, canonical_querystring,
        canonical_headers, signed_headers, payload_hash])

    credential_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256", amz_date, credential_scope,
        hashlib.sha256(canonical_request.encode()).hexdigest()])
    signing_key = _signing_key(creds["secretAccessKey"], date_stamp, region, service)
    signature = hmac.new(signing_key, string_to_sign.encode(), hashlib.sha256).hexdigest()

    h["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={creds['accessKeyId']}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}")

    url = f"https://{host}{canonical_path}"
    if canonical_querystring:
        url += f"?{canonical_querystring}"
    return url, h


# ---------- TVM + S3 ops ----------

def tvm_get(adobe_env, namespace, ow_auth):
    url = f"{TVM_HOSTS[adobe_env]}/aws/s3/{urllib.parse.quote(namespace)}"
    basic = base64.b64encode(ow_auth.encode()).decode()
    _, blob = http("GET", url, headers={
        "Authorization": f"Basic {basic}",
        "x-Api-Key": TVM_API_KEY,
    })
    return blob   # { accessKeyId, secretAccessKey, sessionToken, expiration, params.Bucket }


def s3_host(bucket):
    # Path-style works across all regions and avoids cert-subject-alt-name gotchas
    # with names containing '.', but virtual-hosted is the modern default:
    return f"{bucket}.s3.amazonaws.com"


def s3_list(bucket, creds, prefix):
    host = s3_host(bucket)
    query = {"list-type": "2", "prefix": prefix}
    url, h = sigv4_request("GET", host, "/", query, {}, b"", creds)
    status, root = http("GET", url, headers=h, parse="xml")
    ns = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}
    keys = [e.text for e in root.findall("s3:Contents/s3:Key", ns)]
    return keys


def s3_delete_many(bucket, creds, keys):
    if not keys:
        return
    host = s3_host(bucket)
    # Batches of 1000 (S3 limit).
    for i in range(0, len(keys), 1000):
        batch = keys[i:i + 1000]
        body = ("<?xml version='1.0' encoding='UTF-8'?>"
                "<Delete><Quiet>true</Quiet>"
                + "".join(f"<Object><Key>{_xml_escape(k)}</Key></Object>" for k in batch)
                + "</Delete>").encode()
        md5 = base64.b64encode(hashlib.md5(body).digest()).decode()
        hdrs = {
            "Content-Type": "application/xml",
            "Content-MD5": md5,
            "Content-Length": str(len(body)),
        }
        url, h = sigv4_request("POST", host, "/", {"delete": ""}, hdrs, body, creds)
        http("POST", url, headers=h, body=body, parse="raw")


def _xml_escape(s):
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def s3_put(bucket, creds, key, body, content_type):
    host = s3_host(bucket)
    # No build step means no content hashing of filenames, so stale browser
    # / CloudFront caches are the #1 source of "it didn't deploy" reports.
    # Force every asset to revalidate on each load: the CDN still gets
    # short-lived caches, but browsers always check.
    cache_control = "no-cache, no-store, must-revalidate" if key.endswith(".html") \
                    else "public, max-age=0, must-revalidate"
    hdrs = {
        "Content-Type":   content_type or "application/octet-stream",
        "Content-Length": str(len(body)),
        "Cache-Control":  cache_control,
    }
    url, h = sigv4_request("PUT", host, f"/{key}", {}, hdrs, body, creds)
    http("PUT", url, headers=h, body=body, parse="raw")


# ---------- creds + env plumbing ----------

def parse_creds(path):
    blob = json.loads(Path(path).expanduser().read_text())
    project = blob["project"]
    org = project["org"]
    workspace = project["workspace"]
    services_raw = workspace["details"].get("services", [])
    if isinstance(services_raw, str):
        services_raw = json.loads(services_raw)
    services = [{"name": s.get("name"),
                 "code": s.get("code") or s.get("sdkCode")}
                for s in services_raw]
    credentials = workspace["details"].get("credentials", [])
    s2s = next((c for c in credentials
                if c.get("integration_type") == "oauth_server_to_server"
                or "oauth_server_to_server" in c), None)
    if not s2s:
        sys.exit("No OAuth Server-to-Server credential in the JSON.")
    oauth = s2s["oauth_server_to_server"]
    runtime = workspace["details"].get("runtime", {})
    namespaces = runtime.get("namespaces", []) if isinstance(runtime, dict) else []
    runtime_ns = namespaces[0].get("name") if namespaces else None
    runtime_auth = namespaces[0].get("auth") if namespaces else None
    return {
        "client_id":       oauth["client_id"],
        "client_secret":   oauth["client_secrets"][0],
        "scopes":          oauth.get("scopes") or DEFAULT_SCOPES,
        "ims_org_id":      org["ims_org_id"],
        "console_org_id":  str(org["id"]),
        "project_id":      str(project["id"]),
        "project_name":    project["name"],
        "workspace_id":    str(workspace["id"]),
        "workspace_name":  workspace["name"],
        "app_url":         workspace.get("app_url", ""),
        "runtime_ns":      runtime_ns,
        "runtime_auth":    runtime_auth,
        "services":        services,
    }


def env_vars(creds, adobe_env):
    ns = creds["runtime_ns"] or \
        f"{creds['console_org_id']}-{creds['project_name'].lower()}-{creds['workspace_name'].lower()}"
    env = {
        "AIO_runtime_namespace": ns,
        "AIO_runtime_auth":      creds["runtime_auth"] or "",
        "AIO_runtime_apihost":   "https://adobeioruntime.net",
        "AIO_CLIENT_ID":         creds["client_id"],
        "AIO_CLIENT_SECRET":     creds["client_secret"],
        "AIO_IMS_ORG_ID":        creds["ims_org_id"],
        "AIO_CONSOLE_ORG_ID":    creds["console_org_id"],
        "AIO_PROJECT_ID":        creds["project_id"],
        "AIO_WORKSPACE_ID":      creds["workspace_id"],
        "AIO_SCOPES":            ",".join(creds["scopes"]),
        "AIO_ENV":               adobe_env,
    }
    # aio expects AIO_CLI_ENV=stage to talk to stage IMS + stage Console.
    if adobe_env == "stage":
        env["AIO_CLI_ENV"] = "stage"
    return env


# ---------- subcommands ----------

def cmd_env(args):
    creds = parse_creds(args.creds)
    for k, v in env_vars(creds, args.env).items():
        print(f"export {k}={shlex.quote(v or '')}")


def cmd_register(args):
    creds = parse_creds(args.creds)
    token = ims_token(IMS_HOSTS[args.env], creds["client_id"],
                      creds["client_secret"], creds["scopes"])
    base = (f"{CONSOLE_HOSTS[args.env]}/organizations/{creds['console_org_id']}"
            f"/projects/{creds['project_id']}"
            f"/workspaces/{creds['workspace_id']}/endpoints")
    headers = {"Authorization": f"Bearer {token}",
               "x-api-key": CONSOLE_API_KEYS[args.env],
               "Accept": "application/json"}
    _, current = http("GET", base, headers=headers)
    existing = ({} if not current else
                current.get("endpoints") if isinstance(current, dict) and "endpoints" in current
                else current) or {}
    # For dx/excshell/1 view, the App Builder Catalog UI requires
    # metadata.services + metadata.profile — otherwise the tile never lists.
    metadata = {}
    if args.ext == "dx/excshell/1" and args.op == "view":
        metadata = {"services": creds["services"], "profile": EXCSHELL_PROFILE}
    existing[args.ext] = {args.op: [{"href": args.url, "metadata": metadata}]}
    payload = {"endpoints": existing}
    if args.dry_run:
        print(json.dumps(payload, indent=2))
        print("--dry-run: not sending PUT")
        return
    try:
        status, resp = http("PUT", base, headers=headers, body=payload)
    except urllib.error.HTTPError as e:
        _explain_endpoint_error(e, args.env)
        sys.exit(1)
    print(f"register → {status}")


_IGNORED_NAMES = {".DS_Store", "Thumbs.db", ".git"}
_IGNORED_SUFFIXES = (".swp", "~")


def _ignored(path):
    parts = path.parts
    if any(seg in _IGNORED_NAMES for seg in parts):
        return True
    name = path.name
    if name.startswith(".DS_Store") or name.endswith(_IGNORED_SUFFIXES):
        return True
    return False


def cmd_status(args):
    """Check AppRegistry for the current approval status of this workspace's app."""
    creds = parse_creds(args.creds)
    token = ims_token(IMS_HOSTS[args.env], creds["client_id"],
                      creds["client_secret"], creds["scopes"])
    ims_org = creds["ims_org_id"]
    ws = creds["workspace_name"]
    ext = args.ext
    url = (f"{APPREGISTRY_HOSTS[args.env]}/myxchng/v1/org/"
           f"{urllib.parse.quote(ims_org)}/xtn/{ext}?auth=true&workspace={urllib.parse.quote(ws)}")
    headers = {"Authorization": f"Bearer {token}",
               "x-api-key": CONSOLE_API_KEYS[args.env],
               "Accept": "application/json"}
    print(f"GET {url}")
    try:
        status, resp = http("GET", url, headers=headers)
    except urllib.error.HTTPError as e:
        print(f"\n✗ AppRegistry returned HTTP {e.code}", file=sys.stderr)
        print(f"  body: {getattr(e, 'body', '')[:500]}", file=sys.stderr)
        sys.exit(1)

    entries = resp if isinstance(resp, list) else (resp.get("apps") or [resp])
    if not entries:
        print(f"\n✗ No AppRegistry entry for {ext} in workspace '{ws}'.")
        print("  App has not been registered, or the endpoint PUT did not create")
        print("  an AppRegistry record (workspace must be named 'Production').")
        sys.exit(2)

    print(f"\nFound {len(entries)} entry / entries for {ext} (org={ims_org}):\n")
    any_approved = False
    for e in entries:
        xr = e.get("xrInfo") or {}
        app_id    = xr.get("appId") or e.get("appId") or "?"
        s         = (xr.get("status") or e.get("status") or "UNKNOWN").upper()
        name      = xr.get("name") or e.get("name") or ""
        supports  = e.get("supportedWorkspaces") or e.get("workspace") or ""
        href = ""
        for op in (e.get("operations") or {}).values():
            if isinstance(op, list) and op and isinstance(op[0], dict):
                href = op[0].get("href") or href
                break
        approved = s in ("APPROVED", "PUBLISHED")
        glyph = "✓" if approved else ("⏳" if s == "PENDING" else "✗")
        print(f"  {glyph} status={s}  appId={app_id}")
        if name:     print(f"      name: {name}")
        if href:     print(f"      view: {href}")
        if supports: print(f"      workspaces: {supports}")
        if approved:
            any_approved = True

    exchange = ("https://stage.exchange.adobe.com/" if args.env == "stage"
                else "https://exchange.adobe.com/")
    if any_approved:
        catalog = ("https://experience-stage.adobe.com/#/custom-apps/"
                   if args.env == "stage"
                   else "https://experience.adobe.com/#/custom-apps/")
        print(f"\n✓ At least one entry is APPROVED — app should appear in:\n    {catalog}")
    else:
        print(f"\n  Not yet APPROVED. Review at:\n    {exchange}")
        sys.exit(2)


def _iter_files(root):
    root = Path(root)
    for p in root.rglob("*"):
        if p.is_file() and not _ignored(p):
            yield p, p.relative_to(root).as_posix()


def cmd_deploy(args):
    creds = parse_creds(args.creds)
    if not creds["runtime_auth"]:
        sys.exit("Workspace has no Runtime namespace (runtime.namespaces is empty).\n"
                 "Add Runtime to the workspace in Developer Console, then\n"
                 "re-download the 'Download All' JSON.")
    ns = creds["runtime_ns"]
    if creds["workspace_name"] != "Production":
        print(f"note: workspace is '{creds['workspace_name']}', not 'Production'.\n"
              f"      Endpoint will register, but the Developer Console backend\n"
              f"      only creates an AppRegistry PENDING entry (needed for the\n"
              f"      Experience Cloud catalog) for Production-named workspaces.",
              file=sys.stderr)
    web_dist = Path(args.web_dist).resolve()
    if not web_dist.is_dir():
        sys.exit(f"No such directory: {web_dist}\n"
                 f"Pass --web-dist pointing at your static root (default: src/).")

    # --tvm overrides the TVM to use for S3. Defaults to args.env but some
    # workspaces have a stage Console registration while their runtime bucket
    # lives in prod (namespace/app_url uses the prod `adobeio-static.net` host,
    # not `stage.adobeio-static.net`). In that case pass --tvm prod.
    tvm_env = getattr(args, "tvm", None) or args.env
    print(f"[1/5] TVM: fetching temp AWS creds for namespace {ns} (tvm={tvm_env})")
    tvm = tvm_get(tvm_env, ns, creds["runtime_auth"])
    aws = {
        "accessKeyId":     tvm["accessKeyId"],
        "secretAccessKey": tvm["secretAccessKey"],
        "sessionToken":    tvm.get("sessionToken") or tvm.get("SessionToken"),
    }
    bucket = tvm["params"]["Bucket"]
    print(f"      bucket={bucket}  expires={tvm.get('expiration')}")

    prefix = f"{ns}/"
    print(f"[2/5] S3: listing existing objects under {prefix}")
    existing = s3_list(bucket, aws, prefix)
    print(f"      found {len(existing)} existing object(s)")

    if existing:
        print(f"[3/5] S3: deleting {len(existing)} old object(s)")
        s3_delete_many(bucket, aws, existing)
    else:
        print("[3/5] S3: nothing to delete")

    files = list(_iter_files(web_dist))
    print(f"[4/5] S3: uploading {len(files)} file(s) from {web_dist}")
    for local, rel in files:
        key = prefix + rel
        ctype, _ = mimetypes.guess_type(rel)
        body = local.read_bytes()
        s3_put(bucket, aws, key, body, ctype)
        print(f"      PUT {key}  ({ctype or 'application/octet-stream'}, {len(body)}B)")

    # The registered URL must match the host that TVM-env actually serves.
    # prod TVM → *.adobeio-static.net; stage TVM → *.stage.adobeio-static.net.
    app_url = f"https://{ns}.{ADOBEIO_STATIC_HOSTS[tvm_env]}"
    index_url = f"{app_url}/index.html"
    print(f"[5/5] Console: registering extension {args.ext} → {index_url}")
    cmd_register(argparse.Namespace(
        creds=args.creds, env=args.env,
        url=index_url, ext=args.ext, op=args.op, dry_run=False))
    print(f"\nDone. Launch via: https://experience-stage.adobe.com/?devMode=true#/custom-apps/"
          if args.env == "stage"
          else f"\nDone. Launch via: https://experience.adobe.com/#/custom-apps/")


def cmd_aio(args):
    """Exec `aio` with env vars hydrated from the creds JSON.

    Example:
      register_extension.py --creds … --env stage aio app deploy --no-publish
    """
    import subprocess
    creds = parse_creds(args.creds)
    env = dict(os.environ)
    env.update(env_vars(creds, args.env))
    cmd = ["aio"] + list(args.aio_args or [])
    # Printed so the user can see what's being delegated — but NEVER the secrets.
    print(f"+ {' '.join(shlex.quote(c) for c in cmd)}", file=sys.stderr)
    sys.exit(subprocess.call(cmd, env=env))


# ---------- argparse ----------

def main():
    ap = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--creds", required=True,
                    help="Path to workspace 'Download All' JSON")
    ap.add_argument("--env", default="prod", choices=["prod", "stage"])
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("env", help="Print `export VAR=…` lines")

    p_reg = sub.add_parser("register", help="Just PUT the endpoint registration")
    p_reg.add_argument("--url", required=True)
    p_reg.add_argument("--ext", default="dx/excshell/1")
    p_reg.add_argument("--op",  default="view")
    p_reg.add_argument("--dry-run", action="store_true")

    p_st = sub.add_parser("status", help="Check AppRegistry approval status for this workspace's app")
    p_st.add_argument("--ext", default="dx/excshell/1")

    p_dep = sub.add_parser("deploy", help="Upload web-prod + register (no aio deps)")
    p_dep.add_argument("--web-dist", default="src",
                       help="Static web root to upload (default: src/ — EDS-style, no build step)")
    p_dep.add_argument("--ext", default="dx/excshell/1")
    p_dep.add_argument("--op",  default="view")
    p_dep.add_argument("--tvm", choices=["prod", "stage"], default=None,
                       help="Override TVM env (default: same as --env). Some stage-Console "
                            "workspaces have a prod-side runtime bucket; use --tvm prod there.")

    p_aio = sub.add_parser("aio",
        help="Exec `aio <args>` with env vars loaded from the creds JSON")
    p_aio.add_argument("aio_args", nargs=argparse.REMAINDER,
                       help="Args to pass through to aio (use -- to separate)")

    args = ap.parse_args()
    {"env": cmd_env, "register": cmd_register, "status": cmd_status,
     "deploy": cmd_deploy, "aio": cmd_aio}[args.cmd](args)


if __name__ == "__main__":
    main()
