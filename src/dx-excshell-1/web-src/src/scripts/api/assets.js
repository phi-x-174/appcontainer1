import { api } from './client.js';
import { getConfig } from '../config.js';

const enc = encodeURIComponent;

export function getAsset(assetId) {
  return api.get(`/adobe/assets/${enc(assetId)}`);
}

export function deleteAsset(assetId, force = false) {
  return api.delete(`/adobe/assets/${enc(assetId)}`, { query: force ? { force: 'true' } : null });
}

export function getMetadata(assetId) {
  return api.get(`/adobe/assets/${enc(assetId)}/metadata`);
}

export function patchMetadata(assetId, patches, etag) {
  return api.patch(`/adobe/assets/${enc(assetId)}/metadata`, patches, {
    headers: etag ? { 'If-Match': etag } : {},
  });
}

export function getRenditions(assetId) {
  return api.get(`/adobe/assets/${enc(assetId)}/renditions`);
}

/** Build a URL for a rendition (not a fetch). */
export function getRenditionUrl(assetId, renditionName, seoName) {
  const base = baseHost();
  return `${base}/adobe/assets/${enc(assetId)}/renditions/${enc(renditionName)}/as/${enc(seoName)}`;
}

export function getOriginalUrl(assetId, seoName) {
  const base = baseHost();
  return `${base}/adobe/assets/${enc(assetId)}/original/as/${enc(seoName)}`;
}

export function getRelations(assetId, opts = {}) {
  return api.get(`/adobe/assets/${enc(assetId)}/relations`, { query: opts });
}

export function createRelations(assetId, relations) {
  return api.post(`/adobe/assets/${enc(assetId)}/relations`, relations);
}

export function deleteRelation(assetId, type, relatedId) {
  return api.delete(`/adobe/assets/${enc(assetId)}/relations/${enc(type)}/${enc(relatedId)}`);
}

function baseHost() {
  const cfg = getConfig();
  return cfg.mode === 'mock' ? '' : (cfg.host || '');
}
