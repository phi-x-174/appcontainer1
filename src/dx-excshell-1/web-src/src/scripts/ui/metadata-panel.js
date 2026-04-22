import { el, empty, on, qs } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { store } from '../lib/state.js';
import { fileSize, date, mimeIcon } from '../lib/format.js';
import { sButton, sTextfield, sTextarea, sBadge, sFieldLabel } from '../lib/spectrum.js';
import { emit } from '../lib/events.js';
import { getMetadata, patchMetadata } from '../api/assets.js';
import { diff, serialize } from '../lib/json-patch.js';
import { renderBulkEditor } from './bulk-editor.js';
import { renderRelationsSection } from './relations-viewer.js';

const DC_PREFIX = 'dc:';
const CQ_PREFIX = 'cq:';

/**
 * Fields exposed in the editable General section.
 * pointer = JSON Pointer inside the metadata document.
 */
const EDITABLE_FIELDS = [
  { label: 'Title',       key: 'dc:title',       type: 'text' },
  { label: 'Description', key: 'dc:description', type: 'textarea' },
  { label: 'Creator',     key: 'dc:creator',     type: 'text' },
];

export function mountMetadataPanel(root) {
  empty(root);
  const panel = el('div', { class: 'metadata-panel' });
  root.appendChild(panel);

  let currentAssetId = null;

  store.subscribe('selectedAsset', handleSelection);
  store.subscribe('selectedAssets', handleSelection);
  store.subscribe('metadataEditing', () => renderCurrent());
  store.subscribe('metadata', () => renderCurrent());

  handleSelection();

  async function handleSelection() {
    const single = store.get('selectedAsset');
    const multi  = store.get('selectedAssets') || [];

    if (multi.length > 1) {
      store.set('metadataEditing', false);
      renderMulti(multi);
      currentAssetId = null;
      return;
    }

    const asset = single || (multi.length === 1 ? multi[0] : null);
    if (!asset) {
      store.set('metadataEditing', false);
      renderEmpty();
      currentAssetId = null;
      return;
    }

    if (asset.id === currentAssetId && store.get('metadata')) {
      renderAsset(asset, store.get('metadata'));
      return;
    }

    currentAssetId = asset.id;
    store.set('metadataEditing', false);
    store.set('metadataDirty', {});
    renderLoading(asset);
    try {
      const md = await getMetadata(asset.id);
      if (asset.id !== currentAssetId) return;
      store.set('metadata', md);
      store.set('metadataEtag', md?.__etag || null);
      renderAsset(asset, md);
    } catch (e) {
      console.error('[metadata-panel] load failed', e);
      renderError(asset, e);
    }
  }

  function renderCurrent() {
    const asset = store.get('selectedAsset') || (store.get('selectedAssets')?.[0]);
    const md = store.get('metadata');
    if (asset && md && currentAssetId === asset.id) renderAsset(asset, md);
  }

  function renderEmpty() {
    empty(panel);
    panel.appendChild(el('div', { class: 'placeholder' }, 'Select an asset to view details'));
  }

  function renderMulti(assets) {
    empty(panel);
    renderBulkEditor(panel, assets);
  }

  function renderLoading(asset) {
    empty(panel);
    panel.appendChild(renderHeader(asset));
    panel.appendChild(el('div', { class: 'placeholder' }, 'Loading metadata…'));
  }

  function renderError(asset, e) {
    empty(panel);
    panel.appendChild(renderHeader(asset));
    panel.appendChild(el('div', { class: 'metadata-panel__error' },
      `Failed to load metadata: ${e.message || e}`));
  }

  function renderHeader(asset, editing = false) {
    return el('div', { class: 'metadata-panel__header' },
      el('div', { class: 'metadata-panel__preview', 'data-mime': mimeIcon(asset.format) },
        icon(mimeIcon(asset.format)),
      ),
      el('div', { class: 'metadata-panel__title-wrap' },
        el('div', { class: 'metadata-panel__title', title: asset.name }, asset.name),
        el('div', { class: 'metadata-panel__subtitle' },
          sBadge({ variant: 'informative', size: 'S' }, asset.format?.split('/')[1]?.toUpperCase() || 'FILE'),
          el('span', { style: { marginInlineStart: 'var(--space-sm)' } }, fileSize(asset.size)),
        ),
      ),
      editing ? null : sButton({ variant: 'secondary', size: 'S', onclick: () => enterEditMode(), class: 'metadata-panel__edit-btn' }, 'Edit'),
    );
  }

  function enterEditMode() {
    const md = store.get('metadata');
    if (!md) return;
    store.set('metadataDirty', structuredClone(md));
    store.set('metadataEditing', true);
  }

  function cancelEdit() {
    store.set('metadataEditing', false);
    store.set('metadataDirty', {});
  }

  async function saveEdit() {
    const asset = store.get('selectedAsset') || store.get('selectedAssets')?.[0];
    if (!asset) return;
    const original = store.get('metadata');
    const modified = store.get('metadataDirty');
    const etag = store.get('metadataEtag');
    const patch = diff({ assetMetadata: original.assetMetadata || {} }, { assetMetadata: modified.assetMetadata || {} });
    if (patch.length === 0) {
      cancelEdit();
      return;
    }
    try {
      const saveBtn = qs('.metadata-panel__save-btn', panel);
      const saveLbl = saveBtn?.querySelector('.spectrum-Button-label');
      if (saveBtn) { saveBtn.disabled = true; if (saveLbl) saveLbl.textContent = 'Saving…'; }
      const updated = await patchMetadata(asset.id, patch, etag);
      store.set('metadata', updated);
      store.set('metadataEtag', updated?.__etag || null);
      store.set('metadataEditing', false);
      store.set('metadataDirty', {});
      emit('metadata:saved', { assetId: asset.id, patch });
    } catch (e) {
      console.error('[metadata-panel] save failed');
      emit('metadata:save-failed', { assetId: asset.id, error: e });
      const err = qs('.metadata-panel__save-error', panel) || panel.appendChild(el('div', { class: 'metadata-panel__error metadata-panel__save-error' }));
      err.textContent = `Save failed: ${e.message || e}`;
      const saveBtn = qs('.metadata-panel__save-btn', panel);
      const saveLbl = saveBtn?.querySelector('.spectrum-Button-label');
      if (saveBtn) { saveBtn.disabled = false; if (saveLbl) saveLbl.textContent = 'Save'; }
    }
  }

  function renderAsset(asset, md) {
    const editing = !!store.get('metadataEditing');
    empty(panel);
    panel.appendChild(renderHeader(asset, editing));

    if (editing) {
      panel.appendChild(renderEditor(asset, md));
    } else {
      panel.appendChild(renderReadonly(asset, md));
    }
  }

  function renderReadonly(asset, md) {
    const frag = document.createDocumentFragment();
    const am = md?.assetMetadata || {};
    const rm = md?.repositoryMetadata || {};

    const general = [
      ['Title', am['dc:title']],
      ['Description', am['dc:description']],
      ['Format', am['dc:format'] || asset.format],
      ['Size', fileSize(rm['repo:size'] ?? asset.size)],
      ['Created', date(rm['repo:createDate'])],
      ['Modified', date(rm['repo:modifyDate'])],
      ['Path', rm['repo:path']],
    ].filter(([, v]) => v != null && v !== '');

    const dc     = Object.entries(am).filter(([k]) => k.startsWith(DC_PREFIX));
    const custom = Object.entries(am).filter(([k]) => !k.startsWith(DC_PREFIX) && !k.startsWith(CQ_PREFIX));
    const repo   = Object.entries(rm);
    const tags   = am['cq:tags'];

    frag.appendChild(section('General', general.map(([k, v]) => kvRow(k, v))));

    if (Array.isArray(tags) && tags.length) {
      frag.appendChild(section('Tags',
        [el('div', { class: 'metadata-panel__tags' },
          ...tags.map(t => sBadge({ variant: 'neutral', size: 'S' }, t)),
        )],
      ));
    }

    if (dc.length)     frag.appendChild(section('Dublin Core', dc.map(([k, v]) => kvRow(k, v))));
    if (custom.length) frag.appendChild(section('Custom', custom.map(([k, v]) => kvRow(k, v))));
    if (repo.length)   frag.appendChild(section('Repository', repo.map(([k, v]) => kvRow(k, v)), true));

    const relationsHolder = el('div', { class: 'metadata-panel__section-body relations' });
    const relationsSection = el('details', { class: 'metadata-panel__section', open: true },
      el('summary', { class: 'metadata-panel__section-title' }, 'Relations'),
      relationsHolder,
    );
    frag.appendChild(relationsSection);
    renderRelationsSection(relationsHolder, asset);

    const rawPre = el('pre', { class: 'metadata-panel__raw' }, JSON.stringify(md, null, 2));
    frag.appendChild(el('details', { class: 'metadata-panel__details' },
      el('summary', {}, 'Raw JSON'),
      rawPre,
    ));
    return frag;
  }

  function renderEditor(asset, md) {
    const dirty = store.get('metadataDirty') || {};
    dirty.assetMetadata = dirty.assetMetadata || {};
    const am = dirty.assetMetadata;

    const onChange = (key) => (e) => {
      const v = e.target.value;
      if (v === '') delete am[key]; else am[key] = v;
      store.set('metadataDirty', dirty);
      updateDiffPreview();
    };

    const onTagsChange = (e) => {
      const raw = e.target.value.trim();
      am['cq:tags'] = raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : [];
      if (am['cq:tags'].length === 0) delete am['cq:tags'];
      store.set('metadataDirty', dirty);
      updateDiffPreview();
    };

    const editor = el('div', { class: 'metadata-panel__editor' },
      el('div', { class: 'metadata-panel__editor-hint' }, 'Edits generate RFC 6902 JSON Patch operations.'),
      ...EDITABLE_FIELDS.map(f => {
        const value = am[f.key] ?? '';
        const input = f.type === 'textarea'
          ? sTextarea({ name: f.key, value, oninput: onChange(f.key), rows: 3 })
          : sTextfield({ name: f.key, type: 'text', value, oninput: onChange(f.key) });
        return el('div', { class: 'field' },
          sFieldLabel({}, f.label),
          input,
          el('div', { class: 'field__hint' }, `pointer: /assetMetadata/${f.key}`),
        );
      }),
      el('div', { class: 'field' },
        sFieldLabel({}, 'Tags (comma-separated)'),
        sTextfield({
          name: 'cq:tags',
          type: 'text',
          value: Array.isArray(am['cq:tags']) ? am['cq:tags'].join(', ') : '',
          oninput: onTagsChange,
        }),
        el('div', { class: 'field__hint' }, 'pointer: /assetMetadata/cq:tags'),
      ),

      el('details', { class: 'metadata-panel__details', id: 'diff-preview-details' },
        el('summary', {}, 'Patch preview'),
        el('pre', { class: 'metadata-panel__raw', id: 'diff-preview' }, '[]'),
      ),

      el('div', { class: 'metadata-panel__actions' },
        sButton({ variant: 'secondary', onclick: cancelEdit }, 'Cancel'),
        el('div', { style: { flex: 1 } }),
        sButton({ variant: 'accent', onclick: saveEdit, class: 'metadata-panel__save-btn' }, 'Save'),
      ),
    );

    // Prime the diff preview
    queueMicrotask(updateDiffPreview);
    return editor;
  }

  function updateDiffPreview() {
    const pre = qs('#diff-preview', panel);
    if (!pre) return;
    const original = store.get('metadata') || {};
    const modified = store.get('metadataDirty') || {};
    const ops = diff(
      { assetMetadata: original.assetMetadata || {} },
      { assetMetadata: modified.assetMetadata || {} },
    );
    pre.textContent = ops.length ? serialize(ops) : '[] (no changes)';
  }

  function section(title, children, startCollapsed = false) {
    return el('details', { class: 'metadata-panel__section', open: !startCollapsed },
      el('summary', { class: 'metadata-panel__section-title' }, title),
      el('div', { class: 'metadata-panel__section-body' }, ...children),
    );
  }

  function kvRow(key, value) {
    return el('div', { class: 'metadata-panel__kv' },
      el('div', { class: 'metadata-panel__key', title: key }, key),
      el('div', { class: 'metadata-panel__value', title: formatValue(value) }, formatValue(value)),
    );
  }

  function formatValue(v) {
    if (v == null) return '—';
    if (Array.isArray(v)) return v.join(', ');
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }
}

/** Wire the detail-panel close button. */
export function bindDetailPanelClose() {
  const btn = qs('#btn-close-detail');
  if (!btn) return;
  on(btn, 'click', () => {
    store.set('selectedAsset', null);
    store.set('selectedAssets', []);
  });
}
