import { emptyCompany, validateCompany, validateDocumentContext, type CompanyProfile, type CompanyState, type DocumentContext } from '../domain/document.js';
import { createSnapshot, readSnapshot, jsonBytes, validateConversationScenario, type QuoteSnapshot } from '../domain/quote.js';
import { emptyCatalog, validateCatalog, type QuoteCatalog, type CatalogState } from '../domain/catalog.js';
import { quoteConversationScenario, type LoadedQuote, type OpportunityChoice, type QuoteVersion, type VersionPage } from '../domain/storage.js';

export class QuoteUserError extends Error {}
const settingKey = 'quote_record_binding_v1';
const fields = {
  name: '方案名称',
  quote_member_id: '报价成员', quote_operation_key: '保存操作', quote_hash: '快照校验', quote_file_id: '快照附件', quote_state: '保存状态', quote_currency: '币种',
  quote_total_cents: '含税金额（分）', quote_valid_until: '有效期', quote_saved_at: '保存时间', quote_opportunity_id: '商机 ID', quote_opportunity_name: '商机名称', quote_source_id: '来源版本',
} as const;
interface Binding { schemaVersion: 1; objectSlug: string }
interface RecordData { objectSlug: string; recordId: string; values: Record<string, unknown>; displayLabel: string }
interface Page { items: RecordData[]; nextCursor: string | null }
interface SchemaField { fieldSlug: string; valueType: string; recordReadable: boolean; recordWritable: boolean; writableOnCreate: boolean; requiredOnCreate: boolean; recordFilterOperators: string[]; recordSortable: boolean }
interface Schema { object: { objectSlug: string; origin: string; recordCreatable: boolean; recordUpdatable: boolean }; fields: SchemaField[] }
interface FileData { fileId: string; objectSlug: string; recordId: string; name: string; mimeType: string; sizeBytes: number }
/** 每次 Function 建立独立 Store；测试仅替代平台传输边界。 */
export interface QuotePorts {
  /** 独立只读入口不要求写字段能力；传输层仍必须拒绝任何写请求。 */
  readOnly?: boolean;
  memberId(): string;
  preparedBy(): { name: string; email: string };
  requireAdmin(): Promise<void>;
  getSetting(key: string): Promise<{ value: unknown; revision: number }>;
  setSetting(key: string, value: Binding | QuoteCatalog | CompanyProfile, revision: number): Promise<unknown>;
  request<T>(path: string, method?: string, body?: unknown, operationKey?: string): Promise<T>;
  download(path: string): Promise<string>;
  /** 新目录只读取当前选品上下文；未切换时返回null继续使用旧配置。 */
  readCatalog?(): Promise<CatalogState | null>;
}
export function strictObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new QuoteUserError('请求格式不合法。');
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !keys.includes(key))) throw new QuoteUserError('请求包含不支持的字段。');
  return result;
}
function text(value: unknown, label: string, max = 100): string {
  if (typeof value !== 'string' || value.length > max) throw new QuoteUserError(`${label}不合法。`);
  return value;
}
function id(value: unknown): string {
  const result = text(value, '记录标识');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(result)) throw new QuoteUserError('记录标识不合法。');
  return result;
}
async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
const operationHash = (snapshot: QuoteSnapshot, opportunityId: string, opportunityName: string, sourceId: string, savedAt: string) => digest(JSON.stringify({ snapshot, opportunityId, opportunityName, sourceId, savedAt }));
function isMissing(error: unknown): boolean { return !!error && typeof error === 'object' && 'status' in error && error.status === 404; }

