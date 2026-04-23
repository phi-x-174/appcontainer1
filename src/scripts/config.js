import { store } from './lib/state.js';

const STORAGE_KEY = 'aem-assets-dash.config';

const DEFAULTS = {
  // Program/environment identifier, e.g. 'p157952-e353727' (prod) or
  // 'p157952-e353727-cmstg' (CM stage). We derive author / publish /
  // delivery hosts from this; it is the only host-related field the user
  // needs to set.
  programId: '',
  // Derived (never hand-edited, but persisted for fast reads). Kept in
  // sync by setConfig() whenever programId changes.
  host: '',           // = authorHost  — preserved name for back-compat with
                      //   existing callers (see scripts/api/client.js,
                      //   scripts/api/assets.js). Always equals authorHost.
  authorHost: '',
  publishHost: '',
  deliveryHost: '',
  apiKey: '',
  token: '',
  mode: 'mock',
};

// Keys that are persisted to localStorage. The IMS bearer token is NOT
// persisted — it lives in memory for the session only. Under Unified Shell
// the token comes from the shell runtime at every page load anyway.
// Derived host fields are persisted so that a page reload has valid hosts
// before the first setConfig() call runs.
const PERSISTED_KEYS = [
  'programId', 'host', 'authorHost', 'publishHost', 'deliveryHost',
  'apiKey', 'mode',
];

// Program ID shape: `p<digits>-e<digits>` optionally suffixed by an env
// tag like `-cmstg` or `-dev`. Keep this conservative; the hostname piece
// is the only part we splice into URLs.
const PROGRAM_ID_PATTERN = /^p\d+-e\d+(-[a-z0-9]+)?$/;

export function validateProgramId(programId) {
  if (!programId) return { ok: false, error: 'Program ID is required' };
  if (!PROGRAM_ID_PATTERN.test(programId)) {
    return { ok: false, error: 'Expected pXXXXX-eYYYYYY or pXXXXX-eYYYYYY-<env>' };
  }
  return { ok: true };
}

/**
 * Derive the three AEM role hosts from a program ID. No trailing slash.
 * Used by setConfig() — callers should normally read cfg.authorHost /
 * cfg.publishHost / cfg.deliveryHost rather than call this directly.
 */
export function deriveHosts(programId) {
  if (!programId || !validateProgramId(programId).ok) {
    return { authorHost: '', publishHost: '', deliveryHost: '' };
  }
  return {
    authorHost:   `https://author-${programId}.adobeaemcloud.com`,
    publishHost:  `https://publish-${programId}.adobeaemcloud.com`,
    deliveryHost: `https://delivery-${programId}.adobeaemcloud.com`,
  };
}

/**
 * Pick the host for a given AEM role. Roles:
 *   'author'   — edit APIs (all current callers default here)
 *   'publish'  — AEM CS / AMS read tier
 *   'delivery' — EDS read tier
 * Returns '' if the requested role isn't configured — caller must handle.
 */
export function getRoleHost(role = 'author') {
  const cfg = getConfig() || {};
  if (role === 'publish')  return cfg.publishHost  || '';
  if (role === 'delivery') return cfg.deliveryHost || '';
  return cfg.authorHost || cfg.host || '';
}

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

/**
 * Reverse-parse a legacy full URL (e.g. a `host: 'https://author-p…'`
 * update) into a programId so existing callers keep working. Returns null
 * if the URL doesn't match the *-<programId>.adobeaemcloud.com shape.
 */
function programIdFromHost(hostUrl) {
  if (!hostUrl) return null;
  try {
    const u = new URL(hostUrl);
    if (!u.hostname.endsWith('.adobeaemcloud.com')) return null;
    const sub = u.hostname.slice(0, -'.adobeaemcloud.com'.length);
    const m = sub.match(/^(?:author|publish|delivery)-(.+)$/);
    return m && validateProgramId(m[1]).ok ? m[1] : null;
  } catch { return null; }
}

export function setConfig(updates) {
  const merged = { ...getConfig(), ...updates };
  // If the caller updated programId, (re)derive the role hosts from it.
  // If the caller passed only `host: 'https://author-…'` (legacy path —
  // e.g. shell.js seeding a full URL), reverse-parse to programId and
  // derive the rest. Explicit derived hosts in the update win over both.
  if ('programId' in updates && updates.programId !== getConfig().programId) {
    Object.assign(merged, deriveHosts(merged.programId));
  } else if ('host' in updates && !('programId' in updates)) {
    const pid = programIdFromHost(updates.host);
    if (pid) {
      merged.programId = pid;
      Object.assign(merged, deriveHosts(pid));
    }
  }
  // host is the canonical author URL — keep it in lockstep.
  if (merged.authorHost) merged.host = merged.authorHost;
  if (inUnifiedShell()) merged.mode = 'live';  // defense in depth
  writeStorage(merged);
  store.set('config', merged);
  return merged;
}

export function resetConfig() {
  writeStorage(DEFAULTS);
  const next = { ...DEFAULTS };
  if (inUnifiedShell()) next.mode = 'live';
  store.set('config', next);
  return next;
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
