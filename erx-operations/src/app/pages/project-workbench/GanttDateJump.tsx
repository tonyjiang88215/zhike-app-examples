import React from 'react';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';

const schema = Forms.schema({ date: Forms.plainDate().label('跳转日期').required() });

/** 日期草稿由 Host 表单持有；仅提交时改变时间视窗。 */
export function GanttDateJump({ date, jump }: { date: string; jump: (date: string) => void }) {
  const form = useForm({ schema, initialValues: { date } });
  return <div className="pg-jump-date"><form.Form onSubmit={values => { if (values.date) jump(values.date); }}>
    <div className="pg-date-fields"><form.PlainDateInput name="date" /><form.SubmitButton>前往</form.SubmitButton></div>
  </form.Form></div>;
}
