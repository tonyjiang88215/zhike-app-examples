import { validateRevision, validateRevisionReceipt, type RevisionReceipt, type QuoteRevision } from '../domain/quote-revision.js';
import { draftRequest, DraftValidationError, type QuoteDraft } from '../domain/draft.js';
import { jsonBytes, validateConversationScenario, type QuoteInput } from '../domain/quote.js';
import { quoteDraftVersion } from '../domain/assistant-workspace.js';
import type { QuoteTask, TaskQuoteRef } from '../domain/quote-task.js';
import type { DraftPorts } from './draft-store.js';

const ttl = 604800;
const identity = (value: unknown): string => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new DraftValidationError('工作报价身份不正确。'); return value; };
const fail = (text: string): never => { throw new DraftValidationError(text); };
const object = (value: unknown, keys: string[]) => { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) return fail('工作报价数据格式不正确。'); return value as Record<string, unknown>; };
const fresh = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.now() - Date.parse(value) <= ttl * 1000;
export class TaskDraftStore {
  constructor(private readonly ports: DraftPorts & { kv: DraftPorts['kv'] & { delete(key: string): Promise<void> } }) {}
  private key() { return `quote_task_v1:${identity(this.ports.memberId())}`; }
  private draftKey(id: string) { return `quote_task_draft_v1:${identity(this.ports.memberId())}:${identity(id)}`; }
  private async write(key: string, value: unknown, limit = 69 * 1024) {
    const serialized = JSON.stringify(value);
    if (jsonBytes({ key, value: serialized, ttlInSeconds: ttl }) > limit) fail('工作草稿超过暂存容量，当前输入已保留。');
    await this.ports.kv.set(key, serialized, { ttlInSeconds: ttl });
  }
  async task(): Promise<QuoteTask | null> {
    const raw = await this.ports.kv.get(this.key()); if (!raw) return null;
    let value: Record<string, unknown>;
    try { value = object(JSON.parse(raw), ['schemaVersion', 'scenario', 'opportunityId', 'currency', 'activeId', 'quotes', 'updatedAt']); } catch { return fail('报价任务暂存损坏，请保留页面并重试。'); }
    if (value.schemaVersion !== 1) return fail('报价任务版本不正确。');
    if (!fresh(value.updatedAt)) { if (typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))) return null; return fail('报价任务版本或时间不正确。'); }
    validateConversationScenario(value.scenario); identity(value.activeId);
    if (typeof value.opportunityId !== 'string' || value.opportunityId && !/^[A-Za-z0-9_-]{1,100}$/.test(value.opportunityId) || !['CNY', 'USD'].includes(String(value.currency)) || !Array.isArray(value.quotes) || value.quotes.length < 2 || value.quotes.length > 3 || jsonBytes(value) > 8192) fail('报价任务引用不正确。');
    const seen = new Set<string>();
    for (const row of value.quotes as unknown[]) {
      const ref = object(row, ['id', 'name', 'mode', 'updatedAt', 'operationKey', 'requestHash', 'storageId']);
      if (ref.storageId !== undefined) identity(ref.storageId);
      const id = identity(ref.id); if (seen.has(id) || typeof ref.name !== 'string' || !ref.name.trim() || ref.name.length > 160 || typeof ref.updatedAt !== 'string' || !Number.isFinite(Date.parse(ref.updatedAt))) fail('报价任务引用不正确。'); seen.add(id);
      if (ref.mode !== undefined && !['equipment', 'distribution', 'project', 'recurring'].includes(String(ref.mode))) fail('报价类型不正确。');
      if (ref.operationKey !== undefined) identity(ref.operationKey);
      if (ref.requestHash !== undefined && (typeof ref.requestHash !== 'string' || !/^[a-f0-9]{64}$/.test(ref.requestHash))) fail('配套草稿重试依据不正确。');
    }
    if (!seen.has(String(value.activeId))) fail('当前报价不在任务中。');
    return value as unknown as QuoteTask;
  }
  async get(quoteId: string, scenario: string): Promise<QuoteDraft> {
    const task = await this.task();
    if (!task || task.scenario !== scenario || !task.quotes.some(ref => ref.id === quoteId)) return fail('报价不属于当前成员任务。');
    const raw = await this.ports.kv.get(this.draftKey(task.quotes.find(ref => ref.id === quoteId)!.storageId ?? quoteId)); if (!raw) return fail('这份工作草稿已过期或暂不可用，请重新生成；其他报价保留。');
    let value: Record<string, unknown>;
    try { value = object(JSON.parse(raw), ['schemaVersion', 'quoteId', 'input', 'sourceId', 'opportunityId', 'conversationScenario', 'updatedAt', 'revision', 'revisionReceipt']); } catch { return fail('工作草稿暂存损坏。'); }
    if (value.schemaVersion !== 1 || value.quoteId !== quoteId || !fresh(value.updatedAt)) return fail('这份工作草稿已过期或版本不正确。');
    const { quoteId: _id, schemaVersion: _version, updatedAt: _time, revision: _revision, revisionReceipt: _receipt, ...payload } = value;
    const draft = draftRequest(payload);
    if (draft.conversationScenario !== scenario || draft.opportunityId !== task.opportunityId || draft.input.currency !== task.currency) return fail('工作草稿与任务不一致。');
    return { schemaVersion: 1, ...draft, quoteId, ...(value.revision ? { revision: validateRevision(value.revision) } : {}), ...(value.revisionReceipt ? { revisionReceipt: validateRevisionReceipt(value.revisionReceipt) } : {}), updatedAt: String(value.updatedAt) };
  }
  async put(raw: unknown, revision?: QuoteRevision | null, receipt?: RevisionReceipt): Promise<QuoteDraft> {
    const data = object(raw, ['quoteId', 'input', 'sourceId', 'opportunityId', 'conversationScenario']);
    const quoteId = identity(data.quoteId), { quoteId: _id, ...payload } = data;
    const value = draftRequest(payload), task = await this.task();
    if (!task || !task.quotes.some(ref => ref.id === quoteId) || task.scenario !== value.conversationScenario || task.opportunityId !== value.opportunityId || task.currency !== value.input.currency) return fail('缺少有效报价目标，不能覆盖工作草稿。');
    const previous = await this.get(quoteId, task.scenario);
    const retained = revision === undefined ? previous.sourceId === value.sourceId ? previous.revision : undefined : revision;
    const updatedAt = new Date().toISOString(), draft: QuoteDraft = { schemaVersion: 1, ...value, quoteId, ...(retained ? { revision: validateRevision(retained) } : {}), ...((receipt ?? (revision === undefined && previous?.sourceId === value.sourceId ? previous?.revisionReceipt : undefined)) ? { revisionReceipt: validateRevisionReceipt(receipt ?? previous?.revisionReceipt) } : {}), updatedAt };
    await this.write(this.draftKey(task.quotes.find(ref => ref.id === quoteId)!.storageId ?? quoteId), draft);
    await this.write(this.key(), { ...task, updatedAt, quotes: task.quotes.map(ref => ref.id === quoteId ? { ...ref, name: value.input.title.trim() ? value.input.title : '未命名报价', mode: value.input.mode, updatedAt } : ref) }, 16 * 1024);
    return draft;
  }
  async create(source: QuoteDraft, input: QuoteInput, name: string, operationKey: string, fingerprint?: string): Promise<QuoteTask> {
    identity(operationKey); const scenario = validateConversationScenario(source.conversationScenario);
    if (typeof name !== 'string' || !name.trim() || name.length > 160) return fail('配套报价名称不正确。');
    const sourcePayload = { input: source.input, sourceId: source.sourceId, opportunityId: source.opportunityId, conversationScenario: scenario };
    draftRequest(sourcePayload);
    const requestHash = fingerprint ?? await quoteDraftVersion({ ...input, title: name });
    const task = await this.task(), prior = task?.quotes.find(ref => ref.operationKey === operationKey);
    if (prior) { if (task!.scenario !== scenario || prior.requestHash !== requestHash) return fail('重试内容与原配套报价不同。'); return task!; }
    if (task && (task.scenario !== scenario || !source.quoteId || !task.quotes.some(ref => ref.id === source.quoteId))) return fail('缺少有效报价目标，不能创建配套草稿。');
    if (task && task.quotes.length >= 3) return fail('当前任务最多3份工作报价。');
    if (input.currency !== source.input.currency) return fail('配套报价币种须与当前任务一致。');
    const rootId = `q_${(await quoteDraftVersion({ ...source.input, title: scenario })).slice(0, 28)}`;
    const id = `q_${(await quoteDraftVersion({ ...input, title: `${scenario}:${operationKey}` })).slice(0, 28)}`;
    const updatedAt = new Date().toISOString();
    const draft: QuoteDraft = { schemaVersion: 1, ...draftRequest({ input: { ...input, title: name }, sourceId: '', opportunityId: source.opportunityId, conversationScenario: scenario }), quoteId: id, updatedAt };
    const ref = (value: QuoteDraft): TaskQuoteRef => ({ id: value.quoteId!, name: value.input.title.trim() ? value.input.title : '未命名报价', ...(value.input.mode ? { mode: value.input.mode } : {}), updatedAt });
    const original: QuoteDraft = { ...source, quoteId: source.quoteId ?? rootId, updatedAt };
    if (!task) await this.write(this.draftKey(rootId), original);
    await this.write(this.draftKey(id), draft);
    const result: QuoteTask = { schemaVersion: 1, scenario, opportunityId: source.opportunityId, currency: source.input.currency, activeId: task?.activeId ?? rootId, quotes: [...(task?.quotes ?? [ref(original)]), { ...ref(draft), operationKey, requestHash }], updatedAt };
    await this.write(this.key(), result, 16 * 1024);
    return result;
  }
  async activate(quoteId: string, scenario: string): Promise<QuoteDraft> {
    const draft = await this.get(quoteId, scenario), task = (await this.task())!;
    await this.write(this.key(), { ...task, activeId: quoteId, updatedAt: new Date().toISOString() }, 16 * 1024);
    return draft;
  }
  async bindOpportunity(scenario: string, opportunityId: string): Promise<QuoteTask> {
    identity(opportunityId); const task = await this.task();
    if (!task || task.scenario !== scenario || task.opportunityId && task.opportunityId !== opportunityId) return fail('配套报价共用商机；更换商机请新建任务。');
    if (task.opportunityId === opportunityId) return task;
    const quotes: TaskQuoteRef[] = [];
    for (const ref of task.quotes) {
      const draft = await this.get(ref.id, scenario), storageId = `copy_${crypto.randomUUID().replaceAll('-', '')}`;
      await this.write(this.draftKey(storageId), { ...draft, opportunityId });
      quotes.push({ ...ref, storageId });
    }
    const result = { ...task, quotes, opportunityId, updatedAt: new Date().toISOString() };
    await this.write(this.key(), result, 16 * 1024); return result;
  }
  async leave(scenario: string): Promise<void> { const task = await this.task(); if (task && task.scenario !== scenario) return fail('报价任务已切换，请重新读取。'); await this.ports.kv.delete(this.key()); }
}
