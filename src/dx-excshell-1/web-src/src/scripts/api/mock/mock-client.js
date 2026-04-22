import {
  mockFolders, mockAssetsByFolder, mockMetadataByAsset,
  mockRenditionsByAsset, mockRelationsByAsset, mockImportJobs,
  ROOT_FOLDER_ID,
} from './mock-data.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const randomLatency = () => 150 + Math.random() * 250;

function ok(body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function accepted(location) {
  return new Response(null, {
    status: 202,
    headers: { Location: location, 'Retry-After': '1' },
  });
}

function problem(status, title, detail) {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, detail }), {
    status, headers: { 'Content-Type': 'application/problem+json' },
  });
}

/**
 * Intercepts requests that would go to AEM. Matches against the pathname
 * of the requested URL (the client generates URLs under http://mock.local).
 */
export async function mockFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || 'GET').toUpperCase();
  const parsed = new URL(url, 'http://mock.local');
  const path = parsed.pathname;

  await sleep(randomLatency());

  let m;

  // Root folders listing
  if ((m = path.match(/^\/adobe\/folders\/?$/))) {
    return ok(mockFolders[ROOT_FOLDER_ID]);
  }

  // Folder children (folders + assets mixed)
  if ((m = path.match(/^\/adobe\/folders\/([^/]+)\/children$/))) {
    const id = decodeURIComponent(m[1]);
    const folders = mockFolders[id]?.items || [];
    const assets  = mockAssetsByFolder[id] || [];
    return ok({ items: [...folders, ...assets], cursor: null });
  }

  // Folder delete
  if ((m = path.match(/^\/adobe\/folders\/([^/]+)$/)) && method === 'DELETE') {
    return new Response(null, { status: 204 });
  }

  // Asset metadata: GET or PATCH
  if ((m = path.match(/^\/adobe\/assets\/([^/]+)\/metadata$/))) {
    const id = decodeURIComponent(m[1]);
    const md = mockMetadataByAsset[id];
    if (!md) return problem(404, 'Not Found', 'Asset metadata not found');
    if (method === 'PATCH') {
      const ifMatch = init.headers?.['If-Match'] || init.headers?.['if-match'];
      if (ifMatch && ifMatch !== md.etag) return problem(412, 'Precondition Failed', 'ETag mismatch');
      try {
        const patches = JSON.parse(typeof init.body === 'string' ? init.body : '[]');
        applyPatch(md.body, patches);
        md.etag = `"etag-${id}-${Date.now()}"`;
        return ok(md.body, { ETag: md.etag });
      } catch (e) {
        return problem(400, 'Bad Request', String(e));
      }
    }
    return ok(md.body, { ETag: md.etag });
  }

  // Renditions list
  if ((m = path.match(/^\/adobe\/assets\/([^/]+)\/renditions$/))) {
    const id = decodeURIComponent(m[1]);
    const rs = mockRenditionsByAsset[id];
    if (!rs) return problem(404, 'Not Found', 'No renditions');
    return ok({ items: rs });
  }

  // Relations
  if ((m = path.match(/^\/adobe\/assets\/([^/]+)\/relations$/))) {
    const id = decodeURIComponent(m[1]);
    const r = mockRelationsByAsset[id];
    if (!r) return problem(404, 'Not Found', 'Asset not found');
    if (method === 'POST') {
      const added = JSON.parse(init.body || '[]');
      r.items.push(...added);
      return ok(r);
    }
    return ok(r);
  }

  // Asset delete
  if ((m = path.match(/^\/adobe\/assets\/([^/]+)$/)) && method === 'DELETE') {
    return new Response(null, { status: 204 });
  }

  // Relation delete: /adobe/assets/{id}/relations/{type}/{relatedId}
  if ((m = path.match(/^\/adobe\/assets\/([^/]+)\/relations\/([^/]+)\/([^/]+)$/)) && method === 'DELETE') {
    const id = decodeURIComponent(m[1]);
    const type = decodeURIComponent(m[2]);
    const relatedId = decodeURIComponent(m[3]);
    const r = mockRelationsByAsset[id];
    if (r) r.items = r.items.filter(it => !((it.type || it.relationType) === type && (it.relatedId || it.targetId) === relatedId));
    return new Response(null, { status: 204 });
  }

  // Import job: start
  if (path === '/adobe/assets/import/fromUrl' && method === 'POST') {
    const jobId = 'job-' + Math.random().toString(36).slice(2, 10);
    mockImportJobs[jobId] = {
      state: 'processing',
      polls: 0,
      body: JSON.parse(init.body || '{}'),
      result: null,
    };
    return accepted(`/adobe/assets/import/jobs/${jobId}/status`);
  }

  // Import job: status (simulated 3-poll completion)
  if ((m = path.match(/^\/adobe\/assets\/import\/jobs\/([^/]+)\/status$/))) {
    const jobId = m[1];
    const job = mockImportJobs[jobId];
    if (!job) return problem(404, 'Not Found', 'Job not found');
    job.polls++;
    const total = (job.body.items || []).length;
    if (job.polls >= 3) {
      job.state = 'succeeded';
      job.result = {
        items: (job.body.items || []).map((u, i) => ({
          url: u.url || u,
          assetId: `asset:imported-${jobId}-${i}`,
          state: 'succeeded',
        })),
      };
      return ok({ state: 'succeeded', progress: { imported: total, failed: 0, skipped: 0, total } });
    }
    return ok(
      { state: 'processing', progress: { imported: job.polls, failed: 0, skipped: 0, total } },
      { 'Retry-After': '1' },
    );
  }

  // Import job: result
  if ((m = path.match(/^\/adobe\/assets\/import\/jobs\/([^/]+)\/result$/))) {
    const job = mockImportJobs[m[1]];
    if (!job || !job.result) return problem(404, 'Not Found', 'Result not ready');
    return ok(job.result);
  }

  // Search (stub)
  if (path === '/adobe/assets/search' && method === 'POST') {
    const all = Object.values(mockAssetsByFolder).flat();
    return ok({ items: all.slice(0, 20), cursor: null });
  }

  return problem(404, 'Not Found', `Mock endpoint not implemented: ${method} ${path}`);
}

/**
 * Minimal RFC 6902 apply: add / replace / remove.
 * Rejects path segments that could mutate Object.prototype or similar
 * reserved keys to prevent prototype pollution via crafted patches.
 */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function applyPatch(doc, patches) {
  for (const op of patches) {
    const parts = op.path.split('/').slice(1).map(decodeToken);
    const last = parts.pop();
    for (const token of [...parts, last]) {
      if (FORBIDDEN_KEYS.has(token)) {
        throw new Error(`Forbidden key in patch path: ${token}`);
      }
    }
    let cur = doc;
    for (const p of parts) {
      if (!Object.prototype.hasOwnProperty.call(cur, p) || cur[p] == null) cur[p] = {};
      cur = cur[p];
    }
    if (op.op === 'add' || op.op === 'replace') cur[last] = op.value;
    else if (op.op === 'remove') delete cur[last];
    else throw new Error(`Unsupported op: ${op.op}`);
  }
}

function decodeToken(t) { return t.replace(/~1/g, '/').replace(/~0/g, '~'); }
