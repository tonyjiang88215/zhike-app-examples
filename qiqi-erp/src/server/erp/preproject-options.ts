import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { erp } from '../erp-api.js';

export type PreprojectOptionKind = 'billType' | 'businessType' | 'category' | 'department';
export type PreprojectOption = { value: string; label: string };

const DEFINITIONS: Record<Exclude<PreprojectOptionKind, 'businessType'>, {
  objectType: string;
  criteria?: string;
  disabledField?: string;
}> = {
  billType: { objectType: 'BillType', criteria: "objectType = 'Project'", disabledField: 'isDisabled' },
  category: { objectType: 'ProjectCategory', disabledField: 'isDisabled' },
  department: { objectType: 'Department' },
};
const ID = /^[A-Za-z0-9_-]{1,100}$/;

function literal(value: string) {
  if (value.length > 128 || /[\\%_\x00-\x1f\x7f]/u.test(value)) {
    throw new Error('preproject_option_query_invalid');
  }
  return value.trim().replaceAll("'", "''");
}

function parseRows(value: unknown): PreprojectOption[] {
  const rows = value && typeof value === 'object'
    ? (value as { data?: { list?: unknown } }).data?.list : null;
  if (!Array.isArray(rows) || rows.length > 50) throw new Error('preproject_option_response_invalid');
  return rows.map(value => {
    const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    if (typeof row.id !== 'string' || !ID.test(row.id) || typeof row.name !== 'string' || !row.name.trim()) {
      throw new Error('preproject_option_response_invalid');
    }
    const code = typeof row.code === 'string' && row.code.trim() ? row.code.trim() : '';
    return { value: row.id, label: code ? `${row.name.trim()}（${code}）` : row.name.trim() };
  });
}

function parseBusinessTypes(value: unknown): PreprojectOption[] {
  const rows = value && typeof value === 'object'
    ? (value as { data?: { list?: unknown } }).data?.list : null;
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('preproject_option_response_invalid');
  const items = rows[0] && typeof rows[0] === 'object' && !Array.isArray(rows[0])
    ? (rows[0] as { businessTypes?: unknown }).businessTypes : [];
  if (!Array.isArray(items) || items.length > 50) throw new Error('preproject_option_response_invalid');
  const result = new Map<string, PreprojectOption>();
  for (const value of items) {
    const row = value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown> : {};
    const reference = row.businessType && typeof row.businessType === 'object' && !Array.isArray(row.businessType)
      ? row.businessType as Record<string, unknown> : {};
    const id = row.businessTypeId ?? reference.id;
    const name = reference.name;
    const code = reference.code;
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('preproject_option_response_invalid');
    const safeName = typeof name === 'string' && name.trim() ? name.trim() : id;
    const safeCode = typeof code === 'string' && code.trim() ? code.trim() : '';
    const option = { value: id, label: safeCode ? `${safeName}（${safeCode}）` : safeName };
    const current = result.get(id);
    if (current && current.label !== option.label) throw new Error('preproject_option_response_invalid');
    result.set(id, option);
  }
  return [...result.values()];
}

export async function readPreprojectOptions(input: {
  kind: PreprojectOptionKind;
  query?: string;
  id?: string;
  billTypeId?: string;
}): Promise<{ items: PreprojectOption[]; nextCursor: null; option?: PreprojectOption | null }> {
  await requireWorkspaceAdmin();
  if (!['billType', 'businessType', 'category', 'department'].includes(input.kind)
    || (input.id !== undefined && !ID.test(input.id))
    || (input.billTypeId !== undefined && !ID.test(input.billTypeId))) {
    throw new Error('preproject_option_query_invalid');
  }
  const search = input.query === undefined ? '' : literal(input.query);
  if (input.kind === 'businessType') {
    if (!input.billTypeId) return { items: [], nextCursor: null, ...(input.id ? { option: null } : {}) };
    const items = parseBusinessTypes(await erp('/v2/list', {
      objectType: 'BillType',
      fields: ['id', { fieldName: 'businessTypes', fields: [
        'businessTypeId', { fieldName: 'businessType', fields: ['id', 'code', 'name'] },
      ] }],
      criteriaStr: `id = '${input.billTypeId}' and isDisabled != true`,
      firstResult: 0,
      maxResult: 2,
      page: true,
    }));
    const filtered = items.filter(option => input.id ? option.value === input.id
      : !search || option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    if (input.id && filtered.length > 1) throw new Error('preproject_option_response_invalid');
    return { items: filtered, nextCursor: null,
      ...(input.id ? { option: filtered[0] ?? null } : {}) };
  }
  const definition = DEFINITIONS[input.kind];
  const criteria = [definition.criteria,
    input.id ? `id = '${input.id}'` : search ? `(name like '%${search}%' or code like '%${search}%')` : null,
    definition.disabledField ? `${definition.disabledField} != true` : null,
  ].filter(Boolean).join(' and ');
  const items = parseRows(await erp('/v2/list', {
    objectType: definition.objectType,
    fields: ['id', 'code', 'name', ...(definition.disabledField ? [definition.disabledField] : [])],
    criteriaStr: criteria,
    firstResult: 0,
    maxResult: input.id ? 2 : 50,
    page: true,
  }));
  if (input.id && (items.length > 1 || (items[0] && items[0].value !== input.id))) {
    throw new Error('preproject_option_response_invalid');
  }
  return { items, nextCursor: null, ...(input.id ? { option: items[0] ?? null } : {}) };
}
