import { getRecord, listRecords, queryRecords } from '../zhike-open-api.js';

const label = (item: { recordId: string; displayLabel: string }) => ({
  value: item.recordId,
  label: item.displayLabel || item.recordId,
});

export default async function (input: { query?: string; cursor?: string; id?: string }) {
  if (input.id !== undefined) {
    const item = await getRecord('accounts', input.id);
    return { option: item.recordId === input.id ? label(item) : null, items: [], nextCursor: null };
  }
  const query = input.query?.trim();
  const page = query
    ? await queryRecords('accounts', { filter: { $and: [{ field: 'name', operator: 'contains', value: query }] },
      sorts: [{ field: 'name', direction: 'asc' }], limit: 20, ...(input.cursor ? { cursor: input.cursor } : {}) })
    : await listRecords('accounts', { limit: 20, ...(input.cursor ? { cursor: input.cursor } : {}) });
  return { option: null, items: page.items.map(label), nextCursor: page.nextCursor };
}
