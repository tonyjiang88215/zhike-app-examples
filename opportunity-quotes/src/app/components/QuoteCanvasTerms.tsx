import type { QuoteProposal } from '../../domain/quote-proposals.js';
import type { QuoteInput } from '../../domain/quote.js';
import { useState } from 'react';
import type { CanvasEditing } from './QuoteCanvasLine.js';
import { EditableQuoteField } from './EditableQuoteField.js';
import { useQuoteAIBlock } from './QuoteInlineAI.js';
import { QuoteChangeText } from './QuoteChangeText.js';
import type { QuoteAITarget, QuoteTextField, QuoteAIField } from '../quoteEditing.js';
const fields: [QuoteTextField, string][] = [['deliverables', '交付成果'], ['acceptance', '验收依据'], ['delivery', '交付安排'], ['exclusions', '范围外工作'], ['warranty', '质保与支持'], ['note', '对客说明']];
export function QuoteCanvasTerms({ input, review, editing, disabled, initial }: { initial?: QuoteProposal; input: QuoteInput; review?: QuoteInput; editing?: CanvasEditing; disabled: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const changed = fields.filter(([field]) => review && (input[field] ?? '') !== (review[field] ?? ''));
  const contractText = (value: QuoteInput) => value.serviceContract ? `${value.months}个月 · 开始 ${value.serviceContract.start}\n结算：${({ monthly: '按月', quarterly: '按季', annual: '按年', prepaid: '全期预付' } as Record<string, string>)[value.serviceContract.billing] ?? value.serviceContract.billing}\n额度：${value.serviceContract.quota || '待确认'}\n超额：${value.serviceContract.overage || '待确认'}\n续约：${value.serviceContract.renewal || '待确认'}` : '';
  const contractChanged = review && contractText(input) !== contractText(review), taxChanged = review && input.tax !== review.tax;
  const initialPatch = initial?.initial?.patch;
  const emptyFields = fields.filter(([field]) => !input[field]?.trim());
  return <section className="task-scope"><h3>商务条款</h3>
    {!!changed.length && <p className="quote-task-result-title">本轮涉及的条款</p>}
    <dl>
      {fields.map(([field, label]) => <QuoteCanvasTerm key={field} field={field} label={label} input={input} proposed={changed.some(([key]) => key === field) ? review![field] ?? '' : undefined} hidden={!expanded && !input[field]?.trim() && !changed.some(([key]) => key === field)} editing={editing} disabled={disabled}/>)}
      </dl><dl className="quote-commercial-values">
      <div className="quote-term" aria-label={taxChanged ? '本轮变化：税率' : undefined}><dt>税率{taxChanged && ' · 本轮建议'}{initialPatch && initialPatch.tax === undefined && <span className="quote-default-value">默认值</span>}</dt><dd>{taxChanged ? <QuoteChangeText numeric before={`${input.tax}%`} after={`${review!.tax}%`}/> : `${input.tax}%`}</dd></div>
      <div className="quote-term"><dt>有效期{initialPatch && <span className="quote-default-value">默认值</span>}</dt><dd>{input.validUntil || '待确认'}</dd></div>
      <div className="quote-term quote-commercial-wide"><dt>付款安排{initialPatch && <span className="quote-default-value">默认值</span>}</dt><dd>{input.payments.map(item => `${item.name} ${item.percent}%`).join('；')}</dd></div>
      {input.serviceContract && <div className="quote-term quote-commercial-wide" aria-label={contractChanged ? '本轮变化：周期服务' : undefined}><dt>周期服务{contractChanged && ' · 本轮建议'}</dt><dd>{contractChanged ? <QuoteChangeText before={contractText(input)} after={contractText(review!)}/> : contractText(input)}</dd></div>}
    </dl>
    {editing && emptyFields.length > 0 && <button type="button" className="quote-terms-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '收起未填写条款' : '补充交付条款'}</button>}
  </section>;
}

function QuoteCanvasTerm({ field, label, input, proposed, hidden, editing, disabled }: { field: QuoteTextField; label: string; input: QuoteInput; proposed?: string; hidden: boolean; editing?: CanvasEditing; disabled: boolean }) {
  const target: QuoteAITarget = { kind: 'task', anchor: { kind: 'field', field: field as QuoteAIField } };
  const ai = useQuoteAIBlock({ target, label, disabled, editing: field === 'warranty' ? undefined : editing });
  return <div className="quote-term" hidden={hidden} aria-label={proposed !== undefined ? `本轮变化：${label}` : undefined}><dt className="quote-ai-anchor">{ai.handle}{label}</dt><dd>{ai.selectable(proposed !== undefined ? <QuoteChangeText before={input[field] ?? ''} after={proposed}/> : editing?.change ? <EditableQuoteField label={label} value={input[field] ?? ''} multiline disabled={disabled} pending={editing.pending} commit={(value, before) => editing.change?.({ kind: 'field', field, value, before })}/> : input[field] || '待确认')}{ai.panel}</dd></div>;
}
