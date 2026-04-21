/**
 * Thin wrappers that build the DOM shape Spectrum CSS expects.
 *
 * Why this module exists:
 *   Spectrum CSS requires specific HTML structures (e.g. a button needs a
 *   <span class="spectrum-Button-label"> child; a textfield needs an outer
 *   wrapper div). Wrapping those patterns once keeps the UI modules readable
 *   and makes it easy to update when Spectrum majors change.
 *
 * These are PURELY DOM helpers — no state, no events beyond what's passed in.
 */

import { el } from './dom.js';

/**
 * Primary / secondary / negative button.
 * @param {object} opts – variant: 'accent'|'primary'|'secondary'|'negative', size: 'S'|'M'|'L'|'XL'
 * @param {...Node|string} label – children for .spectrum-Button-label
 */
export function sButton({ variant = 'accent', size = 'M', quiet = false, type, onclick, disabled, id, class: extraClass, ariaLabel, title } = {}, ...label) {
  const sizeClass = size === 'M' ? '' : ` spectrum-Button--size${size}`;
  return el('button', {
    id,
    type,
    disabled,
    title,
    'aria-label': ariaLabel,
    class: `spectrum-Button spectrum-Button--${variant}${sizeClass}${quiet ? ' spectrum-Button--quiet' : ''}${extraClass ? ' ' + extraClass : ''}`,
    onclick,
  }, el('span', { class: 'spectrum-Button-label' }, ...label));
}

/**
 * Icon-only toolbar / close button.
 */
export function sActionButton({ size = 'M', quiet = true, onclick, id, ariaLabel, title, class: extraClass } = {}, ...label) {
  return el('button', {
    id,
    title,
    'aria-label': ariaLabel,
    class: `spectrum-ActionButton spectrum-ActionButton--size${size}${quiet ? ' spectrum-ActionButton--quiet' : ''}${extraClass ? ' ' + extraClass : ''}`,
    onclick,
  }, el('span', { class: 'spectrum-ActionButton-label' }, ...label));
}

/**
 * Single-line text input. For multi-line use sTextarea.
 */
export function sTextfield({ size = 'M', name, type = 'text', value = '', placeholder, oninput, disabled, id, class: extraClass } = {}) {
  const sizeClass = size === 'M' ? '' : ` spectrum-Textfield--size${size}`;
  return el('div', {
    class: `spectrum-Textfield${sizeClass}${extraClass ? ' ' + extraClass : ''}`,
  },
    el('input', {
      class: 'spectrum-Textfield-input',
      id, type, name, value, placeholder, oninput, disabled,
    }),
  );
}

export function sTextarea({ size = 'M', name, value = '', placeholder, oninput, rows, id, class: extraClass } = {}) {
  const sizeClass = size === 'M' ? '' : ` spectrum-Textfield--size${size}`;
  return el('div', {
    class: `spectrum-Textfield spectrum-Textfield--multiline${sizeClass}${extraClass ? ' ' + extraClass : ''}`,
  },
    el('textarea', {
      class: 'spectrum-Textfield-input',
      id, name, placeholder, oninput, rows,
    }, value),
  );
}

/**
 * Checkbox. Pass label as last arg. `onchange` fires on the underlying input.
 */
export function sCheckbox({ size = 'M', checked = false, onchange, name, class: extraClass } = {}, label) {
  return el('label', {
    class: `spectrum-Checkbox spectrum-Checkbox--size${size}${extraClass ? ' ' + extraClass : ''}`,
  },
    el('input', { class: 'spectrum-Checkbox-input', type: 'checkbox', name, checked, onchange }),
    el('span', { class: 'spectrum-Checkbox-box' }),
    label != null ? el('span', { class: 'spectrum-Checkbox-label' }, label) : null,
  );
}

/**
 * Badge. Variant is one of: neutral | informative | positive | notice | negative.
 */
export function sBadge({ variant = 'neutral', size = 'S', class: extraClass } = {}, ...text) {
  const sizeClass = size === 'M' ? '' : ` spectrum-Badge--size${size}`;
  return el('span', {
    class: `spectrum-Badge${sizeClass} spectrum-Badge--${variant}${extraClass ? ' ' + extraClass : ''}`,
  }, ...text);
}

/**
 * Dialog chrome. Children typically include .spectrum-Dialog-header, -content, -footer.
 */
export function sDialog({ size = 'S', class: extraClass } = {}, ...children) {
  return el('div', {
    role: 'dialog',
    class: `spectrum-Dialog spectrum-Dialog--size${size}${extraClass ? ' ' + extraClass : ''}`,
  }, ...children);
}

/**
 * Determinate progress bar. percent ∈ [0, 100].
 */
export function sProgressBar({ percent = 0, label, size = 'M', class: extraClass } = {}) {
  return el('div', {
    role: 'progressbar',
    'aria-valuenow': Math.round(percent),
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    class: `spectrum-ProgressBar spectrum-ProgressBar--size${size}${extraClass ? ' ' + extraClass : ''}`,
  },
    label ? el('div', { class: 'spectrum-ProgressBar-label' }, label) : null,
    el('div', { class: 'spectrum-ProgressBar-track' },
      el('div', { class: 'spectrum-ProgressBar-fill', style: { width: `${percent}%` } }),
    ),
  );
}

/**
 * Toast. variant: positive | negative | notice | info
 */
export function sToast({ variant = 'info', class: extraClass } = {}, ...content) {
  return el('div', {
    role: 'status',
    'aria-live': 'polite',
    class: `spectrum-Toast spectrum-Toast--${variant}${extraClass ? ' ' + extraClass : ''}`,
  }, ...content);
}

/**
 * Field label (used with sTextfield / sTextarea; associate via `for` attribute).
 */
export function sFieldLabel({ size = 'M', htmlFor, class: extraClass } = {}, ...children) {
  const sizeClass = size === 'M' ? '' : ` spectrum-FieldLabel--size${size}`;
  return el('label', {
    class: `spectrum-FieldLabel${sizeClass}${extraClass ? ' ' + extraClass : ''}`,
    for: htmlFor,
  }, ...children);
}
