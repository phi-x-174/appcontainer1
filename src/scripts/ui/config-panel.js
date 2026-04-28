import { el, qs, empty, on } from '../lib/dom.js';
import { sButton, sActionButton, sTextfield, sTextarea, sDialog, sFieldLabel } from '../lib/spectrum.js';
import { getConfig, setConfig, resetConfig, validateProgramId, deriveHosts, inUnifiedShell } from '../config.js';
import { store } from '../lib/state.js';
import { apiKeyFromToken, decodeJwtPayload } from '../lib/jwt.js';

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
          'Client ID of a Developer Console integration subscribed to "AEM Assets Author API". The Unified Shell token\'s own client_id (exc_app) is NOT enrolled with AEM and cannot be used here.',
        ),
        field('IMS Bearer Token',
          sTextarea({
            name: 'token', placeholder: 'eyJ...', value: cfg.token, rows: 3,
            oninput: onTokenInput,
          }),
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

  // Auto-populate the API Key field from the token when the user hasn't
  // typed their own. We consider the field "user-owned" the moment its
  // value diverges from whatever we last derived (tracked on the element).
  function onTokenInput(ev) {
    const p = qs('.config-panel', overlay);
    const keyEl = qs('[name=apiKey]', p);
    if (!keyEl) return;
    const derived = apiKeyFromToken(ev.target.value);
    const current = keyEl.value.trim();
    const lastDerived = keyEl.dataset.derived || '';
    if (derived && (current === '' || current === lastDerived)) {
      keyEl.value = derived;
      keyEl.dataset.derived = derived;
    }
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

  async function probe(url, headers) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), 10_000);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      let bodySnippet = '';
      try { bodySnippet = (await res.text()).slice(0, 300); } catch { /* ignore */ }
      return { ok: true, status: res.status, statusText: res.statusText, headers: res.headers, body: bodySnippet };
    } catch (err) {
      return { ok: false, err };
    } finally {
      clearTimeout(timer);
    }
  }

  async function doTest() {
    const next = collect();
    if (next.mode === 'mock') { setStatus('Mock mode — connection OK (simulated)', 'success'); return; }
    const pv = validateProgramId(next.programId);
    if (!pv.ok) { setStatus('Program ID: ' + pv.error, 'error'); return; }
    if (!next.token) { setStatus('IMS bearer token is required for a live test', 'error'); return; }

    const { authorHost } = deriveHosts(next.programId);
    const claims = decodeJwtPayload(next.token) || {};
    const imsOrg = store.get('shell.imsOrg') || claims.owning_org_id || claims.ims_org_id || '';

    const headers = { Accept: 'application/json', Authorization: `Bearer ${next.token}` };
    if (next.apiKey) headers['X-Api-Key'] = next.apiKey;
    if (imsOrg)      headers['x-gw-ims-org-id'] = imsOrg;

    setStatus(`Testing ${authorHost}…`, 'info');

    // Try a cheap discovery path first; fall back to /adobe/folders if
    // /adobe/repository/info doesn't exist on this tier. Some AEM-CS
    // deployments expose one but not the other.
    const probes = [
      `${authorHost}/adobe/repository/info`,
      `${authorHost}/adobe/folders`,
    ];
    let last;
    for (const url of probes) {
      last = await probe(url, headers);
      if (last.ok && last.status < 400) break;
    }

    if (!last.ok) {
      const msg = last.err?.name === 'TimeoutError'
        ? 'Timed out after 10s — host unreachable or blocked by CORS/CSP.'
        : `Network error: ${last.err?.message || last.err}`;
      setStatus(msg, 'error');
      return;
    }

    const { status, statusText, body } = last;
    if (status >= 200 && status < 300) {
      setStatus(`Connected — ${authorHost} responded ${status}`, 'success');
      return;
    }

    const diag = [];
    diag.push(`client_id=${next.apiKey || '(none)'}`);
    diag.push(`ims-org=${imsOrg || '(none — not in token or shell context)'}`);
    if (claims.as) diag.push(`as=${claims.as}`);
    if (claims.scope) diag.push(`scope=${String(claims.scope).split(/[\s,]+/).slice(0, 3).join(',')}…`);

    if (status === 401) {
      setStatus(`401 Unauthorized — token invalid/expired. ${diag.join(' · ')}`, 'error');
    } else if (status === 403) {
      // AEM-CS uses 403 for many causes. 403003 "Api Key is invalid" is
      // the most common one under Unified Shell: the token's client_id is
      // `exc_app` (Shell's own OAuth client), which is not enrolled as an
      // AEM API consumer. The user has to paste their own Developer
      // Console integration's client_id into the API Key field.
      const isBadApiKey = /403003|Api Key is invalid/i.test(body || '');
      let hint;
      if (isBadApiKey) {
        hint = 'AEM returned 403003 "Api Key is invalid". The X-Api-Key you sent is not enrolled as an AEM API consumer. Paste the client_id of a Developer Console integration that\'s subscribed to "AEM Assets Author API" into the API Key field above — the Unified Shell\'s own exc_app client_id will not work.';
      } else if (!imsOrg) {
        hint = 'No IMS org header was available — in standalone mode paste a user token that carries owning_org_id, or configure shell context.';
      } else {
        hint = 'Token+org sent but program denied access. Likely the user lacks the "AEM Assets - Assets API" product profile, or the token audience is wrong.';
      }
      setStatus(`403 Forbidden — ${hint} ${diag.join(' · ')}`, 'error');
    } else if (status === 404) {
      setStatus(`404 Not Found — ${authorHost} is reachable but the Assets API endpoints are missing. Wrong program, or API not enabled on this tier. ${diag.join(' · ')}`, 'error');
    } else {
      setStatus(`${status} ${statusText || ''} — ${body || '(no body)'} ${diag.join(' · ')}`.trim(), 'error');
    }
    console.warn('[config-panel] test connection failed', { status, statusText, body, claims });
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
