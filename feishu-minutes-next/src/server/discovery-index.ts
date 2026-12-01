import { kv } from '@77-zhike/app-sdk/server';
import { hash } from './crm.js';
import { pageIndex } from './reservations.js';

export async function appendDiscoveryIndex(
  prefix: string, value: string, tail?: Awaited<ReturnType<typeof pageIndex>>,
) {
  const indexed = `${prefix}:indexed:${await hash(value)}`;
  if (await kv.get(indexed)) return;
  // 按现有分页合同定位尾部。不可变槽位先于回执，重投可修复两步之间的中断。
  const page = tail ?? await pageIndex(prefix);
  if (!page.entries.includes(value)) {
    const firstFree = (page.nextBefore ?? 1) + page.entries.length;
    for (let slot = firstFree; slot < firstFree + 8; slot += 1) {
      const key = `${prefix}:${slot}`;
      if (await kv.setIfAbsent(key, value) || await kv.get(key) === value) {
        await kv.setIfAbsent(indexed, 'true');
        return;
      }
      if (await kv.get(indexed)) return;
    }
    throw new Error('feishu_discovery_index_busy');
  }
  await kv.setIfAbsent(indexed, 'true');
}
