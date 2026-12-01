import { SnapshotStore, parseSnapshotState } from '../../src/server/customer-operations/snapshot-store.ts';
import { SNAPSHOT_FIELDS } from '../../src/server/customer-operations/snapshot-model.ts';
export function snapshotFixture() {
  let state = null, revision = 0, sequence = 0, dataRevision = 1, time = Date.parse('2026-10-13T01:00:00.000Z');
  const rows = new Map(), calls = [], control = { admin: true, member: 'm1', connection: 'connection:1', configRevision: 1, failAccount: null, failRead: false, loseReceipt: false, schemaRevision: 1, beforeDataset: null };
  const schema = () => ({ sourceId: 'source1', schemaRevision: control.schemaRevision, uniqueFieldIdentity: 'field-snapshot_key', fields: Object.entries(SNAPSHOT_FIELDS).map(([fieldKey, dataType]) => ({ fieldKey, fieldIdentity: `field-${fieldKey}`, dataType, required: false, currency: null })) });
  const dataset = id => ({ recordId: id, accountName: `客户${id}`, erpCustomer: { id: `erp-${id}`, name: `ERP${id}` }, projects: [{ id: `project-${id}`, customerId: `erp-${id}`, code: `XM-${id}`, name: '既有合作', financialOrgId: null, contractSettlementItems: [] }], contracts: [{ id: `contract-${id}`, customerId: `erp-${id}`, code: 'HT-1', name: '服务合同', projectId: `project-${id}`, projectOrgId: null, billStatus: 'BillStatus.effective', currency: { code: 'CNY' }, originAmount: 100, originReceiptAmount: 20, originInvoiceAmount: 80 }] });
  const ports = {
    memberId: () => control.member,
    requireAdmin: async () => { if (!control.admin) throw new Error('administrator_required'); },
    setting: async () => ({ value: structuredClone(state), revision }),
    save: async (value, expected) => { if (revision !== expected) throw new Error('revision_changed'); parseSnapshotState(value); state = structuredClone(value); revision++; calls.push(['save', state.active?.id ?? null]); },
    schema: async () => schema(),
    scope: async () => ({ accountIds: ['a1', 'a2'], configRevision: control.configRevision, connectionKey: control.connection, originKey: 'org1' }),
    connectionKey: () => control.connection,
    configRevision: async () => control.configRevision,
    account: async id => { if (control.failAccount === id) throw new Error('account_denied'); },
    dataset: async id => { calls.push(['erp', id]); if (control.beforeDataset) await control.beforeDataset(id); if (control.failAccount === id) throw new Error('account_denied'); return dataset(id); },
    query: async (_source, input) => {
      calls.push(['query', input]); if (control.failRead) throw new Error('source_denied');
      const matches = [...rows.values()].filter(row => input.filters.every(filter => row[filter.field] === filter.value));
      const offset = Number(input.cursor ?? 0), size = input.limit ?? 100;
      return { sourceId: 'source1', schemaHash: 'schema1', dataRevision, fields: Object.entries(SNAPSHOT_FIELDS).map(([fieldSlug, valueType]) => ({ fieldSlug, valueType })), items: matches.slice(offset, offset + size).map(values => ({ recordId: values.snapshot_key, revision: dataRevision, values: Object.fromEntries(Object.keys(values).sort().map(key => [key, values[key] === null ? null : SNAPSHOT_FIELDS[key] === 'number' ? String(values[key]) : SNAPSHOT_FIELDS[key] === 'datetime' ? values[key].replace('Z', '+00:00') : typeof values[key] === 'string' ? values[key].trim() || null : values[key]])) })), nextCursor: matches.length > offset + size ? String(offset + size) : null };
    },
    publish: async (sourceId, input) => { calls.push(['publish', input.idempotencyKey]); input.rows.forEach(row => rows.set(row.snapshot_key, structuredClone(row))); dataRevision++; if (control.loseReceipt) { control.loseReceipt = false; throw new Error('network_failed'); } return { sourceId, batchId: `batch-${dataRevision}`, status: 'published', publishedDataRevision: dataRevision, problemRowCount: 0, unmatchedRowCount: 0, errorCode: null }; },
    now: () => time,
    uuid: () => `operation-${++sequence}`,
  };
  const store = new SnapshotStore(ports);
  return { store, ports, calls, rows, control, dataset, state: () => structuredClone(state), revision: () => revision, expire: () => { time += 121000; } };
}
