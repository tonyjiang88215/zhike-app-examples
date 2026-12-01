import { validateSuggestion, hasQuoteChanges, type QuoteSuggestion } from './assistant.js';
import { validateAnalysis, type QuoteAnalysis } from './assistant-workspace.js';
import { jsonBytes } from './quote.js';
import { newQuote, presetLabels, type Preset } from './presets.js';
import { applySuggestion } from './assistant.js';
import type { QuoteInput } from './quote.js';
import type { QuoteCatalog } from './catalog.js';

/** 标签只用于比较导航，不等于修改正式报价名称。 */
export type Alternative = { name: string; reason: string; patch: QuoteSuggestion };
export type QuoteProposal = QuoteSuggestion & { initial?: { mode: Preset; currency: QuoteInput['currency']; patch: QuoteSuggestion }; alternatives?: Alternative[]; companion?: { name: string; mode: Preset; patch: QuoteSuggestion }; /** App生成的日期种子，模型输入不允许提供，采用时不重算“今天”。 */ preparedAt?: string };
/** 重试绑定原请求，而非重试时目录现价；已发布草稿不能被重新计价。 */
export async function proposalFingerprint(proposal: QuoteProposal): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(proposal)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
const analysisKeys = ['basis', 'facts', 'questions', 'matches', 'checks'];
export function validateProposal(raw: unknown, fromTool = false): QuoteProposal {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('方案格式不正确。');
  if ('initial' in raw) {
    const { initial, preparedAt, ...common } = raw as QuoteProposal;
    if (!common.basis || common.basis.quoteId || Object.keys(common).some(key => !analysisKeys.includes(key)) || !initial || Object.keys(initial).some(key => !['mode', 'currency', 'patch'].includes(key)) || !Object.hasOwn(presetLabels, initial.mode) || !['CNY', 'USD'].includes(initial.currency)) throw new Error('首次报价类型、币种或来源不正确。');
    validateAnalysis(common);
    if (jsonBytes(raw) > 48 * 1024 || preparedAt !== undefined && (!fromTool || typeof preparedAt !== 'string' || preparedAt.length > 30 || !Number.isFinite(Date.parse(preparedAt)))) throw new Error('首次候选种子或容量不正确。');
    if (!initial.patch || Object.keys(initial.patch).some(key => analysisKeys.includes(key))) throw new Error('首次候选不能嵌套身份或分析。');
    const { basis: _basis, ...patch } = validateSuggestion({ ...initial.patch, basis: common.basis });
    return { ...common, initial: { ...initial, patch }, ...(preparedAt ? { preparedAt } : {}) };
  }
  if ('companion' in raw) {
    const { companion, preparedAt, ...common } = raw as QuoteProposal;
    if (Object.keys(common).some(key => !analysisKeys.includes(key)) || !common.basis || !companion || Object.keys(companion).some(key => !['name', 'mode', 'patch'].includes(key)) || typeof companion.name !== 'string' || !companion.name.trim() || companion.name.length > 40 || !Object.hasOwn(presetLabels, companion.mode)) throw new Error('配套报价名称、类型或来源不正确。');
    validateAnalysis(common);
    if (jsonBytes(raw) > 48 * 1024 || preparedAt !== undefined && (!fromTool || typeof preparedAt !== 'string' || preparedAt.length > 30 || !Number.isFinite(Date.parse(preparedAt)))) throw new Error('配套报价种子或容量不正确。');
    if (!companion.patch || Object.keys(companion.patch).some(key => [...analysisKeys, 'title'].includes(key))) throw new Error('配套调整不能嵌套身份或改变外层名称。');
    const { basis: _basis, ...patch } = validateSuggestion({ ...companion.patch, basis: common.basis });
    return { ...common, companion: { ...companion, patch }, ...(preparedAt ? { preparedAt } : {}) };
  }
  if (!('alternatives' in raw)) return validateSuggestion(raw);
  const { alternatives, ...common } = raw as QuoteProposal;
  if (Object.keys(common).some(key => !analysisKeys.includes(key)) || !common.basis) throw new Error('替代方案不能混合单份调整，且必须使用同一版本依据。');
  validateAnalysis(common);
  if (jsonBytes(raw) > 48 * 1024) throw new Error('整批方案超过48 KiB，请精简后重新生成。');
  if (!Array.isArray(alternatives) || alternatives.length < 2 || alternatives.length > 3) throw new Error('替代方案须为2–3套。');
  const names = new Set<string>();
  return { ...common, alternatives: alternatives.map(item => {
    if (!item || typeof item !== 'object' || Object.keys(item).some(key => !['name', 'reason', 'patch'].includes(key)) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 40 || names.has(item.name.trim()) || typeof item.reason !== 'string' || !item.reason.trim() || item.reason.length > 300) throw new Error('方案名称或适用理由不正确。');
    names.add(item.name.trim());
    if (!item.patch || Object.keys(item.patch).some(key => analysisKeys.includes(key))) throw new Error('每套方案只提供调整，不能嵌套版本或分析。');
    const { basis: _basis, ...patch } = validateSuggestion({ ...item.patch, basis: common.basis });
    if (!hasQuoteChanges(patch)) throw new Error('替代方案须包含实际调整。');
    return { name: item.name.trim(), reason: item.reason, patch };
  }) };
}
export function companionInput(proposal: QuoteProposal, source: QuoteInput, catalog: QuoteCatalog, makeId: () => string): QuoteInput {
  if (!proposal.companion || !proposal.preparedAt) throw new Error('配套报价缺少已准备的日期，请重新生成。');
  const seed = { ...newQuote(proposal.companion.mode, new Date(proposal.preparedAt)), currency: source.currency, title: proposal.companion.name };
  const result = applySuggestion(seed, { ...proposal.companion.patch, basis: proposal.basis }, makeId, catalog);
  if (!result.lines.length) throw new Error('配套报价没有费用明细，请先确认选品与数量。');
  return result;
}
export function proposalChoices(proposal: QuoteProposal): Alternative[] {
  if (!proposal.alternatives) return [{ name: '本轮调整', reason: '', patch: proposal }];
  const { alternatives, ...common } = proposal;
  return alternatives.map(item => ({ ...item, patch: { ...common, ...item.patch } }));
}

export function initialInput(proposal: QuoteProposal, catalog: QuoteCatalog, makeId: () => string): QuoteInput {
  if (!proposal.initial || !proposal.preparedAt) throw new Error('首份报价缺少已准备的日期，请重新生成。');
  const seed = { ...newQuote(proposal.initial.mode, new Date(proposal.preparedAt)), currency: proposal.initial.currency };
  const result = applySuggestion(seed, { ...proposal.initial.patch, basis: proposal.basis }, makeId, catalog);
  if (!result.lines.some(line => line.included)) throw new Error('首次报价需要明确的产品或服务及数量。');
  // 模型漏填名称时只概括实际已选内容；不猜客户，不沿用计价类型的泛称。
  if (proposal.initial.patch.title === undefined) {
    const names = [...new Set(result.lines.filter(line => line.included).map(line => line.name.trim()).filter(Boolean))];
    const subject = Array.from(names[0] ?? '').slice(0, 40).join('');
    if (subject) result.title = `${subject}${names.length > 1 ? `等${names.length}项` : ''}报价`;
  }
  return result;
}
