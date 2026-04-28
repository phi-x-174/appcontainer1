import { store } from './lib/state.js';
import { getConfig, setConfig } from './config.js';
import { apiKeyFromToken } from './lib/jwt.js';

let initialized = false;

// Default program ID for first-launch developer ergonomics — the CM-stage
// workspace this App Builder project was scaffolded against. Users can
// replace this in the config panel; it's never hardcoded anywhere that
// matters for security (the allowlist covers any *.adobeaemcloud.com).
const DEFAULT_PROGRAM_ID = 'p157952-e353727-cmstg';

function hydrateFromShell(ctx) {
  if (!ctx) return;
  const { imsOrg, imsToken, locale } = ctx;
  store.set('shell', {
    imsOrg: imsOrg || null,
    locale: locale || navigator.language || 'en-US',
    sandbox: null,
  });
  // Seed live-mode config. Program ID is either what the user saved
  // previously or the scaffold default; setConfig() derives author /
  // publish / delivery hosts from it. Token is in-memory only. The API
  // key (client_id) is extracted from the token claims — AEM-CS rejects
  // requests without X-Api-Key matching the token's client_id with a 403.
  const current = getConfig();
  const derivedKey = apiKeyFromToken(imsToken);
  setConfig({
    programId: current.programId || DEFAULT_PROGRAM_ID,
    token: imsToken || '',
    apiKey: current.apiKey || derivedKey || '',
    mode: 'live',
  });
}

export async function initShell() {
  if (initialized) return;
  initialized = true;

  const ctx = typeof window !== 'undefined' ? window.__APPCONTAINER_SHELL__ : null;
  if (ctx) {
    // Mark shell presence so config.js's inUnifiedShell() coerces mode=live.
    window.__UNIFIED_SHELL__ = true;
    console.info('[shell] Unified Shell context received');
    hydrateFromShell(ctx);
    window.addEventListener('appcontainer:shell-update', () => {
      hydrateFromShell(window.__APPCONTAINER_SHELL__);
    });
  } else {
    console.info('[shell] Running standalone');
    store.set('shell', {
      imsOrg: null,
      locale: navigator.language || 'en-US',
      sandbox: null,
    });
  }
}

export function getToken() {
  return getConfig().token || '';
}

export function getOrg() {
  return store.get('shell.imsOrg');
}

export function getSandbox() {
  return store.get('shell.sandbox');
}

export function setTitle(title) {
  document.title = title ? `${title} · AEM Assets Dashboard` : 'AEM Assets Dashboard';
}

export function onContextChange(fn) {
  return store.subscribe('shell', fn);
}
