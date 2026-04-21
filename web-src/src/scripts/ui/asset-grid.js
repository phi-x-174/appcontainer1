import { el, empty, delegate, on, qs } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { store } from '../lib/state.js';
import { fileSize, date, mimeIcon, truncate } from '../lib/format.js';
import { getFolderChildren, assetsOnly } from '../api/folders.js';
import { listRootFolders } from '../api/folders.js';
import { ROOT_FOLDER_ID } from '../api/mock/mock-data.js';

/** Track the "anchor" for shift-click range selection. */
let rangeAnchor = null;

export function mountAssetGrid(root) {
  empty(root);
  const container = el('div', { class: 'asset-grid', 'data-view': 'grid', role: 'listbox', 'aria-multiselectable': 'true' });
  root.appendChild(container);

  // React to folder changes
  store.subscribe('currentFolder', () => load());

  // React to view mode changes
  store.subscribe('viewMode', (mode) => {
    container.dataset.view = mode;
    // Re-render so list columns swap in/out
    render(store.get('assets'));
  });

  // React to selection changes (to update highlighting)
  store.subscribe('selectedAssets', updateSelectionClasses);
  store.subscribe('selectedAsset', updateSelectionClasses);

  async function load() {
    const folder = store.get('currentFolder');
    if (!folder) {
      store.set('assets', []);
      renderEmpty('Select a folder to view its assets.');
      return;
    }
    store.set('assetsLoading', true);
    store.set('selectedAssets', []);
    store.set('selectedAsset', null);
    renderSkeleton();
    try {
      const payload = folder.id === ROOT_FOLDER_ID
        ? await listRootFolders()
        : await getFolderChildren(folder.id);
      const assets = assetsOnly(payload);
      store.set('assets', assets);
      render(assets);
    } catch (e) {
      console.error('[asset-grid] load failed', e);
      renderEmpty('Failed to load assets: ' + (e.message || e));
    } finally {
      store.set('assetsLoading', false);
    }
  }

  function renderSkeleton() {
    empty(container);
    for (let i = 0; i < 6; i++) {
      container.appendChild(el('div', { class: 'asset-card asset-card--skeleton' },
        el('div', { class: 'asset-card__thumb' }),
        el('div', { class: 'asset-card__name' }),
      ));
    }
  }

  function renderEmpty(msg) {
    empty(container);
    container.appendChild(el('div', { class: 'asset-grid__empty' }, msg));
  }

  function render(assets) {
    if (!assets || assets.length === 0) {
      renderEmpty('This folder has no assets.');
      return;
    }
    empty(container);
    const view = store.get('viewMode');
    if (view === 'list') renderList(assets);
    else renderGrid(assets);
    updateSelectionClasses();
  }

  function renderGrid(assets) {
    for (const a of assets) container.appendChild(renderCard(a));
  }

  function renderList(assets) {
    const table = el('table', { class: 'asset-list' },
      el('thead', {},
        el('tr', {},
          el('th', { class: 'asset-list__th asset-list__th--check' }, ''),
          el('th', { class: 'asset-list__th' }, 'Name'),
          el('th', { class: 'asset-list__th' }, 'Type'),
          el('th', { class: 'asset-list__th asset-list__th--num' }, 'Size'),
          el('th', { class: 'asset-list__th' }, 'Modified'),
        ),
      ),
    );
    const tbody = el('tbody');
    table.appendChild(tbody);
    for (const a of assets) tbody.appendChild(renderRow(a));
    container.appendChild(table);
  }

  function renderCard(a) {
    const thumbType = mimeIcon(a.format);
    return el('div', {
      class: 'asset-card',
      role: 'option',
      'data-id': a.id,
      tabindex: '0',
    },
      el('div', { class: 'asset-card__thumb', 'data-mime': thumbType }, icon(thumbType)),
      el('div', { class: 'asset-card__body' },
        el('div', { class: 'asset-card__name', title: a.name }, truncate(a.name, 36)),
        el('div', { class: 'asset-card__meta' },
          el('span', {}, fileSize(a.size)),
          el('span', { class: 'asset-card__dot' }, '·'),
          el('span', {}, a.format?.split('/')[1]?.toUpperCase() || 'FILE'),
        ),
      ),
    );
  }

  function renderRow(a) {
    return el('tr', { class: 'asset-row', 'data-id': a.id, role: 'option', tabindex: '0' },
      el('td', { class: 'asset-list__td' }, el('input', { type: 'checkbox', class: 'asset-row__check', 'aria-label': 'Select' })),
      el('td', { class: 'asset-list__td' },
        el('span', { class: 'asset-row__icon' }, icon(mimeIcon(a.format))),
        el('span', { class: 'asset-row__name' }, a.name),
      ),
      el('td', { class: 'asset-list__td asset-list__td--muted' }, a.format || ''),
      el('td', { class: 'asset-list__td asset-list__td--num' }, fileSize(a.size)),
      el('td', { class: 'asset-list__td asset-list__td--muted' }, date(a.repositoryMetadata?.['repo:modifyDate'])),
    );
  }

  // --- Selection logic ---

  function updateSelectionClasses() {
    const sel = new Set(store.get('selectedAssets').map(a => a.id));
    const single = store.get('selectedAsset')?.id;
    container.querySelectorAll('[data-id]').forEach(node => {
      const id = node.dataset.id;
      node.classList.toggle('is-selected', sel.has(id) || id === single);
      const cb = node.querySelector('.asset-row__check');
      if (cb) cb.checked = sel.has(id) || id === single;
    });
  }

  function assetById(id) {
    return store.get('assets').find(a => a.id === id);
  }

  function doSelect(id, modifier) {
    const assets = store.get('assets');
    const asset = assetById(id);
    if (!asset) return;

    if (modifier === 'toggle') {
      // Cmd/Ctrl click: toggle in multi-selection
      let current = [...store.get('selectedAssets')];
      const idx = current.findIndex(a => a.id === id);
      if (idx >= 0) current.splice(idx, 1);
      else current.push(asset);
      store.set('selectedAssets', current);
      store.set('selectedAsset', current.length === 1 ? current[0] : null);
      rangeAnchor = id;
    } else if (modifier === 'range' && rangeAnchor) {
      const a = assets.findIndex(x => x.id === rangeAnchor);
      const b = assets.findIndex(x => x.id === id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const range = assets.slice(lo, hi + 1);
        store.set('selectedAssets', range);
        store.set('selectedAsset', range.length === 1 ? range[0] : null);
      }
    } else {
      // Plain click: single select
      store.set('selectedAssets', [asset]);
      store.set('selectedAsset', asset);
      rangeAnchor = id;
    }
  }

  function onActivate(e, node) {
    const id = node.dataset.id;
    if (!id) return;
    const mod = e.shiftKey ? 'range' : (e.metaKey || e.ctrlKey ? 'toggle' : null);
    doSelect(id, mod);
  }

  delegate(container, '.asset-card', 'click', onActivate);
  delegate(container, '.asset-row', 'click', (e, row) => {
    // don't let a row click also count as a checkbox click
    if (e.target.matches('input[type=checkbox]')) return;
    onActivate(e, row);
  });
  delegate(container, '.asset-row__check', 'change', (e, cb) => {
    const row = cb.closest('.asset-row');
    const id = row?.dataset.id;
    if (!id) return;
    const asset = assetById(id);
    let current = [...store.get('selectedAssets')];
    if (cb.checked) {
      if (!current.find(a => a.id === id)) current.push(asset);
    } else {
      current = current.filter(a => a.id !== id);
    }
    store.set('selectedAssets', current);
    store.set('selectedAsset', current.length === 1 ? current[0] : null);
  });

  // Kick off an initial load (folder may already be selected from prior state)
  load();
}

/** Wire up the view toggle buttons in the toolbar. */
export function bindViewToggle() {
  const gridBtn = qs('#btn-view-grid');
  const listBtn = qs('#btn-view-list');
  const reflect = (mode) => {
    gridBtn.classList.toggle('is-active', mode === 'grid');
    listBtn.classList.toggle('is-active', mode === 'list');
  };
  on(gridBtn, 'click', () => store.set('viewMode', 'grid'));
  on(listBtn,  'click', () => store.set('viewMode', 'list'));
  store.subscribe('viewMode', reflect);
  reflect(store.get('viewMode'));
}
