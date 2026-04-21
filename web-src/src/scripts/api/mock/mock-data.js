/** Mock responses shaped like real AEM OpenAPI responses. */

export const ROOT_FOLDER_ID = 'urn:aaid:aem:folder:root';

export const mockFolders = {
  [ROOT_FOLDER_ID]: {
    items: [
      folder('folder:wknd',      'WKND',          'wknd',      ROOT_FOLDER_ID, '/content/dam/wknd',      true),
      folder('folder:marketing', 'Marketing',     'marketing', ROOT_FOLDER_ID, '/content/dam/marketing', false),
      folder('folder:brand',     'Brand Assets',  'brand',     ROOT_FOLDER_ID, '/content/dam/brand',     false),
    ],
    cursor: null,
  },
  'folder:wknd': {
    items: [
      folder('folder:wknd-activities', 'Activities', 'activities', 'folder:wknd', '/content/dam/wknd/activities', false),
      folder('folder:wknd-articles',   'Articles',   'articles',   'folder:wknd', '/content/dam/wknd/articles',   false),
    ],
    cursor: null,
  },
  'folder:marketing': { items: [], cursor: null },
  'folder:brand':     { items: [], cursor: null },
  'folder:wknd-activities': { items: [], cursor: null },
  'folder:wknd-articles':   { items: [], cursor: null },
};

function folder(id, title, name, parentId, path, hasChildren) {
  return { type: 'folder', id, title, name, parentId, path, hasChildren };
}

function makeAsset(id, name, mime, size, parentId, path) {
  const created  = '2026-02-01T10:00:00Z';
  const modified = '2026-03-15T10:00:00Z';
  return {
    type: 'asset',
    id,
    name,
    parentId,
    path,
    size,
    format: mime,
    assetMetadata: {
      'dc:title': name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
      'dc:description': `Sample asset: ${name}`,
      'dc:format': mime,
      'dc:creator': 'Mock User',
      'cq:tags': ['sample', 'mock'],
    },
    repositoryMetadata: {
      'repo:id': id,
      'repo:name': name,
      'repo:size': size,
      'repo:createDate': created,
      'repo:modifyDate': modified,
      'repo:path': path,
      'repo:assetClass': 'file',
      'repo:state': 'ACTIVE',
    },
  };
}

export const mockAssetsByFolder = {
  [ROOT_FOLDER_ID]: [],
  'folder:wknd': [
    makeAsset('asset:wknd-hero-1',   'wknd-hero-surfing.jpg', 'image/jpeg',    2458102, 'folder:wknd', '/content/dam/wknd/wknd-hero-surfing.jpg'),
    makeAsset('asset:wknd-hero-2',   'wknd-hero-cycling.jpg', 'image/jpeg',    3102845, 'folder:wknd', '/content/dam/wknd/wknd-hero-cycling.jpg'),
    makeAsset('asset:wknd-logo',     'wknd-logo.svg',         'image/svg+xml',   14234, 'folder:wknd', '/content/dam/wknd/wknd-logo.svg'),
    makeAsset('asset:wknd-brochure', 'wknd-brochure.pdf',     'application/pdf', 1823456, 'folder:wknd', '/content/dam/wknd/wknd-brochure.pdf'),
  ],
  'folder:wknd-activities': [
    makeAsset('asset:act-1', 'climbing.jpg', 'image/jpeg', 1900000, 'folder:wknd-activities', '/content/dam/wknd/activities/climbing.jpg'),
    makeAsset('asset:act-2', 'hiking.jpg',   'image/jpeg', 2100000, 'folder:wknd-activities', '/content/dam/wknd/activities/hiking.jpg'),
  ],
  'folder:wknd-articles': [],
  'folder:marketing': [
    makeAsset('asset:mkt-1', 'campaign-spring.png', 'image/png', 540000, 'folder:marketing', '/content/dam/marketing/campaign-spring.png'),
  ],
  'folder:brand': [
    makeAsset('asset:br-1', 'brand-guidelines.pdf', 'application/pdf', 4200000, 'folder:brand', '/content/dam/brand/brand-guidelines.pdf'),
  ],
};

// Build metadata lookup keyed by asset ID
export const mockMetadataByAsset = Object.fromEntries(
  Object.values(mockAssetsByFolder).flat().map(a => [a.id, {
    etag: `"etag-${a.id}"`,
    body: {
      assetMetadata: structuredClone(a.assetMetadata),
      repositoryMetadata: structuredClone(a.repositoryMetadata),
    },
  }]),
);

export const mockRenditionsByAsset = Object.fromEntries(
  Object.values(mockAssetsByFolder).flat().map(a => [a.id, [
    { name: 'thumbnail', seoName: 'thumb.jpg', width: 140, height: 100, size: 4500, format: 'image/jpeg' },
    { name: 'web',       seoName: 'web.jpg',   width: 1280, height: 720, size: 180000, format: 'image/jpeg' },
    { name: 'original',  seoName: a.name,      width: null, height: null, size: a.size, format: a.format },
  ]]),
);

export const mockRelationsByAsset = Object.fromEntries(
  Object.values(mockAssetsByFolder).flat().map(a => [a.id, { items: [], cursor: null }]),
);

/** In-memory job state for mock async import flow. */
export const mockImportJobs = {};
