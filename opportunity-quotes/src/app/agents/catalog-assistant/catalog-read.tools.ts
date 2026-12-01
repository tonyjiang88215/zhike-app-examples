import { defineTool } from '@77-zhike/app-sdk/server';
import catalogStorage from '../../../server/functions/catalog-storage.server.js';
export default defineTool({
  key: 'catalog-read', name: '读取企业目录与待核对变更',
  description: '真实分页目录。page按名称关键词查询20项，cursor继续；返回item、真实recordId与revision。review读取本成员最近或指定待核对任务，区分产品资料/价格阶段、未确认/执行/部分失败，不写目录。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['operation'], properties: {
    specificationsJson: { type: 'string', maxLength: 3000, description: '保留用于显式拒绝不支持的请求；当前规格 JSON 不支持全目录精确筛选，不要传条件改用向量候选冒充完整结果。' },
    operation: { type: 'string', enum: ['state', 'page', 'review', 'get', 'specifications'] }, recordId: { type: 'string', minLength: 1, maxLength: 100 }, expectedRevision: { type: 'integer', minimum: 1, description: '读取用户所选引用时传入该引用的revision；变化则重新核对，不静默换成新版本。' }, status: { type: 'string', enum: ['active', 'all', 'disabled'], description: '默认只读可用项；恢复停用项前读取all或disabled。' }, query: { type: 'string', maxLength: 160 }, cursor: { type: 'string', maxLength: 8192 }, importId: { type: 'string', maxLength: 100 }, after: { type: 'integer', minimum: 0 },
  } },
  outputSchema: { type: 'object', additionalProperties: false, required: ['data'], properties: { data: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 8192 } } } },
  async execute(input: { operation: 'state' | 'page' | 'review' | 'get' | 'specifications'; recordId?: string; status?: 'active' | 'all' | 'disabled'; query?: string; cursor?: string; importId?: string; after?: number; expectedRevision?: number; specificationsJson?: string }) {
    const { operation } = input;
    const args = operation === 'state' || operation === 'specifications' ? {} : operation === 'get' ? { recordId: input.recordId ?? '', ...(input.expectedRevision === undefined ? {} : { expectedRevision: input.expectedRevision }) } : operation === 'review' ? { ...(input.importId ? { importId: input.importId } : {}), ...(input.after === undefined ? {} : { after: input.after }) } : { limit: 20, ...(input.specificationsJson ? { specifications: JSON.parse(input.specificationsJson) } : {}), ...(input.query ? { query: input.query } : {}), ...(input.cursor ? { cursor: input.cursor } : {}), ...(input.status ? { status: input.status } : {}) };
    const result = await catalogStorage(JSON.parse(JSON.stringify({ action: operation, payload: args })));
    if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.catalogError === 'string') throw new Error(result.catalogError);
    const serialized = JSON.stringify(result);
    if (serialized.length > 180000) throw new Error('目录资料过多，请缩小本次读取范围。');
    return { data: serialized.match(/[\s\S]{1,8192}/g) ?? ['null'] };
  },
});
