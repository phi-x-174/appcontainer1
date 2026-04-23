import { el, empty } from '../lib/dom.js';
import { sButton, sActionButton } from '../lib/spectrum.js';
import { icon } from '../lib/icons.js';
import { mimeIcon } from '../lib/format.js';
import { store } from '../lib/state.js';
import { getRelations, createRelations, deleteRelation } from '../api/assets.js';
import { toast } from './toast.js';

const RELATION_TYPES = ['sources', 'derived', 'related'];

/** Render into `container` the relations section for a given asset. */
export async function renderRelationsSection(container, asset) {
  empty(container);
  container.appendChild(el('div', { class: 'placeholder' }, 'Loading relations…'));

  let data;
  try {
    data = await getRelations(asset.id);
  } catch (e) {
    empty(container);
    container.appendChild(el('div', { class: 'metadata-panel__error' }, `Failed to load relations: ${e.message || e}`));
    return;
  }

  render(container, asset, data?.items || []);
}

function render(container, asset, items) {
  empty(container);

  const byType = new Map();
  for (const r of items) {
    const type = r.type || r.relationType || 'related';
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(r);
  }

  const assets = store.get('assets') || [];
  const candidates = assets.filter(a => a.id !== asset.id);

  const addForm = el('form', { class: 'relations__add',
    onsubmit: async (e) => {
      e.preventDefault();
      const relatedId = addForm.querySelector('[name=target]').value;
      const type = addForm.querySelector('[name=type]').value;
      if (!relatedId) return;
      try {
        await createRelations(asset.id, [{ type, relatedId }]);
        toast.success('Relation added');
        const updated = await getRelations(asset.id);
        render(container, asset, updated?.items || []);
      } catch (err) {
        toast.error('Failed to add relation', err.message || String(err));
      }
    },
  },
    el('select', { name: 'type', class: 'relations__select' },
      ...RELATION_TYPES.map(t => el('option', { value: t }, t)),
    ),
    el('select', { name: 'target', class: 'relations__select' },
      el('option', { value: '' }, '— Choose asset —'),
      ...candidates.map(c => el('option', { value: c.id }, c.name)),
    ),
    sButton({ variant: 'secondary', size: 'S', type: 'submit' }, 'Add'),
  );

  const list = el('div', { class: 'relations__list' });
  if (items.length === 0) {
    list.appendChild(el('div', { class: 'relations__empty' }, 'No relations yet.'));
  } else {
    for (const [type, rels] of byType) {
      list.appendChild(el('div', { class: 'relations__group' },
        el('div', { class: 'relations__group-title' }, type),
        el('ul', { class: 'relations__group-items' },
          ...rels.map(r => renderItem(r, type, asset, container)),
        ),
      ));
    }
  }

  container.appendChild(addForm);
  container.appendChild(list);
}

function renderItem(relation, type, asset, container) {
  const relatedId = relation.relatedId || relation.targetId || relation.id;
  const assets = store.get('assets') || [];
  const related = assets.find(a => a.id === relatedId) || { id: relatedId, name: relatedId, format: '' };
  return el('li', { class: 'relations__item' },
    icon(mimeIcon(related.format)),
    el('span', { class: 'relations__item-name',
      onclick: () => {
        const target = assets.find(a => a.id === relatedId);
        if (target) {
          store.set('selectedAsset', target);
          store.set('selectedAssets', [target]);
        }
      },
    }, related.name),
    sActionButton({
      size: 'S',
      ariaLabel: 'Remove',
      class: 'relations__item-remove',
      onclick: async () => {
        try {
          await deleteRelation(asset.id, type, relatedId);
          toast.success('Relation removed');
          const updated = await getRelations(asset.id);
          render(container, asset, updated?.items || []);
        } catch (e) {
          toast.error('Failed to remove relation', e.message || String(e));
        }
      },
    }, '✕'),
  );
}
