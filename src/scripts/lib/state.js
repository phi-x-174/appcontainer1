/**
 * Reactive pub/sub store. Keys support dot paths: store.set('config.host', '...').
 * Subscribing to a parent key fires when any child changes.
 */
export function createStore(initial = {}) {
  const state = structuredClone(initial);
  const subs = new Map();
  const all = new Set();

  const notify = (key, value, prev) => {
    if (subs.has(key)) subs.get(key).forEach(fn => fn(value, prev, key));
    const parts = key.split('.');
    while (parts.length > 1) {
      parts.pop();
      const pk = parts.join('.');
      if (subs.has(pk)) subs.get(pk).forEach(fn => fn(getPath(state, pk), undefined, pk));
    }
    all.forEach(fn => fn(key, value, prev));
  };

  return {
    get(key) { return getPath(state, key); },
    set(key, value) {
      const prev = setPath(state, key, value);
      notify(key, value, prev);
    },
    subscribe(key, fn) {
      if (!subs.has(key)) subs.set(key, new Set());
      subs.get(key).add(fn);
      return () => subs.get(key).delete(fn);
    },
    subscribeAll(fn) { all.add(fn); return () => all.delete(fn); },
    batch(updates) {
      const changes = [];
      for (const [k, v] of Object.entries(updates)) changes.push([k, v, setPath(state, k, v)]);
      changes.forEach(([k, v, p]) => notify(k, v, p));
    },
    snapshot() { return structuredClone(state); },
  };
}

function getPath(obj, path) {
  if (!path) return obj;
  return path.split('.').reduce((o, p) => (o == null ? o : o[p]), obj);
}

function setPath(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  const last = parts[parts.length - 1];
  const prev = cur[last];
  cur[last] = value;
  return prev;
}

export const store = createStore({
  config: { programId: '', host: '', authorHost: '', publishHost: '', deliveryHost: '', apiKey: '', token: '', mode: 'mock' },
  shell: { imsOrg: null, locale: 'en-US', sandbox: null },
  currentFolder: null,
  folderTree: {},
  assets: [],
  assetsLoading: false,
  assetsCursor: null,
  selectedAsset: null,
  selectedAssets: [],
  metadata: null,
  metadataEtag: null,
  metadataEditing: false,
  metadataDirty: {},
  importJob: null,
  importHistory: [],
  viewMode: 'grid',
  detailPanelOpen: false,
  configPanelOpen: false,
  sortBy: 'name',
  sortDir: 'asc',
});
