import type { JsonValue } from '@77-zhike/app-sdk';
import type { QuoteDraft } from '../domain/draft.js';
import { createDraftSnapshot, jsonBytes } from '../domain/quote.js';
import { quoteDraftVersion } from '../domain/assistant-workspace.js';
import { compareQuoteVersions, withInsights, sentDetails, latestSent, shanghaiToday, type SentRecord, type VersionReference } from '../domain/quote-history.js';
import type { LoadedQuote, QuoteVersion } from '../domain/storage.js';
import { QuoteStore, QuoteUserError, strictObject } from './quote-store.js';

export interface HistoryPorts {
  memberId(): string;
  kv: { get(key: string): Promise<string | null>; set(key: string, value: string, options?: { ttlInSeconds?: number }): Promise<void> };
  scenario: string;
  getSetting(key: string): Promise<{ value: unknown; revision: number }>;
  setSetting(key: string, value: JsonValue, revision: number): Promise<unknown>;
}
function summaryReference(version: QuoteVersion): VersionReference {
  return {id:version.recordId,label:`${version.title.slice(0,64)} · ${new Date(Date.parse(version.savedAt)+8*3600000).toISOString().slice(0,16).replace('T',' ')} · 版本${version.recordId.slice(-6)}`,savedAt:version.savedAt,opportunityId:version.opportunityId};
}
export function historyReference(quote: LoadedQuote): VersionReference {
  return {...summaryReference(quote.version),customerId:quote.snapshot.document?.context.customer?.accountId};
}
/** 持久登记使用平台现有条件写，不使用无CAS的临时KV充当事实账本。 */
export class QuoteHistoryStore {
  constructor(private readonly store: QuoteStore, private readonly ports: HistoryPorts, private readonly draft: QuoteDraft | null) {}
  private readonly chains = new Map<string, Promise<QuoteVersion[]>>();
  private async chain(recordId?: string) {
    const id = recordId || this.draft?.sourceId;
    if (!id) throw new QuoteUserError('还没有可定位的已保存版本，请先选择已有报价或保存当前报价。');
    if(!this.chains.has(id)) this.chains.set(id,this.store.ancestry(id));
    return this.chains.get(id)!;
  }
  private async key(recordId: string) {
    const member = this.ports.memberId();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(member)) throw new QuoteUserError('当前成员不可用。');
    const chain = await this.chain(recordId);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${member}:${chain[0]!.recordId}`));
    return 'quote_sent_' + [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('').slice(0, 40);
  }
  private rows(value: unknown): SentRecord[] {
    if (value == null) return [];
    const data = strictObject(value, ['schemaVersion', 'records']);
    if (data.schemaVersion !== 1 || !Array.isArray(data.records) || data.records.length > 100 || jsonBytes(value) > 60000) throw new QuoteUserError('发送登记格式不兼容，请联系管理员，原数据未覆盖。');
    for (const item of data.records) {
      if (!item || typeof item !== 'object' || !['active', 'void'].includes(item.status) || item.source !== 'user_confirmed' || item.confirmedBy !== this.ports.memberId()) throw new QuoteUserError('发送登记身份或状态不匹配。');
      sentDetails({ recordId: item.recordId, recipient: item.recipient, channel: item.channel, occurredOn: item.occurredOn, period: item.period }, { id: item.recordId, label: '', savedAt: '1970-01-01T00:00:00.000Z', opportunityId: '' });
    }
    return data.records as SentRecord[];
  }
  async records(recordId?: string) { const chain = await this.chain(recordId); return this.rows((await this.ports.getSetting(await this.key(chain[0]!.recordId))).value); }
  private async update(recordId: string, change: (rows: SentRecord[]) => SentRecord[]) {
    const key = await this.key(recordId);
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = await this.ports.getSetting(key), before = this.rows(state.value), records = change(before);
      if (JSON.stringify(before) === JSON.stringify(records)) return records;
      if (records.length > 100 || jsonBytes(records) > 58000) throw new QuoteUserError('这份报价的发送登记已达容量上限，未覆盖历史登记。');
      try { await this.ports.setSetting(key, JSON.parse(JSON.stringify({ schemaVersion: 1, records })), state.revision); return records; }
      catch (error) { const latest = await this.ports.getSetting(key); if (latest.revision === state.revision) throw error; }
    }
    throw new QuoteUserError('登记正在被其他页面更新，请重新核对后重试。');
  }
  private proposalKey() { return `quote_sent_pending:${this.ports.memberId()}:${this.ports.scenario}`; }
  async cancel(value: unknown) {
    const request = strictObject(value, ['id']);
    const pending = await this.ports.kv.get(this.proposalKey());
    if (pending && JSON.parse(pending)?.id === request.id) await this.ports.kv.set(this.proposalKey(), 'null', { ttlInSeconds: 604800 });
    return null;
  }
  async confirm(value: unknown) {
    const request = strictObject(value, ['id', 'details']);
    if (typeof request.id !== 'string' || !/^[a-f0-9-]{36}$/.test(request.id)) throw new QuoteUserError('登记操作身份不正确。');
    const pending = JSON.parse(await this.ports.kv.get(this.proposalKey()) ?? 'null');
    if (!pending || pending.id !== request.id || JSON.stringify(pending.details) !== JSON.stringify(request.details)) throw new QuoteUserError('这张登记建议已被更正或取消，请核对最新一条。');
    const raw = strictObject(request.details, ['recordId', 'recipient', 'channel', 'occurredOn', 'period']);
    const version = await this.store.load(raw.recordId), ref = historyReference(version), details = sentDetails(raw, ref);
    if (this.draft?.sourceId && (await this.chain())[0]!.recordId !== (await this.chain(ref.id))[0]!.recordId) throw new QuoteUserError('登记版本不属于当前报价来源链。');
    const record: SentRecord = { ...details, id: request.id, status: 'active', source: 'user_confirmed', confirmedAt: new Date().toISOString(), confirmedBy: this.ports.memberId(), versionLabel: ref.label };
    const records = await this.update(ref.id, rows => {
      const prior = rows.find(row => row.id === request.id);
      if (prior) { for (const key of Object.keys(details) as (keyof typeof details)[]) if (prior[key] !== details[key]) throw new QuoteUserError('同一登记操作内容已变化，请重新核对。'); return rows; }
      return [...rows, record];
    });
    return records.find(row => row.id === request.id)!;
  }
  async revoke(value: unknown) {
    const request = strictObject(value, ['recordId', 'id']);
    const version = await this.store.load(request.recordId);
    return this.update(version.version.recordId, rows => {
      const found = rows.find(row => row.id === request.id && row.recordId === version.version.recordId);
      if (!found) throw new QuoteUserError('未找到当前成员的这条登记。');
      return rows.map(row => row !== found || row.status === 'void' ? row : { ...row, status: 'void', voidedAt: new Date().toISOString(), voidedBy: this.ports.memberId() });
    });
  }
  async read(value: unknown) {
    const request = strictObject(value, ['operation', 'recordId', 'baselineId', 'recipient', 'details', 'insights', 'draftVersion', 'cursor', 'sentId', 'show']);
    if (request.operation === 'list') return { kind: request.show === true ? 'versions' : 'versions-data', ...await this.store.list(request.cursor), today: shanghaiToday() };
    if (request.operation === 'load') { const quote = await this.store.load(request.recordId); return { kind: request.show === true ? 'saved' : 'saved-data', reference: historyReference(quote), snapshot: quote.snapshot, today: shanghaiToday() }; }
    if (request.operation === 'versions') { const chain = await this.chain(typeof request.recordId === 'string' ? request.recordId : undefined); return { kind: request.show === true ? 'lineage' : 'lineage-data', items: chain.map(summaryReference), today: shanghaiToday() }; }
    if (request.operation === 'prepareSent') {
      const details = strictObject(request.details, ['recordId', 'recipient', 'channel', 'occurredOn', 'period']);
      const quote = await this.store.load(details.recordId), reference = historyReference(quote);
      if(this.draft?.sourceId && (await this.chain())[0]!.recordId !== (await this.chain(reference.id))[0]!.recordId) throw new QuoteUserError('登记版本不属于当前报价来源链，请先打开对应报价。');
      const valid = sentDetails(details, reference), id = crypto.randomUUID();
      await this.ports.kv.set(this.proposalKey(), JSON.stringify({ id, details: valid }), { ttlInSeconds: 604800 });
      return { kind: 'registration', id, reference, details: valid, today: shanghaiToday() };
    }
    if (request.operation === 'sent') {
      const records = await this.records(typeof request.recordId === 'string' ? request.recordId : undefined);
      return { kind: 'sent', records, latest: latestSent(records, typeof request.recipient === 'string' ? request.recipient : undefined), today: shanghaiToday() };
    }
    if (request.operation !== 'compare') throw new QuoteUserError('不支持的版本操作。');
    const baseline = await this.store.load(request.baselineId), right = historyReference(baseline);
    let snapshot, left: VersionReference, sameLineage = false, draftVersion = '';
    if (request.recordId) { const current = await this.store.load(request.recordId); snapshot = current.snapshot; left = historyReference(current); sameLineage = (await this.chain(left.id))[0]!.recordId === (await this.chain(right.id))[0]!.recordId; }
    else {
      if (!this.draft) throw new QuoteUserError('尚无工作报价，请明确两份已保存版本。');
      if (request.insights !== undefined && !request.draftVersion) throw new QuoteUserError('解读工作报价差异需要本次比较的内容指纹，请重新比较。');
      snapshot = createDraftSnapshot(this.draft.input); draftVersion = await quoteDraftVersion(this.draft.input);
      if (request.draftVersion && request.draftVersion !== draftVersion) throw new QuoteUserError('工作报价已变化，请重新比较后解读。');
      const source = this.draft.sourceId ? await this.store.load(this.draft.sourceId) : null;
      left = { id: `draft:${draftVersion}`, label: '当前工作报价', opportunityId: this.draft.opportunityId, customerId: source?.snapshot.document?.context.customer?.accountId };
      sameLineage = !!source && (await this.chain())[0]!.recordId === (await this.chain(right.id))[0]!.recordId;
    }
    let comparison = compareQuoteVersions(snapshot, baseline.snapshot, left, right, sameLineage);
    if (request.insights !== undefined) comparison = withInsights(comparison, request.insights);
    if(request.sentId){ const event=(await this.records(right.id)).find(row=>row.id===request.sentId && row.recordId===right.id && row.status==='active');if(!event)throw new QuoteUserError('已发基准已变化或撤销，请重新确认比较版本。');comparison.source=event; }
    return { ...comparison, kind:request.insights!==undefined||!comparison.changes.length?'comparison':'comparison-data', draftVersion };
  }
}
