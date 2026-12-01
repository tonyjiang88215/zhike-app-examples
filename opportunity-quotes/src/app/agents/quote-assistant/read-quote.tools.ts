import type { LoadedQuote, OpportunityChoice } from '../../../domain/storage.js';
import type { DocumentContext } from '../../../domain/document.js';
import { defineTool } from '@77-zhike/app-sdk/server';
import { readAssistantSource } from '../../../server/assistant-source.js';
import quoteStorage from '../../../server/functions/quote-storage.server.js';
import catalogStorage from '../../../server/functions/catalog-storage.server.js';
import type { QuoteTask } from '../../../domain/quote-task.js';
import { buildQuoteAssistantContext, buildPreparationContext } from '../../quoteAssistantContext.js';
async function stored<T>(action:string,payload:string):Promise<T>{
  const value=await quoteStorage({action,payload});
  if(value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.quoteError==='string')throw new Error(value.quoteError);
  return value as unknown as T;
}
export default defineTool({
  key: 'read-quote', name: '读取当前报价与目录',
  description: '每次选型、调整或检查前读取当前成员任务中的报价和完整有界目录；不传quoteId读取当前活动报价，处理其他配套须传摘要中的真实quoteId。返回目标basis与有界任务摘要，不写报价。',
  inputSchema: { type: 'object', additionalProperties: false, properties: { scenario: { type: 'string', maxLength: 64 }, catalogQueries: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', maxLength: 160 }, description: '分页目录按本次需求中的1–5个产品/服务名称检索，合并不超过20项；未命中不能认为全目录缺品。' }, catalogCursor: { type: 'string', maxLength: 8192, description: '只对单个catalogQueries名称继续真实分页。' }, quoteId: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9_-]{1,80}$', description: '只用真实配套目标ID，不能传scenario。返回basis没有quoteId时后续完全省略该字段。' } }, required: ['scenario'] },
  outputSchema: { type: 'object', additionalProperties: false, properties: { state: { type: 'string', enum: ['preparing', 'quoted'] }, basis: { type: 'object', additionalProperties: false, properties: { scenario: { type: 'string', maxLength: 64 }, quoteId: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9_-]{1,80}$', description: '只用真实配套目标ID，不能传scenario。返回basis没有quoteId时后续完全省略该字段。' }, draftVersion: { type: 'string', maxLength: 64 }, catalogRevision: { type: 'integer', minimum: 0 } }, required: ['scenario', 'draftVersion', 'catalogRevision'] }, context: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 8192 } } }, required: ['basis', 'context'] },
  async execute(input: { scenario: string; quoteId?: string; catalogQueries?: string[]; catalogCursor?: string }) {
    if (!input || Object.keys(input).some(key => !['scenario', 'quoteId', 'catalogQueries', 'catalogCursor'].includes(key))) throw new Error('读取报价不接受其他身份参数。');
    let search: unknown;
    if (input.catalogQueries) {
      const value = await catalogStorage({ action: 'selectQueries', payload: { queries: input.catalogQueries, ...(input.catalogCursor ? { cursor: input.catalogCursor } : {}) } });
      if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.catalogError === 'string') throw new Error(value.catalogError);
      search = value;
    }
    const source = await readAssistantSource(input.scenario, input.quoteId);
    const { draft, catalog, basis } = source;
    const task = await quoteStorage({ action: 'taskGet' }) as QuoteTask | null;
    let customer:string|undefined, opportunity:string|undefined;
    if(source.state==='quoted'){
      if(source.draft.sourceId){const saved=await stored<LoadedQuote>('load',source.draft.sourceId);customer=saved.snapshot.document?.context.customer?.name;opportunity=saved.version.opportunityName;}
      else if(source.draft.opportunityId){const context=await stored<DocumentContext>('documentContext',source.draft.opportunityId);customer=context.customer?.name;opportunity=(await stored<OpportunityChoice>('opportunity',source.draft.opportunityId)).displayLabel;}
    }
    const context = (source.state === 'preparing' ? buildPreparationContext(basis.scenario, catalog.catalog) : buildQuoteAssistantContext({ input: source.draft.input, catalog: catalog.catalog, customer, opportunity, scenario: basis.scenario, quoteId: basis.quoteId, quotes: task?.quotes })) + (catalog.paged ? `\n本次为按需检索的目录上下文，不是完整企业目录。按具体需求使用catalogQueries继续检索，不能依据当前页宣称全目录缺品。查询分页结果：${JSON.stringify(search ?? null)}` : '');
    return { state: source.state, basis, context: context.match(/[\s\S]{1,8192}/g) ?? [] };
  },
});
