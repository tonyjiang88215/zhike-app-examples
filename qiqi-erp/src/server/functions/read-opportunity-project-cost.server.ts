import { readOpportunityProjectContext } from '../preproject.js';
import { createProjectCostData } from '../project-cost-data.js';

const PAGE_SIZE = 100;
const FIELDS = ['id', 'code', 'billTypeId', 'billStatus', 'businessDate',
  { fieldName: 'currency', fields: ['id', 'code', 'name'] },
  { fieldName: 'reimburseItems', fields: ['id', 'projectId', 'costId', 'reimburseId', 'originAmount', 'description',
    { fieldName: 'cost', fields: ['id', 'code', 'name'] }] }];

export default async function (input: { object: string; recordId: string }) {
  if (input.object !== 'opportunities') throw new Error('preproject_object_unsupported');
  const { snapshot, request } = await readOpportunityProjectContext(input.recordId);
  const rows: unknown[] = [];
  if (snapshot.project) {
    let expectedCount: number | undefined;
    while (true) {
      const response = await request('/v2/list', { objectType: 'Reimburse', fields: FIELDS,
        criteriaStr: `reimburseItems.projectId = '${snapshot.project.id}'`,
        firstResult: rows.length, maxResult: PAGE_SIZE, page: true }) as
        { data?: { list?: unknown; page?: { count?: unknown } } };
      const list = response.data?.list;
      const count = response.data?.page?.count;
      if (!Array.isArray(list) || list.length > PAGE_SIZE || !Number.isSafeInteger(count) || Number(count) < 0
        || (expectedCount !== undefined && expectedCount !== count)) throw new Error('project_cost_page_invalid');
      expectedCount = Number(count);
      if (expectedCount > 500) throw new Error('project_cost_limit_exceeded');
      rows.push(...list);
      if (rows.length > expectedCount || (list.length < PAGE_SIZE && rows.length !== expectedCount)) {
        throw new Error('project_cost_page_invalid');
      }
      if (rows.length === expectedCount) break;
    }
  }
  return { ...snapshot, ...createProjectCostData(rows, snapshot.project?.id ?? 'no-project'),
    asOf: new Date().toISOString(),
    scope: '当前个人可见 · 原币含税 · 全部期间；已生效成本与待生效报销分别统计。仅统计项目报销，不含对公报销、采购及工时。' };
}
