import { calculateDraftPricing, validateQuote, type QuoteInput, type QuoteLine } from '../domain/quote.js';
import { catalogLine, type QuoteCatalog } from '../domain/catalog.js';
import type { QuoteProposal } from '../domain/quote-proposals.js';

export const quoteTextFields = ['title', 'delivery', 'deliverables', 'acceptance', 'exclusions', 'warranty', 'note'] as const;
export type QuoteTextField = typeof quoteTextFields[number];
export type LineEditField = 'name' | 'description' | 'unit' | 'quantity' | 'price' | 'discount';
import type { QuoteAITarget } from '../domain/quote-revision.js';
export type { QuoteAIField, QuoteAITarget } from '../domain/quote-revision.js';
export type QuoteEdit = { kind: 'field'; lineId?: string; field: QuoteTextField | LineEditField; before: string; value: string }
  | { kind: 'remove'; lineId: string; before: string } | { kind: 'add'; catalogItemId: string };
export const sameQuoteTarget = (a?: QuoteAITarget, b?: QuoteAITarget) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

/** 在最新输入上合并单字段；不把行组件打开时的整份快照回写。 */
export function applyQuoteEdit(input: QuoteInput, edit: QuoteEdit, catalog: QuoteCatalog): QuoteInput {
  if (edit.kind === 'field' && edit.before.length > 4000) throw new Error('内容较长，请从完整编辑器继续修改；原文已保留。');
  let next: QuoteInput;
  if (edit.kind === 'add') {
    const item = catalog.items.find(item => item.line.id === edit.catalogItemId);
    if (!catalog.confirmed || !item || item.currency !== input.currency) throw new Error('目录未启用、项目已移除或币种不一致，请重新选择。');
    const line = catalogLine(item);
    next = { ...input, lines: [...input.lines, line], ...(input.projectItems ? { projectItems: [...input.projectItems, { lineId: line.id, basis: line.unit === '人天' ? 'effort' as const : 'quantity' as const, outcome: '', acceptance: '' }] } : {}) };
  } else if (edit.kind === 'remove') {
    const line = input.lines.find(line => line.id === edit.lineId);
    if (!line || JSON.stringify(line) !== edit.before) throw new Error('此明细已变化，请重新核对后删除。');
    next = { ...input, lines: input.lines.filter(line => line.id !== edit.lineId), ...(input.projectItems ? { projectItems: input.projectItems.filter(item => item.lineId !== edit.lineId) } : {}) };
  } else if (edit.lineId) {
    const line = input.lines.find(line => line.id === edit.lineId);
    if (!['name', 'description', 'unit', 'quantity', 'price', 'discount'].includes(edit.field)) throw new Error('明细字段不支持编辑。');
    if (!line || line[edit.field as LineEditField] !== edit.before) throw new Error('此字段已变化，输入已保留，请重新核对。');
    next = { ...input, lines: input.lines.map(line => line.id === edit.lineId ? { ...line, [edit.field]: edit.value } : line) };
  } else {
    if (!(quoteTextFields as readonly string[]).includes(edit.field)) throw new Error('报价字段不支持编辑。');
    if ((input[edit.field as QuoteTextField] ?? '') !== edit.before) throw new Error('此字段已变化，输入已保留，请重新核对。');
    const maximum = edit.field === 'title' ? 160 : ['deliverables', 'acceptance', 'exclusions'].includes(edit.field) ? 3000 : 20000;
    if (edit.value.length > maximum || edit.field === 'title' && !edit.value.trim()) throw new Error(`请填写有效内容，最多${maximum}字符。`);
    next = { ...input, [edit.field]: edit.value };
  }
  // 删除最后一项只形成空工作草稿；原正式保存仍要求有效明细。
  if (next.lines.length) { validateQuote(next, false); calculateDraftPricing(next); }
  return next;
}

export function assertLocalProposal(proposal: QuoteProposal, target: QuoteAITarget): void {
  if (target.kind === 'task') {
    if (proposal.initial || proposal.alternatives || proposal.companion) throw new Error('这次调整只处理当前报价，请从报价搭档单独讨论其他方案。');
    return;
  }
  const fields = Object.keys(proposal).filter(key => !['basis', 'facts', 'questions', 'matches', 'checks'].includes(key));
  const fail = () => { throw new Error('建议超出了本次选择范围，未提供采用；如需整体调整，请打开报价搭档。'); };
  if (target.kind === 'field') { if (fields.some(key => key !== target.field)) fail(); }
  else {
    if (fields.some(key => key !== 'changes')) fail();
    for (const change of proposal.changes ?? []) {
      if (target.kind === 'add' ? change.action !== 'add' : change.action === 'add' || change.lineId !== target.lineId) fail();
    }
  }
}
/** 有未决信息时保留整组建议等待回答，不把部分反馈当成已完整落实。 */
export function taskProposalPending(proposal: QuoteProposal): boolean {
  return !!proposal.questions?.length || !!proposal.checks?.some(check => check.status !== 'pass');
}
export function validQuoteAITarget(target: QuoteAITarget, input: QuoteInput): boolean {
  if (!target || !['line', 'field', 'add', 'task'].includes(target.kind)) return false;
  if (target.kind === 'task') return !target.anchor || ['line', 'field'].includes(target.anchor.kind) && validQuoteAITarget(target.anchor, input);
  return target.kind === 'add' || (target.kind === 'line' ? input.lines.some(line => line.id === target.lineId) : ['title', 'delivery', 'deliverables', 'acceptance', 'exclusions', 'note'].includes(target.field));
}
export function targetLabel(target: QuoteAITarget, input: QuoteInput): string {
  if (target.kind === 'task') return target.anchor ? targetLabel(target.anchor, input) : '客户反馈';
  if (target.kind === 'add') return '新增产品或服务';
  if (target.kind === 'line') return input.lines.find(line => line.id === target.lineId)?.name ?? '已移除的明细';
  return ({ title: '报价名称', delivery: '交付安排', deliverables: '交付成果', acceptance: '验收依据', exclusions: '范围外工作', note: '对客说明' })[target.field];
}
