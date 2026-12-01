import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { applySuggestion, hasQuoteChanges, quoteDraftVersion } from '../../domain/assistant.js';
import { validateProposal, proposalChoices, companionInput, initialInput, type QuoteProposal } from '../../domain/quote-proposals.js';
import { preparationHash, type QuotePreparation } from '../../domain/preparation.js';
import { calculateDraftPricing, formatMoney, type QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { quoteInputRevision } from '../quoteAssistantContext.js';
import inlineStyles from '../task-view.css?inline';
import { quoteSuggestionStyles } from './quoteSuggestionStyles.js';
import { QuoteCheckResult } from './QuoteCheckResult.js';

const fieldLabels = [
  ['title', '方案名称'], ['tax', '税率（%）'], ['delivery', '交付安排'],
  ['note', '对客条款'], ['deliverables', '交付成果'], ['acceptance', '验收依据'], ['exclusions', '不包含的服务与费用'],
] as const;

export const QuoteSuggestionContext = createContext<{
  input: QuoteInput; versionKey: string; quoteId: string; catalog: QuoteCatalog; catalogRevision: number;
  preparation?: QuotePreparation | null;
  inlineReview?: { toolCallId: string; content: ReactNode };
  onResult(view: ToolResultView): Promise<void>;
  disabled: boolean; dismissed: ReadonlySet<string>; onReview(view: ToolResultView): Promise<void>;
} | null>(null);
/** 当前轻量候选复用原审阅状态；历史与复杂结果保留完整审阅入口。 */
export function QuoteSuggestionResult(view: ToolResultView) {
  const editor = useContext(QuoteSuggestionContext);
  const [versions, setVersions] = useState({ revision: '', draftVersion: '' }), [notice, setNotice] = useState('');
  const action = useRef<() => Promise<void>>(async () => {}); action.current = async () => {};
  const review = useCallback(() => action.current(), [view.messageId, view.toolCallId]);
  const input = editor?.input;
  const receive = editor?.onResult;
  useEffect(() => { if (!view.readOnly) void receive?.(view); }, [receive, view.toolCallId, view.readOnly]);
  useEffect(() => {
    let active = true; setVersions({ revision: '', draftVersion: '' });
    if (input) void Promise.all([quoteInputRevision(input), editor?.preparation ? preparationHash({ scenario: editor.preparation.scenario, revision: editor.preparation.revision }) : quoteDraftVersion(input)]).then(([revision, draftVersion]) => { if (active) setVersions({ revision, draftVersion }); });
    return () => { active = false; };
  }, [input, editor?.preparation?.revision]);
  if (!editor || !input || editor.dismissed.has(view.toolCallId)) return null;
  const context = view.turnContext && typeof view.turnContext === 'object' && !Array.isArray(view.turnContext) ? view.turnContext : {};
  let proposal: QuoteProposal | undefined, total = '', invalid = '';
  try {
    proposal = validateProposal(view.result, true);
    if (proposal.initial) { const initial = initialInput(proposal, editor.catalog, () => `preview-${crypto.randomUUID()}`); total = formatMoney(calculateDraftPricing(initial).total, initial.currency); }
    else if (proposal.companion) total = formatMoney(calculateDraftPricing(companionInput(proposal, input, editor.catalog, () => `preview-${crypto.randomUUID()}`)).total, input.currency);
    else if (proposal.alternatives) for (const choice of proposalChoices(proposal)) applySuggestion(input, choice.patch, () => `preview-${crypto.randomUUID()}`, editor.catalog);
    else if (hasQuoteChanges(proposal)) total = formatMoney(calculateDraftPricing(applySuggestion(input, proposal, () => `preview-${crypto.randomUUID()}`, editor.catalog)).total, input.currency);
  } catch (cause) { invalid = cause instanceof Error ? cause.message : '建议无法按当前格式展示。'; }
  const basis = proposal?.basis;
  const sourceChanged = !editor.preparation && (context.quoteId ?? '') === editor.quoteId && context.versionKey !== editor.versionKey;
  const stale = sourceChanged || (basis
    ? basis.scenario !== (editor.preparation?.scenario ?? context.scenario) || (basis.quoteId ?? '') !== editor.quoteId || basis.draftVersion !== versions.draftVersion || basis.catalogRevision !== editor.catalogRevision
    : !!editor.quoteId || context.kind !== 'quote-editor' || (context.quoteId ?? '') !== editor.quoteId || context.revision !== versions.revision || !versions.revision);
  const fields = fieldLabels.filter(([key]) => proposal?.[key] !== undefined);
  const lineCount = (proposal?.lines?.length ?? 0) + (proposal?.changes?.length ?? 0);
  const summary = proposal?.initial ? '首份报价候选，采用后才建立工作草稿' : proposal?.alternatives ? `${proposal.alternatives.length} 套替代候选，分别审阅` : proposal?.companion ? '新增配套报价，确认后创建草稿' : [fields.length ? `更新 ${fields.length} 项内容` : '', lineCount ? `${lineCount} 项明细调整` : '', proposal?.questions?.length ? `${proposal.questions.length} 项待确认` : ''].filter(Boolean).join(' · ');
  const unavailable = Boolean(invalid) || stale || view.readOnly;
  const stateLabel = invalid ? '无法使用' : view.readOnly ? '仅供查看' : !versions.revision ? '核对中' : stale ? '已失效' : '待确认';
  const status = invalid || (view.readOnly ? '此会话仅供查看，请新建对话生成建议。' : stale ? versions.revision ? '报价或目录已修改，请重新生成建议。' : '正在核对当前报价…' : '');
  action.current = async () => {
    try {
      if (editor.disabled || unavailable || view.readOnly) return;
      await editor.onReview(view);
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : '建议暂时无法打开'); }
  };
  if (proposal && !invalid && !hasQuoteChanges(proposal)) return <QuoteCheckResult patch={proposal} input={input} catalog={editor.catalog} stale={stale} readOnly={view.readOnly} disabled={editor.disabled}/>;
  if (editor.inlineReview?.toolCallId === view.toolCallId && !unavailable) return <NativeDOM label="消息内报价调整" styles={inlineStyles}><div className="task-inline-review">{editor.inlineReview.content}</div></NativeDOM>;
  const title = proposal?.initial ? '首份报价建议' : proposal?.companion ? `配套报价 · ${proposal.companion.name}` : proposal?.alternatives ? '替代报价建议' : proposal && hasQuoteChanges(proposal) ? '报价调整' : '报价检查';
  const conflicts = proposal?.checks?.filter(check => check.status === 'conflict').length ?? 0;
  const pending = proposal?.checks?.filter(check => check.status === 'pending').length ?? 0;
  return <NativeDOM label="报价填写建议" styles={quoteSuggestionStyles}>
    <article className="quote-result" aria-label="待确认的报价建议">
      <strong>{title}</strong>
      <p>{summary || '需求、目录与范围核对结果'}</p>
      {total && !unavailable && <p className="result-amount"><span>建议含税</span><strong>{total}</strong></p>}
      {(conflicts > 0 || pending > 0) && <p className="result-attention">{[conflicts ? `${conflicts}项冲突` : '', pending ? '有待确认事项' : ''].filter(Boolean).join(' · ')}</p>}
      {unavailable && <p role="status" className="result-status">{stateLabel} · {status}</p>}
      {notice && <p role="alert">{notice}</p>}
      <button type="button" disabled={editor.disabled || unavailable} onClick={review}>{proposal && hasQuoteChanges(proposal) && !proposal.initial && !proposal.companion && !proposal.alternatives ? '核对本次修改' : '查看详情'}</button>
    </article>
  </NativeDOM>;
}
