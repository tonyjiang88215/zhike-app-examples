import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { getWorkspaceErp } from '../erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';

export type PreprojectOptionKind = 'billType' | 'businessType' | 'category' | 'department';
export type PreprojectOption = { value: string; label: string };

const DEFINITIONS: Record<Exclude<PreprojectOptionKind, 'businessType'>, {
  objectType: string;
  criteria?: { clause: string; variables?: Record<string, unknown> };
  disabledField?: string;
}> = {
  billType: { objectType: 'BillType', criteria: { clause: 'objectType = :billTarget', variables: { billTarget: 'Project' } }, disabledField: 'isDisabled' },
  category: { objectType: 'ProjectCategory', disabledField: 'isDisabled' },
  department: { objectType: 'Department' },
};
const ID = /^[A-Za-z0-9_-]{1,100}$/;

function searchValue(value: string) {
  if (value.length > 128 || /[\\%_\x00-\x1f\x7f]/u.test(value)) {
    throw new Error('preproject_option_query_invalid');
  }
  return value.trim();
}

function parseRows(rows: unknown): PreprojectOption[] {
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

function parseBusinessTypes(rows: unknown): PreprojectOption[] {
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
  const search = input.query === undefined ? '' : searchValue(input.query);
  const workspaceErp = getWorkspaceErp();
  if (input.kind === 'businessType') {
    if (!input.billTypeId) return { items: [], nextCursor: null, ...(input.id ? { option: null } : {}) };
    const { list } = await queryErpList(workspaceErp, {
      objectType: 'BillType',
      fields: ['id', { fieldName: 'businessTypes', fields: [
        'businessTypeId', { fieldName: 'businessType', fields: ['id', 'code', 'name'] },
      ] }],
      criteriaStr: 'id = :billTypeId and isDisabled != true',
      variables: { billTypeId: input.billTypeId },
      firstResult: 0,
      maxResult: 2,
      includeTotal: false,
    });
    const items = parseBusinessTypes(list);
    const filtered = items.filter(option => input.id ? option.value === input.id
      : !search || option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    if (input.id && filtered.length > 1) throw new Error('preproject_option_response_invalid');
    return { items: filtered, nextCursor: null,
      ...(input.id ? { option: filtered[0] ?? null } : {}) };
  }
  const definition = DEFINITIONS[input.kind];
  const clauses: string[] = [];
  const variables: Record<string, unknown> = { ...(definition.criteria?.variables ?? {}) };
  if (definition.criteria) clauses.push(definition.criteria.clause);
  if (input.id) {
    clauses.push('id = :id');
    variables.id = input.id;
  } else if (search) {
    clauses.push('(name like :searchPattern or code like :searchPattern)');
    variables.searchPattern = `%${search}%`;
  }
  if (definition.disabledField) clauses.push(`${definition.disabledField} != true`);
  const { list } = await queryErpList(workspaceErp, {
    objectType: definition.objectType,
    fields: ['id', 'code', 'name', ...(definition.disabledField ? [definition.disabledField] : [])],
    criteriaStr: clauses.length ? clauses.join(' and ') : undefined,
    variables,
    firstResult: 0,
    maxResult: input.id ? 2 : 50,
    includeTotal: false,
  });
  const items = parseRows(list);
  if (input.id && (items.length > 1 || (items[0] && items[0].value !== input.id))) {
    throw new Error('preproject_option_response_invalid');
  }
  return { items, nextCursor: null, ...(input.id ? { option: items[0] ?? null } : {}) };
}
