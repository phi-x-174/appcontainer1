import { api } from './client.js';

/**
 * Start an import-from-URL job. Returns { status: 202, location } or a resolved job body.
 */
export function importFromUrl(config, { async: isAsync = false, onProgress } = {}) {
  return api.post('/adobe/assets/import/fromUrl', config, { async: isAsync, onProgress });
}

export function getImportStatus(jobId) {
  return api.get(`/adobe/assets/import/jobs/${encodeURIComponent(jobId)}/status`);
}

export function getImportResult(jobId, opts = {}) {
  return api.get(`/adobe/assets/import/jobs/${encodeURIComponent(jobId)}/result`, { query: opts });
}

/**
 * Poll an import job until it finishes, invoking onProgress with each status update.
 * Returns the final status body.
 */
export async function pollImportJob(jobId, onProgress, intervalMs = 1000) {
  for (let i = 0; i < 600; i++) {
    const status = await getImportStatus(jobId);
    if (onProgress) onProgress(status);
    if (status.state === 'succeeded' || status.state === 'failed' || status.state === 'completed') return status;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error('Import poll timed out');
}
