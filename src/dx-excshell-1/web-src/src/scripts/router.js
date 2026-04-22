import { store } from './lib/state.js';

/**
 * Hash-based routing so folder selection survives reloads.
 * URL shape: #/folder/{folderId}
 */
export function initRouter() {
  window.addEventListener('hashchange', applyHash);

  // Reflect currentFolder → hash (without triggering an extra hashchange)
  store.subscribe('currentFolder', (folder) => {
    const target = folder ? `#/folder/${encodeURIComponent(folder.id)}` : '';
    if (location.hash !== target) {
      history.replaceState(null, '', target || location.pathname + location.search);
    }
  });

  // Initial application happens from aem.js after folder tree mounts
}

/** Parse the current hash and set currentFolder if it doesn't already match. */
export function applyHash() {
  const m = location.hash.match(/^#\/folder\/([^/]+)/);
  if (!m) return;
  const id = decodeURIComponent(m[1]);
  const cur = store.get('currentFolder');
  if (cur?.id === id) return;
  // Without knowing the folder metadata yet, set minimal info; the tree will
  // re-sync the rest once it loads.
  store.set('currentFolder', { id, path: '', title: '' });
}
