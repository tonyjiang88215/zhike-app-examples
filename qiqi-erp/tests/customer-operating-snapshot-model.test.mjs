import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshotRows, verifySnapshotRows, SNAPSHOT_FIELDS } from '../src/server/customer-operations/snapshot-model.ts';
const metadata = { batchId: 'batch-1', captureId: 'capture-1', originKey: 'erp-organization-1', capturedAt: '2026-10-12T16:30:00.000Z' };
const contract = (changes = {}) => ({ id: 'c1', customerId: 'erp1', projectId: 'p1', projectOrgId: 'org1', billStatus: 'BillStatus.effective', code: 'HT001', name: '本期服务合同', currency: { code: 'CNY', name: '人民币' }, originAmount: 100, originReceiptAmount: 20, originInvoiceAmount: 60, ...changes });
const dataset = (changes = {}) => ({ recordId: 'a1', accountName: '客户甲', erpCustomer: { id: 'erp1', name: 'ERP 客户甲' }, projects: [{ id: 'p1', customerId: 'erp1', code: 'XM001', name: '本期服务', financialOrgId: 'org1', contractSettlementItems: [{ id: 's1', contractId: 'c1', projectId: 'p1', settlementDate: '2026-10-12', originAmount: 100, originReceiptAmount: 20 }] }, { id: 'p2', customerId: 'erp1', code: 'XM002', name: '准备中的合作', financialOrgId: 'org1', contractSettlementItems: [] }], contracts: [contract(), contract({ id: 'c-zero', originAmount: 0, originReceiptAmount: 0, originInvoiceAmount: 0 })], ...changes });