export class QuoteStore {
  constructor(private readonly ports: QuotePorts) {}
  private member(): string { return id(this.ports.memberId()); }
  private async binding(): Promise<Binding> {
    const setting = await this.ports.getSetting(settingKey);
    if (!setting.value) throw new QuoteUserError('报价工作区尚未初始化，请由管理员初始化。');
    const value = strictObject(setting.value, ['schemaVersion', 'objectSlug']);
    if (value.schemaVersion !== 1 || typeof value.objectSlug !== 'string' || !/^quotes_[a-f0-9]{32}$/.test(value.objectSlug)) throw new QuoteUserError('报价配置不兼容，请联系管理员；未接管同名对象。');
    return { schemaVersion: 1, objectSlug: value.objectSlug };
  }
  private async schema(binding: Binding): Promise<Schema> {
    const schema = await this.ports.request<Schema>(`/objects/${binding.objectSlug}`);
    if (schema.object.objectSlug !== binding.objectSlug || schema.object.origin !== 'custom' || (!this.ports.readOnly && (!schema.object.recordCreatable || !schema.object.recordUpdatable))) throw new QuoteUserError('报价对象当前不可读写。');
    for (const slug of Object.keys(fields)) {
      const field = schema.fields.find(field => field.fieldSlug === slug);
      if (!field || field.valueType !== 'text' || !field.recordReadable || (!this.ports.readOnly && !field.recordWritable && !field.writableOnCreate)) throw new QuoteUserError(`报价字段 ${slug} 不兼容，请联系管理员。`);
      if (!this.ports.readOnly && slug !== 'name' && !field.recordWritable) throw new QuoteUserError(`报价字段 ${slug} 不可写入。`);
      if (['quote_member_id', 'quote_operation_key'].includes(slug) && !field.recordFilterOperators.includes('eq')) throw new QuoteUserError(`报价字段 ${slug} 不支持精确筛选。`);
      if (slug === 'quote_saved_at' && !field.recordSortable) throw new QuoteUserError('报价时间字段不支持排序。');
    }
    if (schema.fields.some(field => field.requiredOnCreate && field.fieldSlug !== 'name' && !(field.fieldSlug in fields))) throw new QuoteUserError('报价对象存在未支持的必填字段。');
    return schema;
  }
  async initialize(): Promise<{ initialized: true }> {
    this.member(); await this.ports.requireAdmin();
    const setting = await this.ports.getSetting(settingKey);
    if (!setting.value) {
      const value: Binding = { schemaVersion: 1, objectSlug: `quotes_${crypto.randomUUID().replaceAll('-', '')}` };
      // 先保留精确身份；失败或重装后继续同一对象，不按展示别名接管。
      try { await this.ports.setSetting(settingKey, value, setting.revision); }
      catch (error) { if (!(await this.ports.getSetting(settingKey)).value) throw error; }
    }
    const binding = await this.binding();
    let schema: Schema;
    try { schema = await this.ports.request<Schema>(`/objects/${binding.objectSlug}`); }
    catch (error) {
      if (!isMissing(error)) throw error;
      schema = await this.ports.request<Schema>('/objects', 'POST', { objectSlug: binding.objectSlug, label: '报价搭档', description: '报价 App 版本摘要；完整内容保存在 Record 附件中。' }, `${binding.objectSlug}:create`);
    }
    for (const [fieldSlug, label] of Object.entries(fields)) {
      if (!schema.fields.some(field => field.fieldSlug === fieldSlug)) schema = await this.ports.request<Schema>(`/objects/${binding.objectSlug}/fields`, 'POST', { fieldSlug, label, dataType: 'text' }, `${binding.objectSlug}:${fieldSlug}`);
    }
    await this.schema(binding); return { initialized: true };
  }
  private root(binding: Binding): string { return `/objects/${binding.objectSlug}/records`; }
  private owned(record: RecordData, binding: Binding, member: string): void {
    if (record.objectSlug !== binding.objectSlug || record.values.quote_member_id !== member) throw new QuoteUserError('该报价不存在或不属于当前成员。');
    id(record.recordId);
  }
  private version(record: RecordData): QuoteVersion {
    const values = record.values, currency = values.quote_currency, state = values.quote_state;
    if (!['CNY', 'USD'].includes(String(currency)) || !['ready', 'pending'].includes(String(state)) || !/^\d+$/.test(String(values.quote_total_cents))) throw new QuoteUserError('报价摘要损坏。');
    return { recordId: record.recordId, title: text(values.name, '方案名称', 160), currency: currency as 'CNY' | 'USD', totalCents: text(values.quote_total_cents, '金额'), savedAt: text(values.quote_saved_at, '保存时间'), opportunityId: text(values.quote_opportunity_id, '商机 ID'), opportunityName: text(values.quote_opportunity_name, '商机名称', 500), state: state as 'pending' | 'ready' };
  }
  async list(cursor?: unknown, opportunityId?: string, opportunityIds?: string[]): Promise<VersionPage> {
    if (opportunityId) await this.opportunity(opportunityId);
    if (opportunityIds) {
      if (!opportunityIds.length) return { items: [], nextCursor: null };
      if (opportunityIds.length > 100) throw new QuoteUserError('客户商机较多，请先明确商机。');
      opportunityIds.forEach(id);
    }
    const member = this.member(), binding = await this.binding(); await this.schema(binding);
    const page = await this.ports.request<Page>(`${this.root(binding)}/query`, 'POST', {
      filter: { $and: [{ field: 'quote_member_id', operator: 'eq', value: member }, ...(opportunityId ? [{ field: 'quote_opportunity_id', operator: 'eq', value: opportunityId }] : []), ...(opportunityIds ? [{ field: 'quote_opportunity_id', operator: 'in', value: opportunityIds }] : [])] }, sorts: [{ field: 'quote_saved_at', direction: 'desc' }], limit: 12,
      ...(cursor == null ? {} : { cursor: text(cursor, '分页游标', 8192) }),
    });
    return { items: page.items.map(record => { this.owned(record, binding, member); return this.version(record); }), nextCursor: page.nextCursor };
  }
  private async record(binding: Binding, member: string, recordId: unknown): Promise<RecordData> {
    const record = await this.ports.request<RecordData>(`${this.root(binding)}/${id(recordId)}`);
    this.owned(record, binding, member); return record;
  }
  private async loaded(binding: Binding, record: RecordData): Promise<LoadedQuote> {
    if (record.values.quote_state !== 'ready') throw new QuoteUserError('该版本保存未完成，请返回原草稿重试保存。');
    const fileId = id(record.values.quote_file_id), root = `${this.root(binding)}/${record.recordId}/files/${fileId}`;
    const file = await this.ports.request<FileData>(root);
    if (file.recordId !== record.recordId || file.objectSlug !== binding.objectSlug || file.fileId !== fileId || file.mimeType !== 'text/plain' || file.sizeBytes > 48 * 1024 || file.sizeBytes < 1 || file.name !== `${record.values.quote_hash}.txt`) throw new QuoteUserError('报价快照附件不匹配。');
    const serialized = await this.ports.download(`${root}/download`);
    if (new TextEncoder().encode(serialized).byteLength !== file.sizeBytes) throw new QuoteUserError('报价快照附件大小不匹配。');
    const snapshot = readSnapshot(serialized), opportunityId = text(record.values.quote_opportunity_id, '商机 ID'), sourceId = text(record.values.quote_source_id, '来源版本');
    if (await operationHash(snapshot, opportunityId, text(record.values.quote_opportunity_name, '商机名称', 500), sourceId, text(record.values.quote_saved_at, '保存时间')) !== record.values.quote_hash || snapshot.input.title !== record.values.name || snapshot.input.currency !== record.values.quote_currency || snapshot.totals.total !== record.values.quote_total_cents || snapshot.input.validUntil !== record.values.quote_valid_until) throw new QuoteUserError('报价快照校验失败，未载入可能被修改的内容。');
    return { version: this.version(record), snapshot };
  }
  async load(recordId: unknown): Promise<LoadedQuote> {
    const member = this.member(), binding = await this.binding(); await this.schema(binding);
    return this.loaded(binding, await this.record(binding, member, recordId));
  }
  /** 列举来源链只读受权记录摘要；读取具体正文仍通过load验证完整附件。 */
  async ancestry(recordId: unknown): Promise<QuoteVersion[]> {
    const member = this.member(), binding = await this.binding(); await this.schema(binding);
    const result: QuoteVersion[] = [], seen = new Set<string>();
    let next = id(recordId);
    while (next) {
      if (seen.has(next) || result.length >= 24) throw new QuoteUserError('版本来源链异常或超过24版，请分段核对。');
      seen.add(next);
      const record = await this.record(binding, member, next);
      if(record.values.quote_state !== 'ready') throw new QuoteUserError('来源版本尚未保存完成。');
      result.unshift(this.version(record));
      next = record.values.quote_source_id ? id(record.values.quote_source_id) : '';
    }
    return result;
  }
  async catalog(admin = false): Promise<CatalogState> {
    this.member(); if (admin) await this.ports.requireAdmin();
    const records = await this.ports.readCatalog?.();
    if (records) return records;
    const setting = await this.ports.getSetting('quote_catalog_v1');
    return { catalog: setting.value == null ? emptyCatalog() : validateCatalog(setting.value), revision: setting.revision };
  }
  async saveCatalog(value: unknown): Promise<CatalogState> {
    this.member(); await this.ports.requireAdmin();
    if (await this.ports.readCatalog?.()) throw new QuoteUserError('企业目录已启用分页管理，请在“产品与服务”中维护；旧配置已保留。');
    const request = strictObject(value, ['catalog', 'expectedRevision']);
    if (!Number.isSafeInteger(request.expectedRevision) || Number(request.expectedRevision) < 0) throw new QuoteUserError('目录版本不合法。');
    const catalog = validateCatalog(request.catalog), current = await this.catalog();
    if (current.revision !== request.expectedRevision) throw new QuoteUserError('目录已被其他管理员修改，请重新加载再保存。');
    await this.ports.setSetting('quote_catalog_v1', catalog, current.revision);
    return this.catalog();
  }
  async company(admin = false): Promise<CompanyState> {
    this.member(); if (admin) await this.ports.requireAdmin();
    const setting = await this.ports.getSetting('quote_company_v1');
    return { company: setting.value == null ? emptyCompany() : validateCompany(setting.value), revision: setting.revision };
  }
  async saveCompany(value: unknown): Promise<CompanyState> {
    this.member(); await this.ports.requireAdmin();
    const request = strictObject(value, ['company', 'expectedRevision']);
    if (!Number.isSafeInteger(request.expectedRevision) || Number(request.expectedRevision) < 0) throw new QuoteUserError('企业抬头版本不合法。');
    const company = validateCompany(request.company), current = await this.company();
    if (!company.name.trim()) throw new QuoteUserError('请填写报价方公司全称。');
    if (current.revision !== request.expectedRevision) throw new QuoteUserError('企业抬头已被其他管理员修改，请重新加载再保存。');
    await this.ports.setSetting('quote_company_v1', company, current.revision);
    return this.company();
  }
  async documentContext(value: unknown): Promise<DocumentContext> {
    this.member(); const opportunityId = value ? id(value) : '';
    const company = await this.company();
    let customer: DocumentContext['customer'] = null;
    if (opportunityId) {
      const opportunity = await this.ports.request<RecordData>(`/objects/opportunities/records/${opportunityId}`);
      if (opportunity.objectSlug !== 'opportunities' || opportunity.recordId !== opportunityId) throw new QuoteUserError('商机不可用。');
      if (!Object.hasOwn(opportunity.values, 'account_id')) throw new QuoteUserError('无法读取商机的关联客户字段，请检查字段权限。');
      const accountId = opportunity.values.account_id;
      if (accountId !== null) {
        if (typeof accountId !== 'string') throw new QuoteUserError('商机关联客户格式不正确。');
        let account: RecordData;
        try { account = await this.ports.request<RecordData>(`/objects/accounts/records/${id(accountId)}`); }
        catch { throw new QuoteUserError('关联客户资料读取失败，请检查客户访问权限后重试。'); }
        if (account.objectSlug !== 'accounts' || account.recordId !== accountId || typeof account.values.name !== 'string' || !account.values.name.trim()) throw new QuoteUserError('关联客户不可用或名称无法读取。');
        const websites = account.values.websites ?? [];
        if (!Array.isArray(websites) || websites.length > 10 || websites.some(value => typeof value !== 'string')) throw new QuoteUserError('客户网站格式不正确。');
        customer = { accountId, name: text(account.values.name, '客户全称', 500), websites: websites.map(value => text(value, '客户网站', 500)) };
      }
    }
    return validateDocumentContext({ company: company.company, companyRevision: company.revision, customer, preparedBy: this.ports.preparedBy() });
  }
  async opportunity(value: unknown): Promise<OpportunityChoice> {
    this.member(); const recordId = id(value);
    const record = await this.ports.request<RecordData>(`/objects/opportunities/records/${recordId}`);
    if (record.objectSlug !== 'opportunities' || record.recordId !== recordId) throw new QuoteUserError('商机不可用。');
    return { recordId, displayLabel: text(record.displayLabel, '商机名称', 500) };
  }
  async opportunities(query: unknown): Promise<OpportunityChoice[]> {
    this.member(); const search = text(query, '商机关键词', 200).trim(); if (!search) return [];
    const result = await this.ports.request<{ items: { recordId: string; displayLabel: string; objectSlug: string }[] }>('/objects/opportunities/records/search', 'POST', { query: search, limit: 10 });
    return result.items.map(item => {
      if (item.objectSlug !== 'opportunities') throw new QuoteUserError('商机查询返回了错误对象。');
      return { recordId: id(item.recordId), displayLabel: text(item.displayLabel, '商机名称', 500) };
    });
  }
  async save(value: unknown): Promise<LoadedQuote> {
    const member = this.member(), request = strictObject(value, ['input', 'operationKey', 'opportunityId', 'opportunityName', 'sourceId', 'savedAt', 'documentContext', 'conversationScenario']), snapshot = createSnapshot(request.input);
    if (request.conversationScenario !== undefined) snapshot.conversationScenario = validateConversationScenario(request.conversationScenario);
    const operationKey = text(request.operationKey, '保存操作');
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(operationKey)) throw new QuoteUserError('保存操作不合法。');
    const opportunityId = request.opportunityId ? id(request.opportunityId) : '', sourceId = request.sourceId ? id(request.sourceId) : '';
    const savedAt = text(request.savedAt, '保存时间', 30);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(savedAt) || !Number.isFinite(Date.parse(savedAt))) throw new QuoteUserError('保存时间不合法。');
    const opportunityName = text(request.opportunityName ?? '', '商机名称', 500);
    if (!opportunityId && opportunityName) throw new QuoteUserError('未选择商机。');
    if (!(await this.catalog()).catalog.confirmed) throw new QuoteUserError('请先由管理员确认企业目录和实际价格，再保存正式报价。');
    const binding = await this.binding(); await this.schema(binding);
    if (sourceId) {
      const source = await this.loaded(binding, await this.record(binding, member, sourceId));
      const inherited = quoteConversationScenario(source);
      if (snapshot.conversationScenario !== undefined && snapshot.conversationScenario !== inherited) throw new QuoteUserError('报价对话分区与来源版本不一致。');
      // 旧调用方与旧来源都缺字段时保留原hash形状，已有保存操作仍可幂等重试。
      if (source.snapshot.conversationScenario !== undefined || snapshot.conversationScenario !== undefined) snapshot.conversationScenario = inherited;
    }
    const page = await this.ports.request<Page>(`${this.root(binding)}/query`, 'POST', { filter: { $and: [{ field: 'quote_member_id', operator: 'eq', value: member }, { field: 'quote_operation_key', operator: 'eq', value: operationKey }] }, limit: 2 });
    if (page.items.length > 1) throw new QuoteUserError('该保存操作存在重复记录，请联系管理员。');
    let record = page.items[0]; const key = `quote:${member}:${operationKey}`;
    if (record) this.owned(record, binding, member);
    const legacyRetry = record && request.documentContext === undefined && record.values.quote_hash === await operationHash(snapshot, opportunityId, opportunityName, sourceId, savedAt);
    let context: DocumentContext;
    if (legacyRetry) context = { company: emptyCompany(), companyRevision: 0, customer: null, preparedBy: { name: '', email: '' } };
    else if (request.documentContext !== undefined) context = validateDocumentContext(request.documentContext);
    else if (record?.values.quote_state === 'ready') context = (await this.loaded(binding, record)).snapshot.document?.context ?? await this.documentContext(opportunityId);
    else context = await this.documentContext(opportunityId);
    if (!legacyRetry) snapshot.document = { number: `Q-${operationKey.toUpperCase()}`, issuedAt: savedAt, context };
    if (jsonBytes(snapshot) > 48 * 1024) throw new QuoteUserError('报价内容超过 48 KiB，请精简条款或拆分方案。');
    const hash = await operationHash(snapshot, opportunityId, opportunityName, sourceId, savedAt);
    if (!record) {
      if (!opportunityId) throw new QuoteUserError('试算不会保存业务数据，请先关联商机。');
      if (!snapshot.input.commercialReview) throw new QuoteUserError('请先复核本次范围与商务条件。');
      const current = await this.documentContext(opportunityId);
      if (!current.company.name.trim()) throw new QuoteUserError('请先完善报价方公司全称。');
      if (!current.customer) throw new QuoteUserError('请先在商机中关联客户。');
      if (JSON.stringify(context) !== JSON.stringify(current)) throw new QuoteUserError('客户或企业抬头已变化，请更新客户抬头后核对并保存。');
      if (opportunityId) {
        const opportunity = await this.ports.request<RecordData>(`/objects/opportunities/records/${opportunityId}`);
        if (opportunity.objectSlug !== 'opportunities' || opportunity.recordId !== opportunityId) throw new QuoteUserError('商机不可用。');
        if (text(opportunity.displayLabel, '商机名称', 500) !== opportunityName) throw new QuoteUserError('商机名称已变化，请重新选择商机后保存。');
      }
      record = await this.ports.request<RecordData>(this.root(binding), 'POST', { values: {
        name: snapshot.input.title, quote_member_id: member, quote_operation_key: operationKey, quote_hash: hash, quote_file_id: '', quote_state: 'pending',
        quote_currency: snapshot.input.currency, quote_total_cents: snapshot.totals.total, quote_valid_until: snapshot.input.validUntil, quote_saved_at: savedAt,
        quote_opportunity_id: opportunityId, quote_opportunity_name: opportunityName, quote_source_id: sourceId,
      } }, `${key}:record`);
    }
    this.owned(record, binding, member);
    if (record.values.quote_operation_key !== operationKey || record.values.quote_hash !== hash) throw new QuoteUserError('同一保存操作的内容已改变，请使用新操作保存。');
    if (record.values.quote_state === 'ready') return this.loaded(binding, record);
    if (record.values.quote_state !== 'pending') throw new QuoteUserError('报价保存状态不合法。');
    const serialized = JSON.stringify(snapshot), form = new FormData(); form.append('file', new Blob([serialized], { type: 'text/plain' }), `${hash}.txt`);
    const file = await this.ports.request<FileData>(`${this.root(binding)}/${record.recordId}/files`, 'POST', form, `${key}:file`);
    if (file.objectSlug !== binding.objectSlug || file.recordId !== record.recordId || file.name !== `${hash}.txt` || file.mimeType !== 'text/plain' || file.sizeBytes !== new TextEncoder().encode(serialized).byteLength) throw new QuoteUserError('平台返回的快照附件不匹配。');
    const fileId = id(file.fileId);
    // 先验证附件可读与内容，再开放 ready；登记后的回查同样验证摘要与快照。
    if (await this.ports.download(`${this.root(binding)}/${record.recordId}/files/${fileId}/download`) !== serialized) throw new QuoteUserError('快照上传后校验失败，请重试。');
    await this.ports.request<RecordData>(`${this.root(binding)}/${record.recordId}`, 'PATCH', { values: { quote_file_id: fileId, quote_state: 'ready' } }, `${key}:complete`);
    return this.loaded(binding, await this.record(binding, member, record.recordId));
  }
}
