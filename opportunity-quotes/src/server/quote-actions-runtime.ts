import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { QuoteActions, type CatalogInput, type CatalogReference, type QuoteSubject } from './quote-actions.js';
import { QuoteStore, QuoteUserError } from './quote-store.js';
import { QuoteHistoryStore } from './quote-history-store.js';
import { CatalogRecordStore } from './catalog-record-store.js';
import { personalPlatformApi } from './platform-api.js';
import { validateCatalog, emptyCatalog, type CatalogState } from '../domain/catalog.js';

const denyWrite = async (): Promise<never> => { throw new QuoteUserError('此入口只读，不允许修改报价、目录或任务。'); };
/** Action与只读页面使用同一适配器；实际读取始终绑定当前成员，绝不回退安装凭据。 */
export function quoteActions() {
  const memberId = () => getCurrentUser().workspaceMemberId;
  const request = <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    if (method !== 'GET' && !(method === 'POST' && /^\/objects\/[A-Za-z0-9_-]+\/records\/(query|search)$/.test(path))) return denyWrite();
    return personalPlatformApi.request<T>(path, method, body);
  };
  const catalogStore = new CatalogRecordStore({ memberId, getSetting, request, personalRequest: request, setSetting: denyWrite, requireAdmin: denyWrite, kv: { get: async () => null, set: denyWrite } });
  async function catalog(references: CatalogReference[] = []): Promise<CatalogState> {
    if (!Array.isArray(references) || references.length > 20 || new Set(references.map(ref => ref.recordId)).size !== references.length) throw new QuoteUserError('目录引用最多20项且不能重复。');
    const configured = await catalogStore.binding();
    if (configured) {
      if (configured.binding.state !== 'active') throw new QuoteUserError('目录尚未准备完成。');
      for (const reference of references) {
        if (!reference || Object.keys(reference).some(key => !['recordId', 'revision'].includes(key)) || !Number.isSafeInteger(reference.revision) || reference.revision < 1) throw new QuoteUserError('目录版本引用不正确。');
      }
      const entries = await catalogStore.getMany(references);
      return { catalog: { schemaVersion: 1, confirmed: true, items: entries.map(entry => ({ ...entry.item, source: { recordId: entry.recordId, revision: entry.revision } })) }, revision: configured.revision, paged: true };
    }
    if (references.length) throw new QuoteUserError('旧目录请使用实际itemId，无需伪造recordId。');
    const state = await getSetting('quote_catalog_v1');
    return { catalog: state.value == null ? emptyCatalog() : validateCatalog(state.value), revision: state.revision };
  }
  const store = new QuoteStore({ readOnly: true, memberId, preparedBy: () => ({ name: getCurrentUser().displayName, email: '' }), getSetting, setSetting: denyWrite, requireAdmin: denyWrite, request, download: personalPlatformApi.download, readCatalog: () => catalog() });
  const history = new QuoteHistoryStore(store, { memberId, getSetting, setSetting: denyWrite, scenario: '', kv: { get: async () => null, set: denyWrite } }, null);
  async function scope(subject?: QuoteSubject): Promise<string[] | undefined> {
    if (!subject || subject.object === 'opportunities') return;
    const account = await request<{ recordId: string; objectSlug: string }>(`/objects/accounts/records/${subject.recordId}`);
    if (account.recordId !== subject.recordId || account.objectSlug !== 'accounts') throw new QuoteUserError('客户引用不正确。');
    const page = await request<{ items: { recordId: string; objectSlug: string }[]; nextCursor: string | null }>('/objects/opportunities/records/query', 'POST', { filter: { $and: [{ field: 'account_id', operator: 'eq', value: subject.recordId }] }, fields: ['name', 'account_id'], limit: 100 });
    if (page.nextCursor || page.items.length > 100) throw new QuoteUserError('该客户商机较多，请先明确要读取的商机。');
    return page.items.map(row => { if (row.objectSlug !== 'opportunities' || !/^[A-Za-z0-9_-]{1,100}$/.test(row.recordId)) throw new QuoteUserError('客户关联商机返回不正确。'); return row.recordId; });
  }
  async function catalogQuery(input: CatalogInput) {
    if (!input || Object.keys(input).some(key => !['queries', 'recordId', 'expectedRevision', 'cursor', 'specifications'].includes(key))) throw new QuoteUserError('目录查询参数不正确。');
    if (input.recordId && (input.queries || input.cursor || input.specifications)) throw new QuoteUserError('准确目录引用与检索条件不能混用。');
    if (input.expectedRevision !== undefined && (!input.recordId || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1)) throw new QuoteUserError('目录版本引用不正确。');
    const configured = await catalogStore.binding();
    if (configured) {
      if (configured.binding.state !== 'active') throw new QuoteUserError('目录尚未准备完成。');
      if (input.recordId) {
        const entry = await catalogStore.get(input.recordId, input.expectedRevision);
        if (!entry.enabled) throw new QuoteUserError('目录项已停用。');
        return { status: 'ready', items: [entry], basis: { catalogRevision: configured.revision }, resultScope: 'exact-reference', nextCursor: null };
      }
      const queries = input.queries ?? [''];
      if (!Array.isArray(queries) || !queries.length || queries.length > 5 || queries.some(query => typeof query !== 'string' || query.length > 160) || input.cursor && queries.length !== 1) throw new QuoteUserError('请提供1–5个名称；分页时只指定一个查询。');
      const pages = [];
      for (const query of queries) pages.push(await catalogStore.page(query, input.cursor, 'active', 20, input.specifications));
      // 名称/编码有直接匹配时缩小候选；没有字面匹配仍保留语义召回，不推断全目录不存在。
      const preferred = pages.flatMap((page, index) => {
        const query = queries[index]!.trim().toLowerCase();
        if (!query) return page.items;
        const literal = page.items.filter(entry => [entry.item.line.name, entry.item.code ?? ''].some(value => value.toLowerCase().includes(query)));
        return literal.length ? literal : page.items;
      });
      const summaries = [...new Map(preferred.map(entry => [entry.recordId, entry])).values()];
      if (summaries.length > 20) throw new QuoteUserError('候选超过20项，请细化名称，不会静默截断。');
      const entries = await catalogStore.getMany(summaries);
      return { status: 'ready', items: entries, basis: { catalogRevision: configured.revision }, pages: pages.map((page, index) => ({ query: queries[index], nextCursor: page.nextCursor, resultScope: page.resultScope ?? 'catalog_page', ...(page.retrievalStatus ? { retrievalStatus: page.retrievalStatus } : {}) })), specifications: await catalogStore.specifications(), resultScope: 'bounded-candidates', notice: '按名称和编码优先核对候选；未命中不证明全目录不存在。候选不保证技术适用；缺价不是免费，尚不支持全目录规格精确筛选。' };
    }
    if (input.recordId || input.cursor || input.specifications?.length) throw new QuoteUserError('旧目录仅支持名称候选检索，不支持记录引用、分页或规格精确筛选。');
    const current = await catalog();
    const queries = input.queries ?? [''];
    if (!Array.isArray(queries) || !queries.length || queries.length > 5 || queries.some(query => typeof query !== 'string' || query.length > 160)) throw new QuoteUserError('请提供1–5个名称。');
    const items = current.catalog.items.filter(item => queries.some(query => `${item.line.name} ${item.code ?? ''} ${item.line.description}`.toLowerCase().includes(query.toLowerCase())));
    if (items.length > 20) throw new QuoteUserError('候选超过20项，请细化名称。');
    return { status: 'ready', items, basis: { catalogRevision: current.revision }, nextCursor: null, resultScope: 'legacy-candidates', confirmed: current.catalog.confirmed, notice: '仅企业旧目录候选，不代表库存、历史成交价或技术适用承诺。' };
  }
  return new QuoteActions({ store, history, catalog, catalogQuery, scope });
}
