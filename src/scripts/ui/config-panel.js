import { el, qs, empty, on } from '../lib/dom.js';
import { sButton, sActionButton, sTextfield, sTextarea, sDialog, sFieldLabel } from '../lib/spectrum.js';
import { getConfig, setConfig, resetConfig, validateProgramId, deriveHosts, inUnifiedShell } from '../config.js';
import { store } from '../lib/state.js';

export function mountConfigPanel(root) {
  const overlay = root;

  function field(label, inputEl, hint, htmlFor) {
    return el('div', { class: 'field' },
      sFieldLabel({ htmlFor }, label),
      inputEl,
      hint ? el('div', { class: 'field__hint' }, hint) : null,
    );
  }

  function option(value, label, selected) {
    const o = el('option', { value }, label);
    if (selected) o.selected = true;
    return o;
  }

  function render() {
    empty(overlay);
    const cfg = getConfig();
    const shell = inUnifiedShell();
    const panel = sDialog({ size: 'M', class: 'config-panel' },
      el('div', { class: 'config-panel__header spectrum-Dialog-header' },
        el('h2', { class: 'spectrum-Dialog-heading' }, 'Configuration'),
        sActionButton({ size: 'M', ariaLabel: 'Close', onclick: close, class: 'spectrum-Dialog-closeButton' }, '✕'),
      ),
      el('div', { class: 'config-panel__body spectrum-Dialog-content' },
        // Mode toggle is hidden in Unified Shell — forced to live and read-only.
        shell
          ? el('div', { class: 'field' },
              sFieldLabel({}, 'Mode'),
              el('div', { class: 'field__hint' }, 'Locked to Live under Unified Shell.'),
            )
          : field('Mode',
              el('select', { class: 'config-panel__select', name: 'mode' },
                option('mock', 'Mock (no AEM required)', cfg.mode === 'mock'),
                option('live', 'Live (real AEM)', cfg.mode === 'live'),
              ),
              'Mock mode uses canned responses; Live mode calls your AEM instance.',
            ),
        field('AEM Program ID',
          sTextfield({
            name: 'programId', type: 'text',
            placeholder: 'pXXXXX-eYYYYYY[-cmstg]',
            value: cfg.programId || '',
          }),
          derivedHintText(cfg.programId),
        ),
        field('API Key (Client ID)',
          sTextfield({ name: 'apiKey', type: 'text', value: cfg.apiKey }),
        ),
        field('IMS Bearer Token',
          sTextarea({ name: 'token', placeholder: 'eyJ...', value: cfg.token, rows: 3 }),
          'Used only when Mode is Live.',
        ),
        el('div', { class: 'config-panel__status', id: 'config-status' }),
      ),
      el('div', { class: 'config-panel__footer spectrum-Dialog-footer' },
        sButton({ variant: 'secondary', onclick: doReset }, 'Reset'),
        el('div', { style: { flex: 1 } }),
        sButton({ variant: 'secondary', onclick: doTest }, 'Test Connection'),
        sButton({ variant: 'accent', onclick: doSave }, 'Save'),
      ),
    );
    overlay.appendChild(panel);
  }

  function collect() {
    const p = qs('.config-panel', overlay);
    const modeSelect = qs('[name=mode]', p);
    return {
      // If the mode select is hidden (shell-locked), keep whatever the store has.
      mode: modeSelect ? modeSelect.value : getConfig().mode,
      programId: qs('[name=programId]', p).value.trim(),
      apiKey: qs('[name=apiKey]', p).value.trim(),
      token: qs('[name=token]', p).value.trim(),
    };
  }

  function derivedHintText(programId) {
    if (!programId) return 'Derives author/publish/delivery hosts automatically.';
    const v = validateProgramId(programId);
    if (!v.ok) return v.error;
    const { authorHost, publishHost, deliveryHost } = deriveHosts(programId);
    return `author: ${authorHost}  •  publish: ${publishHost}  •  delivery: ${deliveryHost}`;
  }

  function setStatus(msg, kind = 'info') {
    const s = qs('#config-status', overlay);
    if (!s) return;
    s.textContent = msg;
    s.className = `config-panel__status config-panel__status--${kind}`;
  }

  function doSave() {
    const next = collect();
    if (next.mode === 'live') {
      const pv = validateProgramId(next.programId);
      if (!pv.ok) { setStatus('Program ID: ' + pv.error, 'error'); return; }
    }
    setConfig(next);
    setStatus('Saved', 'success');
    setTimeout(close, 400);
  }

  function doReset() {
    resetConfig();
    render();
    setStatus('Reset to defaults', 'info');
  }

  async function doTest() {
    const next = collect();
    if (next.mode === 'mock') { setStatus('Mock mode — connection OK (simulated)', 'success'); return; }
    if (!next.programId) { setStatus('Enter a program ID first', 'error'); return; }
    setStatus('Live connection test not yet implemented', 'warning');
  }

  function open() {
    overlay.hidden = false;
    overlay.classList.add('spectrum-Underlay', 'is-open');
    store.set('configPanelOpen', true);
    render();
  }

  function close() {
    overlay.hidden = true;
    overlay.classList.remove('is-open');
    store.set('configPanelOpen', false);
  }

  on(overlay, 'click', (e) => { if (e.target === overlay) close(); });
  on(document, 'keydown', (e) => { if (!overlay.hidden && e.key === 'Escape') close(); });

  return { open, close, isOpen: () => !overlay.hidden };
}
