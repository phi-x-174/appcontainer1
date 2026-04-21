import { store } from './lib/state.js';

/**
 * Global keyboard shortcuts.
 * - Esc: close open modals; else clear selection
 * - g then g: toggle grid view
 * - g then l: toggle list view
 * - /: focus nothing (reserved for future search)
 */
export function bindKeyboard({ configPanel, importPanel }) {
  let awaitingG = false;
  let gTimer = null;

  window.addEventListener('keydown', (e) => {
    // Ignore keyboard events from inputs
    if (isEditable(e.target)) return;

    if (e.key === 'Escape') {
      const anyOpen = !configPanel.isOpen?.() && !importPanel.isOpen?.();
      if (store.get('selectedAsset') || store.get('selectedAssets').length) {
        store.set('selectedAsset', null);
        store.set('selectedAssets', []);
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'g' && !awaitingG) {
      awaitingG = true;
      clearTimeout(gTimer);
      gTimer = setTimeout(() => { awaitingG = false; }, 600);
      return;
    }

    if (awaitingG && (e.key === 'g' || e.key === 'l')) {
      store.set('viewMode', e.key === 'l' ? 'list' : 'grid');
      awaitingG = false;
      e.preventDefault();
    }
  });
}

function isEditable(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
