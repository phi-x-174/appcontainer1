import { getConfig } from '../config.js';
import { mockFetch } from './mock/mock-client.js';
import { store } from '../lib/state.js';
import { decodeJwtPayload } from '../lib/jwt.js';

const MAX_RETRIES = 3;
const MOCK_BASE = 'http://mock.local';
const DEFAULT_TIMEOUT_MS = 30_000;

async function doFetch(url, init) {
  const cfg = getConfig();
  if (cfg.mode === 'mock') return mockFetch(url, init);
  return fetch(url, init);
}

function configuredOrigin() {
  const cfg = getConfig();
  if (cfg.mode === 'mock') return new URL(MOCK_BASE).origin;
  if (!cfg.host) return null;
  // Defense in depth: even though cfg.host is normally derived from a
  // validated programId, re-check the origin shape here so an attacker who
  // mutates the store directly cannot force auth headers at a
  // non-allowlisted origin.
  try {
    const u = new URL(cfg.host);
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    if (!h.endsWith('.adobeaemcloud.com') || h === 'adobeaemcloud.com') return null;
    return u.origin;
  } catch { return null; }
}

function isSameOriginAsConfig(urlString) {
  const cfgOrigin = configuredOrigin();
  if (!cfgOrigin) return false;
  try { return new URL(urlString).origin === cfgOrigin; }
  catch { return false; }
}

/**
 * Only attach auth headers when the URL's origin matches the allowlisted,
 * configured host. Prevents Authorization: Bearer from leaking to
 * attacker-supplied origins via misconfigured hosts or crafted redirects.
 */
function buildHeaders(urlString, extra = {}) {
  const cfg = getConfig();
  const h = { Accept: 'application/json', ...extra };
  if (!isSameOriginAsConfig(urlString)) return h;
  if (cfg.token)  h.Authorization = `Bearer ${cfg.token}`;
  if (cfg.apiKey) h['X-Api-Key']   = cfg.apiKey;
  // AEM-CS needs x-gw-ims-org-id for per-user entitlement checks; without
  // it, requests come back 403 even when the token + client_id are valid.
  const imsOrg = store.get('shell.imsOrg') ||
                 (cfg.token ? (decodeJwtPayload(cfg.token)?.owning_org_id || decodeJwtPayload(cfg.token)?.ims_org_id) : '');
  if (imsOrg) h['x-gw-ims-org-id'] = imsOrg;
  return h;
}

function buildUrl(path, query) {
  const cfg = getConfig();
  const base = cfg.mode === 'mock' ? MOCK_BASE : (cfg.host || MOCK_BASE);
  const url = new URL(path, base);
  if (query) for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, v);
  return url.toString();
}

/**
 * Validate a server-supplied Location header before we GET it with auth.
 * Accepts relative paths and absolute URLs whose origin matches the
 * configured host. Rejects everything else.
 */
function resolveLocationSafely(location) {
  const cfg = getConfig();
  const base = cfg.mode === 'mock' ? MOCK_BASE : (cfg.host || '');
  if (!location || !base) throw new Error('Invalid Location header');
  let resolved;
  try { resolved = new URL(location, base); }
  catch { throw new Error('Location header is not a valid URL'); }
  if (resolved.origin !== new URL(base).origin) {
    throw new Error(`Location header rejected: cross-origin (${resolved.origin})`);
  }
  return resolved.toString();
}

async function parseBody(res) {
  if (res.status === 204) return null;
  const ct = res.headers.get('Content-Type') || '';
  if (ct.includes('json')) return res.json();
  if (ct.startsWith('image/') || ct.startsWith('video/') || ct.startsWith('application/octet-stream')) return res.blob();
  return res.text();
}

