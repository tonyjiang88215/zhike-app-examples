import { suggestionGroups, type QuoteSuggestion } from '../domain/assistant.js';
import type { QuoteInput } from '../domain/quote.js';

/** 消息中只承接可快速核对的小范围调整；复杂变更仍进入完整审阅。 */
export function canReviewInline(patch: QuoteSuggestion, input: QuoteInput): boolean {
  const groups = suggestionGroups(patch);
  if (!groups.length || groups.length > 2 || patch.lines || patch.months !== undefined || patch.serviceContract || (patch.changes?.length ?? 0) > 1) return false;
  if (patch.changes?.some(change => change.action !== 'update' || Object.keys(change).length > 5 || !input.lines.some(line => line.id === change.lineId && line.kind !== 'monthly'))) return false;
  const changedLine = patch.changes?.[0];
  const beforeLine = changedLine?.action === 'update' ? input.lines.find(line => line.id === changedLine.lineId) : undefined;
  const beforeSize = changedLine && beforeLine ? Object.keys(changedLine).filter(key => !['action', 'lineId'].includes(key)).reduce((size, key) => size + String(beforeLine[key as keyof typeof beforeLine] ?? '').length, 0) : 0;
  const analysisSize = (patch.questions?.[0]?.length ?? 0) + (patch.checks?.find(check => check.status !== 'pass')?.label.length ?? 0);
  const fields = groups.filter(key => key !== 'pricing');
  return beforeSize + analysisSize + fields.reduce((size, key) => size + String(patch[key as keyof QuoteSuggestion] ?? '').length + String(input[key as keyof QuoteInput] ?? '').length, 0) + (patch.changes?.reduce((size, change) => size + JSON.stringify(change).length, 0) ?? 0) <= 500;
}
