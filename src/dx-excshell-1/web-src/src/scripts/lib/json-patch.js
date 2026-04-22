/**
 * RFC 6902 JSON Patch builder.
 * Only the ops the Assets Author API accepts: add, replace, remove.
 */

const escapeToken = (t) => String(t).replace(/~/g, '~0').replace(/\//g, '~1');

/** Build a pointer from an array of segments: ['assetMetadata', 'dc:title'] → '/assetMetadata/dc:title'. */
export function pointer(...segments) {
  return '/' + segments.map(escapeToken).join('/');
}

export const add     = (path, value) => ({ op: 'add', path, value });
export const replace = (path, value) => ({ op: 'replace', path, value });
export const remove  = (path)        => ({ op: 'remove', path });

/**
 * Compute a minimal patch between two objects. Arrays are treated atomically
 * (replace the whole array, never deep-diff). Only primitives, plain objects,
 * and arrays are supported.
 */
export function diff(original, modified, basePath = '') {
  const ops = [];
  const a = original ?? {};
  const b = modified ?? {};

  const aKeys = new Set(isPlain(a) ? Object.keys(a) : []);
  const bKeys = new Set(isPlain(b) ? Object.keys(b) : []);

  // Additions and replacements
  for (const key of bKeys) {
    const path = basePath + '/' + escapeToken(key);
    if (!aKeys.has(key)) {
      ops.push(add(path, b[key]));
      continue;
    }
    const av = a[key];
    const bv = b[key];
    if (equal(av, bv)) continue;
    if (isPlain(av) && isPlain(bv)) {
      ops.push(...diff(av, bv, path));
    } else {
      ops.push(replace(path, bv));
    }
  }

  // Removals
  for (const key of aKeys) {
    if (!bKeys.has(key)) {
      ops.push(remove(basePath + '/' + escapeToken(key)));
    }
  }

  return ops;
}

function isPlain(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function equal(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => equal(v, b[i]));
  }
  if (isPlain(a) && isPlain(b)) {
    const ak = Object.keys(a), bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    return ak.every(k => equal(a[k], b[k]));
  }
  return false;
}

export function serialize(ops) {
  return JSON.stringify(ops, null, 2);
}
