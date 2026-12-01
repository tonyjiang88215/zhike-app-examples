import { useCallback, useEffect, useRef, useState } from 'react';
import { type QuoteInput } from '../../domain/quote.js';
import { validateCatalog, type CatalogItem, type CatalogState, type QuoteCatalog } from '../../domain/catalog.js';
import { presetLabels, type Preset } from '../../domain/presets.js';
import { Forms, useForm, type FormValues } from '@77-zhike/app-sdk/forms';
import { confirm } from '@77-zhike/app-sdk/client';
import { lineFields, lineToValues, valuesToLine, presetOptions, currencyOptions } from '../quoteForm.js';
import { FormDirty } from './FormDirty.js';

export { CatalogPicker } from './CatalogPicker.js';
const itemSchema = Forms.schema({ ...lineFields, mode: Forms.enum(presetOptions).label('分类'), currency: Forms.enum(currencyOptions).label('币种'), free: Forms.boolean().label('确认为免费项目（允许零单价）') });
type ItemValues = FormValues<typeof itemSchema>;
const itemValues = (item: CatalogItem): ItemValues => ({ ...lineToValues(item.line), mode: item.mode, currency: item.currency, free: item.free });
const valuesItem = (values: Readonly<ItemValues>): CatalogItem => {
  const { mode, currency, free, ...line } = values;
  return { mode: mode as Preset, currency: currency as QuoteInput['currency'], free, line: valuesToLine(line) };
};
type EditorProps = { state: CatalogState; save(catalog: QuoteCatalog): Promise<boolean>; reload(): Promise<boolean>; editable?: boolean; busy: boolean; onDirtyChange(dirty: boolean): void };
export function CatalogEditor({ state, save, reload, editable = true, busy, onDirtyChange }: EditorProps) {
  const [draft, setDraft] = useState<QuoteCatalog>(() => structuredClone(state.catalog));
  const [selected, setSelected] = useState(state.catalog.items[0]?.line.id ?? '');
  const [itemDirty, setItemDirty] = useState(false), [session, setSession] = useState(0);
  const item = draft.items.find(entry => entry.line.id === selected) ?? draft.items[0];
  const dirty = itemDirty || JSON.stringify(draft) !== JSON.stringify(state.catalog);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const discardItem = async () => !itemDirty || await confirm({ title: '切换目录项目？', description: '当前项目修改尚未保存。切换将放弃这些修改；可取消后先保存目录。' });
  return <section className="catalog-editor"><div className="catalog-editor-head"><div><h2>企业报价目录</h2><p>统一维护产品、服务与标准价格。修改不影响已经选入的明细或历史报价。</p></div><button type="button" className="outline" disabled={!editable || busy} onClick={async () => { if (dirty && !await confirm({ title: '放弃目录修改？', description: '重新加载后，未保存的修改将丢失。' })) return; if (await reload()) { setDraft(structuredClone(state.catalog)); setItemDirty(false); setSession(value => value + 1); } }}>重新加载目录</button></div><div className="catalog-editor-layout"><nav aria-label="目录项目">{draft.items.map(entry => <button type="button" key={entry.line.id} aria-label={`编辑目录 ${entry.line.name || '未命名项目'}`} className={entry.line.id === item?.line.id ? 'selected' : ''} disabled={busy} onClick={async () => { if (entry.line.id === item?.line.id || !await discardItem()) return; setItemDirty(false); setSelected(entry.line.id); }}><strong>{entry.line.name || '未命名项目'}</strong><small>{presetLabels[entry.mode]} · {entry.currency} {entry.line.price || '待定价'}</small></button>)}<button type="button" className="outline" disabled={!editable || busy || draft.items.length >= 50} onClick={async () => {
    if (!await discardItem()) return;
    const id = `item_${crypto.randomUUID().replaceAll('-', '')}`;
    setDraft(previous => ({ ...previous, items: [...previous.items, { mode: item?.mode ?? 'equipment', currency: item?.currency ?? 'CNY', free: false, line: { id, name: '', description: '', unit: '项', quantity: '1', price: '', discount: '0', kind: 'once', included: true } }] })); setItemDirty(false); setSelected(id);
  }}>新增目录项</button></nav>{item ? <CatalogItemForm key={`${item.line.id}_${session}`} item={item} catalog={draft} confirmed={state.catalog.confirmed} disabled={!editable || busy} save={save} onDirtyChange={setItemDirty} remove={() => { setDraft(previous => ({ ...previous, items: previous.items.filter(entry => entry.line.id !== item.line.id) })); setSelected(''); setItemDirty(false); }} /> : <div className="catalog-empty"><h3>建立产品与服务目录</h3><p>添加名称、规格与标准价格，销售即可搜索选入报价。</p><button type="button" className="primary" disabled>保存并启用目录</button></div>}</div><p className="catalog-status">{dirty ? '目录修改尚未保存。' : ''}{draft.items.length} / 50 项。标准价格供工作区成员共享选用。{!editable && '当前账户不可维护目录。'}</p></section>;
}
function CatalogItemForm({ item, catalog, confirmed, disabled, save, onDirtyChange, remove }: { item: CatalogItem; catalog: QuoteCatalog; confirmed: boolean; disabled: boolean; save(catalog: QuoteCatalog): Promise<boolean>; onDirtyChange(dirty: boolean): void; remove(): void }) {
  const merged = (values: Readonly<ItemValues>) => ({ ...catalog, confirmed: true, items: catalog.items.map(entry => entry.line.id === item.line.id ? valuesItem(values) : entry) });
  const form = useForm({ schema: itemSchema, initialValues: itemValues(item), validationMode: 'onSubmit', validate: values => { try { validateCatalog(merged(values)); } catch (cause) { return { formError: cause instanceof Error ? cause.message : '请核对目录。' }; } } });
  const submitSource = useRef({ save, merged }); submitSource.current = { save, merged };
  const submit = useCallback(async (values: Readonly<ItemValues>) => await submitSource.current.save(submitSource.current.merged(values)) ? { ok: true as const } : { ok: false as const, code: 'catalog_save_failed', message: '目录未保存，修改已保留，请核对提示后重试。' }, []);
  return <div className="catalog-item-editor"><form.Form onSubmit={submit}><form.WithState selection={{ values: true, submitting: true }}>{state => {
    const dirty = JSON.stringify(valuesItem(state.values)) !== JSON.stringify(item), locked = disabled || state.submitting;
    let error = ''; try { validateCatalog(merged(state.values)); } catch (cause) { error = cause instanceof Error ? cause.message : '请核对目录。'; }
    return <><FormDirty dirty={dirty} change={onDirtyChange} /><form.TextInput name="name" disabled={locked} /><div className="detail-fields"><form.Select name="mode" disabled={locked} /><form.Select name="currency" disabled={locked} /><form.TextInput name="price" disabled={locked} description="标准单价（未税），选入报价后独立保留。" /><form.TextInput name="quantity" disabled={locked} description="选入报价时的默认数量。" /></div><form.TextArea name="description" resizable disabled={locked} /><div className="detail-fields"><form.TextInput name="unit" disabled={locked} /><form.Select name="kind" disabled={locked} /></div>{state.values.kind === 'tier' && <div className="detail-fields tier-fields"><form.TextInput name="minimum" disabled={locked} /><form.TextInput name="threshold" disabled={locked} /><form.TextInput name="abovePrice" disabled={locked} /></div>}<div className="free-option"><form.Checkbox name="free" disabled={locked} /></div><button type="button" className="quiet" disabled={locked || catalog.items.length <= 1} onClick={remove}>移除目录项</button>{error && <p className="error-notice" role="alert">{error}</p>}<div className="catalog-save"><p>核对当前项目后保存目录。</p><form.SubmitButton disabled={locked || !!error}>{confirmed ? '保存目录' : '保存并启用目录'}</form.SubmitButton></div></>;
  }}</form.WithState></form.Form></div>;
}
