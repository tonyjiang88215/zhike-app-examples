import React, { useEffect } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Button } from '../../native-ui.js';
import { reviewDecisions } from '../../../shared/operating-review.js';
import { customerPremiseKeys, evidenceLabels, premiseLabels, validateDirectorData, type ArrangementData, type AttributionData, type DirectorBasis, type DirectorData, type EvidenceData, type PremiseKey } from '../../../shared/director-records.js';
import { cooperationScope } from './director-model.js';
import type { Cooperation } from './lifecycle-model.js';
export type DirectorDraft = Record<string, unknown>;
type Props = { draft?: DirectorDraft; mirror: (draft: DirectorDraft) => void; save: (data: DirectorData) => Promise<boolean>; close: () => void };
function Mirror({ values, update }: { values: Readonly<Record<string, unknown>>; update: Props['mirror'] }) {
  const encoded = JSON.stringify(values);
  useEffect(() => { update(JSON.parse(encoded) as DirectorDraft); }, [encoded]);
  return null;
}
const failed = { ok: false as const, code: 'director_not_saved', message: '尚未确认保存。请核对必填信息、发生日期及本项资料，输入已保留，可继续重试。' };
async function submit(raw: unknown, save: Props['save']) { try { return await save(validateDirectorData(raw)) ? { ok: true as const } : failed; } catch { return failed; } }
export function PremisesEditor({ customerLevel, values, excluded = [], ...props }: Props & { customerLevel: boolean; values: Partial<Record<PremiseKey, string>>; excluded?: PremiseKey[] }) {
  const keys = (Object.keys(premiseLabels) as PremiseKey[]).filter(k => customerPremiseKeys.includes(k) === customerLevel && k !== 'success_standard' && !excluded.includes(k));
  const fields = Object.fromEntries(keys.map(key => [key, { type: 'string' as const, label: premiseLabels[key], maxLength: 1500 }])) as Record<string, { type: 'string'; label: string; maxLength: number }>;
  const initial = Object.fromEntries(keys.map(key => [key, typeof props.draft?.[key] === 'string' ? props.draft[key] as string : values[key] ?? '']));
  const form = useForm({ schema: { fields }, initialValues: initial });
  return <section className="director-editor"><header><h2>{customerLevel ? '补充客户长期经营前提' : '补充本项合作的判断前提'}</h2><Button variant="ghost" onClick={props.close}>收起，保留草稿</Button></header><p className="director-meta">财务与项目资料沿用来源；这里只补经营判断中缺失的目标、责任和支持条件。</p>
    <form.Form onSubmit={values => submit({ kind: 'premises', values }, props.save)}><form.WithState selection={{ values: true, submitting: true }}>{state => <><Mirror values={state.values} update={props.mirror} /><div className="director-form-grid">{keys.map(key => <form.TextArea key={key} name={key} disabled={state.submitting} placeholder={key === 'success_owner' ? '实际我方责任人及负责范围；不等同于客户原生负责人' : key === 'success_standard' ? '先写我方提议；客户共同确认在价值依据中另行记录' : undefined} />)}</div><div className="director-form-actions"><form.SubmitButton disabled={state.submitting}>保存经营前提</form.SubmitButton><span>每次保存追加记录，清空也保留变更。</span></div></>}</form.WithState></form.Form>
  </section>;
}
export function EvidenceEditor({ dimension, ...props }: Props & { dimension: EvidenceData['dimension'] }) {
  const form = useForm({ schema: { fields: {
    text: { type: 'string', label: evidenceLabels[dimension], required: true, maxLength: 2500 },
    status: { type: 'enum', label: '这项记录是什么', required: true, options: [{ value: 'draft', label: '待讨论草稿' }, ...(dimension === 'standard' ? [] : [{ value: 'observed', label: '实际观察或收到的反馈' }]), { value: 'confirmed', label: '已发生的客户认可' }] },
    period: { type: 'string', label: '适用范围、期间与观察方法', maxLength: 800 },
    who: { type: 'string', label: '实际确认人、观察人或反馈人', maxLength: 200 },
    date: { type: 'plainDate', label: '实际发生日期', max: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()) },
    evidence: { type: 'string', label: '可回查的材料与认可边界', maxLength: 2000 },
  } }, initialValues: { text: String(props.draft?.text ?? ''), status: String(props.draft?.status ?? 'draft'), period: String(props.draft?.period ?? ''), who: String(props.draft?.who ?? ''), date: typeof props.draft?.date === 'string' ? props.draft.date : null, evidence: String(props.draft?.evidence ?? '') },
    validate: values => values.status !== 'draft' ? { fieldErrors: { ...(!values.period.trim() ? { period: '请说明局部确认的范围和期间。' } : {}), ...(!values.who.trim() ? { who: '请记录实际参与人。' } : {}), ...(!values.date ? { date: '请填写实际发生日期。' } : {}), ...(!values.evidence.trim() ? { evidence: '请记录可回查的依据。' } : {}) } } : undefined });
  return <section className="director-editor"><header><h2>补充{evidenceLabels[dimension]}的依据</h2><Button variant="ghost" onClick={props.close}>收起，保留草稿</Button></header><p className="director-meta">记录已有事实。认可标准不等于结果已达成；保存不修改项目状态。</p><form.Form onSubmit={values => submit({ kind: 'evidence', dimension, ...values }, props.save)}><form.WithState selection={{ values: true, submitting: true }}>{state => <><Mirror values={state.values} update={props.mirror} /><form.TextArea name="text" disabled={state.submitting} /><div className="director-form-grid"><form.Select name="status" disabled={state.submitting} /><form.TextArea name="period" disabled={state.submitting} /></div>{state.values.status !== 'draft' && <><div className="director-form-grid"><form.TextInput name="who" disabled={state.submitting} /><form.PlainDateInput name="date" disabled={state.submitting} /></div><form.TextArea name="evidence" disabled={state.submitting} /></>}<div className="director-form-actions"><form.SubmitButton disabled={state.submitting}>{state.values.status === 'draft' ? '保存待讨论草稿' : '保存这项已有依据'}</form.SubmitButton></div></>}</form.WithState></form.Form></section>;
}
export function ArrangementEditor({ basis, previousDecision, ...props }: Props & { basis: DirectorBasis; previousDecision?: ArrangementData['decision'] }) {
  const form = useForm({ schema: { fields: {
    decision: { type: 'enum', label: '客户总体安排', required: true, options: Object.entries(reviewDecisions).map(([value, label]) => ({ value, label })) },
    conclusion: { type: 'string', label: '本项结论与重新判断条件', required: true, maxLength: 4000 },
    support: { type: 'string', label: '支持决定与上限', maxLength: 1500 },
    exceptions: { type: 'string', label: '既有义务与总体安排的例外', maxLength: 1500 },
    next: { type: 'string', label: '下一次行动或经营对话', required: true, maxLength: 1500 },
    due: { type: 'plainDate', label: '我方计划复查日期' },
  } }, initialValues: { decision: String(props.draft?.decision ?? previousDecision ?? 'discuss'), conclusion: String(props.draft?.conclusion ?? ''), support: String(props.draft?.support ?? ''), exceptions: String(props.draft?.exceptions ?? ''), next: String(props.draft?.next ?? ''), due: typeof props.draft?.due === 'string' ? props.draft.due : null } });
  return <section className="director-editor"><header><h2>留下本次管理安排</h2><Button variant="ghost" onClick={props.close}>收起，保留草稿</Button></header><p className="director-meta">安排关联当前合作，客户总体安排保留义务例外；同时留存当前人工前提和价值依据。</p><form.Form onSubmit={values => submit({ kind: 'arrangement', ...values, basis }, props.save)}><form.WithState selection={{ values: true, submitting: true }}>{state => <><Mirror values={state.values} update={props.mirror} /><form.TextArea name="conclusion" disabled={state.submitting} /><div className="director-form-grid"><div><form.TextArea name="support" disabled={state.submitting} /><form.TextArea name="next" disabled={state.submitting} /></div><div><form.Select name="decision" disabled={state.submitting} /><form.TextArea name="exceptions" disabled={state.submitting} /><form.PlainDateInput name="due" disabled={state.submitting} /></div></div><div className="director-form-actions"><form.SubmitButton disabled={state.submitting}>保存管理安排</form.SubmitButton><span>只保存管理笔记，不自动创建任务或客户承诺。</span></div></>}</form.WithState></form.Form></section>;
}
export function AttributionEditor({ items, previous, ...props }: Props & { items: Cooperation[]; previous?: AttributionData }) {
  const initialTarget = previous?.target ? items.find(i => JSON.stringify(i.ref) === JSON.stringify(previous.target))?.key ?? '__none__' : '__none__';
  const form = useForm({ schema: { fields: {
    subject: { type: 'string', label: '需要核验的客户事项', required: true, maxLength: 800 }, owner: { type: 'string', label: '取得与核对材料的实际责任人', required: true, maxLength: 200 },
    needs: { type: 'string', label: '需取得的资料与范围', required: true, maxLength: 1500 }, next: { type: 'string', label: '下一次行动或对话', required: true, maxLength: 1500 }, due: { type: 'plainDate', label: '我方计划复查日期', required: true },
    status: { type: 'enum', label: '核验进展', required: true, options: [{ value: 'waiting', label: '等待材料' }, { value: 'materials', label: '收到材料，继续核验' }, ...(items.length ? [{ value: 'verified', label: '已凭材料核验归属' }] : [])] },
    reference: { type: 'string', label: '实际项目、合同或商机引用', maxLength: 800 }, evidence: { type: 'string', label: '核验材料及范围差异', maxLength: 2000 },
    targetKey: { type: 'enum', label: '核验对应的已有合作', options: [{ value: '__none__', label: '请选择实际合作' }, ...items.map(i => ({ value: i.key, label: i.title.slice(0, 200) }))] }, verified: { type: 'boolean', label: '我已核对这条反馈的范围、引用及材料，属于所选实际合作' },
  } }, initialValues: { subject: String(props.draft?.subject ?? previous?.subject ?? '客户反馈与实际合作的归属'), owner: String(props.draft?.owner ?? previous?.owner ?? ''), needs: String(props.draft?.needs ?? previous?.needs ?? ''), next: String(props.draft?.next ?? previous?.next ?? ''), due: typeof props.draft?.due === 'string' ? props.draft.due : previous?.due ?? null, status: String(props.draft?.status ?? previous?.status ?? 'waiting'), reference: String(props.draft?.reference ?? previous?.reference ?? ''), evidence: String(props.draft?.evidence ?? previous?.evidence ?? ''), targetKey: String(props.draft?.targetKey ?? initialTarget), verified: false } });
  return <section className="director-editor"><header><h2>把客户反馈与实际合作核对清楚</h2><Button variant="ghost" onClick={props.close}>收起，保留草稿</Button></header><form.Form onSubmit={values => { const { targetKey, ...raw } = values; const target = values.status === 'verified' ? items.find(i => i.key === targetKey) : null; return submit({ kind: 'attribution', ...raw, target: target ? cooperationScope(target).cooperation : null, verified: values.status === 'verified' && values.verified }, props.save); }}><form.WithState selection={{ values: true, submitting: true }}>{state => <><Mirror values={state.values} update={props.mirror} /><form.TextInput name="subject" disabled={state.submitting} /><div className="director-form-grid"><form.TextInput name="owner" disabled={state.submitting} /><form.PlainDateInput name="due" disabled={state.submitting} /></div><form.TextArea name="needs" disabled={state.submitting} /><form.TextArea name="next" disabled={state.submitting} /><form.Select name="status" disabled={state.submitting} />{state.values.status !== 'waiting' && <><form.TextInput name="reference" disabled={state.submitting} /><form.TextArea name="evidence" disabled={state.submitting} /></>}{state.values.status === 'verified' && <><form.Select name="targetKey" disabled={state.submitting} /><form.Checkbox name="verified" disabled={state.submitting} /></>}<div className="director-form-actions"><form.SubmitButton disabled={state.submitting}>保存归属核验记录</form.SubmitButton><span>只进入已有合作，不创建虚拟商机或CRM关联。</span></div></>}</form.WithState></form.Form></section>;
}
