import { useCallback, useRef, useState } from 'react';
import { applySuggestion, suggestionGroups, type QuoteSuggestion, type SuggestionGroup } from '../../domain/assistant.js';
import { calculateDraftPricing, formatMoney, type QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { taskProposalPending } from '../quoteEditing.js';
import { QuoteProposalEvidence } from './QuoteProposalEvidence.js';
import { QuoteChangeText } from './QuoteChangeText.js';
import { QuoteChoice } from './QuoteChoice.js';

const fieldNames: Record<string, string> = { title: '报价名称', tax: '税率', delivery: '交付安排', note: '对客说明', deliverables: '交付成果', acceptance: '验收依据', exclusions: '范围外工作', months: '合同月数' };
const lineNames: Record<string, string> = { name: '名称', description: '规格说明', quantity: '数量', price: '未税单价', discount: '优惠 %', included: '计入合同' };
/** 同一反馈的关联变更一组确认，避免只换明细却遗漏相应条款。 */
export function QuoteTaskSuggestion({ inPlace = false, patch, input, catalog, selected, select, stale, disabled, invalid, adopt, reject }: { inPlace?: boolean; patch: QuoteSuggestion; input: QuoteInput; catalog: QuoteCatalog; selected: SuggestionGroup[]; select(groups: SuggestionGroup[]): void; stale: boolean; disabled: boolean; invalid: string; adopt(): void; reject(): void }) {
  const [expanded, setExpanded] = useState(false);
  const groups = suggestionGroups(patch), pending = taskProposalPending(patch);
  const allSelected = groups.length > 0 && groups.every(group => selected.includes(group));
  const current = useRef({ select, groups, disabled, stale, pending, invalid }); current.current = { select, groups, disabled, stale, pending, invalid };
  const choose = useCallback((checked: boolean) => { const value = current.current; if (!value.disabled && !value.stale && !value.pending && !value.invalid) value.select(checked ? value.groups : []); }, []);
  const readable = (text: string) => [...input.lines.map(line => [line.id, line.name]), ...catalog.items.map(item => [item.line.id, item.line.name])].sort((a, b) => b[0]!.length - a[0]!.length).reduce((value, [id, name]) => value.replaceAll(id!, name!), text);
  const rows = (patch.changes ?? []).map((change, index) => {
    const before = change.action === 'add' ? undefined : input.lines.find(line => line.id === change.lineId);
    const item = change.action === 'add' ? catalog.items.find(item => item.line.id === change.catalogItemId) : undefined;
    return <li key={`line-${index}`}><strong>{change.action === 'add' ? '加入' : change.action === 'remove' ? '移除' : '调整'} · {before?.name ?? item?.line.name ?? '报价项'}</strong>{change.action === 'add' ? <><p>{change.quantity} {item?.line.unit} · {item?.line.price} {input.currency} / {item?.line.unit}</p><QuoteChangeText label="本次服务范围" before={item?.line.description || ''} after={change.description ?? item?.line.description ?? ''}/></> : change.action === 'remove' ? <p>{before?.quantity} {before?.unit}，本次不再计入</p> : <>{Object.entries(change).filter(([key]) => key in lineNames).map(([key, value]) => key === 'description' ? <QuoteChangeText key={key} label={lineNames[key]!} before={before?.description || ''} after={String(value)}/> : <dl key={key}><div><dt>{lineNames[key]}</dt><dd>{key === 'included' ? `${before?.included ? '计入' : '不计入'} → ${value ? '计入' : '不计入'}` : `${String(before?.[key as keyof typeof before] ?? '')} → ${String(value)}${key === 'quantity' ? ` ${before?.unit ?? ''}` : ''}`}</dd></div></dl>)}</>}</li>;
  });
  for (const [key, value] of Object.entries(patch).filter(([key]) => key in fieldNames)) rows.push(<li key={key}><QuoteChangeText label={fieldNames[key]!} before={String(input[key as keyof QuoteInput] || '')} after={String(value)}/></li>);
  if (patch.serviceContract) rows.push(<li key="contract"><details><summary>更新周期服务安排</summary>{Object.entries(patch.serviceContract).map(([key, value]) => <p key={key}>{({ start: '服务开始', billing: '结算周期', quota: '服务额度', overage: '超额安排', renewal: '续约条件' } as Record<string, string>)[key]}：{String(input.serviceContract?.[key as keyof NonNullable<QuoteInput['serviceContract']>] || '未填写')} → {value}</p>)}</details></li>);
  for (const [index, line] of (patch.lines ?? []).entries()) rows.push(<li key={`custom-${index}`}><strong>加入 · {line.name}</strong><p>{line.quantity} {line.unit} · {line.price} {input.currency} / {line.unit}</p><details><summary>临时增项说明</summary><p>{line.description || '未填写'}</p><p>无企业目录来源</p></details></li>);
  let amount = '', impact = '';
  if (!stale && !invalid && groups.length && !pending) {
    try { const next = applySuggestion(input, patch, () => `preview-${crypto.randomUUID()}`, catalog), total = calculateDraftPricing(next).total, difference = BigInt(total) - BigInt(calculateDraftPricing(input).total); amount = formatMoney(total, input.currency); impact = difference === 0n ? '金额不变' : `${difference < 0n ? '减少' : '增加'} ${formatMoney((difference < 0n ? -difference : difference).toString(), input.currency)}`; } catch { /* 无法完整核价时不推算金额。 */ }
  }
  return <section className="quote-task-suggestion" aria-label="客户反馈调整建议">
    {pending && <div className="quote-task-question"><strong>还需确认</strong><p>{readable(patch.questions?.[0] ?? patch.checks?.find(check => check.status !== 'pass')?.detail ?? '请补充本次调整的必要条件。')}</p>{(patch.questions?.length ?? 0) > 1 && <details><summary>其他待确认条件</summary>{patch.questions!.slice(1).map((question, index) => <p key={index}>{readable(question)}</p>)}</details>}</div>}
    {inPlace && <button type="button" className="quote-review-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><span>本次调整 · {rows.length}处变化</span><span>{expanded ? '收起核对' : '核对并采用'}</span></button>}
    <div className={`quote-review-controls${inPlace ? ' is-inplace' : ''}${expanded ? ' is-expanded' : ''}`}>
    {inPlace ? <><p className="quote-task-result-title">本次调整</p><ul className="quote-change-index">{(patch.changes ?? []).map((change, index) => <li key={index}>{change.action === 'add' ? '加入' : change.action === 'remove' ? '移除' : '调整'} · {change.action === 'add' ? catalog.items.find(item => item.line.id === change.catalogItemId)?.line.name : input.lines.find(line => line.id === change.lineId)?.name}</li>)}{Object.keys(patch).filter(key => key in fieldNames).map(key => <li key={key}>{fieldNames[key]}</li>)}{patch.serviceContract && <li>周期服务安排</li>}{patch.lines?.map((line, index) => <li key={`custom-${index}`}>加入 · {line.name}</li>)}</ul></> : rows.length > 0 && (pending ? <details><summary>已整理的 {rows.length} 处变化</summary><ul>{rows}</ul></details> : <><p className="quote-task-result-title">本次调整</p><ul>{rows.slice(0, 3)}</ul>{rows.length > 3 && <details><summary>其余 {rows.length - 3} 处变化</summary><ul>{rows.slice(3)}</ul></details>}</>)}
    {amount && <div className="inline-impact">{!inPlace && <><span>调整后含税</span><strong>{amount}</strong></>}<span>{impact}</span></div>}
    {groups.length > 0 && !pending && <div className="quote-task-select"><QuoteChoice label="接受关联修订" checked={allSelected} disabled={disabled || stale || !!invalid} change={choose}/></div>}
    {(stale || invalid) && <p role="alert">{stale ? '报价或目录已变化，请重新生成。' : invalid}</p>}
    <footer>{groups.length > 0 && !pending && <button type="button" className="primary" disabled={disabled || stale || !!invalid || !allSelected || !amount} onClick={adopt}>接受所选修订</button>}<button type="button" className="quiet" disabled={disabled} onClick={reject}>保留原报价</button><QuoteProposalEvidence patch={patch} input={input} catalog={catalog} stale={stale} changing={groups.length > 0}/></footer>
    </div>
  </section>;
}
