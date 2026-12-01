import React, { useEffect, useState } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Banner, Button, LoadingState, Stack, Typography } from '@77-zhike/app-sdk/ui';
import readOptions from '../server/functions/read-director-field-options.server';
import saveBinding from '../server/functions/save-director-field-binding.server';
type Options = Awaited<ReturnType<typeof readOptions>>;
function FieldEditor({ initial, saved }: { initial: Options; saved: (value: Options) => void }) {
  const optional = (items: { value: string; label: string }[]) => [{ value: '__none__', label: '暂不绑定，保留管理笔记补充' }, ...items];
  const form = useForm({ schema: { fields: {
    customerGoal: { type: 'enum', label: '客户长期业务目标（人工维护）', options: optional(initial.goals) },
    successOwner: { type: 'enum', label: '客户成功负责人（真实成员属性）', options: optional(initial.owners.filter(f => f.value !== 'owner_id')) },
    conditionsClues: { type: 'enum', label: '商机采购条件 AI 线索（独立候选）', options: optional(initial.clues) },
    successClues: { type: 'enum', label: '商机成功标准 AI 线索（独立候选）', options: optional(initial.clues) },
  } }, initialValues: { customerGoal: initial.config.customerGoal ?? '__none__', successOwner: initial.config.successOwner ?? '__none__', conditionsClues: initial.config.conditionsClues ?? '__none__', successClues: initial.config.successClues ?? '__none__' } });
  return <form.Form onSubmit={async values => {
    try { const result = await saveBinding({ config: { version: 1, customerGoal: values.customerGoal === '__none__' ? null : values.customerGoal, successOwner: values.successOwner === '__none__' ? null : values.successOwner, conditionsClues: values.conditionsClues === '__none__' ? null : values.conditionsClues, successClues: values.successClues === '__none__' ? null : values.successClues }, expectedRevision: initial.revision }); saved(result); return { ok: true }; }
    catch { return { ok: false, code: 'director_fields_not_saved', message: '未能保存。请核对字段的公开类型与读取范围；配置冲突时重新读取，输入已保留。' }; }
  }}><form.Select name="customerGoal" /><form.Select name="successOwner" /><form.Select name="conditionsClues" /><form.Select name="successClues" /><form.SubmitButton>保存经营属性绑定</form.SubmitButton></form.Form>;
}
export function DirectorFieldSettings() {
  const [state, setState] = useState<Options | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setError(''); readOptions().then(value => { if (active) setState(value); }, () => { if (active) setError('经营属性目录未能读取，请核对管理员与对象读取权限。'); }); return () => { active = false; }; }, [attempt]);
  return <Stack gap="medium"><Typography.Body variant="strong">总监经营属性</Typography.Body><Typography.Caption>绑定明确的公开字段。长期目标与客户成功负责人在原生客户资料维护；AI只读取独立候选，不覆盖成功标准确认或人工采购核实。自动填充的输入变量与提示词在对象属性配置中维护。</Typography.Caption>{error && <Banner tone="error">{error}</Banner>}{notice && <Banner tone="success">{notice}</Banner>}{state ? <FieldEditor key={state.revision} initial={state} saved={value => { setState(value); setNotice('经营属性绑定已核对并保存，刷新工作台后读取。'); }} /> : !error && <LoadingState label="正在读取客户与商机的实际字段…" />}<Button variant="outline" onClick={() => { setState(null); setAttempt(a => a + 1); }}>重新读取属性目录</Button></Stack>;
}
