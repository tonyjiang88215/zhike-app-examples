import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilterSelect as SDKFilterSelect, type FilterSelectProps } from '@77-zhike/app-sdk/ui';
import { Forms, useForm, type OptionsProvider } from '@77-zhike/app-sdk/forms';

/** 小列表直接用 SDK 筛选器；大列表走 SDK 搜索分页，不截断企业项目或阶段。 */
export function FilterSelect(props: FilterSelectProps) {
  const [reset, setReset] = useState(0);
  return props.options.length <= 100 ? <SDKFilterSelect {...props} /> : <PagedPicker key={`${props.value}:${reset}`} {...props} onValueChange={value => {
    if (!value) setReset(current => current + 1);
    return props.onValueChange(value || props.options[0]!.value);
  }} />;
}
function PagedPicker({ label, value, options, disabled, placeholder, onValueChange }: FilterSelectProps) {
  const form = useForm({ schema: Forms.schema({ selection: Forms.string().label(label) }), initialValues: { selection: value } });
  const identity = JSON.stringify(options);
  const provider = useMemo<OptionsProvider>(() => ({
    async search({ query, cursor }) {
      const matches = options.filter(option => option.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      const offset = Number(cursor ?? 0);
      return { items: matches.slice(offset, offset + 100), nextCursor: offset + 100 < matches.length ? String(offset + 100) : null };
    },
    async getOption(id) { return options.find(option => option.value === id) ?? null; },
  }), [identity]);
  return <form.Form onSubmit={() => {}}><form.Combobox name="selection" options={provider} disabled={disabled} placeholder={placeholder} /><form.WithState selection={{ values: ['selection'] }}>{state => <Selection value={state.values.selection} change={onValueChange} />}</form.WithState></form.Form>;
}
function Selection({ value, change }: { value: string; change: FilterSelectProps['onValueChange'] }) {
  const previous = useRef(value);
  useEffect(() => { if (value !== previous.current) { previous.current = value; void change(value); } }, [value, change]);
  return null;
}
