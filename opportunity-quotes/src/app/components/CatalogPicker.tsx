import { useCallback, useRef, useState } from 'react';
import { showDialog, type DialogProps } from '@77-zhike/app-sdk/client';
import { NativeDOM, SearchInput, FilterSelect } from '@77-zhike/app-sdk/ui';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import { budgets, type QuoteInput, type QuoteLine } from '../../domain/quote.js';
import { catalogLine, type CatalogItem, type CatalogState } from '../../domain/catalog.js';
import { presetLabels, type Preset } from '../../domain/presets.js';
import { presetOptions } from '../quoteForm.js';
import styles from '../workbench.css?inline';
import { RecordCatalogSelection } from './RecordCatalogSelection.js';

type Props = { state: CatalogState; input: QuoteInput; preset: Preset; allModes?: boolean; disabled: boolean; add(line: QuoteLine): Promise<void>; reload(): void };
const price = (item: CatalogItem) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: item.currency, minimumFractionDigits: 2 }).format(Number(item.line.price));
function rule(item: CatalogItem, input: QuoteInput): string {
  if (item.line.tier) return `${item.line.tier.minimum} ${item.line.unit}起订 · 超过 ${item.line.tier.threshold} ${item.line.unit}，单价 ${item.line.tier.abovePrice} · ${input.volumeMode === 'graduated' ? '分段计价' : '整单档价'}`;
  if (item.line.kind === 'monthly') return `月费 · 按本报价 ${input.months} 个月计算`;
  if (item.mode === 'recurring') return '一次性费用 · 不随合同月份重复计算';
  if (item.mode === 'project') return `按${item.line.unit}计价 · 服务范围随报价保留`;
  return '一次性费用 · 按数量计价';
}
export function CatalogPicker(props: Props) {
  const latest = useRef(props); latest.current = props;
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const open = useCallback(() => {
    const opening = latest.current;
    if (opening.disabled) return;
    setError('');
    let selection: QuoteLine[] = [];
    void showDialog({ title: '添加产品与服务', Dialog: dialog => opening.state.paged ? <RecordCatalogSelection input={opening.input} {...dialog} select={lines => { selection = lines; }}/ > : <CatalogSelection {...opening} {...dialog} select={lines => { selection = lines; }} /> }).then(async () => {
      if (selection.length && latest.current.disabled) throw new Error('报价当前不可编辑。');
      let count = 0;
      if (selection.length && opening.state.paged) latest.current.reload();
      for (const line of selection) {
        if (latest.current.input.currency !== opening.input.currency) throw new Error('报价状态已变化，请核对当前明细后重新选品。');
        await latest.current.add(line);
        count++; setNotice(`已加入 ${count} 项，可在明细中调整数量与成交价。`);
      }
    }).catch(cause => setError(`${cause instanceof Error ? cause.message : '选品未完成。'} 请核对当前明细后重新选品，已加入的项目不会重复提交。`));
  }, []);
  return <section className={`catalog-picker${props.state.catalog.confirmed ? ' catalog-ready' : ''}`}><div className="catalog-toolbar"><button type="button" disabled={props.disabled} className="outline" onClick={open}>添加产品／服务</button><p>{props.state.catalog.confirmed ? '企业目录 · 支持批量选入' : '产品与服务尚未配置，请联系管理员维护目录'}</p></div>{notice && <p className="catalog-added" role="status">{notice}</p>}{error && <p className="error-notice" role="alert">{error}</p>}</section>;
}
function CatalogSelection({ state, input, preset, allModes, select, hideDialog }: Props & DialogProps & { select(lines: QuoteLine[]): void }) {
  const items = state.catalog.items;
  const existing = new Set(input.lines.map(line => line.catalogItemId));
  const [query, setQuery] = useState(''), [mode, setMode] = useState<string>(allModes ? 'all' : preset), [onlySelected, setOnlySelected] = useState(false);
  const [expanded, setExpanded] = useState<string>('');
  const schema = Forms.schema(Object.fromEntries(items.map((item, i) => [`pick_${i}`, Forms.boolean().label(`${existing.has(item.line.id) ? '新增独立明细' : '选择'} ${item.line.name}`)])));
  const form = useForm({ schema, initialValues: Object.fromEntries(items.map((_, i) => [`pick_${i}`, false])) });
  const chosen = (values: Readonly<Record<string, unknown>>) => items.filter((item, i) => values[`pick_${i}`] === true);
  return <NativeDOM label="企业目录选品" styles={styles}><section className="catalog-dialog"><form.Form onSubmit={async values => {
    const selected = chosen(values), remaining = budgets.lines - input.lines.length;
    if (!selected.length || selected.length > remaining || selected.some(item => item.currency !== input.currency)) return { ok: false, code: 'selection_invalid', message: '请核对所选项目、币种与剩余明细名额。' };
    select(selected.map(catalogLine)); hideDialog(); return { ok: true };
  }}><form.WithState selection={{ values: true, submitting: true }}>{state => {
    const selected = chosen(state.values), slots = budgets.lines - input.lines.length;
    const visible = items.filter(item => onlySelected ? selected.includes(item) : (mode === 'all' || item.mode === mode) && `${item.line.name} ${item.line.description}`.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()));
    return <><div className="selection-intro"><p>勾选所需产品与服务，加入后再调整数量与成交价。</p><span>{presetLabels[preset]} · {input.currency}</span></div><div className="selection-filters"><div className="sdk-field"><SearchInput label="搜索产品或服务" value={query} disabled={state.submitting} onValueChange={value => { setQuery(value); setOnlySelected(false); }} /></div><div className="sdk-field"><FilterSelect label="目录分类" value={mode} disabled={state.submitting} options={[{ value: 'all', label: '全部目录' }, ...presetOptions]} onValueChange={value => { setMode(value); setOnlySelected(false); }} /></div></div><div className="selection-list-head"><span>{onlySelected ? '已选项目' : '产品与服务'}</span><span>标准未税价 / 单位</span></div><div className="selection-results">{visible.map(item => {
      const index = items.indexOf(item), picked = selected.includes(item), mismatch = item.currency !== input.currency;
      const locked = state.submitting || mismatch || !picked && selected.length >= slots;
      return <article key={item.line.id} className={`selection-row${picked ? ' is-picked' : ''}`}><div className="selection-product"><strong>{item.line.name}</strong><p>{rule(item, input)}</p>{existing.has(item.line.id) && <span className="selection-existing">报价中已有 · 重复选择将新增独立行</span>}<button type="button" className="spec-toggle" aria-expanded={expanded === item.line.id} disabled={state.submitting} onClick={() => setExpanded(expanded === item.line.id ? '' : item.line.id)}>{expanded === item.line.id ? '收起规格与范围' : '查看规格与范围'}</button>{expanded === item.line.id && <p className="selection-spec">{item.line.description || '暂无补充规格。'}</p>}</div><div className="selection-price"><strong>{price(item)}</strong><span>{item.currency} / {item.line.unit}{item.line.kind === 'monthly' ? ' / 月' : ''}</span>{item.free && Number(item.line.price) === 0 && <small>免费价格已确认</small>}</div><div className="selection-control">{<form.Checkbox name={`pick_${index}`} disabled={locked} labelHidden />}{mismatch && <small>币种不一致</small>}</div></article>;
    })}{!visible.length && <div className="selection-empty">{onlySelected ? '尚未选择项目。' : '没有匹配的产品或服务，请调整关键词或分类。'}</div>}</div><footer className="selection-footer"><div><button type="button" className="selection-review" disabled={state.submitting} onClick={() => setOnlySelected(!onlySelected)}>{onlySelected ? '返回目录' : `查看已选（${selected.length}）`}</button><p>{selected.length >= slots ? `本次已选满，可取消勾选后更换。剩余 ${slots} 个明细名额。` : `还可选择 ${slots - selected.length} 项 · 标准价格随本报价保留`}</p></div><div className="selection-actions"><button type="button" className="outline" disabled={state.submitting} onClick={hideDialog}>取消</button><form.SubmitButton disabled={state.submitting || !selected.length || selected.length > slots}>{state.submitting ? '正在加入…' : `加入报价（${selected.length}）`}</form.SubmitButton></div></footer></>;
  }}</form.WithState></form.Form></section></NativeDOM>;
}
