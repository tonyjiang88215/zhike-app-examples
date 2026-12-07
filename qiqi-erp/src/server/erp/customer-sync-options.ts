import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { getWorkspaceErp } from '../erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';

export type CustomerCategoryOption = { value: string; label: string };

const CODE = /^[A-Za-z0-9_.-]{1,100}$/;

function searchValue(value: string) {
  if (value.length > 128 || /[\\%_\x00-\x1f\x7f]/u.test(value)) {
    throw new Error('customer_category_query_invalid');
  }
  return value.trim();
}

function parseRows(rows: unknown): CustomerCategoryOption[] {
  if (!Array.isArray(rows) || rows.length > 100) throw new Error('customer_category_response_invalid');
  return rows.map(value => {
    const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    if (typeof row.code !== 'string' || !CODE.test(row.code.trim())
      || typeof row.name !== 'string' || !row.name.trim()) {
      throw new Error('customer_category_response_invalid');
    }
    const code = row.code.trim();
    return { value: code, label: `${row.name.trim()}（${code}）` };
  });
}

export async function readCustomerCategoryOptions(input: {
  query?: string;
  code?: string;
}): Promise<{ items: CustomerCategoryOption[]; nextCursor: null; option?: CustomerCategoryOption | null }> {
  await requireWorkspaceAdmin();
  if (input.code !== undefined && !CODE.test(input.code)) {
    throw new Error('customer_category_query_invalid');
  }
  const search = input.query === undefined ? '' : searchValue(input.query);
  const clauses: string[] = [];
  const variables: Record<string, unknown> = {};
  if (input.code) {
    clauses.push('code = :code');
    variables.code = input.code;
  } else if (search) {
    clauses.push('(name like :searchPattern or code like :searchPattern)');
    variables.searchPattern = `%${search}%`;
  }
  clauses.push('isDisabled != true');
  const { list } = await queryErpList(getWorkspaceErp(), {
    objectType: 'CustomerCategory',
    fields: ['id', 'code', 'name', 'isDisabled'],
    criteriaStr: clauses.join(' and '),
    variables,
    firstResult: 0,
    maxResult: input.code ? 2 : 100,
    includeTotal: false,
  });
  const items = parseRows(list);
  if (input.code && (items.length > 1 || (items[0] && items[0].value !== input.code))) {
    throw new Error('customer_category_response_invalid');
  }
  return { items, nextCursor: null, ...(input.code ? { option: items[0] ?? null } : {}) };
}