async function pollLocation(location, onProgress) {
  const safeLoc = resolveLocationSafely(location);
  let retryAfter = 1000;
  let body = null;
  for (let i = 0; i < 120; i++) {
    const res = await doFetchWithTimeout(safeLoc, { headers: buildHeaders(safeLoc) });
    body = await parseBody(res);
    const ra = res.headers.get('Retry-After');
    if (ra) retryAfter = Math.max(250, Number(ra) * 1000);
    if (onProgress) onProgress(body);
    const state = body?.state;
    if (state && state !== 'processing' && state !== 'pending') return body;
    if (res.status !== 202 && res.status !== 200) return body;
    if (state && (state === 'succeeded' || state === 'failed')) return body;
    await new Promise(r => setTimeout(r, retryAfter));
  }
  throw new Error('Polling timeout');
}

function httpError(res, safeMessage) {
  const e = new Error(`${res.status}: ${safeMessage}`.trim());
  e.status = res.status;
  return e;
}

/**
 * Return a user-safe summary of an error response. Never returns raw body
 * text that could contain stack traces, credentials echoed by a misconfigured
 * endpoint, internal hosts, etc. Full body can still be inspected via
 * res.clone().text() at debug log level if needed.
 */
async function safeErrorSummary(res) {
  try {
    const ct = res.headers.get('Content-Type') || '';
    if (ct.includes('json') || ct.includes('problem')) {
      const text = await res.text();
      try {
        const j = JSON.parse(text);
        return j.title || j.error || res.statusText || 'Request failed';
      } catch { /* fall through */ }
    }
  } catch { /* ignore */ }
  return res.statusText || 'Request failed';
}

/**
 * Wrap doFetch with a timeout-backed AbortController. Caller-supplied
 * init.signal is chained so an upstream cancel still works.
 */
async function doFetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), DEFAULT_TIMEOUT_MS);
  if (init.signal) {
    if (init.signal.aborted) controller.abort(init.signal.reason);
    else init.signal.addEventListener('abort', () => controller.abort(init.signal.reason), { once: true });
  }
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function request(method, path, { query, body, headers, signal, onProgress, async: isAsync } = {}) {
  const url = buildUrl(path, query);
  const contentType = method === 'PATCH' ? 'application/json-patch+json' : 'application/json';
  const init = {
    method,
    headers: buildHeaders(url, {
      ...headers,
      ...(body != null && !headers?.['Content-Type'] ? { 'Content-Type': contentType } : {}),
    }),
    signal,
  };
  if (body != null) init.body = typeof body === 'string' ? body : JSON.stringify(body);

  let lastErr;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await doFetchWithTimeout(url, init);

      if (res.status === 401) {
        // Consume body to free the connection; don't leak its content.
        try { await res.text(); } catch {}
        appEventsDispatch('auth:expired');
        throw httpError(res, 'Unauthorized');
      }

      if (res.status === 202) {
        const loc = res.headers.get('Location');
        if (isAsync && loc) return pollLocation(loc, onProgress);
        return { status: 202, location: loc ? resolveLocationSafely(loc) : null };
      }

      if (!res.ok && res.status >= 500) {
        if (attempt < MAX_RETRIES - 1) {
          await new Promise(r => setTimeout(r, 2 ** attempt * 500));
          continue;
        }
      }

      if (!res.ok) throw httpError(res, await safeErrorSummary(res));

      const etag = res.headers.get('ETag');
      const data = await parseBody(res);
      if (etag && data && typeof data === 'object' && !Array.isArray(data)) {
        Object.defineProperty(data, '__etag', { value: etag, enumerable: false });
      }
      return data;
    } catch (e) {
      lastErr = e;
      if (e.status && e.status < 500) throw e;
      if (attempt >= MAX_RETRIES - 1) throw e;
    }
  }
  throw lastErr;
}

// Lazy event-bus import to avoid a cycle during module load. The events
// module is pure and has no app dependencies.
let _appEvents;
async function appEventsDispatch(name, detail) {
  if (!_appEvents) _appEvents = (await import('../lib/events.js')).appEvents;
  _appEvents.dispatchEvent(new CustomEvent(name, { detail }));
}

export const api = {
  get:    (path, opts)       => request('GET',    path, opts),
  post:   (path, body, opts) => request('POST',   path, { ...opts, body }),
  patch:  (path, body, opts) => request('PATCH',  path, { ...opts, body }),
  delete: (path, opts)       => request('DELETE', path, opts),
};
