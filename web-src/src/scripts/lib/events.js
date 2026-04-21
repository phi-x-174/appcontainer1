/**
 * Private application event bus.
 *
 * App-wide signals (metadata:saved, import:completed, bulk:applied,
 * auth:expired) go through this singleton EventTarget instead of window.
 * Dispatching on window would let any same-origin script listen or
 * impersonate the signal; a module-private bus does not.
 *
 * Usage:
 *   import { appEvents } from './lib/events.js';
 *   appEvents.dispatchEvent(new CustomEvent('metadata:saved', { detail: {...} }));
 *   appEvents.addEventListener('metadata:saved', (e) => { ... });
 */
export const appEvents = new EventTarget();

/** Convenience dispatch. */
export function emit(name, detail) {
  appEvents.dispatchEvent(new CustomEvent(name, { detail }));
}
