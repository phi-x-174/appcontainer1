import { el, empty, qs } from '../lib/dom.js';
import { sButton, sTextfield, sTextarea, sCheckbox, sProgressBar } from '../lib/spectrum.js';
import { emit } from '../lib/events.js';
import { icon } from '../lib/icons.js';
import { mimeIcon } from '../lib/format.js';
import { getMetadata, patchMetadata } from '../api/assets.js';

const EDITABLE_FIELDS = [
  { label: 'Title',       key: 'dc:title',       type: 'text' },
  { label: 'Description', key: 'dc:description', type: 'textarea' },
  { label: 'Creator',     key: 'dc:creator',     type: 'text' },
  { label: 'Tags',        key: 'cq:tags',        type: 'tags' },
];

/**
 * Renders the bulk-editor UI into `container` for the given set of assets.
 * Kicks off a background fetch of each asset's metadata to compute common values.
 */
export function renderBulkEditor(container, assets) {
  empty(container);

  const state = {
    assets,
    metadataById: new Map(), // assetId → { body, etag } | { error }
    fetchDone: false,
    updates: new Map(),      // key → { action: 'set'|'clear', value }
    applying: false,
    results: new Map(),      // assetId → { status: 'pending'|'success'|'failed', error? }
  };

  const root = el('div', { class: 'bulk-editor' });
  container.appendChild(root);
  render();

  fetchAll();

  async function fetchAll() {
    await Promise.all(assets.map(async (a) => {
      try {
        const md = await getMetadata(a.id);
        state.metadataById.set(a.id, { body: md, etag: md.__etag });
      } catch (e) {
        state.metadataById.set(a.id, { error: e });
      }
    }));
    state.fetchDone = true;
    render();
  }

  function render() {
    empty(root);
    root.appendChild(renderHeader());
    if (!state.fetchDone) {
      root.appendChild(el('div', { class: 'placeholder' }, 'Loading metadata for selected assets…'));
      return;
    }
    root.appendChild(renderFieldsTable());
    root.appendChild(renderActions());
    if (state.applying || state.results.size > 0) {
      root.appendChild(renderResults());
    }
  }

  function renderHeader() {
    return el('div', { class: 'bulk-editor__header' },
      el('div', { class: 'bulk-editor__title' }, `Edit ${assets.length} assets`),
      el('div', { class: 'bulk-editor__subtitle' },
        'Check a field to update it across all selected assets. ' +
        'Unchecked fields are left untouched.'),
      el('ul', { class: 'bulk-editor__asset-list' },
        ...assets.slice(0, 10).map(a =>
          el('li', {},
            icon(mimeIcon(a.format)),
            el('span', { style: { marginInlineStart: 'var(--space-sm)' } }, a.name),
          ),
        ),
        assets.length > 10 ? el('li', { class: 'bulk-editor__more' }, `+${assets.length - 10} more`) : null,
      ),
    );
  }

  function renderFieldsTable() {
    const list = el('div', { class: 'bulk-editor__fields' });
    for (const f of EDITABLE_FIELDS) {
      const common = computeCommonValue(f.key);
      const update = state.updates.get(f.key);
      const enabled = !!update;
      const row = el('div', { class: 'bulk-editor__field' },
        el('div', { class: 'bulk-editor__field-label' },
          sCheckbox({
            checked: enabled,
            onchange: (e) => toggleField(f.key, e.target.checked),
          }, f.label),
        ),
        el('div', { class: 'bulk-editor__field-current' },
          el('span', { class: 'bulk-editor__field-current-label' }, 'Current:'),
          el('span', {
            class: 'bulk-editor__field-current-value' + (common.mixed ? ' is-mixed' : ''),
          }, common.mixed ? 'Mixed (varies across assets)' : formatValue(common.value)),
        ),
        enabled ? renderEditorInput(f, update) : null,
      );
      list.appendChild(row);
    }
    return list;
  }

  function renderEditorInput(field, update) {
    const actionRow = el('div', { class: 'bulk-editor__field-action' },
      el('label', { class: 'bulk-editor__action-radio' },
        el('input', { type: 'radio', name: `action-${field.key}`, checked: update.action === 'set',
          onchange: () => setAction(field.key, 'set'),
        }),
        el('span', {}, 'Set to:'),
      ),
      el('label', { class: 'bulk-editor__action-radio' },
        el('input', { type: 'radio', name: `action-${field.key}`, checked: update.action === 'clear',
          onchange: () => setAction(field.key, 'clear'),
        }),
        el('span', {}, 'Clear'),
      ),
    );

    let input;
    if (update.action === 'clear') {
      input = el('div', { class: 'bulk-editor__field-cleared' }, 'This field will be removed from all selected assets.');
    } else if (field.type === 'textarea') {
      input = sTextarea({
        value: update.value ?? '',
        oninput: (e) => setValue(field.key, e.target.value),
        rows: 3,
      });
    } else if (field.type === 'tags') {
      input = sTextfield({
        type: 'text',
        placeholder: 'tag1, tag2, tag3',
        value: Array.isArray(update.value) ? update.value.join(', ') : (update.value ?? ''),
        oninput: (e) => {
          const list = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
          setValue(field.key, list);
        },
      });
    } else {
      input = sTextfield({
        type: 'text',
        value: update.value ?? '',
        oninput: (e) => setValue(field.key, e.target.value),
      });
    }

    return el('div', { class: 'bulk-editor__field-editor' }, actionRow, input);
  }

  function toggleField(key, on) {
    if (on) state.updates.set(key, { action: 'set', value: '' });
    else state.updates.delete(key);
    render();
  }

  function setAction(key, action) {
    const cur = state.updates.get(key) || {};
    state.updates.set(key, { ...cur, action });
    render();
  }

  function setValue(key, value) {
    const cur = state.updates.get(key) || { action: 'set' };
    state.updates.set(key, { ...cur, value });
    // don't re-render on every keystroke; just mutate
  }

  function renderActions() {
    const count = state.updates.size;
    return el('div', { class: 'bulk-editor__actions' },
      el('div', { class: 'bulk-editor__actions-hint' },
        count === 0 ? 'No fields selected for update.' :
        `Will apply ${count} change${count === 1 ? '' : 's'} to ${assets.length} assets.`,
      ),
      el('div', { style: { flex: 1 } }),
      sButton({
        variant: 'accent',
        disabled: count === 0 || state.applying,
        onclick: apply,
      }, state.applying ? 'Applying…' : 'Apply'),
    );
  }

  function renderResults() {
    const entries = [...state.results.entries()];
    const done = entries.filter(([, r]) => r.status !== 'pending').length;
    const failed = entries.filter(([, r]) => r.status === 'failed').length;
    const succeeded = done - failed;

    return el('div', { class: 'bulk-editor__results' },
      sProgressBar({
        percent: (done / entries.length) * 100,
        label: state.applying
          ? `Updating ${done} of ${entries.length}…`
          : `Finished: ${succeeded} succeeded, ${failed} failed.`,
      }),
      el('ul', { class: 'bulk-editor__result-list' },
        ...entries.map(([id, r]) => {
          const asset = assets.find(a => a.id === id);
          return el('li', { class: `bulk-editor__result is-${r.status}` },
            el('span', { class: 'bulk-editor__result-status' },
              r.status === 'success' ? '✓' : r.status === 'failed' ? '✕' : '…'),
            el('span', { class: 'bulk-editor__result-name' }, asset?.name || id),
            r.error ? el('span', { class: 'bulk-editor__result-error' }, r.error.message || String(r.error)) : null,
          );
        }),
      ),
    );
  }

  async function apply() {
    if (state.applying || state.updates.size === 0) return;

    // Build patch operations applicable to every asset
    const ops = [];
    for (const [key, update] of state.updates) {
      const path = `/assetMetadata/${key}`;
      if (update.action === 'clear') {
        ops.push({ op: 'remove', path });
      } else {
        ops.push({ op: 'replace', path, value: update.value });
      }
    }

    state.applying = true;
    state.results.clear();
    for (const a of assets) state.results.set(a.id, { status: 'pending' });
    render();

    for (const a of assets) {
      const md = state.metadataById.get(a.id);
      const etag = md?.etag;
      try {
        // Clean the patch for this asset: skip "remove" ops on fields that don't exist
        const assetOps = ops.filter(op => {
          if (op.op !== 'remove') return true;
          const key = op.path.split('/').pop();
          return md?.body?.assetMetadata?.[key] !== undefined;
        });
        if (assetOps.length === 0) {
          state.results.set(a.id, { status: 'success' });
        } else {
          await patchMetadata(a.id, assetOps, etag);
          state.results.set(a.id, { status: 'success' });
        }
      } catch (e) {
        state.results.set(a.id, { status: 'failed', error: e });
      }
      render();
    }

    state.applying = false;
    emit('bulk:applied', {
      total: assets.length,
      succeeded: [...state.results.values()].filter(r => r.status === 'success').length,
      failed: [...state.results.values()].filter(r => r.status === 'failed').length,
    });
    render();
  }

  // ---- helpers ----

  function computeCommonValue(key) {
    let seen;
    let first = true;
    for (const a of assets) {
      const md = state.metadataById.get(a.id);
      const v = md?.body?.assetMetadata?.[key];
      if (first) { seen = v; first = false; continue; }
      if (!valuesEqual(seen, v)) return { mixed: true };
    }
    return { value: seen };
  }
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => valuesEqual(v, b[i]));
  }
  return false;
}

function formatValue(v) {
  if (v == null) return '(not set)';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '(empty)';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