test('完整结构化快照保留无合同项目、零额合同及收款计划；金额单位和上海日历日一致', async () => {
  const rows = await buildSnapshotRows(dataset(), metadata);
  await verifySnapshotRows(rows, { ...metadata, accountId: 'a1' });
  assert.equal(rows.length, 6);
  const customer = rows.find(row => row.kind === 'customer');
  assert.equal(customer.amount, 100); assert.equal(customer.received, 20); assert.equal(customer.outstanding, 80); assert.equal(customer.overdue, 80);
  assert.equal(customer.as_of, '2026-10-13'); assert.equal(customer.project_count, 2); assert.equal(customer.contract_count, 2);
  assert.equal(rows.find(row => row.entity_id === 'p2').amount, 0);
  assert.equal(rows.find(row => row.entity_id === 'c-zero').amount, 0);
  assert.equal(rows.every(row => Object.keys(row).length === Object.keys(SNAPSHOT_FIELDS).length), true);
});
test('缺失金额保留未知并贯穿资金汇总，不以已回款或客户总额补齐', async () => {
  const rows = await buildSnapshotRows(dataset({ contracts: [contract({ originAmount: null, originReceiptAmount: undefined })] }), metadata);
  const customer = rows.find(row => row.kind === 'customer'), item = rows.find(row => row.kind === 'contract');
  assert.equal(customer.amount, null); assert.equal(customer.received, null); assert.equal(customer.invoiced, 60);
  assert.equal(customer.outstanding, null); assert.equal(item.amount, null); assert.equal(item.outstanding, null);
  await verifySnapshotRows(rows, { ...metadata, accountId: 'a1' });
});
test('合同按客户、项目和财务组织核验，不混入未生效、其他组织和多币种', async () => {
  const rows = await buildSnapshotRows(dataset({ contracts: [contract(), contract({ id: 'draft', billStatus: 'BillStatus.draft' }), contract({ id: 'other-org', projectOrgId: 'org2' })] }), metadata);
  assert.equal(rows.filter(row => row.kind === 'contract').length, 1);
  for (const changed of [contract({ customerId: 'other' }), contract({ projectId: 'other-project' }), contract({ projectOrgId: null }), contract({ originAmount: Infinity })]) await assert.rejects(buildSnapshotRows(dataset({ contracts: [changed] }), metadata));
  await assert.rejects(buildSnapshotRows(dataset({ contracts: [contract(), contract({ id: 'usd', currency: { code: 'USD' } })] }), metadata), /multi_currency/);
});
test('无项目合同保留逐合同计划，不能当一项虚拟项目', async () => {
  const rows = await buildSnapshotRows(dataset({ projects: [], contracts: [contract({ projectId: null, arContractSettlementItems: [{ id: 's1', originAmount: 100, originReceiptAmount: 20, settlementDate: '2026-10-18' }] })] }), metadata);
  assert.equal(rows.find(row => row.kind === 'customer').project_count, 0);
  assert.equal(rows.find(row => row.kind === 'contract').project_id, null);
  assert.equal(rows.find(row => row.kind === 'settlement').parent_id, 'c1');
  assert.equal(rows.find(row => row.kind === 'customer').overdue, 0);
});
test('项目引用尚未核验的正式合同保留客户资金及原引用，不创建项目或归入本项合作', async () => {
  const rows = await buildSnapshotRows(dataset({ contracts: [contract(), contract({ id: 'unresolved', projectId: 'project-not-readable', originAmount: 150, originReceiptAmount: 30, arContractSettlementItems: [{ id: 'own-plan', originAmount: 150, originReceiptAmount: 30, settlementDate: '2026-10-18' }] })] }), metadata);
  const customer = rows.find(row => row.kind === 'customer'), item = rows.find(row => row.entity_id === 'unresolved');
  assert.equal(customer.amount, 250); assert.equal(customer.received, 50); assert.equal(customer.outstanding, 200);
  assert.equal(customer.project_count, 2); assert.equal(customer.contract_count, 2);
  assert.equal(item.project_id, 'project-not-readable'); assert.equal(item.parent_id, null);
  assert.equal(rows.find(row => row.entity_id === 'p1').amount, 100);
  assert.equal(rows.find(row => row.entity_id === 'own-plan').parent_id, 'unresolved');
  assert.equal(rows.find(row => row.entity_id === 'own-plan').project_id, 'project-not-readable');
  assert.equal(rows.some(row => row.kind === 'project' && row.entity_id === 'project-not-readable'), false);
  await verifySnapshotRows(rows, { ...metadata, accountId: 'a1' });
  await assert.rejects(buildSnapshotRows(dataset({ contracts: [contract({ projectId: 'project-not-readable' })] }), metadata), /plan_field_unavailable/);
});
test('独立回读拒绝篡改、丢行、其他客户、伪造批次及重复身份', async () => {
  const rows = await buildSnapshotRows(dataset(), metadata), scope = { ...metadata, accountId: 'a1' };
  for (const corrupted of [rows.slice(1), [...rows, rows[0]], rows.map(row => ({ ...row, account_id: 'a2' })), rows.map(row => row.kind === 'contract' ? { ...row, amount: 999 } : row), rows.map(row => ({ ...row, batch_id: 'other' }))]) await assert.rejects(verifySnapshotRows(corrupted, scope));
});
test('正式API字段排序、数字字符串、带偏移ISO时间和文本清理均准确回读', async () => {
  const data = dataset({ contracts: [contract({ name: ' 服务合同 ', code: '' })] }); data.projects[0].code = '';
  const rows = await buildSnapshotRows(data, metadata);
  const wire = rows.map(row => Object.fromEntries(Object.keys(row).sort().map(key => [key, row[key] === null ? null : SNAPSHOT_FIELDS[key] === 'number' ? String(row[key]) : SNAPSHOT_FIELDS[key] === 'datetime' ? row[key].replace('.000Z', '.000000+00:00') : typeof row[key] === 'string' ? row[key].trim() || null : row[key]])));
  const decoded = await verifySnapshotRows(wire, { ...metadata, accountId: 'a1' });
  assert.deepEqual(decoded, rows); assert.equal(decoded.find(row => row.kind === 'contract').name, '服务合同'); assert.equal(decoded.find(row => row.kind === 'project' && row.entity_id === 'p1').code, null);
});
