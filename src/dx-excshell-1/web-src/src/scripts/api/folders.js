import { api } from './client.js';

/**
 * List top-level folders under /content/dam.
 * @returns {Promise<{ items: Array, cursor: string|null }>}
 */
export function listRootFolders(opts = {}) {
  return api.get('/adobe/folders', { query: opts });
}

/**
 * List a folder's children (mixed folders + assets).
 */
export function getFolderChildren(folderId, opts = {}) {
  return api.get(`/adobe/folders/${encodeURIComponent(folderId)}/children`, { query: opts });
}

/** Filter a children payload down to just folders. */
export function foldersOnly(payload) {
  return (payload?.items || []).filter(i => i.type === 'folder');
}

/** Filter a children payload down to just assets. */
export function assetsOnly(payload) {
  return (payload?.items || []).filter(i => i.type === 'asset');
}

export function createFolder(parentId, title) {
  return api.post('/adobe/folders', { parentId, title });
}

export function deleteFolder(folderId) {
  return api.delete(`/adobe/folders/${encodeURIComponent(folderId)}`);
}
