import { readOperatingWorkbench } from './workbench.js';
import { readOperatingProjects } from './operating-projects.js';
import { readOperatingRelationships } from './relationships.js';
import { readDirectorRecords } from './director-records.js';
import { validDirectorId } from '../../shared/director-records.js';

/** 一次运行内并行读取独立来源，避免前端多次SF在宿主队列中串行等待。 */
export async function readDirectorCustomer(input: { recordId: string }) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).join() !== 'recordId' || !validDirectorId(input.recordId)) throw new Error('director_customer_invalid');
  const { recordId } = input;
  const [workbench, projects, relationships, history] = await Promise.all([
    readOperatingWorkbench({ recordId }), readOperatingProjects({ recordId }), readOperatingRelationships(recordId), readDirectorRecords({ recordId }),
  ]);
  if (workbench.items.length !== 1 || workbench.items[0]?.id !== recordId) throw new Error('director_customer_mismatch');
  const result = { status: 'ready' as const, customer: workbench.items[0], projects, relationships, history };
  // 合并响应仍受Host预算约束；大客户回到原来的独立来源读取，不能截断依据。
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 190 * 1024) return { status: 'separate-required' as const };
  return result;
}
