import { useCallback, useRef } from 'react';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { applySuggestion } from '../../domain/assistant.js';
import { createDraftSnapshot, formatMoney, type QuoteInput } from '../../domain/quote.js';
import { compareQuotes } from '../../domain/comparison.js';
import type { Alternative } from '../../domain/quote-proposals.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import styles from '../quote-plans.css?inline';
import { describePlanPayments } from '../quotePlanPayments.js';

function AlternativeButton({ name, amount, active, disabled, choose }: { name: string; amount?: string; active: boolean; disabled: boolean; choose(): void }) {
  const current = useRef({ disabled, choose }); current.current = { disabled, choose };
  const click = useCallback(() => { if (!current.current.disabled) current.current.choose(); }, []);
  return <button type="button" aria-label={`审阅${name}`} aria-pressed={active} disabled={disabled} onClick={click}><span>{name}</span>{amount && <strong>{amount}</strong>}</button>;
}
export function QuoteAlternatives({ choices, active, input, catalog, stale, disabled, choose }: { choices: Alternative[]; active: number; input: QuoteInput; catalog: QuoteCatalog; stale: boolean; disabled: boolean; choose(index: number): void }) {
  let columns: { name: string; input: QuoteInput; amount: string; note: string }[] = [];
  try {
    const current = createDraftSnapshot(input);
    if (!stale) columns = [{ name: '当前草稿', input, amount: formatMoney(current.totals.total, input.currency), note: '' }, ...choices.map((choice, index) => {
      let n = 0;
      const value = applySuggestion(input, choice.patch, () => `preview-${index}-${++n}`, catalog), snapshot = createDraftSnapshot(value);
      const comparison = compareQuotes(current, snapshot);
      return { name: choice.name, input: value, amount: formatMoney(snapshot.totals.total, value.currency), note: comparison.reasons.join('、') };
    })];
  } catch { /* 原输入或整批候选无效时只显示名称，不制造金额。 */ }
  const fields = [['含税金额', (column: typeof columns[number]) => column.amount], ['费用与工作量', (column: typeof columns[number]) => column.input.lines.map(line => `${line.included ? '' : '选配 · '}${line.name}：${line.quantity} ${line.unit} × ${line.price}${line.kind === 'monthly' ? ' / 月' : ''}`).join('\n')], ['规格与计价规则', (column: typeof columns[number]) => column.input.lines.map(line => `${line.name}：${line.description || '规格待确认'}；优惠${line.discount}%${line.tier ? `；起订${line.tier.minimum}，首档至${line.tier.threshold}，超档单价${line.tier.abovePrice}` : ''}`).join('\n')], ['税率与有效期', (column: typeof columns[number]) => `${column.input.tax}% · 有效至${column.input.validUntil}`], ['交付成果', (column: typeof columns[number]) => column.input.deliverables || '待确认'], ['验收依据', (column: typeof columns[number]) => column.input.acceptance || '待确认'], ['交付安排', (column: typeof columns[number]) => column.input.delivery || '待确认'], ['范围外工作', (column: typeof columns[number]) => column.input.exclusions || '待确认'], ['周期与结算', (column: typeof columns[number]) => column.input.serviceContract ? `${column.input.months}个月 · ${column.input.serviceContract.start}\n${({ monthly: '按月预付', quarterly: '按季预付', annual: '按年预付', prepaid: '全期预付' })[column.input.serviceContract.billing]}\n${column.input.serviceContract.quota || '额度待确认'}\n超额：${column.input.serviceContract.overage}\n续约：${column.input.serviceContract.renewal}` : '不涉及周期合同'], ['付款安排', (column: typeof columns[number]) => describePlanPayments(column.input)], ['质保与支持', (column: typeof columns[number]) => column.input.warranty || '待确认'], ['对客说明', (column: typeof columns[number]) => column.input.note || '未填写']] as const;
  return <NativeDOM label="替代方案比较" styles={styles}><section className="quote-plans"><header><h2>比较替代方案</h2><p>完整候选并列核对；查看不会修改草稿，替代方案不相加。</p></header><nav aria-label="审阅替代方案">{choices.map((choice, index) => <AlternativeButton key={index} name={choice.name} amount={columns[index + 1]?.amount} active={active === index} disabled={disabled} choose={() => choose(index)}/>)}</nav><p>{choices[active]?.reason}</p>{stale ? <p role="alert">这批方案已过期，请重新读取并生成。</p> : <details><summary>展开完整方案差异</summary>{columns.length ? <div className="plan-comparison"><table><thead><tr><th scope="col">比较项</th>{columns.map((column, index) => <th scope="col" key={index}>{column.name}</th>)}</tr></thead><tbody>{fields.map(([name, describe]) => <tr key={name}><th scope="row">{name}</th>{columns.map((column, index) => <td key={index}>{describe(column)}</td>)}</tr>)}</tbody></table><p>{columns.some(column => column.note) ? '部分周期口径不同，仅并列核对，不计算总价差额。' : '金额由报价内核计算；具体缺项请查看本轮需求与检查。'}</p></div> : <p>当前输入或方案待修正，暂不显示金额。</p>}</details>}</section></NativeDOM>;
}
