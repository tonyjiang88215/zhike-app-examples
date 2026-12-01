import { readCatalogPending, writeCatalogPending } from './catalog-pending.js';
import { CatalogSpecificationStore } from './catalog-specification-store.js';
import { specificationValue } from '../domain/catalog-specifications.js';
import { type CatalogState } from '../domain/catalog.js';
import { CatalogRecordsError, PlatformPayloadTooLargeError, catalogItem, evidenceValues, entryFromRecord, normalizeRecordSpecifications, priceValues, productValues, catalogSelectionRevision, type CatalogBinding, type CatalogEntry, type CatalogPage, type CatalogRecord, type ImportReview, type ImportRow } from '../domain/catalog-records.js';
import type { CatalogItem } from '../domain/catalog.js';
import { sceneTemplates } from '../domain/templates.js';

const bindingKey = 'quote_catalog_records_json_v1';
const summaryFields = ['name', 'catalog_key', 'code', 'product', 'currency', 'category', 'description', 'unit', 'default_quantity', 'unit_price', 'pricing_mode', 'free', 'tier_minimum', 'tier_threshold', 'tier_above_price', 'enabled'];
type Setting = { value: unknown; revision: number };
type Schema = { object: { objectSlug: string; origin: string }; fields: { fieldSlug: string; valueType: string; recordReadable: boolean }[] };
type RetrievalConfiguration = { revision: number; fields: { fieldSlug: string; retrieval: { version: number; exact: boolean; lexical: boolean; semantic: boolean } }[] };
type Change = { item: CatalogItem; recordId?: string; expectedRevision?: number; enabled?: boolean; sourceRef?: Record<string, unknown> };
type Pending = { stage: 'products' | 'prices'; importId: string; requestKey: string; requestHash?: string; sourceDescription: string; changes: Change[]; productIds: Record<string, string>; before: Record<string, CatalogItem>; beforeEnabled?: Record<string, boolean>; productUpdates?: Record<string, { recordId: string; revision: number }>; approved?: boolean; backgroundDependency?: boolean; evidenceRequired?: boolean; evidenceUnits?: Record<string, Record<string, string>>; evidenceInputs?: Record<string, Record<string, string | number | boolean>>;
  /** 只核对价格及来源，不执行；正式价格阶段另行补入已建立的产品引用。 */
  pricePreview?: { importId: string; digest: string };
};
export type CatalogChangeReview = { displayChangedFields?: Record<string, string[]>; review: ImportReview; stage: Pending['stage']; before: Record<string, CatalogItem>; beforeEnabled?: Record<string, boolean>; hasNextStage: boolean; planned: Change[]; latest: boolean; approvalDigest: string; approved: boolean; flowId: string };
function sourcesFor(values: Record<string, unknown>, sourceRef: Change['sourceRef']): Record<string, unknown> {
  if (!sourceRef || sourceRef.version !== 1) return sourceRef ?? {};
  const fields = sourceRef.fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new CatalogRecordsError('来源定位格式不正确。');
  const references = Object.fromEntries(Object.entries(fields).filter(([field]) => field.startsWith('spec_')));
  return { version: 1, fields: { ...Object.fromEntries(Object.entries(fields).filter(([field]) => field in values)),
    ...('specifications_json' in values && Object.keys(references).length ? { specifications_json: { kind: 'group', references } } : {}) } };
}
export interface CatalogRecordPorts {
  getSetting(key: string): Promise<Setting>;
  setSetting(key: string, value: unknown, revision: number): Promise<unknown>;
  request<T>(path: string, method?: string, body?: unknown, key?: string): Promise<T>;
  personalRequest<T>(path: string, method?: string, body?: unknown, key?: string): Promise<T>;
  requireAdmin(): Promise<void>;
  memberId(): string;
  kv: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };
}
function objectId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new CatalogRecordsError('目录引用不正确。');
  return value;
}
async function hash(value: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
}
const isMissing = (error: unknown) => !!error && typeof error === 'object' && 'status' in error && error.status === 404;

