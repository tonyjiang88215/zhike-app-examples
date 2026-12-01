import assert from 'node:assert/strict';
import test from 'node:test';
import { allPages } from '../src/server/mappings/pages.ts';
test('全量遍历，失败和重复游标不能返回部分结果', async () => {
  assert.deepEqual(await allPages(async cursor => cursor ? { items: [2], nextCursor: null } : { items: [1], nextCursor: 'next' }), [1, 2]);
  await assert.rejects(allPages(async () => ({ items: [], nextCursor: 'same' })), /mapping_invalid_cursor/);
  await assert.rejects(allPages(async cursor => { if (cursor) throw new Error('offline'); return { items: [1], nextCursor: 'next' }; }), /offline/);
});
