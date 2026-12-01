import type { QuoteSuggestion } from '../domain/assistant.js';
import type { QuoteInput } from '../domain/quote.js';
import type { QuoteCatalog } from '../domain/catalog.js';

/** 只投影明确的问题，不把通过项、未检查字段或默认条款推断成新结论。 */
export function reviewAttention(patch: QuoteSuggestion): { label: string; detail: string; status: 'conflict' | 'pending' }[] {
  const checks = patch.checks ?? [], seen = new Set<string>();
  // 兼容模型用精确空值词表达没有问题；不按关键词过滤真实问题或冲突。
  const empty = (text: string) => /^(无|暂无|无待确认事项|暂无待确认事项|无需确认|无不确定性)[。.!！\s]*$/.test(text.trim());
  return [
    ...checks.filter(check => check.status === 'conflict').map(check => ({ label: check.label, detail: check.detail, status: 'conflict' as const })),
    ...checks.filter(check => check.status === 'pending').map(check => ({ label: check.label, detail: check.detail, status: 'pending' as const })),
    ...(patch.matches ?? []).filter(match => match.uncertainty.trim() && !empty(match.uncertainty)).map(match => ({ label: '', detail: match.uncertainty, status: 'pending' as const })),
    ...(patch.questions ?? []).filter(text => !empty(text)).map(detail => ({ label: '', detail, status: 'pending' as const })),
  ].filter(item => { const key = item.detail.trim(); if (seen.has(key)) return false; seen.add(key); return true; });
}

/** 展示名称不改变来源身份；长ID先替换，避免子串遮盖。 */
export function evidenceText(input: QuoteInput, catalog: QuoteCatalog): (text: string) => string {
  const references = [...input.lines.map(line => [line.id, line.name] as const), ...catalog.items.map(item => [item.line.id, item.line.name] as const)].filter(([id]) => !!id).sort((a, b) => b[0].length - a[0].length);
  return text => references.reduce((value, [id, name]) => value.replaceAll(id, name), text);
}
