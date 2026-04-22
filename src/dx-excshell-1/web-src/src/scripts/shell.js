import { store } from './lib/state.js';
import { getConfig, setConfig } from './config.js';

let initialized = false;

const CM_STAGE_AUTHOR = 'https://author-p157952-e353727-cmstg.adobeaemcloud.com';
const CM_STAGE_DELIVERY = 'https://delivery-p157952-e353727-cmstg.adobeaemcloud.com';

function hydrateFromShell(ctx) {
  if (!ctx) return;
  const { imsOrg, imsToken, locale } = ctx;
  store.set('shell', {
    imsOrg: imsOrg || null,
    locale: locale || navigator.language || 'en-US',
    sandbox: null,
  });
  // Seed live-mode config. Host defaults to the CM-stage workspace this
  // App Builder project is bound to; the config panel still lets a tester
  // override host/apiKey. Token is in-memory only (not persisted — see config.js).
  const current = getConfig();
  setConfig({
    host: current.host || CM_STAGE_AUTHOR,
    deliveryHost: current.deliveryHost || CM_STAGE_DELIVERY,
    token: imsToken || '',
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
