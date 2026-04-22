import { store } from './lib/state.js';

const STORAGE_KEY = 'aem-assets-dash.config';

const DEFAULTS = {
  host: '',
  deliveryHost: '',
  apiKey: '',
  token: '',
  mode: 'mock',
};

// Keys that are persisted to localStorage. The IMS bearer token is NOT
// persisted — it lives in memory for the session only. Under Unified Shell
// the token comes from the shell runtime at every page load anyway.
const PERSISTED_KEYS = ['host', 'deliveryHost', 'apiKey', 'mode'];

/** Is the app running inside Adobe Unified Shell? */
export function inUnifiedShell() {
  return typeof window !== 'undefined' && !!window.__UNIFIED_SHELL__;
}

function readStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    // Token is never read back from storage — the shell or the session
    // provides it. Guard against a legacy payload that still has one.
    const clean = { ...DEFAULTS };
    for (const k of PERSISTED_KEYS) if (k in parsed) clean[k] = parsed[k];
    return clean;
  } catch {
    return { ...DEFAULTS };
  }
}

function writeStorage(cfg) {
  try {
    const subset = {};
    for (const k of PERSISTED_KEYS) subset[k] = cfg[k];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(subset));
  } catch { /* ignore quota */ }
}

export function loadConfig() {
  const cfg = readStorage();
  // In shell deployments, force live mode — the mode toggle is not trusted.
  if (inUnifiedShell()) cfg.mode = 'live';
  store.set('config', cfg);
  return cfg;
}

export function getConfig() {
  return store.get('config');
}

export function setConfig(updates) {
  const next = { ...getConfig(), ...updates };
  if (inUnifiedShell()) next.mode = 'live';  // defense in depth
  writeStorage(next);
  store.set('config', next);
  return next;
}

export function resetConfig() {
  writeStorage(DEFAULTS);
  const next = { ...DEFAULTS };
  if (inUnifiedShell()) next.mode = 'live';
  store.set('config', next);
  return next;
}

/**
 * Validate an AEM host URL. Accepts:
 *   https://author-p{number}-e{number}.adobeaemcloud.com[/]
 *   https://delivery-p{number}-e{number}.adobeaemcloud.com[/]
 * Rejects everything else. This is the only place auth headers get trusted
 * against a host value — see scripts/api/client.js.
 */
const AEM_HOST_PATTERN =
  /^https:\/\/(author|delivery)-p\d+-e\d+\.adobeaemcloud\.com\/?$/;

export function validateHost(host) {
  if (!host) return { ok: false, error: 'Host is required' };
  let u;
  try { u = new URL(host); }
  catch { return { ok: false, error: 'Invalid URL' }; }
  if (u.protocol !== 'https:') {
    return { ok: false, error: 'Host must use https://' };
  }
  // Strip trailing slash variants before the regex check.
  if (!AEM_HOST_PATTERN.test(host)) {
    return { ok: false, error: 'Host must be an author-p*-e*.adobeaemcloud.com or delivery-p*-e*.adobeaemcloud.com URL' };
  }
  return { ok: true };
}

/**
 * Validate an import-from-URL target before handing it to AEM. Blocks the
 * classic SSRF surface: non-https schemes, loopback, private RFC1918,
 * link-local, and cloud-metadata addresses.
 */
export function validateImportUrl(raw) {
  if (!raw) return { ok: false, error: 'Empty URL' };
  let u;
  try { u = new URL(raw); }
  catch { return { ok: false, error: 'Not a valid URL' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'Only https URLs are allowed' };

  const host = u.hostname.toLowerCase();
  if (!host) return { ok: false, error: 'Host is empty' };
  if (host === 'localhost' || host.endsWith('.localhost')) return { ok: false, error: 'Loopback host rejected' };
  if (host === '0.0.0.0' || host === '::' || host === '[::]') return { ok: false, error: 'Unspecified address rejected' };
  if (host === '[::1]' || host === '::1') return { ok: false, error: 'Loopback host rejected' };

  // IPv4 literal? Block loopback, link-local, RFC1918, and IMDS.
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [, a, b] = v4.map(Number);
    if (a === 127) return { ok: false, error: 'Loopback address rejected' };
    if (a === 10)  return { ok: false, error: 'Private RFC1918 address rejected' };
    if (a === 192 && b === 168) return { ok: false, error: 'Private RFC1918 address rejected' };
    if (a === 172 && b >= 16 && b <= 31) return { ok: false, error: 'Private RFC1918 address rejected' };
    if (a === 169 && b === 254) return { ok: false, error: 'Link-local / IMDS address rejected' };
    if (a === 100 && b >= 64 && b <= 127) return { ok: false, error: 'Carrier-NAT address rejected' };
    if (a === 0)  return { ok: false, error: 'Reserved address rejected' };
  }

  // IPv6 literal — bracketed form. Conservatively reject any [::…] literal
  // since we can't cheaply classify all reserved ranges; disallow all IPv6
  // literals for import targets. Named hosts resolve server-side and AEM
  // should enforce its own egress policy anyway.
  if (host.startsWith('[')) return { ok: false, error: 'IPv6 literal hosts not allowed' };

  // Disallow credentials in URL — they'd get logged / echoed.
  if (u.username || u.password) return { ok: false, error: 'URL must not contain credentials' };

  return { ok: true };
}
