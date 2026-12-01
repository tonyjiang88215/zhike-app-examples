import { useState } from 'react';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import { FilterSelect } from '@77-zhike/app-sdk/ui';
import { confirm } from '@77-zhike/app-sdk/client';
import { sceneTemplates } from '../../domain/templates.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { FormDirty } from './FormDirty.js';

/** 模板组合属于现有目录配置；只保存引用，不复制价格或业务资料。 */
export function TemplateBindings({ catalog, disabled, save, onDirtyChange }: { catalog: QuoteCatalog; disabled: boolean; save(catalog: QuoteCatalog): Promise<boolean>; onDirtyChange(dirty: boolean): void }) {
  const [selected, setSelected] = useState(sceneTemplates[0]!.id);
  const [dirty, setDirty] = useState(false);
  const template = sceneTemplates.find(template => template.id === selected)!;
  const references = catalog.templateBindings?.find(binding => binding.templateId === selected)?.catalogIds ?? template.catalogIds;
  return <section className="template-settings"><h2>模板选品组合</h2><p>为常用场景指定本企业产品与服务；使用时读取目录当前价格，历史报价保持原价。</p><FilterSelect label="配置场景模板" value={selected} options={sceneTemplates.map(template => ({ value: template.id, label: template.name }))} disabled={disabled} onValueChange={async value => { if (dirty && !await confirm({ title: '切换模板组合？', description: '当前组合修改未保存，切换将放弃修改。' })) return; setDirty(false); onDirtyChange(false); setSelected(value); }} /><BindingForm key={`${selected}:${JSON.stringify(references)}`} templateId={selected} mode={template.mode} references={references} catalog={catalog} disabled={disabled} save={save} onDirtyChange={value => { setDirty(value); onDirtyChange(value); }} /></section>;
}
function BindingForm({ templateId, mode, references, catalog, disabled, save, onDirtyChange }: { templateId: string; mode: string; references: readonly string[]; catalog: QuoteCatalog; disabled: boolean; save(catalog: QuoteCatalog): Promise<boolean>; onDirtyChange(dirty: boolean): void }) {
  const options = [{ value: 'none', label: '请选择目录项目' }, ...catalog.items.filter(item => item.mode === mode && item.currency === 'CNY').map(item => ({ value: item.line.id, label: item.line.name }))];
  const initial = { items: references.length ? references.map(id => ({ catalogId: options.some(option => option.value === id) ? id : 'none' })) : [{ catalogId: 'none' }] };
  const schema = Forms.schema({ items: Forms.array({ catalogId: Forms.enum(options).label('模板产品或服务') }).label('模板选品组合').min(1).max(20) });
  const form = useForm({ schema, initialValues: initial, validationMode: 'onSubmit', validate: values => {
    const ids = values.items.map(item => item.catalogId);
    return ids.includes('none') || new Set(ids).size !== ids.length ? { formError: '请选择有效且不重复的目录项目。' } : undefined;
  } });
  return <form.Form onSubmit={async values => { const templateBindings = [...(catalog.templateBindings ?? []).filter(binding => binding.templateId !== templateId), { templateId, catalogIds: values.items.map(item => item.catalogId) }]; return await save({ ...catalog, templateBindings }) ? { ok: true } : { ok: false, code: 'template_save_failed', message: '模板组合未保存，输入已保留，请核对后重试。' }; }}><form.WithState selection={{ values: true, submitting: true }}>{state => <><FormDirty dirty={JSON.stringify(state.values) !== JSON.stringify(initial)} change={onDirtyChange} /><form.FieldArray name="items">{array => <>{array.rows.map(row => <div className="template-binding-row" key={row.key}><form.Select name={`items[${row.index}].catalogId`} disabled={disabled || state.submitting || array.pending} /><button type="button" className="quiet" aria-label={`移除组合项目 ${row.index + 1}`} disabled={disabled || state.submitting || array.pending || array.rows.length <= 1} onClick={() => { void array.remove(row.key); }}>移除组合项目</button></div>)}<button type="button" className="outline" disabled={disabled || state.submitting || array.pending || !array.canAppend} onClick={() => { void array.append({ catalogId: 'none' }); }}>添加组合项目</button></>}</form.FieldArray><form.SubmitButton disabled={disabled || state.submitting}>保存模板组合</form.SubmitButton></>}</form.WithState></form.Form>;
}
