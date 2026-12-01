import { reviewDecisions, type CooperationRef } from './operating-review.js';

export type DirectorScope = { recordId: string; cooperation: CooperationRef | null };
export const evidenceLabels = { standard: '共同成功标准', result: '客户实际成果', quality: '专业质量', experience: '服务体验', closing: '收尾与后续价值' } as const;
export const premiseLabels = { business_goal: '客户业务目标', success_owner: '我方客户成功负责人', relationship: '客户关系关注事项', conditions: '采购与推进条件', success_standard: '本项结果提议', authority: '批准与验收核实记录', support: '范围与专业支持需求', obstacle: '具体障碍与影响', responsibility: '障碍责任与依赖', support_timing: '专业角色、时间窗与可用性核验' } as const;
export type PremiseKey = keyof typeof premiseLabels;
export const customerPremiseKeys: PremiseKey[] = ['business_goal', 'success_owner', 'relationship'];
export type EvidenceData = { kind: 'evidence'; dimension: keyof typeof evidenceLabels; text: string; status: 'draft' | 'observed' | 'confirmed'; who: string;
  /** 实际发生日期；草稿为null，观察/确认不可晚于上海当前日期。 */
  date: string | null; period: string; evidence: string };
export type PremisesData = { kind: 'premises'; values: Partial<Record<PremiseKey, string>> };
export type DirectorBasis = { premises: Partial<Record<PremiseKey, string>>;
  /** 已绑定成员属性时保存真实成员身份；同名成员切换也需要复查。 */
  ownerRef?: string | null;
  /** 身份与内容摘要共同识别，原生修改同一笔记也能触发复查。 */
  evidence: { id: string; digest: string }[] };
export type ArrangementData = { kind: 'arrangement'; decision: keyof typeof reviewDecisions; conclusion: string; support: string; next: string; due: string | null; exceptions: string; basis: DirectorBasis };
export type AttributionData = { kind: 'attribution'; subject: string; owner: string; needs: string; next: string; due: string;
  reference: string; evidence: string; status: 'waiting' | 'materials' | 'verified'; target: CooperationRef | null;
  /** 只有本人显式核对范围、引用及材料后为true，不由收到材料或项目同名推导。 */
  verified: boolean };
export type DirectorData = EvidenceData | PremisesData | ArrangementData | AttributionData;
export type DirectorEnvelope = { version: 2; scope: DirectorScope; submissionId: string; author: string; data: DirectorData };
export type DirectorEntry = DirectorEnvelope & { id: string; savedAt: string;
  /** 保存时的合作展示名，仅用于历史阅读，绝不用于资源身份或归属判断。 */
  cooperationLabel?: string };
