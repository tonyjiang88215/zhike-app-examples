import { compareQuotes } from './comparison.js';
import type { QuoteSnapshot, QuoteLine } from './quote.js';

/** 保存版本用真实Record ID；工作内容用内容指纹标识，不是可保存版本。 */
export type VersionReference = { id: string; label: string; savedAt?: string; opportunityId: string; customerId?: string };
export type QuoteDifference = { id: string; path: string; label: string; before: string; after: string };
/** 模型仅解释已有差异，不得改写事实、金额与差异身份。 */
export type DifferenceInsight = { changeId: string; importance: 'important' | 'normal'; reason: string };
export type VersionComparison = { kind: 'comparison'; left: VersionReference; right: VersionReference; currency: 'CNY' | 'USD'; leftTotalCents: string; rightTotalCents: string; deltaCents: string | null; reasons: string[]; changes: QuoteDifference[]; insights: DifferenceInsight[]; source?: SentRecord };
const labels: Record<string,string> = { name:'名称',description:'规格与范围',unit:'单位',quantity:'数量',price:'单价',discount:'优惠（%）',kind:'计价类型',included:'计入报价',minimum:'起订量',threshold:'首档上限',abovePrice:'超档单价',percent:'比例（%）',start:'开始日期',billing:'结算方式',quota:'服务额度',overage:'超量规则',renewal:'续约安排',basis:'工作量依据',outcome:'交付成果',acceptance:'验收依据',tier:'档价条件' };
function display(value: unknown): string {
  if(value === undefined || value === '') return '未填写';
  if(typeof value === 'string') return ({monthly:'按月',quarterly:'按季',annual:'按年',prepaid:'全期预付',once:'一次性',tier:'档价',effort:'人天工作量',fixed:'固定成果',quantity:'数量'} as Record<string,string>)[value] ?? value;
  if(typeof value === 'boolean') return value ? '是' : '否';
  if(Array.isArray(value)) return value.map(display).join('；\n');
  if(value && typeof value === 'object') return Object.entries(value).filter(([key])=>!['id','lineId','catalogItemId'].includes(key)).map(([key,item])=>`${labels[key] ?? key}：${display(item)}`).join('；');
  return String(value);
}
export function compareQuoteVersions(current: QuoteSnapshot, baseline: QuoteSnapshot, left: VersionReference, right: VersionReference, sameLineage: boolean): VersionComparison {
  const context = (ref: VersionReference) => ({ opportunityId: ref.opportunityId, customerId: ref.customerId });
  const pairing = compareQuotes(current, baseline, context(left), context(right));
  const changes: QuoteDifference[] = [];
  const add = (path: string, label: string, before: unknown, after: unknown) => { if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ id: `diff-${changes.length + 1}`, path, label, before: display(before), after: display(after) }); };
  const terms = { title: '报价名称', validUntil: '有效期', tax: '税率', months: '月费计费月数', volumeMode: '档价口径', payments: '付款安排', delivery: '交付安排', deliverables: '交付成果', acceptance: '验收依据', exclusions: '范围外工作', warranty: '质保与服务', note: '对客条款', internalNote: '内部备注（不对客）', serviceContract: '服务合同', projectItems: '项目成果与验收' } as const;
  const duration = (snapshot: QuoteSnapshot) => snapshot.input.lines.some(line => line.included && line.kind === 'monthly') ? snapshot.input.months : '不适用（无月费明细）';
  for (const [key, label] of Object.entries(terms)) add(key, label, key === 'months' ? duration(baseline) : baseline.input[key as keyof typeof terms], key === 'months' ? duration(current) : current.input[key as keyof typeof terms]);
  const fields: Partial<Record<keyof QuoteLine, string>> = { name: '名称', description: '规格与服务范围', unit: '单位', quantity: '数量', price: '单价', discount: '优惠', kind: '计价方式', included: '是否计入', tier: '档价条件' };
  const used = new Set<string>();
  for (const line of current.input.lines) {
    const old = sameLineage ? baseline.input.lines.find(other => other.id === line.id) : pairing.rows.find(row => row.current?.id === line.id)?.baseline;
    if (!old) { add(`line.${line.id}.added`, `${line.name} · 新增明细`, undefined, line); continue; }
    used.add(old.id);
    for (const [key, label] of Object.entries(fields)) add(`line.${line.id}.${key}`, `${line.name} · ${label}`, old[key as keyof QuoteLine], line[key as keyof QuoteLine]);
  }
  for (const old of baseline.input.lines) if (!used.has(old.id)) add(`line.${old.id}.removed`, `${old.name} · 移除明细`, old, undefined);
  return { kind: 'comparison', left: structuredClone(left), right: structuredClone(right), currency: current.input.currency, leftTotalCents: current.totals.total, rightTotalCents: baseline.totals.total, deltaCents: pairing.comparable ? String(BigInt(current.totals.total) - BigInt(baseline.totals.total)) : null, reasons: pairing.reasons, changes, insights: [] };
}
export function withInsights(report: VersionComparison, value: unknown): VersionComparison {
  if (!Array.isArray(value) || value.length > report.changes.length) throw new Error('重要差异解读格式不正确。');
  const ids = new Set<string>();
  const insights = value.map(item => {
    if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['changeId', 'importance', 'reason'].includes(key)) || !report.changes.some(change => change.id === item.changeId) || ids.has(item.changeId) || !['important', 'normal'].includes(item.importance) || typeof item.reason !== 'string' || !item.reason.trim() || item.reason.length > 800) throw new Error('解读必须关联本次真实差异，不能添加差异或重复来源。');
    ids.add(item.changeId); return { ...item } as DifferenceInsight;
  });
  return { ...report, insights };
}
export type SentDetails = { recordId: string; recipient: string; channel: '微信' | '企业微信' | '邮件' | '线下' | '其他'; occurredOn: string; /** 只表达用户明确提供的时间精度，不补造时刻。 */ period: 'day' | 'morning' | 'afternoon' | 'evening' };
export type SentRecord = SentDetails & { id: string; status: 'active' | 'void'; source: 'user_confirmed'; confirmedAt: string; confirmedBy: string; versionLabel: string; voidedAt?: string; voidedBy?: string };
export function shanghaiToday(now = new Date()): string { return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10); }
export function sentDetails(value: unknown, version: VersionReference, today = shanghaiToday()): SentDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['recordId', 'recipient', 'channel', 'occurredOn', 'period'].includes(key))) throw new Error('发送登记字段不正确。');
  const row = value as SentDetails;
  if (row.recordId !== version.id || !version.savedAt || typeof row.recipient !== 'string' || !row.recipient.trim() || row.recipient.length > 160 || !['微信', '企业微信', '邮件', '线下', '其他'].includes(row.channel) || !['day', 'morning', 'afternoon', 'evening'].includes(row.period)) throw new Error('请核对确切的已保存版本、收件人、渠道和日期。');
  if (typeof row.occurredOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.occurredOn) || !Number.isFinite(Date.parse(row.occurredOn)) || new Date(row.occurredOn).toISOString().slice(0, 10) !== row.occurredOn || row.occurredOn > today || row.occurredOn < shanghaiToday(new Date(version.savedAt))) throw new Error('发送日期须有效、不晚于今天，且不早于版本保存日期。');
  return { ...row, recipient: row.recipient.trim() };
}
export function latestSent(records: SentRecord[], recipient?: string) {
  const active = records.filter(row => row.status === 'active' && (!recipient || row.recipient === recipient));
  if (!active.length) return { kind: 'missing' as const, items: [] };
  const date = active.map(row => row.occurredOn).sort().at(-1)!;
  const sameDay = active.filter(row => row.occurredOn === date);
  const order = { morning: 1, afternoon: 2, evening: 3, day: 0 };
  const latest = sameDay.some(row => row.period === 'day') ? sameDay : sameDay.filter(row => order[row.period] === Math.max(...sameDay.map(item => order[item.period])));
  return { kind: new Set(latest.map(row => row.recordId)).size > 1 ? 'ambiguous' as const : 'found' as const, items: latest };
}
