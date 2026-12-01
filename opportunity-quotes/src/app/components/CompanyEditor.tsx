import { useState } from 'react';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import { confirm } from '@77-zhike/app-sdk/client';
import { validateCompany, type CompanyProfile, type CompanyState } from '../../domain/document.js';
import { FormDirty } from './FormDirty.js';
const schema = Forms.schema({ name: Forms.string().label('报价方公司全称').max(200), address: Forms.string().label('报价方地址').max(500), phone: Forms.string().label('报价方电话').max(100), email: Forms.string().label('报价方邮箱').max(200) });
type Props = { state: CompanyState; editable: boolean; busy: boolean; save(value: CompanyProfile): Promise<boolean>; reload(): Promise<boolean>; onDirtyChange(dirty: boolean): void };
export function CompanyEditor(props: Props) {
  const [session, setSession] = useState(0);
  return <CompanyForm key={session} {...props} reset={() => setSession(value => value + 1)} />;
}
function CompanyForm({ state, editable, busy, save, reload, onDirtyChange, reset }: Props & { reset(): void }) {
  const [open, setOpen] = useState(!state.company.name);
  const form = useForm({ schema, initialValues: { name: state.company.name, address: state.company.address, phone: state.company.phone, email: state.company.email }, validationMode: 'onSubmit', validate: values => { try { validateCompany({ schemaVersion: 1, ...values }); } catch (cause) { return { formError: cause instanceof Error ? cause.message : '请核对企业抬头。' }; } } });
  return <section className="company-editor"><div className="company-heading"><div><h2>报价方资料</h2><p>{state.company.name || '填写公司全称，完善客户报价件的报价方抬头。'}</p></div><button type="button" className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起企业抬头' : '编辑企业抬头'}</button></div><form.Form onSubmit={async values => await save({ schemaVersion: 1, ...values }) ? { ok: true } : { ok: false, code: 'company_save_failed', message: '抬头未保存，请核对提示后重试。' }}><form.WithState selection={{ values: true, submitting: true }}>{snapshot => {
    const draft = { schemaVersion: 1 as const, ...snapshot.values }, dirty = JSON.stringify(draft) !== JSON.stringify(state.company), disabled = !editable || busy || snapshot.submitting;
    let error = ''; try { validateCompany(draft); } catch (cause) { error = cause instanceof Error ? cause.message : '请核对企业抬头。'; }
    return <><FormDirty dirty={dirty} change={onDirtyChange} /><div hidden={!open}><div className="detail-fields"><form.TextInput name="name" disabled={disabled} /><form.TextInput name="address" disabled={disabled} /><form.TextInput name="phone" type="tel" disabled={disabled} /><form.TextInput name="email" type="email" disabled={disabled} /></div>{error && <p role="alert">{error}</p>}<div className="company-actions"><p>管理员统一维护。修改不会重写历史报价。</p><button type="button" className="quiet" disabled={disabled} onClick={async () => { if (dirty && !await confirm({ title: '放弃抬头修改？', description: '重新加载后，未保存的修改将丢失。' })) return; if (await reload()) reset(); }}>重新加载企业抬头</button><form.SubmitButton disabled={disabled || !dirty || !!error || !draft.name.trim()}>保存企业抬头</form.SubmitButton></div></div></>;
  }}</form.WithState></form.Form></section>;
}