export const DIRECTOR_PREFIX = '【经营管理-v2:';
const fail = () => { throw new Error('director_record_invalid'); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const validDirectorId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const exact = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).sort().join() === [...keys].sort().join();
const string = (v: unknown, max = 1500, required = false) => { if (typeof v !== 'string' || v.length > max || required && !v.trim()) fail(); return (v as string).trim(); };
const date = (v: unknown, nullable = true): string | null => {
  if (nullable && v === null) return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) fail();
  return v as string;
};
export function validateCooperationRef(v: unknown): CooperationRef {
  if (!object(v) || !validDirectorId(v.recordId) || !['opportunity', 'project'].includes(String(v.kind)) || !exact(v, v.kind === 'opportunity' ? ['kind', 'recordId'] : v.originKey === undefined ? ['kind', 'recordId', 'sourceId'] : ['kind', 'recordId', 'sourceId', 'originKey'])
    || v.kind === 'project' && (!validDirectorId(v.sourceId) || v.originKey !== undefined && !validDirectorId(v.originKey))) fail();
  return v as CooperationRef;
}
export function validateDirectorScope(v: unknown): DirectorScope {
  if (!object(v) || !exact(v, ['recordId', 'cooperation']) || !validDirectorId(v.recordId)) return fail();
  return { recordId: v.recordId as string, cooperation: v.cooperation === null ? null : validateCooperationRef(v.cooperation) };
}
export function directorScopeKey(scope: DirectorScope) {
  const c = scope.cooperation;
  return JSON.stringify([scope.recordId, c?.kind ?? 'account', c?.kind === 'project' ? c.sourceId : '', c?.kind === 'project' ? c.originKey ?? '' : '', c?.recordId ?? '']);
}
function premises(v: unknown, max = 1500): PremisesData['values'] {
  if (!object(v) || Object.keys(v).some(k => !Object.hasOwn(premiseLabels, k))) fail();
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, value]) => [k, string(value, max)]));
}
function basis(v: unknown): DirectorBasis {
  if (!object(v) || !exact(v, Object.hasOwn(v, 'ownerRef') ? ['premises', 'evidence', 'ownerRef'] : ['premises', 'evidence']) || v.ownerRef !== undefined && v.ownerRef !== null && !validDirectorId(v.ownerRef) || !Array.isArray(v.evidence) || v.evidence.length > 500) fail();
  const items = (v as { evidence: unknown[] }).evidence.map(item => {
    if (!object(item) || !exact(item, ['id', 'digest']) || !validDirectorId(item.id) || typeof item.digest !== 'string' || !/^[a-f0-9]{64}$/.test(item.digest)) fail();
    return item as { id: string; digest: string };
  });
  if (new Set(items.map(i => i.id)).size !== items.length) fail();
  const raw = v as Record<string, unknown>;
  return { premises: premises(raw.premises, 4096), evidence: items, ...(Object.hasOwn(raw, 'ownerRef') ? { ownerRef: raw.ownerRef as string | null } : {}) };
}
export function validateDirectorData(v: unknown): DirectorData {
  if (!object(v)) return fail();
  if (v.kind === 'premises') {
    if (!exact(v, ['kind', 'values'])) fail();
    return { kind: 'premises', values: premises(v.values) };
  }
  if (v.kind === 'evidence') {
    if (!exact(v, ['kind', 'dimension', 'text', 'status', 'who', 'date', 'period', 'evidence']) || !Object.hasOwn(evidenceLabels, String(v.dimension)) || !['draft', 'observed', 'confirmed'].includes(String(v.status)) || v.dimension === 'standard' && v.status === 'observed') fail();
    const occurred = date(v.date), happened = v.status !== 'draft';
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
    if (happened && (!occurred || occurred > today)) fail();
    return { kind: 'evidence', dimension: v.dimension as EvidenceData['dimension'], status: v.status as EvidenceData['status'], text: string(v.text, 2500, true), who: string(v.who, 200, happened), date: occurred, period: string(v.period, 800, happened), evidence: string(v.evidence, 2000, happened) };
  }
  if (v.kind === 'arrangement') {
    if (!exact(v, ['kind', 'decision', 'conclusion', 'support', 'next', 'due', 'exceptions', 'basis']) || !Object.hasOwn(reviewDecisions, String(v.decision))) fail();
    return { kind: 'arrangement', decision: v.decision as ArrangementData['decision'], conclusion: string(v.conclusion, 4000, true), support: string(v.support), next: string(v.next, 1500, true), due: date(v.due), exceptions: string(v.exceptions), basis: basis(v.basis) };
  }
  if (v.kind === 'attribution') {
    if (!exact(v, ['kind', 'subject', 'owner', 'needs', 'next', 'due', 'reference', 'evidence', 'status', 'target', 'verified']) || !['waiting', 'materials', 'verified'].includes(String(v.status)) || typeof v.verified !== 'boolean') fail();
    const checked = v.status === 'verified';
    if (checked && (!v.verified || !v.target) || !checked && (v.verified || v.target !== null)) fail();
    return { kind: 'attribution', subject: string(v.subject, 800, true), owner: string(v.owner, 200, true), needs: string(v.needs, 1500, true), next: string(v.next, 1500, true), due: date(v.due, false)!, status: v.status as AttributionData['status'], reference: string(v.reference, 800, v.status !== 'waiting'), evidence: string(v.evidence, 2000, v.status !== 'waiting'), target: checked ? validateCooperationRef(v.target) : null, verified: checked };
  }
  return fail();
}
export function evidenceEntries(entries: DirectorEntry[], scope: DirectorScope) {
  return entries.filter(e => directorScopeKey(e.scope) === directorScopeKey(scope) && e.data.kind === 'evidence') as (DirectorEntry & { data: EvidenceData })[];
}
export function valueState(records: EvidenceData[]) {
  const latest = (dimension: EvidenceData['dimension']) => records.find(r => r.dimension === dimension && r.status !== 'draft');
  const proposal = records.find((r, index) => r.dimension === 'standard' && r.status === 'draft' && !records.slice(0, index).some(newer => newer.dimension === 'standard' && newer.status === 'confirmed' && newer.text.trim() === r.text.trim() && (!r.period.trim() || newer.period.trim() === r.period.trim())));
  return { standard: latest('standard'), proposal, result: latest('result'), quality: latest('quality'), experience: latest('experience'), closing: latest('closing') };
}
export function currentPremises(entries: DirectorEntry[], scope: DirectorScope, nativeValues: PremisesData['values'] = {}): PremisesData['values'] {
  const customer = entries.find(e => e.scope.recordId === scope.recordId && e.scope.cooperation === null && e.data.kind === 'premises')?.data;
  const cooperation = entries.find(e => directorScopeKey(e.scope) === directorScopeKey(scope) && e.scope.cooperation !== null && e.data.kind === 'premises')?.data;
  return { ...(customer?.kind === 'premises' ? customer.values : {}), ...nativeValues, ...(cooperation?.kind === 'premises' ? cooperation.values : {}) };
}
async function digest(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export async function directorBasis(entries: DirectorEntry[], scope: DirectorScope, nativeValues: PremisesData['values'] = {}, ownerRef?: string | null): Promise<DirectorBasis> {
  return { premises: currentPremises(entries, scope, nativeValues), evidence: await Promise.all(evidenceEntries(entries, scope).map(async entry => ({ id: entry.id, digest: await digest(entry.data) }))), ...(ownerRef === undefined ? {} : { ownerRef }) };
}
export async function evidenceDelta(previous: DirectorBasis, current: DirectorEntry[]) {
  const changed: DirectorEntry[] = [];
  for (const entry of current.filter(e => e.data.kind === 'evidence')) {
    const hash = await digest(entry.data);
    if (!previous.evidence.some(v => v.id === entry.id && v.digest === hash)) changed.push(entry);
  }
  return changed;
}
export function recordLabel(data: DirectorData) {
  return data.kind === 'evidence' ? evidenceLabels[data.dimension] : data.kind === 'arrangement' ? '管理安排' : data.kind === 'attribution' ? '合作归属核验' : '经营前提补充';
}
/** 可读正文与显式回查数据同时保存；原生编辑破坏一致性后不再投影为App确认。 */
export function directorContent(envelope: DirectorEnvelope) {
  envelope = { ...envelope, scope: validateDirectorScope(envelope.scope), data: validateDirectorData(envelope.data) };
  const d = envelope.data;
  const body = d.kind === 'evidence' ? `${d.text}\n\n性质：${d.status === 'confirmed' ? '已记录客户认可' : d.status === 'observed' ? '实际观察或反馈' : '待讨论草稿'}\n\n参与人：${d.who || '未填写'}\n\n发生日期：${d.date ?? '未填写'}\n\n范围/期间：${d.period || '未填写'}\n\n可回查依据：${d.evidence || '未填写'}`
    : d.kind === 'arrangement' ? `${d.conclusion}\n\n客户总体安排：${reviewDecisions[d.decision]}\n\n支持决定与上限：${d.support || '未填写'}\n\n既有义务与例外：${d.exceptions || '未填写'}\n\n下一次行动或对话：${d.next}\n\n我方计划复查：${d.due ?? '未填写'}`
    : d.kind === 'attribution' ? `${d.subject}\n\n核验责任：${d.owner}\n\n需取得资料：${d.needs}\n\n核验进展：${d.status}\n\n实际引用：${d.reference || '尚未取得'}\n\n材料：${d.evidence || '尚未取得'}\n\n下一次行动：${d.next}\n\n我方计划复查：${d.due}`
    : Object.entries(d.values).map(([key, value]) => `${premiseLabels[key as PremiseKey]}：${value || '已清空，待核对'}`).join('\n\n');
  const content = `# 客户经营管理记录 · ${recordLabel(d)}\n\n记录人：${envelope.author}\n\n${body}\n\n## 回查数据（保留归属与历史依据）\n\`\`\`json\n${JSON.stringify(envelope)}\n\`\`\``;
  if (content.length > 48000) throw new Error('director_record_too_large');
  return content;
}
export function parseDirectorContent(content: string): DirectorEnvelope | null {
  if (!content.startsWith('# 客户经营管理记录 · ') || content.length > 48000) return null;
  try {
    const json = content.slice(content.lastIndexOf('\n```json\n') + 9, -4), raw: unknown = JSON.parse(json);
    if (!object(raw) || !exact(raw, ['version', 'scope', 'submissionId', 'author', 'data']) || raw.version !== 2 || typeof raw.submissionId !== 'string' || !/^[a-f0-9-]{36}$/.test(raw.submissionId)) return null;
    const envelope: DirectorEnvelope = { version: 2, scope: validateDirectorScope(raw.scope), submissionId: raw.submissionId, author: string(raw.author, 200, true), data: validateDirectorData(raw.data) };
    return directorContent(envelope) === content ? envelope : null;
  } catch { return null; }
}
