import { applySuggestion, suggestionGroups, type SuggestionGroup, type QuoteSuggestion } from '../../domain/assistant.js';
import { useCallback, useRef, useState } from 'react';
import type { QuoteInput } from '../../domain/quote.js';
import { calculateDraftPricing, createDraftSnapshot, publicDocument, formatMoney } from '../../domain/quote.js';
import type { DocumentContext } from '../../domain/document.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { QuotePreviewAction } from './QuotePreviewAction.js';
import { QuoteProposalEvidence } from './QuoteProposalEvidence.js';
import { afterEvent } from '../afterEvent.js';
import { QuoteChoice } from './QuoteChoice.js';

const fieldNames: Record<string, string> = { title: '方案名称', tax: '税率（%）', delivery: '交付安排', note: '报价说明', deliverables: '交付成果', acceptance: '验收依据', exclusions: '范围外工作', months: '合同月数' };
function SuggestionChoice({ label, checked, disabled, change }: { label: string; checked: boolean; disabled: boolean; change(checked: boolean): void }) {
  return <div className="ai-choice"><QuoteChoice label={`接受${label}`} checked={checked} disabled={disabled} change={change}/></div>;
}
export function QuoteSuggestionPanel({ patch, selected, select, input, next, catalog, stale, disabled, invalid, adopt, adoptAll, reject, discuss, documentContext, embedded = false, compact = false, inPlace = false, review }: { inPlace?: boolean; review?(): void; compact?: boolean; documentContext?: DocumentContext | null; embedded?: boolean; patch: QuoteSuggestion; selected: SuggestionGroup[]; select(groups: SuggestionGroup[]): void; input: QuoteInput; next?: QuoteInput; catalog: QuoteCatalog; stale: boolean; disabled: boolean; invalid: string; adopt(): void; adoptAll(): void; reject(): void; discuss(): void }) {
  const [reviewOpen, setReviewOpen] = useState(compact);
  const toggleReview = useCallback(() => afterEvent(() => setReviewOpen(value => !value)), []);
  const references = [...input.lines.map(line => [line.id, line.name] as const), ...catalog.items.map(item => [item.line.id, item.line.name] as const)].filter(([id]) => !!id).sort((a, b) => b[0].length - a[0].length);
  const readable = (text: string) => references.reduce((value, [id, name]) => value.replaceAll(id, name), text);
  const groups = suggestionGroups(patch), changing = groups.length > 0;
  const selection = useRef({ select, groups }); selection.current = { select, groups };
  const selectAll = useCallback(() => selection.current.select(selection.current.groups), []), clear = useCallback(() => selection.current.select([]), []);
  const choice = (key: SuggestionGroup, label: string) => <SuggestionChoice label={label} checked={selected.includes(key)} disabled={disabled || stale || !!invalid} change={checked => select(checked ? [...selected.filter(item => item !== key), key] : selected.filter(item => item !== key))}/>;
  const fields = Object.entries(patch).filter(([key]) => key in fieldNames);
  const money = (value: QuoteInput) => { try { return value.lines.length ? formatMoney(calculateDraftPricing(value).total, value.currency) : '尚无明细'; } catch { return '待修正'; } };
  let completeDocument: ReturnType<typeof publicDocument> | undefined;
  if (changing && !stale && !invalid) {
    try {
      const full = applySuggestion(input, patch, () => `preview-${crypto.randomUUID()}`, catalog);
      completeDocument = publicDocument(createDraftSnapshot(full), documentContext);
    } catch { /* 不把未完整核价的候选显示成有效客户件。 */ }
  }
  const conflicts = patch.checks?.filter(check => check.status === 'conflict') ?? [];
  const pendingChecks = patch.checks?.filter(check => check.status === 'pending') ?? [];
  const priorityCheck = conflicts[0] ?? pendingChecks[0];
  if (inPlace && completeDocument && !priorityCheck && !patch.questions?.length) return null;
  if (compact) {
    const firstChange = patch.changes?.[0];
    const lineName = firstChange && firstChange.action !== 'add' ? input.lines.find(line => line.id === firstChange.lineId)?.name : undefined;
    let amount = '', impact = '', unchanged = false;
    try {
      if (!stale && !invalid && completeDocument) {
        const total = selected.length && next ? calculateDraftPricing(next).total : completeDocument.total;
        const difference = BigInt(total) - BigInt(calculateDraftPricing(input).total);
        amount = formatMoney(total, input.currency); unchanged = difference === 0n;
        if (!unchanged) impact = `${difference < 0n ? '减少' : '增加'} ${formatMoney((difference < 0n ? -difference : difference).toString(), input.currency)}`;
      }
    } catch { /* 半输入或过期时不展示推算金额。 */ }
    return <section className="inline-suggestion" aria-label="本轮需求与报价建议">
      {fields.filter(([key]) => key !== 'months').map(([key, value]) => <div className="inline-change" key={key}>{choice(key as SuggestionGroup, fieldNames[key]!)}<p>{String(input[key as keyof QuoteInput] || '未填写')} → {String(value) || '清空'}</p></div>)}
      {groups.includes('pricing') && <div className="inline-change">{choice('pricing', lineName || '报价明细')}{patch.changes?.map((change, index) => {
        if (change.action !== 'update') return null;
        const before = input.lines.find(line => line.id === change.lineId);
        const labels: Record<string, string> = { quantity: '数量', price: '未税单价', discount: '优惠', description: '规格', included: '计入合同' };
        return <div className="inline-diff" key={index}>{Object.entries(change).filter(([key]) => key in labels).map(([key, value]) => <p key={key}><span>{labels[key]} </span>{key === 'included' ? `${before?.included ? '是' : '否'} → ${value ? '是' : '否'}` : `${String(before?.[key as keyof typeof before] ?? '')} → ${String(value)}${key === 'quantity' ? ` ${before?.unit ?? ''}` : key === 'discount' ? '%' : key === 'price' ? ` ${input.currency}` : ''}`}</p>)}</div>;
      })}</div>}
      {(conflicts.length > 0 || pendingChecks.length > 0 || patch.questions?.length) ? <p className="inline-attention">{[conflicts.length ? `${conflicts.length}项冲突` : '', pendingChecks.length || patch.questions?.length ? '有待确认事项' : ''].filter(Boolean).join(' · ')}，请查看详情</p> : null}
      <div className="inline-impact">{unchanged ? <span>{selected.length ? '已选调整金额不变' : '金额不变'}</span> : <>{amount ? <><span>{selected.length ? '已选含税' : '建议含税'}</span><strong>{amount}</strong><span>{impact}</span></> : <span>待核价</span>}</>}</div>
      {(stale || invalid) && <p role="alert" className="inline-attention">{stale ? '报价已变化，请重新生成。' : invalid}</p>}
      <footer><button type="button" className="primary" disabled={disabled || stale || !!invalid || !selected.length || !next} onClick={adopt}>接受所选修订</button>{review && <button type="button" className="quiet" disabled={disabled} onClick={review}>查看详情</button>}</footer>
    </section>;
  }
  return <section className="ai-findings" aria-label="本轮需求与报价建议">
    <header><div>{!embedded && !compact && <h2>{changing ? '待确认的方案调整' : '本轮需求整理'}</h2>}<p>{stale ? '报价或目录已变化，请重新生成。' : changing ? `本轮 ${groups.length} 组调整，尚未采用。` : '先核对待确认事项，再继续讨论。'}</p></div><div className="ai-actions">{!compact && <button type="button" className="quiet" onClick={discuss}>继续讨论</button>}<button type="button" className="quiet" disabled={disabled} onClick={reject}>{changing ? '保留原方案' : '收起本轮结果'}</button></div></header>
    {changing && !embedded && !compact && <div className="ai-adjustment-total"><div><span>当前草稿含税</span><strong>{money(input)}</strong></div><div><span>完整候选含税</span><strong aria-label="完整候选含税金额">{completeDocument ? formatMoney(completeDocument.total, input.currency) : '待重新核验'}</strong></div></div>}
    {patch.questions?.length ? <div className="ai-questions"><strong>待你确认</strong><p>{readable(patch.questions[0]!)}</p>{patch.questions.length > 1 && <details><summary>其余 {patch.questions.length - 1} 项待确认</summary><ul>{patch.questions.slice(1).map((question, index) => <li key={index}>{readable(question)}</li>)}</ul></details>}</div> : null}
    {priorityCheck && <div className="ai-uncertain"><strong>{conflicts.length} 项存在冲突 · {pendingChecks.length} 项待确认</strong><p>{readable(priorityCheck.label)}</p><p>{stale ? '历史结果，需重新检查。' : changing ? '调整前的检查，采用后需重新检查。' : '展开检查依据核对具体问题。'}</p></div>}
    {changing && <>{!compact && <button type="button" className={reviewOpen || selected.length ? 'quiet' : 'primary'} aria-expanded={reviewOpen} onClick={toggleReview}>{reviewOpen ? '收起调整' : '查看调整'}</button>}<div className="ai-change-list" hidden={!reviewOpen}><div className="ai-actions"><p className="muted">请选择要采用的调整 · 已选 {selected.length}/{groups.length} 组</p><button type="button" className="quiet" disabled={disabled || stale || !!invalid || selected.length === groups.length} onClick={selectAll}>全选调整</button><button type="button" className="quiet" disabled={disabled || stale || !selected.length} onClick={clear}>清空选择</button></div>{fields.filter(([key]) => key !== 'months').map(([key, value]) => <div className="ai-field-change" key={key}><h3>{choice(key as SuggestionGroup, fieldNames[key]!)}</h3><div><span>当前</span><p>{String(input[key as keyof QuoteInput] || '未填写')}</p></div><div><span>建议</span><p>{String(value)}</p></div></div>)}{groups.includes('pricing') && <div className="ai-line-change"><h3>{choice('pricing', '报价明细与周期')}</h3>{!compact && <p className="muted">明细拆分及周期费用按整组采用。</p>}{patch.months !== undefined && <p>合同月数：{input.months} → {patch.months}</p>}{patch.serviceContract && <div className="ai-line-change"><h3>周期服务合同</h3><dl>{Object.entries(patch.serviceContract).map(([key, value]) => <div key={key}><dt>{({ start: '服务开始', billing: '结算周期', quota: '服务额度', overage: '超额安排', renewal: '续约条件' } as Record<string, string>)[key]}</dt><dd>{String(input.serviceContract?.[key as keyof NonNullable<QuoteInput['serviceContract']>] || '未填写')} → {value}</dd></div>)}</dl></div>}{patch.changes?.map((change, index) => {
      const before = change.action !== 'add' ? input.lines.find(line => line.id === change.lineId) : undefined;
      const item = change.action === 'add' ? catalog.items.find(item => item.line.id === change.catalogItemId) : undefined;
      return <div className="ai-line-change" key={index}><h3>{change.action === 'add' ? '新增' : change.action === 'remove' ? '移除' : '调整'} · {before?.name ?? item?.line.name ?? '明细'}</h3>{change.action === 'add' ? <><p>{change.quantity} {item?.line.unit} × {item?.line.price} {input.currency}{item?.line.kind === 'monthly' ? ' / 月' : ''}</p>{change.description !== undefined && <><p>本次服务范围：{change.description || '未填写'}</p><details><summary>目录标准说明</summary><p>{item?.line.description || '未填写'}</p></details></>}</> : change.action === 'remove' ? <p>{before?.quantity} {before?.unit}，从方案中移除</p> : <dl>{Object.entries(change).filter(([key]) => !['action', 'lineId'].includes(key)).map(([key, value]) => <div key={key}><dt>{({ quantity: '数量', price: '未税单价', discount: '优惠 %', description: '规格说明', included: '计入合同' } as Record<string, string>)[key]}</dt><dd>{String(before?.[key as keyof typeof before] ?? '')} → {String(value)}</dd></div>)}</dl>}</div>;
    })}{patch.lines?.map((line, index) => <div className="ai-line-change" key={`custom-${index}`}><h3>新增 · {line.name}</h3><p>{line.quantity} {line.unit} × {line.price} {input.currency}</p>{line.description && <p>{line.description}</p>}<small>临时增项 · 无目录来源</small></div>)}</div>}</div>{next && (reviewOpen || selected.length > 0) && <div className="ai-adjustment-total"><div><span>当前含税</span><strong>{money(input)}</strong></div><div><span>已选调整后含税</span><strong>{money(next)}</strong></div></div>}
    </>}{completeDocument && !embedded && !compact && <QuotePreviewAction document={completeDocument} saved={false} disabled={disabled || stale || !!invalid} invalid={() => {}} candidate/>}
    {!compact && <QuoteProposalEvidence patch={patch} input={input} catalog={catalog} stale={stale} changing={changing}/>}
    {(stale || invalid) && <p role="alert" className="ai-invalid">{stale ? '这份结果已过期，请在对话中要求重新读取并生成。' : invalid}</p>}
    {changing && <footer style={{ display: reviewOpen || selected.length ? 'flex' : 'none' }}><button type="button" className="primary" disabled={disabled || stale || !!invalid || !selected.length || !next} onClick={adopt}>接受所选修订</button><p>未选调整本轮不采用。更新草稿可撤销；正式保存另行确认。</p></footer>}
  </section>;
}
