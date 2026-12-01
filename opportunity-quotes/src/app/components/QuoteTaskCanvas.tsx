import { type ReactNode } from 'react';
import { useQuoteAIBlock } from './QuoteInlineAI.js';
import { EditableQuoteField } from './EditableQuoteField.js';
import { QuoteCanvasLine, type CanvasEditing } from './QuoteCanvasLine.js';
import { QuoteCanvasTerms } from './QuoteCanvasTerms.js';
import { QuoteCanvasAdd } from './QuoteCanvasAdd.js';
import type { QuoteProposal } from '../../domain/quote-proposals.js';
import { QuoteReviewAttention } from './QuoteReviewAttention.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { calculateDraftPricing, formatMoney, type QuoteInput } from '../../domain/quote.js';
import { QuoteChangeText } from './QuoteChangeText.js';
import { QuotePricingSummary } from './QuotePricingSummary.js';
import styles from '../task-view.css?inline';
import proposalStyles from '../ai-proposal.css?inline';

/** 工作结果与编辑器分开呈现；review 仅为候选展示，客户件和保存始终读取 input。 */
export function QuoteTaskCanvas({ review, input, candidate, original, proposal, initialReview, disabled, onReference, referenceDisabled = false, editing, catalog, draftStatus, saved = false }: { review?: QuoteInput; editing?: CanvasEditing; catalog?: QuoteCatalog; draftStatus?: ReactNode; saved?: boolean; onReference?(id: string): Promise<void>; referenceDisabled?: boolean; input?: QuoteInput; candidate: boolean; original?: QuoteInput; proposal?: ReactNode; initialReview?: { patch: QuoteProposal; input: QuoteInput; stale: boolean }; disabled: boolean }) {
  const ai = useQuoteAIBlock({ target: { kind: 'task' }, label: '客户反馈', disabled, editing: editing?.change ? editing : undefined });
  let pricing: ReturnType<typeof calculateDraftPricing> | undefined;
  try { if (input) { pricing = calculateDraftPricing(input); } } catch { /* 未完成输入保留，不把旧总额当成新结果。 */ }
  let originalAmount = ''; try { if (original?.lines.length) originalAmount = formatMoney(calculateDraftPricing(original).total, original.currency); } catch { /* 原草稿半输入也不能伪报有效金额。 */ }
  let reviewPricing: ReturnType<typeof calculateDraftPricing> | undefined;
  try { if (review) reviewPricing = calculateDraftPricing(review); } catch { /* 不用旧金额代替无法核价的建议。 */ }
  const addedLines = review?.lines.filter(line => !input?.lines.some(before => before.id === line.id)) ?? [];
  return <NativeDOM label="当前报价结果" styles={styles + proposalStyles}><section className={`task-canvas${candidate ? ' is-candidate' : ''}`}>
    {input ? <header className="task-quote-head"><div><h2 className="quote-ai-anchor">{ai.handle}{review && review.title !== input.title ? <QuoteChangeText before={input.title} after={review.title}/> : editing?.change ? <EditableQuoteField label="报价名称" value={input.title} disabled={disabled} pending={editing.pending} commit={(value, before) => editing.change?.({ kind: 'field', field: 'title', before, value })}/> : input.title || '当前报价'}</h2><div className="quote-document-status"><p>{candidate ? '待采用' : review ? '当前工作报价 · 正在核对本轮建议' : saved ? '已保存版本' : '工作草稿 · 尚未正式保存'}{candidate && originalAmount ? ` · 原草稿 ${originalAmount}` : ''}</p><span>{input.lines.length} 项 · {input.currency}</span>{(!saved || review || candidate) && draftStatus}</div></div><div className="task-quote-amount"><span>含税金额</span><strong aria-label={candidate ? '完整候选含税金额' : '当前报价含税金额'}>{pricing ? formatMoney(pricing.total, input.currency) : '待核价'}</strong>{reviewPricing && <div className="quote-review-total" aria-label="本轮建议含税金额">{pricing?.total === reviewPricing.total ? '本轮建议 · 金额不变' : `建议 ${formatMoney(reviewPricing.total, input.currency)}`}</div>}</div></header> : !proposal ? <div className="task-empty"><h2>从客户需求开始</h2><p>描述客户需要什么，或添加需求资料。先确认关键条件，再形成可核对的报价。</p></div> : null}
    {ai.panel}{proposal}
    {input && <>{review && <p className="quote-review-legend">本轮建议尚未采用 · <span className="quote-diff-remove">划线为移除</span> · <span className="quote-diff-add">下划线为新增</span></p>}<table className="task-lines" aria-label="当前报价完整明细"><thead><tr><th scope="col">产品 / 服务</th><th scope="col">数量</th><th scope="col">未税单价</th><th scope="col">优惠</th><th scope="col">未税净额</th></tr></thead>{input.lines.map((line, index) => { const proposed = review?.lines.find(item => item.id === line.id); return <QuoteCanvasLine key={line.id} line={line} proposed={proposed} reviewState={review ? !proposed ? 'remove' : (['name', 'description', 'quantity', 'price', 'discount', 'unit', 'included'] as const).some(key => proposed[key] !== line[key]) ? 'update' : undefined : undefined} proposedAmount={reviewPricing?.lines.find(item => item.id === line.id)?.net} index={index} volumeMode={input.volumeMode} currency={input.currency} amount={pricing?.lines.find(item => item.id === line.id)?.net} disabled={disabled} editing={editing} reference={onReference && !referenceDisabled ? () => { void onReference(line.id); } : undefined}/>; })}{addedLines.map((line, index) => <QuoteCanvasLine key={line.id} line={line} reviewState="add" index={input.lines.length + index} volumeMode={review?.volumeMode ?? input.volumeMode} currency={input.currency} amount={reviewPricing?.lines.find(item => item.id === line.id)?.net} disabled={true}/>)}</table>
      {editing?.change && catalog && <QuoteCanvasAdd input={input} catalog={catalog} editing={editing} disabled={disabled}/>}
      <QuotePricingSummary pricing={pricing} review={reviewPricing} input={input}/>
      <QuoteCanvasTerms input={input} review={review} editing={editing} disabled={disabled} initial={initialReview?.patch}/>
      </>}
      {initialReview && <><QuoteReviewAttention patch={initialReview.patch} input={input ?? initialReview.input} catalog={catalog!} stale={initialReview.stale}/></>}

  </section></NativeDOM>;
}
