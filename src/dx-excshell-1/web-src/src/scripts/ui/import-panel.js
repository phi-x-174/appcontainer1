import { el, empty, qs, on } from '../lib/dom.js';
import { sButton, sActionButton, sTextfield, sTextarea, sBadge, sDialog, sProgressBar, sFieldLabel } from '../lib/spectrum.js';
import { emit } from '../lib/events.js';
import { store } from '../lib/state.js';
import { importFromUrl, getImportStatus, getImportResult, pollImportJob } from '../api/import.js';
import { validateImportUrl } from '../config.js';
import { toast } from './toast.js';

export function mountImportPanel(root) {
  const overlay = root;

  let state = {
    urls: '',
    folder: null,    // { id, path, title }
    metaRows: [],    // [{ key, value }]
    phase: 'edit',   // 'edit' | 'running' | 'done'
    progress: null,  // { state, progress }
    result: null,    // { items }
    jobId: null,
  };

  function render() {
    empty(overlay);
    const card = sDialog({ size: 'M', class: 'import-panel' },
      el('div', { class: 'import-panel__header spectrum-Dialog-header' },
        el('h2', { class: 'spectrum-Dialog-heading' }, 'Import Assets from URL'),
        sActionButton({ size: 'M', ariaLabel: 'Close', onclick: close, class: 'spectrum-Dialog-closeButton' }, '✕'),
      ),
      el('div', { class: 'import-panel__body spectrum-Dialog-content' },
        state.phase === 'edit'    ? renderEdit()    : null,
        state.phase === 'running' ? renderRunning() : null,
        state.phase === 'done'    ? renderDone()    : null,
      ),
      el('div', { class: 'import-panel__footer spectrum-Dialog-footer' }, ...renderFooter()),
    );
    overlay.appendChild(card);
  }

  function renderEdit() {
    const current = store.get('currentFolder');
    const targetLabel = (state.folder || current)?.path || '(no folder selected)';
    return el('div', { class: 'import-panel__edit' },
      el('div', { class: 'field' },
        sFieldLabel({}, 'Asset URLs'),
        sTextarea({
          value: state.urls,
          rows: 6,
          placeholder: 'https://example.com/image.jpg\nhttps://example.com/brochure.pdf',
          oninput: (e) => { state.urls = e.target.value; },
        }),
        el('div', { class: 'field__hint' }, 'One URL per line.'),
      ),
      el('div', { class: 'field' },
        sFieldLabel({}, 'Target folder'),
        el('div', { class: 'import-panel__target' },
          el('code', {}, targetLabel),
          el('span', { class: 'field__hint' }, 'Selects the folder currently chosen in the left navigation.'),
        ),
      ),
      el('details', { class: 'import-panel__meta-details' },
        el('summary', {}, 'Apply metadata to imported assets (optional)'),
        el('div', { class: 'import-panel__meta-rows', id: 'meta-rows' },
          ...state.metaRows.map((row, i) => renderMetaRow(row, i)),
        ),
        sButton({ variant: 'secondary', size: 'S', onclick: addMetaRow }, '+ Add metadata field'),
      ),
    );
  }

  function renderMetaRow(row, i) {
    return el('div', { class: 'import-panel__meta-row', 'data-idx': i },
      sTextfield({ type: 'text', placeholder: 'Key (e.g., dc:title)', value: row.key,
        oninput: (e) => { state.metaRows[i].key = e.target.value; } }),
      sTextfield({ type: 'text', placeholder: 'Value', value: row.value,
        oninput: (e) => { state.metaRows[i].value = e.target.value; } }),
      sActionButton({ size: 'S', ariaLabel: 'Remove',
        onclick: () => { state.metaRows.splice(i, 1); render(); } }, '✕'),
    );
  }

  function addMetaRow() {
    state.metaRows.push({ key: '', value: '' });
    render();
  }

  function renderRunning() {
    const p = state.progress?.progress || { imported: 0, failed: 0, skipped: 0, total: 0 };
    const pct = p.total ? ((p.imported + p.failed + p.skipped) / p.total) * 100 : 30;
    return el('div', { class: 'import-panel__progress' },
      sProgressBar({ percent: pct, label: `Importing… (${p.imported} of ${p.total})` }),
      el('div', { class: 'import-panel__progress-meta' },
        el('span', {}, `Imported: ${p.imported}`),
        el('span', {}, `Failed: ${p.failed}`),
        el('span', {}, `Skipped: ${p.skipped}`),
      ),
    );
  }

  function renderDone() {
    const items = state.result?.items || [];
    const succeeded = items.filter(i => i.state === 'succeeded' || i.state === 'success').length;
    const failed = items.length - succeeded;
    return el('div', { class: 'import-panel__done' },
      el('div', { class: 'import-panel__done-summary' },
        sBadge({ variant: 'positive', size: 'S' }, `${succeeded} imported`),
        failed ? sBadge({ variant: 'negative', size: 'S', class: 'import-panel__done-summary-badge' }, `${failed} failed`) : null,
      ),
      el('ul', { class: 'import-panel__done-list' },
        ...items.slice(0, 30).map(i =>
          el('li', { class: `import-panel__done-item is-${i.state}` },
            el('span', {}, i.state === 'succeeded' || i.state === 'success' ? '✓' : '✕'),
            el('span', { class: 'import-panel__done-url', title: i.url }, i.url),
            i.assetId ? el('code', { class: 'import-panel__done-id' }, i.assetId) : null,
          ),
        ),
        items.length > 30 ? el('li', {}, `+${items.length - 30} more`) : null,
      ),
    );
  }

  function renderFooter() {
    if (state.phase === 'edit') return [
      sButton({ variant: 'secondary', onclick: close }, 'Cancel'),
      el('div', { style: { flex: 1 } }),
      sButton({ variant: 'accent', onclick: start }, 'Start Import'),
    ];
    if (state.phase === 'running') return [
      el('div', { class: 'field__hint' }, 'Polling job status…'),
    ];
    return [
      sButton({ variant: 'secondary', onclick: close }, 'Close'),
      el('div', { style: { flex: 1 } }),
      sButton({ variant: 'accent', onclick: reset }, 'Import More'),
    ];
  }

  async function start() {
    const rawUrls = state.urls.split('\n').map(s => s.trim()).filter(Boolean);
    if (rawUrls.length === 0) { toast.warning('Enter at least one URL'); return; }

    // Validate each URL client-side. Rejects non-https, loopback, private /
    // link-local addresses that would turn AEM into a confused-deputy SSRF.
    const urls = [];
    const rejected = [];
    for (const u of rawUrls) {
      const v = validateImportUrl(u);
      if (v.ok) urls.push(u);
      else rejected.push({ url: u, error: v.error });
    }
    if (rejected.length) {
      toast.error(`${rejected.length} URL${rejected.length === 1 ? '' : 's'} rejected`,
        rejected.slice(0, 3).map(r => `${r.error}: ${r.url}`).join('; '));
      if (urls.length === 0) return;
    }

    const folder = state.folder || store.get('currentFolder');
    if (!folder) { toast.warning('Select a target folder in the left navigation first'); return; }

    const assetMetadata = Object.fromEntries(
      state.metaRows.filter(r => r.key.trim()).map(r => [r.key.trim(), r.value]),
    );

    state.phase = 'running';
    state.progress = null;
    state.result = null;
    render();

    try {
      const accepted = await importFromUrl({
        folder: folder.id,
        items: urls.map(url => ({ url })),
        assetMetadata: Object.keys(assetMetadata).length ? assetMetadata : undefined,
      });
      const jobId = parseJobId(accepted?.location);
      if (!jobId) throw new Error('Server did not return a job ID');
      state.jobId = jobId;

      const final = await pollImportJob(jobId, (p) => { state.progress = p; render(); }, 400);

      try { state.result = await getImportResult(jobId); }
      catch { state.result = { items: [] }; }

      state.phase = 'done';
      emit('import:completed', final?.progress);
      render();
    } catch (e) {
      toast.error('Import failed', e.message || String(e));
      state.phase = 'edit';
      render();
    }
  }

  function parseJobId(location) {
    if (!location) return null;
    const m = location.match(/\/jobs\/([^/]+)\/status/);
    return m ? m[1] : null;
  }

  function reset() {
    state = { urls: '', folder: null, metaRows: [], phase: 'edit', progress: null, result: null, jobId: null };
    render();
  }

  function open() {
    overlay.hidden = false;
    render();
  }

  function close() {
    overlay.hidden = true;
  }

  on(overlay, 'click', (e) => { if (e.target === overlay) close(); });
  on(document, 'keydown', (e) => { if (!overlay.hidden && e.key === 'Escape') close(); });

  return { open, close, isOpen: () => !overlay.hidden };
}
