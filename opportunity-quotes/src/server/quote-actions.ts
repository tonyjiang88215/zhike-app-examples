import { createSnapshot, createDraftSnapshot, QuoteValidationError, type QuoteSnapshot } from '../domain/quote.js';
import { applySuggestion, type QuoteSuggestion } from '../domain/assistant.js';
import { quoteDraftVersion, type QuoteChange } from '../domain/assistant-workspace.js';
import { initialInput, validateProposal } from '../domain/quote-proposals.js';
import { compareQuoteVersions, latestSent, type VersionComparison } from '../domain/quote-history.js';
import type { CatalogState } from '../domain/catalog.js';
import type { Preset } from '../domain/presets.js';
import type { LoadedQuote, QuoteVersion } from '../domain/storage.js';
import { historyReference, type QuoteHistoryStore } from './quote-history-store.js';
import { strictObject, QuoteUserError, type QuoteStore } from './quote-store.js';

export type QuoteSubject = { object: 'accounts' | 'opportunities'; recordId: string };
/** 快照指纹校验内容一致性，不代替每次读取时的成员授权。目录引用还须逐项重验revision。 */
export type ActionBasis = { recordId?: string; snapshotFingerprint?: string; catalogRevision: number };
export type CatalogReference = { recordId: string; revision: number };
export type ReadInput = { operation: 'list' | 'read' | 'versions'; recordId?: string; cursor?: string; subject?: QuoteSubject };
export type CatalogInput = { queries?: string[]; recordId?: string; expectedRevision?: number; cursor?: string; specifications?: { field: string; operator: 'eq' | 'gte' | 'lte'; value: string | number | boolean; unit?: string }[] };
/** 新目录只携带准确价格记录及版本；内部目录ID由个人授权重读取得。 */
type ActionAdd = Omit<Extract<QuoteChange, { action: 'add' }>, 'quantity'> & { /** 省略时沿用逐次授权读取的目录默认数量。 */ quantity?: string };
type ActionChange = Exclude<QuoteChange, { action: 'add' }> | ActionAdd | (Omit<ActionAdd, 'catalogItemId'> & { catalogRecordId: string; catalogRevision: number; catalogItemId?: string });
type ActionAdjustments = Omit<QuoteSuggestion, 'changes'> & { changes?: ActionChange[] };
export type SimulateInput = { recordId?: string; mode?: Preset; currency?: 'CNY' | 'USD'; basis: ActionBasis; catalogReferences?: CatalogReference[]; adjustments: ActionAdjustments; subject?: QuoteSubject };
export type CompareInput = { currentRecordId: string; baselineRecordId?: string; baseline?: 'previous' | 'sent'; recipient?: string; sentId?: string; subject?: QuoteSubject };
export interface ActionPorts {
  store: Pick<QuoteStore, 'load' | 'list' | 'ancestry'>;
  history: Pick<QuoteHistoryStore, 'records'>;
  catalog(references?: CatalogReference[]): Promise<CatalogState>;
  catalogQuery(input: CatalogInput): Promise<unknown>;
  scope(subject?: QuoteSubject): Promise<string[] | undefined>;
}
const identity = (value: unknown): string => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new QuoteUserError('报价或目录引用不正确。'); return value; };
function exactCatalogReference(change: ActionChange): CatalogReference | undefined {
  if (!change || typeof change !== 'object' || !('catalogRecordId' in change || 'catalogRevision' in change)) return;
  const row = strictObject(change, ['action', 'catalogRecordId', 'catalogRevision', 'catalogItemId', 'quantity', 'description']);
  if (row.action !== 'add' || !Number.isSafeInteger(row.catalogRevision) || Number(row.catalogRevision) < 1) throw new QuoteUserError('逐项目录引用必须是新增项和准确版本。');
  return { recordId: identity(row.catalogRecordId), revision: Number(row.catalogRevision) };
}
function subjectValue(value?: QuoteSubject) {
  if (!value) return;
  strictObject(value, ['object', 'recordId']);
  if (!['accounts', 'opportunities'].includes(value.object)) throw new QuoteUserError('不支持的业务对象。');
  identity(value.recordId);
}
function cleanSnapshot(snapshot: QuoteSnapshot) { const { conversationScenario: _scenario, ...result } = snapshot; return result; }
/** 独立只读业务入口；不构造页面任务、不访问活动草稿、不接收LLM提供的内部路由。 */
export class QuoteActions {
  constructor(private readonly ports: ActionPorts) {}
  private async range(subject?: QuoteSubject) { subjectValue(subject); return this.ports.scope(subject); }
  private inRange(version: QuoteVersion | undefined, subject: QuoteSubject | undefined, range: string[] | undefined) {
    if (!version || subject?.object === 'opportunities' && version.opportunityId !== subject.recordId || range && !range.includes(version.opportunityId)) throw new QuoteUserError('报价不属于当前业务对象范围。');
  }
  private async load(recordId: string, subject?: QuoteSubject): Promise<LoadedQuote> {
    identity(recordId);
    const range = await this.range(subject);
    if (subject) {
      const chain = await this.ports.store.ancestry(recordId), current = chain.at(-1);
      this.inRange(current, subject, range);
    }
    return this.ports.store.load(recordId);
  }
  async read(input: ReadInput) {
    strictObject(input, ['operation', 'recordId', 'cursor', 'subject']);
    if (input.operation === 'list') {
      if (input.recordId) throw new QuoteUserError('列表不接受版本引用。');
      const range = await this.range(input.subject);
      return { status: 'ready', ...await this.ports.store.list(input.cursor, input.subject?.object === 'opportunities' ? input.subject.recordId : undefined, range), scope: 'current-member', meaning: '已保存版本，不代表已发送或客户确认' };
    }
    if (!['read', 'versions'].includes(input.operation) || !input.recordId || input.cursor) throw new QuoteUserError('读取内容或版本链需要准确recordId。');
    const quote = await this.load(input.recordId, input.subject);
    if (input.operation === 'versions') {
      const items = await this.ports.store.ancestry(input.recordId), range = await this.range(input.subject);
      if (input.subject) items.forEach(version => this.inRange(version, input.subject, range));
      return { status: 'ready', items, scope: 'current-member' };
    }
    const catalog = await this.ports.catalog([]);
    return { status: 'ready', version: quote.version, snapshot: cleanSnapshot(quote.snapshot), basis: { recordId: input.recordId, snapshotFingerprint: await quoteDraftVersion(quote.snapshot.input), catalogRevision: catalog.revision }, scope: 'current-member' };
  }
  async query(input: CatalogInput) { return this.ports.catalogQuery(input); }
  async simulate(input: SimulateInput) {
    strictObject(input, ['recordId', 'mode', 'currency', 'basis', 'catalogReferences', 'adjustments', 'subject']);
    const basis = strictObject(input.basis, ['recordId', 'snapshotFingerprint', 'catalogRevision']);
    if (typeof basis.catalogRevision !== 'number' || !Number.isSafeInteger(basis.catalogRevision) || basis.catalogRevision < 0) throw new QuoteUserError('试算基准不正确，请重新读取。');
    const adjustments = { ...strictObject(input.adjustments, ['title', 'tax', 'delivery', 'note', 'deliverables', 'acceptance', 'exclusions', 'months', 'serviceContract', 'changes']) };
    if (!Object.keys(adjustments).length) throw new QuoteUserError('请明确试算调整。');
    const changes = input.adjustments.changes;
    if (changes !== undefined && (!Array.isArray(changes) || changes.length > 40)) throw new QuoteUserError('报价调整列表不正确。');
    const legacyReferences = input.catalogReferences ?? [];
    if (!Array.isArray(legacyReferences) || legacyReferences.length > 20) throw new QuoteUserError('目录引用最多20项。');
    const references = new Map<string, CatalogReference>();
    for (const reference of legacyReferences) {
      strictObject(reference, ['recordId', 'revision']);
      identity(reference.recordId);
      if (references.has(reference.recordId) || !Number.isSafeInteger(reference.revision) || reference.revision < 1) throw new QuoteUserError('目录版本引用不正确或重复。');
      references.set(reference.recordId, reference);
    }
    for (const change of changes ?? []) {
      const reference = exactCatalogReference(change);
      if (!reference) continue;
      const existing = references.get(reference.recordId);
      if (existing && existing.revision !== reference.revision) throw new QuoteUserError('目录引用版本冲突，请重新查询。');
      references.set(reference.recordId, reference);
    }
    const catalog = await this.ports.catalog([...references.values()]);
    if (basis.catalogRevision !== catalog.revision) throw new QuoteUserError('目录基准已变化，请重新读取目录与报价。');
    if (changes) adjustments.changes = changes.map(change => {
      const reference = exactCatalogReference(change);
      if (!reference) {
        if (change.action !== 'add' || change.quantity !== undefined) return change;
        const item = catalog.catalog.items.find(item => item.line.id === change.catalogItemId);
        if (!item) throw new QuoteUserError('目录条目不可访问，请重新查询。');
        return { ...change, quantity: item.line.quantity };
      }
      const item = catalog.catalog.items.find(item => item.source?.recordId === reference.recordId && item.source.revision === reference.revision);
      if (!item || change.action !== 'add') throw new QuoteUserError('目录引用不可访问或版本已变化，请重新查询。');
      if (change.catalogItemId !== undefined && change.catalogItemId !== item.line.id) throw new QuoteUserError('目录引用不一致，请重新查询。');
      return { action: 'add', catalogItemId: item.line.id, quantity: change.quantity ?? item.line.quantity, ...(change.description === undefined ? {} : { description: change.description }) };
    });
    let original: LoadedQuote | undefined;
    const recordId = input.recordId ?? basis.recordId;
    if (typeof recordId === 'string' && recordId) {
      if (input.mode || input.currency) throw new QuoteUserError('已有报价沿用保存时的类型与币种。');
      if (basis.recordId !== recordId) throw new QuoteUserError('报价基准引用不一致，请重新读取。');
      original = await this.load(recordId, input.subject);
      if (basis.snapshotFingerprint !== await quoteDraftVersion(original.snapshot.input)) throw new QuoteUserError('报价基准已变化，请重新读取。');
    } else if (basis.recordId || basis.snapshotFingerprint || !input.mode || !input.currency) throw new QuoteUserError('新方案需要明确类型、币种和目录基准。');
    const internalBasis = { scenario: 'quote:simulation', draftVersion: original ? await quoteDraftVersion(original.snapshot.input) : '0'.repeat(64), catalogRevision: catalog.revision };
    let sequence = 0; const makeId = () => `simulation_${++sequence}`;
    const proposal = validateProposal(original ? { ...adjustments, basis: internalBasis } : { basis: internalBasis, initial: { mode: input.mode, currency: input.currency, patch: adjustments }, preparedAt: new Date().toISOString() }, true);
    const next = original ? applySuggestion(original.snapshot.input, proposal, makeId, catalog.catalog) : initialInput(proposal, catalog.catalog, makeId);
    if (next.lines.some(line => line.included && line.kind === 'monthly') && input.adjustments.months === undefined && !original?.snapshot.input.lines.some(line => line.included && line.kind === 'monthly')) throw new QuoteUserError('所选目录包含按月计费项目，必须明确服务月数；不能采用模板默认周期。请核对是否选错产品，或向用户确认周期。');
    const questions: string[] = [];
    if (!original && input.adjustments.tax === undefined) questions.push(`税率尚未明确；当前仅按模板税率${next.tax}%试算，须确认。`);
    if (!original && input.mode === 'recurring' && input.adjustments.months === undefined) questions.push(`合同月数尚未明确；当前仅按模板${next.months}个月试算，须确认。`);
    let snapshot: QuoteSnapshot;
    try { snapshot = createSnapshot(next); } catch (error) {
      if (!(error instanceof QuoteValidationError)) throw error;
      // 候选生成不执行正式保存；原编辑器继续逐字段核对，不把保存报错变成模型逐项补写承诺的任务。
      snapshot = createDraftSnapshot(next);
      questions.push('报价候选已生成，可先查看；正式保存前仍需你在App核对交付、验收和付款等商务条件。');
    }
    const comparison = original ? compareQuoteVersions(snapshot, original.snapshot, { id: 'simulation', label: '未保存试算', opportunityId: original.version.opportunityId, customerId: original.snapshot.document?.context.customer?.accountId }, historyReference(original), true) : undefined;
    return { status: questions.length ? 'needs-confirmation' : 'ready', saved: false, title: next.title, currency: next.currency, totalCents: snapshot.totals.total, baseCents: snapshot.totals.base, taxCents: snapshot.totals.tax, baselineTotalCents: original?.snapshot.totals.total ?? null, deltaCents: comparison?.deltaCents ?? null, basis: input.basis, snapshot: cleanSnapshot(snapshot), changes: comparison?.changes ?? [], questions, notice: '仅试算，尚未采用、保存或发送。' };
  }
  async compare(input: CompareInput): Promise<{ status: 'ready'; comparison: VersionComparison; currentRecordId: string; baselineRecordId: string; sentId?: string; currentCurrency: 'CNY' | 'USD'; baselineCurrency: 'CNY' | 'USD' } | { status: 'missing-previous' | 'missing-sent' | 'ambiguous-sent'; candidates?: unknown[] }> {
    strictObject(input, ['currentRecordId', 'baselineRecordId', 'baseline', 'recipient', 'sentId', 'subject']);
    if (!!input.baselineRecordId === !!input.baseline || input.baseline && !['previous', 'sent'].includes(input.baseline)) throw new QuoteUserError('请指定两个版本，或选择前版/已发基准。');
    const current = await this.load(input.currentRecordId, input.subject), chain = await this.ports.store.ancestry(input.currentRecordId);
    let baselineId = input.baselineRecordId, source;
    if (input.baseline === 'previous') {
      baselineId = chain.at(-2)?.recordId;
      if (!baselineId) return { status: 'missing-previous' };
    }
    if (input.baseline === 'sent' || input.sentId) {
      const rows = await this.ports.history.records(current.version.recordId), range = await this.range(input.subject);
      for (const row of rows.filter(row => row.status === 'active')) {
        const version = chain.find(version => version.recordId === row.recordId);
        if (!version) throw new QuoteUserError('已发登记不属于当前报价来源链。');
        if (input.subject) this.inRange(version, input.subject, range);
      }
      if (input.sentId) {
        source = rows.find(row => row.id === input.sentId && row.status === 'active');
        if (!source || baselineId && source.recordId !== baselineId || input.recipient && source.recipient !== input.recipient) throw new QuoteUserError('已发基准已变化或撤销，请重新确认。');
      } else {
        const latest = latestSent(rows, input.recipient);
        if (latest.kind === 'missing') return { status: 'missing-sent' };
        if (latest.kind === 'ambiguous') return { status: 'ambiguous-sent', candidates: latest.items };
        source = latest.items[0];
      }
      if (!source || !chain.some(row => row.recordId === source!.recordId)) throw new QuoteUserError('已发基准不属于当前报价来源链。');
      baselineId = source.recordId;
    }
    const baseline = await this.load(identity(baselineId), input.subject), baselineChain = await this.ports.store.ancestry(baseline.version.recordId);
    const comparison = compareQuoteVersions(current.snapshot, baseline.snapshot, historyReference(current), historyReference(baseline), chain[0]?.recordId === baselineChain[0]?.recordId);
    if (source) comparison.source = source;
    return { status: 'ready', comparison, currentRecordId: current.version.recordId, baselineRecordId: baseline.version.recordId, currentCurrency: current.snapshot.input.currency, baselineCurrency: baseline.snapshot.input.currency, ...(source ? { sentId: source.id } : {}) };
  }
}
