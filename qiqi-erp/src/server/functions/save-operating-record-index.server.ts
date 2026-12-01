import { getSetting, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { getRecord } from '../zhike-open-api.js';
import { INDEX_KEY, parseIndex, projectCustomer } from '../customer-operations/model.js';
import { readEvent } from '../customer-operations/read.js';

export default async function (input: { index: JsonValue; expectedRevision: number }) {
  await requireWorkspaceAdmin();
  if (!input || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error('operating_index_invalid');
  const index = parseIndex(input.index);
  if (!index) throw new Error('operating_index_invalid');
  const previous = await getSetting(INDEX_KEY);
  if (previous.revision !== input.expectedRevision) throw new Error('operating_index_revision_changed');
  const customers = Object.entries(index.customers);
  // 全客户配置按3个客户一批回读，避免135条动态逐条串行，也不无限并发。
  for (let start = 0; start < customers.length; start += 3) {
    await Promise.all(customers.slice(start, start + 3).map(async ([recordId, refs]) => {
      const record = await getRecord('accounts', recordId);
      if (record.recordId !== recordId) throw new Error('operating_account_identity_mismatch');
      projectCustomer(record);
      for (const id of refs.noteIds) await readEvent('note', id, recordId);
      for (const id of refs.activityIds) await readEvent('activity', id, recordId);
      for (const id of refs.taskIds) await readEvent('task', id, recordId);
    }));
  }
  // 只保存读取索引，不创建、修改客户、映射、动态或 ERP 授权。
  const saved = await setSetting(INDEX_KEY, index, { expectedRevision: input.expectedRevision });
  return { revision: saved.revision, customerCount: Object.keys(index.customers).length };
}
