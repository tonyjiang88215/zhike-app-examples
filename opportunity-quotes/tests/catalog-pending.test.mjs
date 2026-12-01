import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
const { writeCatalogPending, readCatalogPending } = await loadDomain('src/server/catalog-pending.ts');

test('长核对的中文完整往返；写入中断保留旧快照，分片损坏不能交付半份内容', async () => {
  const data = new Map(); let writes = 0, failAt = Infinity;
  const kv = { get: async key => data.get(key) ?? null, set: async (key, value) => {
    assert.ok(Buffer.byteLength(value) <= 64 * 1024);
    if (++writes === failAt) throw new Error('interrupted');
    data.set(key, value);
  } };
  const before = { description: '已核对', price: '6500' }, after = { description: '中文规格😀'.repeat(18000), price: '7800' };
  await writeCatalogPending(kv, 'pending', before);
  failAt = writes + 2;
  await assert.rejects(() => writeCatalogPending(kv, 'pending', after), /interrupted/);
  assert.deepEqual(await readCatalogPending(kv, 'pending'), before);
  failAt = Infinity;
  await writeCatalogPending(kv, 'pending', after);
  assert.deepEqual(await readCatalogPending(kv, 'pending'), after);
  const fragment = [...data.keys()].find(key => key !== 'pending');
  data.set(fragment, '被改写的资料');
  await assert.rejects(() => readCatalogPending(kv, 'pending'), /已变化/);
});

test('超过核对总预算在写入前拒绝，不落半份状态', async () => {
  let writes = 0;
  await assert.rejects(() => writeCatalogPending({ set: async () => { writes++; } }, 'pending', { text: 'x'.repeat(8 * 1024 * 1024) }), /8 MiB/);
  assert.equal(writes, 0);
});
