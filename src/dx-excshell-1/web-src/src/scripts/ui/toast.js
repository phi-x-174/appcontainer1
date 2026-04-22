import { el, on } from '../lib/dom.js';
import { appEvents } from '../lib/events.js';
import { icon } from '../lib/icons.js';

// Map our semantic kinds to Spectrum Toast variants + icon names.
const KIND_MAP = {
  success: { variant: 'positive', icon: 'success' },
  info:    { variant: 'info',     icon: 'info' },
  warning: { variant: 'notice',   icon: 'warning' },
  error:   { variant: 'negative', icon: 'error' },
};

const DEFAULT_DURATIONS = {
  success: 4000,
  info:    4000,
  warning: 6000,
  error:   8000,
};

let containerEl = null;

function ensureContainer() {
  if (containerEl) return containerEl;
  containerEl = document.getElementById('toast-container');
  return containerEl;
}

function show(kind, message, detail) {
  const container = ensureContainer();
  if (!container) return;
  const conf = KIND_MAP[kind] || KIND_MAP.info;

  const node = el('div', {
    role: 'status',
    'aria-live': 'polite',
    class: `spectrum-Toast spectrum-Toast--${conf.variant} is-open`,
  },
    el('div', { class: 'spectrum-Toast-typeIcon' }, icon(conf.icon)),
    el('div', { class: 'spectrum-Toast-body' },
      el('div', { class: 'spectrum-Toast-content' },
        el('div', { class: 'toast__message' }, message),
        detail ? el('div', { class: 'toast__detail' }, detail) : null,
      ),
    ),
    el('div', { class: 'spectrum-Toast-buttons' },
      el('button', {
        class: 'spectrum-ActionButton spectrum-ActionButton--quiet spectrum-ActionButton--sizeS spectrum-Toast-closeButton',
        'aria-label': 'Dismiss',
        onclick: () => dismiss(node),
      }, el('span', { class: 'spectrum-ActionButton-label' }, '✕')),
    ),
  );

  container.appendChild(node);
  requestAnimationFrame(() => node.classList.add('is-shown'));

  const duration = DEFAULT_DURATIONS[kind] ?? 4000;
  const timer = setTimeout(() => dismiss(node), duration);
  node.addEventListener('mouseenter', () => clearTimeout(timer), { once: true });
  return node;
}

function dismiss(node) {
  if (!node || !node.isConnected) return;
  node.classList.remove('is-shown');
  node.classList.add('is-dismissed');
  setTimeout(() => node.remove(), 200);
}

export const toast = {
  success: (msg, detail) => show('success', msg, detail),
  info:    (msg, detail) => show('info',    msg, detail),
  warning: (msg, detail) => show('warning', msg, detail),
  error:   (msg, detail) => show('error',   msg, detail),
  dismissAll: () => {
    ensureContainer();
    containerEl?.querySelectorAll('.spectrum-Toast').forEach(dismiss);
  },
};

/** Wire application events → toasts. Call once from app bootstrap. */
export function bindGlobalToasts() {
  on(appEvents, 'metadata:saved', () => toast.success('Metadata updated'));
  on(appEvents, 'metadata:save-failed', (e) => {
    const err = e.detail?.error;
    // Only the sanitized error title surfaces — full body stripped in client.js.
    toast.error('Failed to save metadata', err?.message || 'Unknown error');
  });
  on(appEvents, 'bulk:applied', (e) => {
    const d = e.detail || {};
    if (d.failed === 0) toast.success(`Bulk update: ${d.succeeded} asset${d.succeeded === 1 ? '' : 's'} updated`);
    else if (d.succeeded === 0) toast.error(`Bulk update failed on all ${d.failed} asset${d.failed === 1 ? '' : 's'}`);
    else toast.warning(`Bulk update: ${d.succeeded} succeeded, ${d.failed} failed`);
  });
  on(appEvents, 'auth:expired', () => toast.error('Session expired', 'Please refresh your IMS token in Settings.'));
  on(appEvents, 'import:completed', (e) => {
    const d = e.detail || {};
    toast.success(`Import finished: ${d.imported ?? 0} imported`, d.failed ? `${d.failed} failed` : null);
  });
}
