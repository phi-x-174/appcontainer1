import { el, empty, delegate, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { store } from '../lib/state.js';
import { listRootFolders, getFolderChildren, foldersOnly } from '../api/folders.js';
import { ROOT_FOLDER_ID } from '../api/mock/mock-data.js';

const ROOT = { id: ROOT_FOLDER_ID, title: 'Content (DAM)', path: '/content/dam', hasChildren: true };

export function mountFolderTree(root) {
  empty(root);

  const treeEl = el('ul', { class: 'folder-tree', role: 'tree' });
  root.appendChild(treeEl);

  // Tree node data is kept in store.folderTree:
  //   { [id]: { folder, children: [], loaded: bool, expanded: bool, loading: bool } }

  function getNode(id) {
    return store.get('folderTree')[id];
  }

  function setNode(id, patch) {
    const tree = { ...store.get('folderTree') };
    tree[id] = { ...(tree[id] || {}), ...patch };
    store.set('folderTree', tree);
  }

  async function loadChildren(folderId) {
    const existing = getNode(folderId);
    if (existing?.loading) return;
    setNode(folderId, { loading: true });
    try {
      const payload = folderId === ROOT_FOLDER_ID
        ? await listRootFolders()
        : await getFolderChildren(folderId);
      const children = foldersOnly(payload);
      setNode(folderId, { children, loaded: true, loading: false });
      renderChildrenOf(folderId);
    } catch (e) {
      console.error('[folder-tree] load failed', e);
      setNode(folderId, { loading: false, loaded: true, children: [] });
      renderChildrenOf(folderId);
    }
  }

  function renderRow(folder, depth) {
    const node = getNode(folder.id) || {};
    const row = el('div', {
      class: 'folder-row' + (isSelected(folder.id) ? ' is-selected' : ''),
      'data-id': folder.id,
      role: 'treeitem',
      'aria-expanded': folder.hasChildren ? String(!!node.expanded) : null,
      style: { paddingInlineStart: `calc(var(--space-sm) + ${depth} * var(--space-md))` },
    },
      el('span', {
        class: 'folder-row__chevron' +
          (folder.hasChildren ? '' : ' is-hidden') +
          (node.expanded ? ' is-open' : ''),
        'data-role': 'toggle',
        'aria-hidden': 'true',
      }, folder.hasChildren ? '▶' : ''),
      el('span', { class: 'folder-row__icon' }, icon(node.expanded ? 'folder-open' : 'folder')),
      el('span', { class: 'folder-row__label' }, folder.title || folder.name || folder.id),
      node.loading ? el('span', { class: 'folder-row__spinner' }, '⋯') : null,
    );
    return row;
  }

  function isSelected(id) {
    return store.get('currentFolder')?.id === id;
  }

  function renderChildrenOf(parentId) {
    const holder = treeEl.querySelector(`[data-children-of="${cssEscape(parentId)}"]`);
    if (!holder) return;
    const node = getNode(parentId);
    const depth = Number(holder.dataset.depth || '1');
    empty(holder);
    if (!node?.loaded) return;
    const children = node.children || [];
    if (children.length === 0) {
      holder.appendChild(el('li', { class: 'folder-tree__empty', style: { paddingInlineStart: `calc(var(--space-sm) + ${depth} * var(--space-md))` } }, 'Empty'));
      return;
    }
    for (const child of children) {
      holder.appendChild(renderLi(child, depth));
    }
  }

  function renderLi(folder, depth) {
    const li = el('li', { class: 'folder-tree__item', role: 'none' });
    li.appendChild(renderRow(folder, depth));
    const node = getNode(folder.id) || {};
    if (folder.hasChildren && node.expanded) {
      const sub = el('ul', {
        class: 'folder-tree__children',
        role: 'group',
        'data-children-of': folder.id,
        'data-depth': String(depth + 1),
      });
      li.appendChild(sub);
      if (!node.loaded) {
        // trigger async load
        loadChildren(folder.id);
      } else {
        for (const child of node.children || []) sub.appendChild(renderLi(child, depth + 1));
      }
    }
    return li;
  }

  function renderRoot() {
    // Ensure root is marked expanded before rendering the row
    const rootNode = getNode(ROOT.id) || {};
    if (!rootNode.expanded) setNode(ROOT.id, { expanded: true });

    empty(treeEl);
    const rootLi = el('li', { class: 'folder-tree__item folder-tree__item--root', role: 'none' });
    rootLi.appendChild(renderRow(ROOT, 0));
    const sub = el('ul', {
      class: 'folder-tree__children',
      role: 'group',
      'data-children-of': ROOT.id,
      'data-depth': '1',
    });
    rootLi.appendChild(sub);
    treeEl.appendChild(rootLi);

    const after = getNode(ROOT.id);
    if (!after?.loaded && !after?.loading) loadChildren(ROOT.id);
    else if (after?.loaded) renderChildrenOf(ROOT.id);
  }

  function rerenderRow(folderId) {
    const row = treeEl.querySelector(`.folder-row[data-id="${cssEscape(folderId)}"]`);
    if (!row) return;
    const folder = folderId === ROOT.id ? ROOT : findFolder(folderId);
    if (!folder) return;
    const depth = depthOf(row);
    const fresh = renderRow(folder, depth);
    row.replaceWith(fresh);
  }

  /**
   * Depth of the folder whose DOM subtree contains `node` (the li or the row
   * itself). Works by finding the nearest ancestor `ul[data-depth]`: a
   * `ul[data-depth=N]` contains items that render at depth N, so the answer
   * is the data-depth value directly (no decrement). If the node is outside
   * any data-depth ul (i.e. the root li), depth is 0.
   */
  function depthOf(node) {
    let cur = node;
    while (cur) {
      if (cur.matches?.('ul[data-depth]')) return Number(cur.dataset.depth) || 0;
      cur = cur.parentElement;
    }
    return 0;
  }

  function findFolder(id) {
    const tree = store.get('folderTree');
    for (const entry of Object.values(tree)) {
      const hit = (entry?.children || []).find(c => c.id === id);
      if (hit) return hit;
    }
    return null;
  }

  // --- Interaction ---

  delegate(treeEl, '.folder-row__chevron', 'click', (e, chev) => {
    e.stopPropagation();
    const row = chev.closest('.folder-row');
    const id = row.dataset.id;
    const node = getNode(id) || {};
    if (row.classList.contains('folder-row')
        && chev.classList.contains('is-hidden')) return;
    setNode(id, { expanded: !node.expanded });
    // Re-render this li's subtree
    const li = row.parentElement;
    empty(li);
    const depth = depthOf(li);
    li.appendChild(renderRow(id === ROOT.id ? ROOT : findFolder(id), depth));
    const folder = id === ROOT.id ? ROOT : findFolder(id);
    if (folder?.hasChildren && getNode(id)?.expanded) {
      const sub = el('ul', {
        class: 'folder-tree__children', role: 'group',
        'data-children-of': id, 'data-depth': String(depth + 1),
      });
      li.appendChild(sub);
      const after = getNode(id);
      if (!after?.loaded) loadChildren(id);
      else renderChildrenOf(id);
    }
  });

  delegate(treeEl, '.folder-row', 'click', (e, row) => {
    if (e.target.closest('.folder-row__chevron')) return;
    const id = row.dataset.id;
    const folder = id === ROOT.id ? ROOT : findFolder(id);
    if (!folder) return;
    store.set('currentFolder', { id: folder.id, path: folder.path, title: folder.title || folder.name });
  });

  // Keep selection highlight in sync
  store.subscribe('currentFolder', (cur, prev) => {
    if (prev?.id) rerenderRow(prev.id);
    if (cur?.id) rerenderRow(cur.id);
  });

  renderRoot();
}

function cssEscape(s) {
  return (window.CSS?.escape ? window.CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));
}
