import { validateRevision, validateRevisionReceipt, type RevisionReceipt, type QuoteRevision } from '../domain/quote-revision.js';
import { draftRequest, DraftValidationError, type QuoteDraft } from '../domain/draft.js';
import { jsonBytes } from '../domain/quote.js';

export interface DraftPorts { memberId(): string; kv: { get(key: string): Promise<string | null>; set(key: string, value: string, options: { ttlInSeconds: number }): Promise<void> } }
export class DraftStore {
  constructor(private readonly ports: DraftPorts, private readonly slot?: string) {}
  private key(): string {
    const member = this.ports.memberId();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(member)) throw new DraftValidationError('当前成员身份不可用。');
    if (this.slot !== undefined && !/^plan_[a-f0-9]{32}$/.test(this.slot)) throw new DraftValidationError('方案引用不正确。');
    return `quote_draft_v1:${member}${this.slot ? `:${this.slot}` : ''}`;
  }
  async put(value: unknown, revision?: QuoteRevision | null, receipt?: RevisionReceipt): Promise<QuoteDraft> {
    const key = this.key(), payload = draftRequest(value), previous = await this.get();
    const retained = revision === undefined ? previous?.conversationScenario === payload.conversationScenario && previous?.sourceId === payload.sourceId ? previous?.revision : undefined : revision;
    const draft: QuoteDraft = { schemaVersion: 1, ...payload, ...(retained ? { revision: validateRevision(retained) } : {}), ...((receipt ?? (revision === undefined && previous?.conversationScenario === payload.conversationScenario && previous?.sourceId === payload.sourceId ? previous?.revisionReceipt : undefined)) ? { revisionReceipt: validateRevisionReceipt(receipt ?? previous?.revisionReceipt) } : {}), updatedAt: new Date().toISOString() }, serialized = JSON.stringify(draft);
    // KV 外层将字符串再次 JSON 编码；避免引号、反斜杠使 70 KiB 桥接请求超限。
    if (jsonBytes({ key, value: serialized, ttlInSeconds: 604800 }) > 69 * 1024) throw new DraftValidationError('草稿转义后超过恢复容量，请精简内容；页面输入仍保留。');
    await this.ports.kv.set(key, serialized, { ttlInSeconds: 604800 });
    return draft;
  }
  async get(): Promise<QuoteDraft | null> {
    const serialized = await this.ports.kv.get(this.key());
    if (!serialized) return null;
    let value: Record<string, unknown>;
    try { value = JSON.parse(serialized) as Record<string, unknown>; } catch { throw new DraftValidationError('暂存草稿损坏，请重新开始报价。'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DraftValidationError('暂存草稿损坏，请重新开始报价。');
    if (Object.keys(value).some(key => !['schemaVersion', 'input', 'sourceId', 'opportunityId', 'updatedAt', 'conversationScenario', 'revision', 'revisionReceipt'].includes(key))) throw new DraftValidationError('暂存草稿格式不兼容。');
    if (value.schemaVersion !== 1 || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) throw new DraftValidationError('草稿版本或更新时间不兼容。');
    if (Date.now() - Date.parse(value.updatedAt) > 604800000) return null;
    const result = draftRequest({ input: value.input, sourceId: value.sourceId, opportunityId: value.opportunityId, ...(value.conversationScenario !== undefined ? { conversationScenario: value.conversationScenario } : {}) });
    return { schemaVersion: 1, ...result, ...(value.revision ? { revision: validateRevision(value.revision) } : {}), ...(value.revisionReceipt ? { revisionReceipt: validateRevisionReceipt(value.revisionReceipt) } : {}), updatedAt: value.updatedAt };
  }
}
