import { loadConfig, getConfig } from './config.js';
import { initShell } from './shell.js';
import { store } from './lib/state.js';
import { qs, on } from './lib/dom.js';
import { mountConfigPanel } from './ui/config-panel.js';
import { mountFolderTree } from './ui/folder-tree.js';
import { mountAssetGrid, bindViewToggle } from './ui/asset-grid.js';
import { mountMetadataPanel, bindDetailPanelClose } from './ui/metadata-panel.js';
import { bindGlobalToasts } from './ui/toast.js';
import { mountImportPanel } from './ui/import-panel.js';
import { initRouter, applyHash } from './router.js';
import { bindKeyboard } from './keyboard.js';
import { api } from './api/client.js';

async function main() {
  loadConfig();
  await initShell();

  const configPanel = mountConfigPanel(qs('#config-panel'));
  mountFolderTree(qs('#folder-tree'));
  mountAssetGrid(qs('#asset-grid'));
  bindViewToggle();
  mountMetadataPanel(qs('#metadata-panel'));
  bindDetailPanelClose();
  bindGlobalToasts();
  const importPanel = mountImportPanel(qs('#import-panel'));

  on(qs('#btn-config'), 'click', () => configPanel.open());
  on(qs('#btn-import'), 'click', () => importPanel.open());

  initRouter();
  applyHash();
  bindKeyboard({ configPanel, importPanel });

  // Reflect current folder in the breadcrumb
  store.subscribe('currentFolder', (cur) => {
    qs('#breadcrumb').textContent = cur?.path || '/content/dam';
  });

  const modeBadge = qs('#mode-badge');
  const reflectMode = () => {
    const mode = getConfig().mode;
    modeBadge.textContent = mode;
    modeBadge.className = 'spectrum-Badge spectrum-Badge--sizeS ' +
      (mode === 'live' ? 'spectrum-Badge--positive' : 'spectrum-Badge--informative');
  };
  reflectMode();
  store.subscribe('config', reflectMode);

  // Expose for console-driven verification ONLY in mock mode. In live or
  // shell deployments, exposing the store would hand any same-origin script
  // the IMS bearer token (see SECURITY-REVIEW.md H2).
  if (getConfig().mode === 'mock') {
    window.__app = { store, configPanel, importPanel, api };
  }

  // Redacted startup log — never include token / apiKey in any log line
  // that could be captured by RUM, Sentry, or support-bundle collectors.
  const cfg = getConfig();
  console.info('[aem] ready', {
    mode: cfg.mode,
    host: cfg.host,
    hasToken: !!cfg.token,
    hasApiKey: !!cfg.apiKey,
  });
}

main().catch(err => console.error('[aem] fatal', err));