/** App拥有产品/价格模型；数据、分页、并发和后台任务均经公开平台能力。 */
export class CatalogRecordStore {
  constructor(private readonly ports: CatalogRecordPorts) {}
  async specifications() { return new CatalogSpecificationStore(this.ports).definitions(); }
  async proposeSpecifications(input: unknown) { return new CatalogSpecificationStore(this.ports).proposal(input); }
  async confirmSpecifications(input: unknown) {
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('请先启用企业目录。');
    const result = await new CatalogSpecificationStore(this.ports).confirm(configured.binding, input);
    if (!result.pending) await this.configureRetrieval(configured.binding);
    return result;
  }
  private async entry(record: CatalogRecord) { return entryFromRecord(record, await this.specifications()); }
  private key(suffix: string) { return `catalog2:${objectId(this.ports.memberId())}:${suffix}`; }
  async binding(): Promise<{ binding: CatalogBinding; revision: number } | null> {
    const setting = await this.ports.getSetting(bindingKey);
    if (setting.value == null) return null;
    const value = setting.value as CatalogBinding;
    if (value.schemaVersion !== 2 || !/^quote_products_[a-f0-9]{24}$/.test(value.productsSlug) || !/^quote_prices_[a-f0-9]{24}$/.test(value.pricesSlug) || !['preparing', 'active'].includes(value.state)) throw new CatalogRecordsError('目录绑定不兼容，未接管同名对象。');
    return { binding: value, revision: setting.revision };
  }
  private async exactSchema(slug: string, fields: Record<string, unknown>, budget: { remaining: number }) {
    let schema: Schema;
    try { schema = await this.ports.request<Schema>(`/objects/${slug}`); }
    catch (error) {
      if (!isMissing(error)) throw error;
      if (!budget.remaining) return false;
      schema = await this.ports.request<Schema>('/objects', 'POST', { objectSlug: slug, label: slug.startsWith('quote_prices_') ? '报价搭档 · 标准价格' : '报价搭档 · 产品与服务' }, `${slug}:create`);
      budget.remaining--;
    }
    if (schema.object.objectSlug !== slug || schema.object.origin !== 'custom') throw new CatalogRecordsError('目录对象身份不匹配。');
    for (const [fieldSlug, definition] of Object.entries(fields)) {
      if (!schema.fields.some(field => field.fieldSlug === fieldSlug)) {
        if (!budget.remaining) return false;
        schema = await this.ports.request<Schema>(`/objects/${slug}/fields`, 'POST', { fieldSlug, ...definition as object }, `${slug}:${fieldSlug}`);
        budget.remaining--;
      }
    }
    return true;
  }
  async initialize() {
    await this.ports.requireAdmin();
    let configured = await this.binding();
    if (!configured) {
      const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 24);
      const value: CatalogBinding = { schemaVersion: 2, productsSlug: `quote_products_${suffix}`, pricesSlug: `quote_prices_${suffix}`, state: 'preparing' };
      const setting = await this.ports.getSetting(bindingKey);
      try { await this.ports.setSetting(bindingKey, value, setting.revision); }
      catch (error) { if (!await this.binding()) throw error; }
      configured = await this.binding();
    }
    if (!configured) throw new CatalogRecordsError('目录准备未完成。');
    const { binding } = configured;
    if (binding.state === 'active') return configured;
    // 单次服务函数有执行期限；分批准备并在下次从真实 Schema 继续。
    const budget = { remaining: 4 };
    const text = (label: string) => ({ label, dataType: 'text' });
    if (!await this.exactSchema(binding.productsSlug, { name: text('产品与服务名称'), catalog_key: text('目录稳定编号'), code: text('企业产品编码'), description: { ...text('标准规格与服务范围'), storageOnly: true }, unit: text('计价单位'), specifications_json: { ...text('规格资料'), storageOnly: true }, search_summary: text('检索摘要') }, budget)) return { ...configured, setupPending: true };
    if (!await this.exactSchema(binding.pricesSlug, { name: text('产品与服务名称'), catalog_key: text('目录稳定编号'), code: text('企业产品编码'), currency: text('币种'), category: text('报价分类'),
      product: { label: '产品与服务', dataType: 'relation', relation: { targetObjectSlug: binding.productsSlug, cardinality: 'one' } },
      description: { ...text('标准规格与服务范围'), storageOnly: true }, unit: text('计价单位'), specifications_json: { ...text('规格资料'), storageOnly: true }, search_summary: text('检索摘要'), default_quantity: text('选入报价默认数量'), unit_price: text('未税标准单价（十进制）'), pricing_mode: text('计费方式：once/monthly/tier'), free: { label: '明确允许免费', dataType: 'boolean' }, tier_minimum: text('阶梯起订数量'), tier_threshold: text('首档数量上限'), tier_above_price: text('超档未税单价（十进制）'), enabled: { label: '启用', dataType: 'boolean' } }, budget)) return { ...configured, setupPending: true };
    await this.configureRetrieval(binding);
    await this.ports.setSetting(bindingKey, { ...binding, state: 'active' }, configured.revision);
    return { ...configured, binding: { ...binding, state: 'active' as const }, revision: configured.revision + 1 };
  }
  private async configureRetrieval(binding: CatalogBinding) {
    for (const slug of [binding.productsSlug, binding.pricesSlug]) {
      const current = await this.ports.personalRequest<RetrievalConfiguration>(`/objects/${slug}/retrieval`);
      const desired = ['name', 'code', 'search_summary'].map(fieldSlug => ({ fieldSlug, retrieval: {
        version: 1, exact: fieldSlug !== 'search_summary', lexical: true, semantic: fieldSlug !== 'code',
      } }));
      const fields = desired.filter(field => {
        const previous = current.fields.find(candidate => candidate.fieldSlug === field.fieldSlug)?.retrieval;
        return !previous || Object.entries(field.retrieval).some(([key, value]) => previous[key as keyof typeof previous] !== value);
      });
      if (fields.length) await this.ports.personalRequest(`/objects/${slug}/retrieval`, 'PUT', { expectedRevision: current.revision, fields });
    }
  }
  async page(query = '', cursor?: string, status: 'active' | 'all' | 'disabled' = 'active', limit = 100, specifications: { field: string; operator: 'eq' | 'gte' | 'lte'; value: string | number | boolean }[] = []): Promise<CatalogPage> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || typeof query !== 'string' || query.length > 160 || cursor && cursor.length > 8192 || !['active', 'all', 'disabled'].includes(status)) throw new CatalogRecordsError('目录查询不正确。');
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') return { items: [], nextCursor: null };
    const conditions: unknown[] = status === 'all' ? [] : [{ field: 'enabled', operator: 'eq', value: status === 'active' }];
    if (!Array.isArray(specifications) || specifications.length > 10) throw new CatalogRecordsError('请使用最多10个明确规格条件。');
    const definitions = await this.specifications();
    if (specifications.length) throw new CatalogRecordsError('当前规格保存在产品 JSON 中，尚不支持全目录规格精确筛选。按名称或编码查找得到的是候选，不能当作全部符合项。');
    const filter = conditions.length ? { $and: conditions } : undefined;
    // 企业目录延续原配置的工作区共享语义；固定用安装read权限，仅可读取本App绑定对象。
    // 变更准备/确认始终单独走personal入口，不在权限失败后切换凭据。
    if (query.trim()) {
      if (cursor) throw new CatalogRecordsError('相关项目按匹配程度返回，请细化需求继续查找。');
      const matches = await this.ports.request<{ items: { recordId: string; revision: number }[]; retrievalStatus: string }>(
        `/objects/${configured.binding.pricesSlug}/records/search`, 'POST', { query: query.trim(), mode: 'hybrid', limit, ...(filter ? { filter } : {}) });
      if (!matches.items.length) return { items: [], nextCursor: null, retrievalStatus: matches.retrievalStatus, resultScope: 'candidates' };
      const metadata = await this.ports.request<{ items: CatalogRecord[] }>(`/objects/${configured.binding.pricesSlug}/records/query`, 'POST', {
        fields: summaryFields, filter: { $and: [{ field: 'id', operator: 'in', value: matches.items.map(match => match.recordId) }] }, limit: matches.items.length,
      });
      const byId = new Map(metadata.items.map(record => [record.recordId, record]));
      // 搜索之后可能有人调价或停用；只交付仍与召回版本一致的正式记录。
      const items = matches.items.flatMap(match => {
        const record = byId.get(match.recordId);
        if (record?.revision !== match.revision) return [];
        const entry = entryFromRecord(record, definitions);
        return status === 'all' || entry.enabled === (status === 'active') ? [entry] : [];
      });
      return { items, nextCursor: null, retrievalStatus: matches.retrievalStatus, resultScope: 'candidates' };
    }
    const page = await this.ports.request<{ items: CatalogRecord[]; nextCursor: string | null }>(`/objects/${configured.binding.pricesSlug}/records/query`, 'POST', { fields: summaryFields, ...(filter ? { filter } : {}), sorts: [{ field: 'name', direction: 'asc' }], limit, ...(cursor ? { cursor } : {}) });
    return { items: page.items.map(record => entryFromRecord(record, definitions)), nextCursor: page.nextCursor, resultScope: 'catalog_page' };
  }

  private async price(recordId: string) {
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('请管理员先启用新版目录。');
    return this.entry(await this.ports.request<CatalogRecord>(`/objects/${configured.binding.pricesSlug}/records/${objectId(recordId)}`));
  }
  async get(recordId: string, expectedRevision?: number) {
    const entry = await this.price(recordId);
    if (expectedRevision !== undefined && entry.revision !== expectedRevision) throw new CatalogRecordsError('引用的目录项已变化，请重新选中后继续。');
    return entry;
  }
  /** 候选详情一次批量重读，仍逐项核验召回引用，避免逐条读取放大授权与配置请求。 */
  async getMany(references: { recordId: string; revision: number }[]) {
    if (references.length > 20 || new Set(references.map(item => item.recordId)).size !== references.length) throw new CatalogRecordsError('目录候选最多20项且不能重复。');
    if (!references.length) return [];
    for (const reference of references) {
      objectId(reference.recordId);
      if (!Number.isSafeInteger(reference.revision) || reference.revision < 1) throw new CatalogRecordsError('目录版本引用不正确。');
    }
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('请管理员先启用企业目录。');
    const page = await this.ports.request<{ items: CatalogRecord[]; nextCursor: string | null }>(`/objects/${configured.binding.pricesSlug}/records/query`, 'POST', {
      filter: { $and: [{ field: 'id', operator: 'in', value: references.map(item => item.recordId) }] }, limit: references.length,
    });
    if (page.nextCursor || page.items.length !== references.length || new Set(page.items.map(item => item.recordId)).size !== page.items.length) throw new CatalogRecordsError('部分目录候选已不可访问，请重新查询。');
    const definitions = await this.specifications(), byId = new Map(page.items.map(record => [record.recordId, record]));
    return references.map(reference => {
      const record = byId.get(reference.recordId);
      if (!record || record.revision !== reference.revision) throw new CatalogRecordsError('引用的目录项已变化，请重新查询。');
      const entry = entryFromRecord(record, definitions);
      if (!entry.enabled) throw new CatalogRecordsError('目录项已停用，请重新查询。');
      return entry;
    });
  }
  async source(fieldSlug: string, recordId?: string, importId?: string, rowKey?: string) {
    const storageField = fieldSlug.startsWith('spec_') ? 'specifications_json' : fieldSlug;
    const pick = (result: { status: string; evidence?: Record<string, unknown>; recordRevision?: number }) => {
      if (storageField === fieldSlug || result.status !== 'available') return result;
      const items = result.evidence?.kind === 'group' ? result.evidence.items as Record<string, { evidence: Record<string, unknown> }> : undefined;
      return items?.[fieldSlug] ? { ...result, fieldSlug, evidence: items[fieldSlug]!.evidence } : { status: 'not_recorded' };
    };
    if (recordId && !importId && !rowKey) {
      const configured = await this.binding();
      if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('企业目录尚未启用。');
      return pick(await this.ports.personalRequest(`/objects/${configured.binding.pricesSlug}/records/${objectId(recordId)}/sources/${objectId(storageField)}`));
    }
    if (!recordId && importId && rowKey) {
      const pending = await this.pending(importId);
      if (!pending || !pending.changes.some(change => change.item.line.id === rowKey)) throw new CatalogRecordsError('来源引用不正确。');
      const sourceId = pending.stage === 'products' && pending.pricePreview ? pending.pricePreview.importId : importId;
      const result = pick(await this.ports.personalRequest<{ status: string; evidence?: Record<string, unknown> }>(`/data-imports/${objectId(sourceId)}/rows/${objectId(rowKey)}/sources/${objectId(storageField)}`));
      const change = pending.changes.find(change => change.item.line.id === rowKey)!, before = pending.before[rowKey];
      if (result.status !== 'not_recorded' || !change.recordId || !before) return result;
      const oldValues: Record<string, unknown> = evidenceValues(before);
      const newValues: Record<string, unknown> = evidenceValues(change.item);
      // 未改动字段沿用原记录依据；不能用旧价格来源解释本次新价格。
      if (!(fieldSlug in oldValues) || JSON.stringify(oldValues[fieldSlug]) !== JSON.stringify(newValues[fieldSlug])) return result;
      const configured = await this.binding();
      if (!configured) return { status: 'unavailable' };
      const original = pick(await this.ports.personalRequest<{ status: string; evidence?: Record<string, unknown>; recordRevision?: number }>(`/objects/${configured.binding.pricesSlug}/records/${objectId(change.recordId)}/sources/${objectId(storageField)}`));
      return original.recordRevision === change.expectedRevision ? original : { status: 'unavailable' };
    }
    throw new CatalogRecordsError('来源引用不正确。');
  }
  async select(query: string, cursor?: string) {
    const page = await this.page(query, cursor, 'active', 20);
    if (page.items.length > 20) throw new CatalogRecordsError('匹配项目过多，请细化名称或编码；本次报价最多选择20项。');
    await this.ports.kv.set(this.key('selection'), JSON.stringify(page.items.map(item => item.recordId)));
    return page;
  }
  async selectQueries(queries: string[], cursor?: string) {
    if (!Array.isArray(queries) || !queries.length || queries.length > 5 || queries.some(query => typeof query !== 'string' || !query.trim() || query.length > 160) || cursor && queries.length !== 1) throw new CatalogRecordsError('请用1–5个明确产品名称检索；继续分页时只指定一个名称。');
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('目录正在准备，请稍后重新读取。');
    const pages = await Promise.all(queries.map(query => this.page(query, cursor, 'active', 20)));
    const entries = Array.from(new Map(pages.flatMap(page => page.items).map(entry => [entry.recordId, entry])).values());
    if (entries.length > 20) throw new CatalogRecordsError('匹配项目过多，请细化名称或规格；不会截断后当作完整匹配。');
    await this.ports.kv.set(this.key('selection'), JSON.stringify(entries.map(entry => entry.recordId)));
    return { pages: pages.map((page, index) => ({ query: queries[index], count: page.items.length, nextCursor: page.nextCursor })) };
  }
  async selectTemplate(templateId: string) {
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') return null;
    const template = sceneTemplates.find(template => template.id === templateId);
    if (!template) throw new CatalogRecordsError('报价模板不存在。');
    const references = template.catalogIds;
    const page = references.length ? await this.ports.request<{ items: CatalogRecord[]; nextCursor: string | null }>(`/objects/${configured.binding.pricesSlug}/records/query`, 'POST', {
      filter: { $and: [{ field: 'catalog_key', operator: 'in', value: references }, { field: 'enabled', operator: 'eq', value: true }] }, limit: 100 }) : { items: [], nextCursor: null };
    if (page.nextCursor || new Set(page.items.map(record => record.values.catalog_key)).size !== page.items.length) throw new CatalogRecordsError('模板引用存在重复目录项，请管理员核对。');
    const entries = await Promise.all(page.items.map(record => this.entry(record)));
    await this.ports.kv.set(this.key('selection'), JSON.stringify(entries.map(entry => entry.recordId)));
    return this.quoteContext();
  }
  async selectIds(selected: { recordId: string; revision: number }[]) {
    if (!Array.isArray(selected) || selected.length < 1 || selected.length > 20 || new Set(selected.map(item => item.recordId)).size !== selected.length) throw new CatalogRecordsError('本次请选择1–20项产品或服务。');
    const entries = await Promise.all(selected.map(async item => {
      const current = await this.price(item.recordId);
      if (!current.enabled) throw new CatalogRecordsError('所选目录项已停用，请重新选品。');
      if (current.revision !== item.revision) throw new CatalogRecordsError('所选标准价已变化，请重新读取后核对。');
      return current;
    }));
    await this.ports.kv.set(this.key('selection'), JSON.stringify(entries.map(entry => entry.recordId)));
    return entries;
  }
  async quoteContext(): Promise<CatalogState | null> {
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') return null;
    const raw = await this.ports.kv.get(this.key('selection'));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== 'string')) throw new CatalogRecordsError('目录选择已失效，请重新检索。');
    const entries = raw !== null ? (await Promise.all(ids.map(async id => {
      try { return await this.price(id); } catch (error) { if (isMissing(error)) return null; throw error; }
    }))).filter((entry): entry is CatalogEntry => !!entry?.enabled) : (await this.page('', undefined, 'active', 20)).items;
    return { catalog: { schemaVersion: 1, confirmed: true, items: entries.map(entry => ({ ...entry.item, source: { recordId: entry.recordId, revision: entry.revision } })) },
      revision: await catalogSelectionRevision(entries, configured.revision), paged: true };
  }
  private async remember(pending: Pending) {
    await writeCatalogPending(this.ports.kv, this.key(pending.importId), pending);
    await this.ports.kv.set(this.key('latest'), pending.importId);
    await this.ports.kv.set(this.key(`request:${(await hash(pending.requestKey)).slice(0, 32)}`), pending.importId);
  }
  private async pending(importId?: string): Promise<Pending | null> {
    const target = importId ?? await this.ports.kv.get(this.key('latest'));
    if (!target) return null;
    return readCatalogPending<Pending>(this.ports.kv, this.key(objectId(target)));
  }
  private requireEvidence(change: Change, original?: CatalogItem) {
    const values: Record<string, unknown> = evidenceValues(change.item);
    const oldValues: Record<string, unknown> = original ? evidenceValues(original) : {};
    const fields = change.sourceRef?.version === 1 ? change.sourceRef.fields as Record<string, { kind?: string }> : {};
    for (const field of ['unit_price', ...Object.keys(values).filter(key => key.startsWith('spec_'))]) {
      if (original && values[field] === oldValues[field]) continue;
      if (!fields?.[field] || !['message', 'attachment'].includes(fields[field]!.kind ?? '')) throw new CatalogRecordsError(`${field === 'unit_price' ? '价格' : '规格'}缺少可核对的原始依据，请重新读取资料或向用户确认后再整理。`);
    }
  }
  private async verifyPreparedEvidence(pending: Pending) {
    if (!pending.evidenceRequired) return;
    for (const change of pending.changes) {
      this.requireEvidence(change, pending.before[change.item.line.id]);
      const original = pending.before[change.item.line.id];
      const old: Record<string, unknown> = original ? evidenceValues(original) : {};
      const current: Record<string, unknown> = evidenceValues(change.item);
      for (const [field, rawValue] of Object.entries(pending.evidenceInputs?.[change.item.line.id] ?? {})) {
        if (original && old[field] === current[field]) continue;
        const sourceId = pending.pricePreview?.importId ?? pending.importId;
        const result = await this.source(field, undefined, sourceId === pending.pricePreview?.importId ? pending.importId : sourceId, change.item.line.id) as { status: string; evidence?: { originalValue?: unknown; quote?: string; verification?: string } };
        const evidence = result.evidence;
        if (result.status !== 'available' || !evidence) throw new CatalogRecordsError('价格或规格的原始依据已不可用，请重新读取资料。');
        const cell = evidence.originalValue;
        if (cell && typeof cell === 'object' && 'kind' in cell && !['blank', 'string', 'number', 'boolean'].includes(String(cell.kind))) throw new CatalogRecordsError('价格或规格引用了公式或错误单元格，请先在资料中提供可核对的实际值。');
        const text = String(cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell ?? evidence.quote ?? '').replaceAll(',', '');
        const numeric = field === 'unit_price' || typeof rawValue === 'number';
        const booleanValue = cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell;
        const literalBoolean = ['true', '是', '支持', '有'].includes(text.trim().toLowerCase()) ? true : ['false', '否', '不支持', '无'].includes(text.trim().toLowerCase()) ? false : undefined;
        let matches = typeof rawValue === 'boolean' ? (typeof booleanValue === 'boolean' ? booleanValue : literalBoolean) === rawValue : numeric ? (text.match(/-?\d+(?:\.\d+)?/g) ?? []).some(value => Number(value) === Number(rawValue)) : text.includes(String(rawValue));
        const specification = change.item.specifications?.find(spec => spec.fieldSlug === field);
        const unitMentions = numeric && specification?.unit ? [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*(mV|kV|V|mm|cm|kg|min|m|g|h)(?![A-Za-z])/g)] : [];
        if (unitMentions.length && specification) {
          // 来源可保留原单位，AI也可能已换算；只沿现有同维度换算核对正式值，不能借价格中的同名数字通过。
          matches = unitMentions.some(match => {
            try { return specificationValue({ ...specification, value: Number(match[1]), unit: match[2] }, specification).value === specification.value; }
            catch { return false; }
          });
          if (!matches) throw new CatalogRecordsError('规格单位与原文不一致，请按资料中的原始数值及单位重新整理。');
        }
        if (!matches) throw new CatalogRecordsError('价格或规格与所引用的原始资料不一致，请重新核对数值及来源位置。');
      }
    }
  }
  async prepare(requestKey: string, sourceDescription: string, input: Change[], requireEvidence = false) {
    await this.ports.requireAdmin();
    if (!requestKey || requestKey.length > 80 || !sourceDescription || sourceDescription.length > 500 || !Array.isArray(input) || !input.length || input.length > 20) throw new CatalogRecordsError('请按最多20项的核对批次整理；大文件应通过平台导入分批处理。');
    const configured = await this.binding();
    if (!configured || configured.binding.state !== 'active') throw new CatalogRecordsError('请先启用新版企业目录。');
    const requestHash = await hash(JSON.stringify({ sourceDescription, input }));
    const previousId = await this.ports.kv.get(this.key(`request:${(await hash(requestKey)).slice(0, 32)}`));
    if (previousId) {
      const previous = await this.pending(previousId);
      if (!previous || previous.requestHash !== requestHash) throw new CatalogRecordsError('同一次任务的内容已变化，请用新的准备操作核对。');
      if (requireEvidence) for (const change of previous.changes) this.requireEvidence(change, previous.before[change.item.line.id]);
      return this.review(previousId);
    }
    const previous = await this.review();
    if (previous && (['pending', 'running', 'interrupted', 'cancel_requested'].includes(previous.review.state) || previous.approved && previous.hasNextStage && previous.review.state === 'completed')) throw new CatalogRecordsError('上一批目录仍在处理，请先完成或停止，再整理下一批，避免重复修改。');
    const changes: Change[] = [], productIds: Record<string, string> = {}, before: Record<string, CatalogItem> = {}, beforeEnabled: Record<string, boolean> = {}, productUpdates: NonNullable<Pending['productUpdates']> = {};
    const evidenceInputs: NonNullable<Pending['evidenceInputs']> = {};
    const evidenceUnits: NonNullable<Pending['evidenceUnits']> = {};
    for (const [index, change] of input.entries()) {
      if (!change || typeof change !== 'object' || Object.keys(change).some(key => !['item', 'recordId', 'expectedRevision', 'sourceRef', 'enabled'].includes(key)) || change.enabled !== undefined && typeof change.enabled !== 'boolean') throw new CatalogRecordsError('目录变更包含未支持的属性。');
      let item = catalogItem(change.item);
      let sourceRef = change.sourceRef;
      const definitions = await this.specifications();
      if (item.specifications) item = { ...item, specifications: item.specifications.map(spec => {
        const definition = definitions.find(candidate => candidate.fieldSlug === spec.fieldSlug) ?? spec;
        return specificationValue(spec, definition);
      }) };
      if (change.sourceRef?.version === 1) {
        const fields = change.sourceRef.fields;
        const writable = evidenceValues(item);
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new CatalogRecordsError('来源定位格式不正确。');
        const unknown = Object.keys(fields).filter(field => !(field in writable) || ['catalog_key', 'product'].includes(field));
        const priceSource = (fields as Record<string, unknown>).unit_price as { kind?: string; quote?: unknown } | undefined;
        if (priceSource?.kind === 'message') {
          const quote = priceSource.quote;
          const numbers = typeof quote === 'string' ? quote.replaceAll(',', '').match(/\d+(?:\.\d+)?/g) ?? [] : [];
          if (!numbers.some(value => Number(value) === Number(item.line.price))) throw new CatalogRecordsError('价格依据必须引用真正给出该金额的原始用户消息，并提供包含金额的逐字quote；不能引用“继续”或“确认”消息。若原文金额单位不同，请先请用户明确标准单价。');
        }
        for (const [field, reference] of Object.entries(fields)) if (field.startsWith('spec_') && (reference as { kind?: string }).kind === 'message' && !(reference as { quote?: string }).quote) throw new CatalogRecordsError('规格依据须提供包含该参数的原始消息逐字quote，不能用本轮确认消息代替。');
        if (unknown.length) throw new CatalogRecordsError('来源字段须使用目录公开字段：数量用default_quantity、价格用unit_price、计费方式用pricing_mode；不要使用quantity、price、kind或内部身份字段。');
      }
      let enabled = change.enabled ?? true;
      if (change.recordId) {
        const existing = await this.price(change.recordId);
        if (existing.revision !== change.expectedRevision || item.line.id !== existing.item.line.id) throw new CatalogRecordsError('目录已被修改，请重新读取后再准备。');
        enabled = change.enabled ?? existing.enabled;
        if (existing.item.specifications?.length) item = { ...item, specifications: [
          ...existing.item.specifications.filter(old => !item.specifications?.some(spec => spec.fieldSlug === old.fieldSlug)), ...(item.specifications ?? []),
        ] };
        if (JSON.stringify(item) === JSON.stringify(existing.item) && enabled === existing.enabled) continue;
        productIds[item.line.id] = existing.productId;
        before[item.line.id] = existing.item;
        beforeEnabled[item.line.id] = existing.enabled;
        if (JSON.stringify(productValues(item)) !== JSON.stringify(productValues(existing.item))) {
          if (existing.item.specifications?.length) {
            const previous = await this.ports.personalRequest<{ status: string; recordRevision?: number; evidence?: { kind?: string; items?: Record<string, { reference: unknown }> } }>(`/objects/${configured.binding.pricesSlug}/records/${objectId(existing.recordId)}/sources/specifications_json`);
            if (previous.status === 'available' && previous.recordRevision === existing.revision && previous.evidence?.kind === 'group') {
              const retained = Object.fromEntries(existing.item.specifications.filter(old => item.specifications?.some(spec => spec.fieldSlug === old.fieldSlug && JSON.stringify(spec) === JSON.stringify(old)))
                .flatMap(spec => previous.evidence?.items?.[spec.fieldSlug] ? [[spec.fieldSlug, previous.evidence.items[spec.fieldSlug]!.reference]] : []));
              if (Object.keys(retained).length) sourceRef = { version: 1, fields: { ...retained, ...(sourceRef?.fields as object ?? {}) } };
            }
          }
          const product = await this.ports.personalRequest<CatalogRecord>(`/objects/${configured.binding.productsSlug}/records/${objectId(existing.productId)}`);
          const previous = productValues(existing.item);
          const currentValues = normalizeRecordSpecifications(product.values, definitions);
          if (!Number.isSafeInteger(product.revision) || product.revision < 1 || Object.entries(previous).some(([field, value]) => currentValues[field] !== value)) throw new CatalogRecordsError('产品资料已被其他人修改，当前价格快照与产品不一致，请先核对。');
          productUpdates[item.line.id] = { recordId: existing.productId, revision: product.revision };
        }
      } else {
        if (change.expectedRevision !== undefined) throw new CatalogRecordsError('新增条目不能携带旧版本。');
        item = { ...item, line: { ...item.line, id: `item_${(await hash(`${configured.binding.productsSlug}:${this.ports.memberId()}:${requestKey}:${index}`)).slice(0, 32)}` } };
      }
      if (requireEvidence) this.requireEvidence({ ...change, item }, before[item.line.id]);
      evidenceInputs[item.line.id] = { unit_price: item.line.price, ...Object.fromEntries((change.item.specifications ?? []).map(spec => [spec.fieldSlug, spec.value])) };
      evidenceUnits[item.line.id] = Object.fromEntries((change.item.specifications ?? []).filter(spec => spec.unit).map(spec => [spec.fieldSlug, spec.unit!]));
      changes.push({ ...change, sourceRef, item, enabled });
    }
    if (new Set(changes.map(change => change.item.line.id)).size !== changes.length) throw new CatalogRecordsError('同一批次不能重复修改相同目录项。');
    if (!changes.length) throw new CatalogRecordsError('本次没有实际变更，企业目录保持原内容。');
    if (new TextEncoder().encode(JSON.stringify({ planned: changes.map(({ sourceRef: _source, ...change }) => change), before })).length > 236 * 1024) throw new CatalogRecordsError('本次完整核对内容较长，请减少同批项目数；不会截断规格或来源。');
    const stage = changes.some(change => !change.recordId || productUpdates[change.item.line.id]) ? 'products' : 'prices';
    const pending: Pending = { stage, importId: '', requestKey, requestHash, sourceDescription, changes, productIds, before, beforeEnabled, productUpdates, backgroundDependency: true, evidenceRequired: requireEvidence,
      evidenceInputs, evidenceUnits };

    const rows: ImportRow[] = stage === 'products' ? changes.filter(change => !change.recordId || productUpdates[change.item.line.id]).map((change, i) => {
      const previous = productUpdates[change.item.line.id];
      return { rowKey: change.item.line.id, ordinal: i + 1, operation: previous ? 'update' : 'create',
        ...(previous ? { recordId: previous.recordId, expectedRevision: previous.revision } : {}), values: productValues(change.item), sourceRef: sourcesFor(productValues(change.item), change.sourceRef) };
    }) : this.priceRows(pending);
    const prepared = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', { objectSlug: stage === 'products' ? configured.binding.productsSlug : configured.binding.pricesSlug,
      requestKey: `${requestKey}:${stage}`, sourceDescription });
    pending.importId = prepared.importId;
    if (prepared.state !== 'preparing') {
      const original = await this.pending(prepared.importId);
      if (!original || JSON.stringify(original.changes) !== JSON.stringify(changes)) throw new CatalogRecordsError('同一次任务已确认或取消，内容变化须重新准备。');
      return this.review(prepared.importId);
    }
    if (stage === 'products') {
      // 完整价格先进入有来源的准备快照；不伪造尚未建立的产品Record ID。
      const preview = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', {
        objectSlug: configured.binding.pricesSlug, requestKey: `${requestKey}:price-preview`, sourceDescription,
      });
      if (preview.state !== 'preparing') throw new CatalogRecordsError('价格核对内容已变化，请重新准备。');
      const previewRows: ImportRow[] = changes.map((change, i) => {
        const { product: _product, ...previewValues } = priceValues(change.item, '', change.enabled ?? true);
        const values = change.recordId && !productUpdates[change.item.line.id] ? { ...previewValues, product: productIds[change.item.line.id] } : previewValues;
        return { rowKey: change.item.line.id, ordinal: i + 1, operation: change.recordId ? 'update' : 'create',
          ...(change.recordId ? { recordId: change.recordId, expectedRevision: change.expectedRevision } : {}),
          values, sourceRef: sourcesFor(values, change.sourceRef) };
      });
      await this.appendRows(preview.importId, previewRows);
      const checked = await this.readReview(preview.importId);
      if (!checked.confirmationDigest) throw new CatalogRecordsError('价格依据尚未准备完整，请重新核对。');
      pending.pricePreview = { importId: preview.importId, digest: checked.confirmationDigest };
    }
    await this.appendRows(prepared.importId, rows);
    await this.remember(pending);
    await this.verifyPreparedEvidence(pending);
    return this.review(prepared.importId);
  }
  private async appendRows(importId: string, rows: ImportRow[]) {
    let batch: ImportRow[] = [], bytes = 11;
    for (const row of rows) {
      const size = new TextEncoder().encode(JSON.stringify(row)).length + 1;
      if (size > 512 * 1024) throw new CatalogRecordsError('单个核对项目超过 512 KiB，请拆分资料。');
      if (batch.length && (bytes + size > 1024 * 1024 || batch.length >= 500)) {
        await this.ports.personalRequest(`/data-imports/${objectId(importId)}/rows`, 'POST', { rows: batch });
        batch = []; bytes = 11;
      }
      batch.push(row); bytes += size;
    }
    if (batch.length) await this.ports.personalRequest(`/data-imports/${objectId(importId)}/rows`, 'POST', { rows: batch });
  }
  private async readReview(importId: string, after = 0, limit = 20): Promise<ImportReview> {
    try { return await this.ports.personalRequest<ImportReview>(`/data-imports/${objectId(importId)}?after=${after}&limit=${limit}`); }
    catch (error) {
      if (!(error instanceof PlatformPayloadTooLargeError) || limit === 1) throw error;
      return this.readReview(importId, after, Math.max(1, Math.floor(limit / 2)));
    }
  }
  private priceRows(pending: Pending): ImportRow[] {
    return pending.changes.map((change, i) => ({ rowKey: change.item.line.id, ordinal: i + 1,
      operation: change.recordId ? 'update' : 'create', ...(change.recordId ? { recordId: change.recordId, expectedRevision: change.expectedRevision } : {}),
      values: priceValues(change.item, objectId(pending.productIds[change.item.line.id]), change.enabled ?? true), sourceRef: sourcesFor(priceValues(change.item, objectId(pending.productIds[change.item.line.id]), change.enabled ?? true), change.sourceRef) }));
  }
  async review(importId?: string, after = 0): Promise<CatalogChangeReview | null> {
    const pending = await this.pending(importId);
    if (!pending) return null;
    const parent = await this.readReview(pending.importId, after);
    const following = pending.backgroundDependency && pending.pricePreview && parent.state === 'completed'
      ? await this.readReview(pending.pricePreview.importId, after) : null;
    // 对话始终引用同一核对任务，价格阶段的进度来自已冻结的后台任务。
    const review = following ? { ...following, importId: pending.importId } : parent;
    return { review: { ...review, rows: review.rows.map(row => { const { specifications_json: _json, ...values } = row.values; return { ...row, values, sourceRef: {} }; }) }, stage: following ? 'prices' : pending.stage, before: pending.before, beforeEnabled: pending.beforeEnabled, hasNextStage: pending.stage === 'products' && !following,
      planned: pending.changes.map(({ sourceRef: _source, ...change }) => change), latest: (await this.pending())?.importId === pending.importId, flowId: await hash(pending.requestKey),
      approvalDigest: await hash(JSON.stringify({ changes: pending.changes, platformDigest: review.confirmationDigest })), approved: !!pending.approved || parent.state !== 'preparing' && parent.state !== 'cancelled' };
  }
  private async requireLatest(importId: string) {
    const pending = await this.pending(importId), latest = await this.pending();
    if (!pending || latest?.importId !== importId) throw new CatalogRecordsError('这份核对内容已被新的更正替代，请确认对话中的最新内容。');
    return pending;
  }
  async confirm(importId: string, confirmationDigest: string, requireEvidence = false) {
    await this.ports.requireAdmin();
    const pending = await this.requireLatest(importId), preview = await this.review(importId);
    if (requireEvidence && !pending.evidenceRequired) throw new CatalogRecordsError('这份旧核对尚未完成价格与规格来源校验，请让助手重新整理后确认。');
    if (!preview || preview.approvalDigest !== confirmationDigest) throw new CatalogRecordsError('核对内容已变化，请重新查看后确认。');
    if (pending.stage === 'products') {
      if (!pending.pricePreview) throw new CatalogRecordsError('这份旧核对缺少确认前价格依据，请让助手重新整理。');
      const prices = await this.readReview(pending.pricePreview.importId);
      if (!['preparing', 'pending', 'running', 'completed'].includes(prices.state) || prices.confirmationDigest !== pending.pricePreview.digest) throw new CatalogRecordsError('价格核对内容已变化，请重新整理后确认。');
    }
    await this.verifyPreparedEvidence(pending);
    await this.ports.personalRequest(`/data-imports/${objectId(importId)}/submit`, 'POST', {
      confirmed: true, confirmationDigest: preview.review.confirmationDigest,
      ...(pending.backgroundDependency && pending.pricePreview ? { continuation: { importId: pending.pricePreview.importId, confirmationDigest: pending.pricePreview.digest, relationField: 'product' } } : {}),
    });
    await this.remember({ ...pending, approved: true });
    return this.review(importId);
  }
  /** 只续办已经明确确认的冻结计划；重开页面也可恢复，不将读取接口变成写入。 */
  async advance(importId: string) {
    await this.ports.requireAdmin();
    const pending = await this.requireLatest(importId);
    if (pending.backgroundDependency) { const current = await this.review(importId); if (!current?.approved) throw new CatalogRecordsError('请先核对并确认本次目录更新。'); return current; }
    if (!pending.approved) throw new CatalogRecordsError('请先核对并确认本次目录更新。');
    const current = await this.review(importId);
    if (current?.review.state === 'preparing') {
      await this.ports.personalRequest(`/data-imports/${objectId(importId)}/submit`, 'POST', { confirmed: true, confirmationDigest: current.review.confirmationDigest });
      return this.review(importId);
    }
    if (pending.stage !== 'products' || current?.review.state !== 'completed') return current;
    const next = await this.preparePrices(importId);
    if (next?.review.state === 'preparing') {
      await this.ports.personalRequest(`/data-imports/${objectId(next.review.importId)}/submit`, 'POST', { confirmed: true, confirmationDigest: next.review.confirmationDigest });
    }
    return this.review(next?.review.importId);
  }
  async cancel(importId: string) {
    const pending = await this.requireLatest(importId);
    await this.ports.personalRequest(`/data-imports/${objectId(importId)}/cancel`, 'POST');
    if (pending.backgroundDependency && pending.pricePreview) await this.ports.personalRequest(`/data-imports/${objectId(pending.pricePreview.importId)}/cancel`, 'POST');
    return this.review(importId);
  }
  async resume(importId: string, confirmationDigest: string) {
    await this.ports.requireAdmin();
    const pending = await this.requireLatest(importId);
    const preview = await this.review(importId);
    if (!preview || preview.approvalDigest !== confirmationDigest) throw new CatalogRecordsError('核对内容已变化，请重新查看后确认。');
    const target = pending.backgroundDependency && preview.stage === 'prices' && pending.pricePreview ? pending.pricePreview.importId : importId;
    await this.ports.personalRequest(`/data-imports/${objectId(target)}/resume`, 'POST', { confirmed: true, confirmationDigest: preview.review.confirmationDigest });
    return this.review(importId);
  }
  async exclude(importId: string, rowKey: string, expectedDigest: string) {
    await this.ports.requireAdmin();
    const pending = await this.requireLatest(importId);
    if (pending.approved) throw new CatalogRecordsError('已确认的内容不能排除，请停止后重新整理。');
    await this.ports.personalRequest(`/data-imports/${objectId(importId)}/rows/${objectId(rowKey)}`, 'PATCH', { expectedDigest, row: null });
    if (pending.backgroundDependency && pending.pricePreview) {
      const prices = await this.readReview(pending.pricePreview.importId);
      const row = prices.rows.find(row => row.rowKey === rowKey);
      if (row) await this.ports.personalRequest(`/data-imports/${objectId(pending.pricePreview.importId)}/rows/${objectId(rowKey)}`, 'PATCH', { expectedDigest: row.payloadDigest, row: null });
      const changed = await this.readReview(pending.pricePreview.importId);
      pending.pricePreview.digest = changed.confirmationDigest ?? '';
    }
    await this.remember({ ...pending, changes: pending.changes.filter(change => change.item.line.id !== rowKey) });
    return this.review(importId);
  }
  async preparePrices(importId: string) {
    await this.ports.requireAdmin();
    const pending = await this.pending(importId);
    if (!pending || pending.stage !== 'products') throw new CatalogRecordsError('当前任务没有待核对的标准价。');
    const latestId = await this.ports.kv.get(this.key(`request:${(await hash(pending.requestKey)).slice(0, 32)}`));
    if (latestId && latestId !== importId) {
      const latest = await this.pending(latestId);
      if (latest?.stage === 'prices' && latest.requestKey === pending.requestKey) return this.review(latestId);
    }
    await this.requireLatest(importId);
    const status = await this.review(importId);
    if (status?.review.state !== 'completed' || status.review.nextAfter !== null) throw new CatalogRecordsError('请先处理产品资料的未完成或冲突项。');
    for (const receipt of status.review.receipts) {
      if (receipt.status !== 'completed' || !receipt.recordId) throw new CatalogRecordsError('新产品尚未全部建立。');
      pending.productIds[receipt.rowKey] = receipt.recordId;
    }
    const configured = await this.binding();
    if (!configured) throw new CatalogRecordsError('目录绑定失效。');
    const prepared = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', { objectSlug: configured.binding.pricesSlug,
      requestKey: `${pending.requestKey}:prices`, sourceDescription: pending.sourceDescription });
    if (prepared.state === 'preparing') await this.appendRows(prepared.importId, this.priceRows(pending));
    await this.remember({ ...pending, stage: 'prices', importId: prepared.importId });
    return this.review(prepared.importId);
  }
}
