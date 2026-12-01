import React, { useEffect, useRef } from 'react';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import type { ProjectAudience } from '../../../shared/project-workbench.js';

function ChangedValue<T>({ value, change }: { value: T; change: (value: T) => void }) {
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current !== value) { previous.current = value; change(value); }
  }, [value, change]);
  return null;
}
const purposeSchema = Forms.schema({ audience: Forms.enum([{ value: 'internal', label: '内部项目复盘' }, { value: 'customer', label: '客户进展草稿' }]).label('本次资料用途') });
const noteSchema = Forms.schema({ note: Forms.string().label('本次补充 · 待核实').max(4000) });

export function MeetingPurpose({ value, change }: { value: ProjectAudience; change: (value: ProjectAudience) => void }) {
  const form = useForm({ schema: purposeSchema, initialValues: { audience: value } });
  return <form.Form onSubmit={() => {}}><form.RadioGroup name="audience" /><form.WithState selection={{ values: ['audience'] }}>{state => <ChangedValue value={state.values.audience as ProjectAudience} change={change} />}</form.WithState></form.Form>;
}
export function MeetingNote({ value, change }: { value: string; change: (value: string) => void }) {
  const form = useForm({ schema: noteSchema, initialValues: { note: value } });
  return <form.Form onSubmit={() => {}}><form.TextArea name="note" description="补充仅用于本次准备，不保存到 ERP。" placeholder="例如：本次复盘需要核对的范围、仍待确认的问题。" /><form.WithState selection={{ values: ['note'] }}>{state => <ChangedValue value={state.values.note} change={change} />}</form.WithState></form.Form>;
}
export function MeetingChoice({ label, checked, disabled, change }: { label: string; checked: boolean; disabled: boolean; change: (value: boolean) => void }) {
  const schema = Forms.schema({ selected: Forms.boolean().label(label) });
  const form = useForm({ schema, initialValues: { selected: checked } });
  return <form.Form onSubmit={() => {}}><form.Checkbox name="selected" disabled={disabled} /><form.WithState selection={{ values: ['selected'] }}>{state => <ChangedValue value={state.values.selected} change={change} />}</form.WithState></form.Form>;
}
