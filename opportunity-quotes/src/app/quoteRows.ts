import { budgets, type QuoteInput } from '../domain/quote.js';

export type RowEdit = { kind: 'copy' | 'remove' } | { kind: 'include'; value: boolean } | { kind: 'discount'; value: string };
/** 只处理本 App 的输入副本，保留半输入和来源；不执行保存或重新计价。 */
export function editQuoteRows(input: QuoteInput, ids: readonly string[], action: RowEdit): QuoteInput {
  const selected = new Set(ids);
  if (!selected.size || [...selected].some(id => !input.lines.some(line => line.id === id))) throw new Error('所选明细已变化，请重新选择。');
  if (action.kind === 'discount' && (!/^\d{1,3}(\.\d{1,4})?$/.test(action.value) || Number(action.value) > 100)) throw new Error('优惠须为0至100之间的百分比，最多4位小数。');
  if (action.kind === 'copy' && input.lines.length + selected.size > budgets.lines) throw new Error(`报价最多${budgets.lines}条明细，请减少复制数量。`);
  const next = structuredClone(input);
  if (action.kind === 'remove') { next.lines = next.lines.filter(line => !selected.has(line.id)); if (next.projectItems) next.projectItems = next.projectItems.filter(item => !selected.has(item.lineId)); }
  else if (action.kind === 'copy') {
    next.lines = next.lines.flatMap(line => {
      if (!selected.has(line.id)) return [line];
      const copy = { ...structuredClone(line), id: `line_${crypto.randomUUID().replaceAll('-', '')}` };
      const project = next.projectItems?.find(item => item.lineId === line.id);
      if (project) next.projectItems!.push({ ...project, lineId: copy.id });
      return [line, copy];
    });
  } else for (const line of next.lines) if (selected.has(line.id)) { if (action.kind === 'discount') line.discount = action.value; else if (action.kind === 'include') line.included = action.value; }
  return next;
}
