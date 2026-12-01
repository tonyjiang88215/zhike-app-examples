import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FieldArrayHandle } from '@77-zhike/app-sdk/forms';
import { showDialog } from '@77-zhike/app-sdk/client';
import { budgets, calculateLineAmount, formatMoney, linePricingExplanation, quoteIssues, type QuoteInput, type QuoteLine } from '../../domain/quote.js';
import { valuesToLine, type LineValues, type QuoteForm, type QuoteValues } from '../quoteForm.js';
import { editQuoteRows, type RowEdit } from '../quoteRows.js';
import { mutateQuoteArray } from '../mutateQuoteArray.js';
import { afterEvent } from '../afterEvent.js';
import { PricingRulesDialog } from './PricingRulesDialog.js';
import { QuoteProjectScopes } from './QuoteProjectScopes.js';

type ProjectValues = QuoteValues['projectItems'][number];
function ProjectDetail({ form, projects, input, active, disabled, register }: { form: QuoteForm; projects: FieldArrayHandle<ProjectValues>; input: QuoteInput; active: string; disabled: boolean; register(handle: FieldArrayHandle<ProjectValues>): void }) {
  useEffect(() => register(projects), [projects, register]);
  return input.mode === 'project' ? <QuoteProjectScopes form={form} projects={projects} input={input} active={active} select={() => {}} disabled={disabled} onlyActive /> : null;
}
function groupName(input: QuoteInput, line: QuoteLine) {
  if (!line.included) return '可选加项';
  if (line.kind === 'monthly') return '月度服务';
  if (input.mode === 'recurring') return '一次性费用';
  if (input.mode === 'project') { const basis = input.projectItems?.find(item => item.lineId === line.id)?.basis; return basis === 'fixed' ? '成果固定价' : basis === 'effort' ? '人天估算' : '按数量计价'; }
  if (input.mode === 'distribution') return line.kind === 'tier' ? '阶梯价格项目' : '标准单价项目';
  return '产品与配套服务';
}
export function QuoteLines({ form, array, projectState, registerProjects, input, disabled, focusLine, onReference, clearFocus, editRules, add, remove, replace, batchDiscount }: {
  form: QuoteForm; array: FieldArrayHandle<LineValues>; projectState: { ready: boolean; pending: boolean }; registerProjects(handle: FieldArrayHandle<ProjectValues>): void; input: QuoteInput; disabled: boolean;
  onReference?(lineId: string): Promise<void>;
  focusLine: string; clearFocus(): void; editRules(id: string, rules: NonNullable<QuoteLine['tier']>): void; add(line: QuoteLine): Promise<void>; remove(rowKey: string, lineId: string): Promise<void>;
  replace(input: QuoteInput): void; batchDiscount: string;
}) {
  const [expanded, setExpanded] = useState(''), [operationError, setOperationError] = useState('');
  const locked = disabled || array.pending || projectState.pending || array.submitting;
  const issues = quoteIssues(input), selected = array.rows.filter(row => row.value.selected).map(row => row.value.id);
  const detailId = focusLine || expanded, detail = array.rows.find(row => row.value.id === detailId);
  const detailLine = input.lines.find(line => line.id === detailId);
  const latest = useRef({ detailId, clearFocus }); latest.current = { detailId, clearFocus };
  const closeDetail = useCallback(() => afterEvent(() => { latest.current.clearFocus(); setExpanded(''); }), []);
  const detailCallbacks = useRef(new Map<string, () => void>());
  const changeRows = (ids: readonly string[], action: RowEdit) => { setOperationError(''); try { const next = editQuoteRows(input, ids, action); afterEvent(() => replace(next)); } catch (cause) { setOperationError(cause instanceof Error ? cause.message : '明细操作未完成。'); } };
  const rowCommands = useRef({ locked, array, remove, changeRows, selected, batchDiscount }); rowCommands.current = { locked, array, remove, changeRows, selected, batchDiscount };
  const rowActions = useRef(new Map<string, { copy(): void; remove(): void }>());
  const bulkActions = useMemo(() => {
    const run = (action: RowEdit) => { const current = rowCommands.current; if (!current.locked) current.changeRows(current.selected, action); };
    return { discount: () => run({ kind: 'discount', value: rowCommands.current.batchDiscount }), copy: () => run({ kind: 'copy' }), optional: () => run({ kind: 'include', value: false }), include: () => run({ kind: 'include', value: true }), remove: () => run({ kind: 'remove' }) };
  }, []);
  const move = async (key: string, before: string | null) => { const result = await mutateQuoteArray(() => array.move(key, { before })); if (!result.ok) setOperationError(result.message); };
  return <>
    {input.mode !== 'recurring' && input.lines.some(line => line.kind === 'monthly') && <div className="line-tools"><form.TextInput name="months" disabled={locked} /></div>}
    {selected.length > 0 && <div className="entry-bulk-tools" aria-label="批量明细操作"><strong>已选 {selected.length} 项</strong><form.TextInput name="batchDiscount" disabled={locked} placeholder="0–100" /><button type="button" disabled={locked} onClick={bulkActions.discount}>应用优惠</button><button type="button" disabled={locked || input.lines.length + selected.length > budgets.lines} onClick={bulkActions.copy}>复制所选</button><button type="button" disabled={locked} onClick={bulkActions.optional}>设为可选</button><button type="button" disabled={locked} onClick={bulkActions.include}>计入报价</button><button type="button" disabled={locked} onClick={bulkActions.remove}>移除所选</button></div>}
    <div className={`entry-table-layout${detail ? ' has-detail' : ''}`}><div className="entry-grid-scroller"><table className="quote-entry-table" aria-label="报价明细录入"><thead><tr><th aria-label="选择" /><th>序号</th><th>产品 / 服务与范围</th><th>数量 / 工作量</th><th>未税单价</th><th>优惠 %</th><th>净额</th><th>操作</th></tr></thead><tbody>{array.rows.map((row, index) => {
      const line = input.lines.find(item => item.id === row.value.id) ?? valuesToLine(row.value), path = `lines[${row.index}]` as const;
      const previous = index ? input.lines.find(item => item.id === array.rows[index - 1]?.value.id) : undefined;
      const group = groupName(input, line), groupStart = !previous || groupName(input, previous) !== group;
      const rowIssues = issues.filter(issue => issue.lineId === line.id);
      let amount: string | null = null, rule = '';
      try { amount = calculateLineAmount(line, input.volumeMode).net; rule = linePricingExplanation(line, input.volumeMode, input.currency); } catch { /* 无效行不影响其他行的核价。 */ }
      const definition = input.projectItems?.find(item => item.lineId === line.id);
      let toggleDetail = detailCallbacks.current.get(line.id);
      if (!toggleDetail) { toggleDetail = () => { const id = latest.current.detailId === line.id ? '' : line.id; latest.current.clearFocus(); setExpanded(id); }; detailCallbacks.current.set(line.id, toggleDetail); }
      let actions = rowActions.current.get(line.id);
      if (!actions) { actions = { copy: () => { const current = rowCommands.current; if (!current.locked && current.array.canAppend) current.changeRows([line.id], { kind: 'copy' }); }, remove: () => { const current = rowCommands.current, target = current.array.rows.find(item => item.value.id === line.id); if (!current.locked && target) void current.remove(target.key, line.id); } }; rowActions.current.set(line.id, actions); }
      return <Fragment key={row.key}>{groupStart && <tr className="entry-group"><th colSpan={8} scope="rowgroup">{group}</th></tr>}<tr className={`entry-table-row${index % 2 ? ' alternate' : ''}${detailId === line.id ? ' current' : ''}${row.value.selected ? ' selected' : ''}${!line.included ? ' optional' : ''}`} aria-label={`第${row.index + 1}项 ${line.name || '未命名明细'}`}>
        <td><form.Checkbox name={`${path}.selected`} labelHidden disabled={locked} /></td><td className="entry-number">{String(row.index + 1).padStart(2, '0')}</td>
        <th scope="row"><strong>{line.name || '未命名明细'}</strong><small>{definition ? `${definition.basis === 'fixed' ? '成果固定价' : definition.basis === 'effort' ? '人天估算' : '按数量计价'} · ${line.unit} · ${definition.outcome && definition.acceptance ? '成果已填写' : '成果待完善'}` : rule || line.unit}</small>{rowIssues.map((issue, i) => <p className="entry-issue" role="status" key={i}>{issue.message}</p>)}</th>
        <td className="entry-number-cell" data-label="数量 / 工作量"><form.TextInput name={`${path}.quantity`} labelHidden inputMode="decimal" disabled={locked} /></td><td className="entry-number-cell" data-label="未税单价"><form.TextInput name={`${path}.price`} labelHidden inputMode="decimal" disabled={locked} /></td><td className="entry-number-cell" data-label="优惠 %"><form.TextInput name={`${path}.discount`} labelHidden inputMode="decimal" disabled={locked} /></td>
        <td className="entry-net" data-label="净额（未税）"><strong>{amount ? formatMoney(amount, input.currency) : '待修正'}</strong>{!line.included && <small>可选 · 不计入合同</small>}</td>
        <td className="entry-row-actions">{onReference && <button type="button" aria-label={`引用 ${line.name}`} disabled={locked} onClick={() => onReference(line.id)}>问助手</button>}<button type="button" aria-label={`编辑 ${line.name || '新增明细'}（第${row.index + 1}项）`} aria-expanded={detailId === line.id} disabled={locked} onClick={toggleDetail}>详情</button><details className="entry-secondary-actions"><summary>更多</summary><button type="button" aria-label={`复制 ${line.name}`} disabled={locked || !array.canAppend} onClick={actions.copy}>复制</button><button type="button" aria-label={`删除 ${line.name}`} disabled={locked} onClick={actions.remove}>移除</button></details></td>
      </tr></Fragment>;
    })}</tbody></table>{array.ready && !array.rows.length && <div className="quote-empty entry-empty"><h3>选入产品与服务，开始核价</h3><p>数量、未税单价和优惠直接在表格中录入。</p></div>}</div>
    <aside hidden={!detail || !detailLine} className="entry-detail-panel" aria-label={detail ? `第${detail.index + 1}项明细详情` : '明细详情'}>{detail && detailLine && <><header><div><small>第{detail.index + 1}项</small><h3>{detailLine.name || '补充明细'}</h3></div><button type="button" autoFocus aria-label="关闭明细详情" onClick={closeDetail}>关闭</button></header><form.TextInput name={`lines[${detail.index}].name`} disabled={locked} /><form.TextArea name={`lines[${detail.index}].description`} resizable disabled={locked} /><form.TextInput name={`lines[${detail.index}].unit`} disabled={locked} /><form.Select name={`lines[${detail.index}].kind`} disabled={locked} /><form.Checkbox name={`lines[${detail.index}].included`} disabled={locked} />{detailLine.kind === 'tier' && <button type="button" className="outline" aria-label={`调整 ${detailLine.name} 档价`} disabled={locked} onClick={() => { void showDialog({ title: '数量价格规则', Dialog: props => <PricingRulesDialog {...props} line={detailLine} save={rules => editRules(detailLine.id, rules)} /> }); }}>调整起订量与档价</button>}</>}<form.FieldArray name="projectItems">{projects => <ProjectDetail form={form} projects={projects} input={input} active={detailId} disabled={locked} register={registerProjects} />}</form.FieldArray>{detail && <div className="entry-order-tools"><button type="button" disabled={locked || detail.index === 0} onClick={() => { void move(detail.key, array.rows[detail.index - 1]!.key); }}>上移</button><button type="button" disabled={locked || detail.index === array.rows.length - 1} onClick={() => { void move(detail.key, array.rows[detail.index + 2]?.key ?? null); }}>下移</button></div>}</aside></div>
    {(array.operationError || operationError) && <p role="alert" className="error-notice">{array.operationError || operationError}</p>}
    <div className="table-footer"><p className="table-caption">{array.rows.length} / {budgets.lines} 项 · Tab 切换字段 · 可选加项另列</p><button type="button" className="quiet" disabled={locked || !array.canAppend} onClick={() => { setOperationError(''); void add({ id: `line_${crypto.randomUUID().replaceAll('-', '')}`, name: '', description: '', unit: '项', quantity: '1', price: '', discount: '0', included: true, kind: 'once' }).catch(cause => setOperationError(cause instanceof Error ? cause.message : '明细加入未完成。')); }}>添加临时明细</button></div>
  </>;
}
