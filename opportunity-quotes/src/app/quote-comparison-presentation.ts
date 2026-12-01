import type { QuoteDifference } from '../domain/quote-history.js';

/** 首层优先核对影响交易条件的变化，名称调整留在完整比较页。 */
export function comparisonHighlights(changes: readonly QuoteDifference[]): QuoteDifference[] {
  const priority = (path: string) => /\.(price|quantity|discount|tier|included|added|removed)$/.test(path) ? 0
    : /^(tax|payments|months|serviceContract)$/.test(path) ? 1
    : path === 'title' ? 3 : 2;
  return changes.map((change, index) => ({ change, index }))
    .sort((a, b) => priority(a.change.path) - priority(b.change.path) || a.index - b.index)
    .slice(0, 2).map(({ change }) => change);
}

/** 拆开本App生成的显示标签与已保存时间，不把版本ID当作面向用户的版本名称。 */
export function comparisonVersion(reference: import('../domain/quote-history.js').VersionReference) {
  const time = reference.savedAt ? Date.parse(reference.savedAt) : NaN;
  const savedAt = Number.isFinite(time) ? new Date(time + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '';
  const suffix = savedAt ? ` · ${savedAt} · 版本${reference.id.slice(-6)}` : '';
  return { name: suffix && reference.label.endsWith(suffix) ? reference.label.slice(0, -suffix.length) : reference.label, savedAt };
}
