import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Stack, Typography } from '@77-zhike/app-sdk/ui';

/** SDK表单持有输入；仅外部全选/清空重建该小表单，自身勾选的回传不重建控件。 */
export function QuoteChoice({ label, checked, disabled, change, inline = false }: { inline?: boolean; label: string; checked: boolean; disabled: boolean; change(value: boolean): void }) {
  const [revision, setRevision] = useState(0);
  const current = useRef({ checked, disabled, change }); current.current = { checked, disabled, change };
  const observed = useRef(checked), previous = useRef(checked);
  useEffect(() => {
    if (previous.current === checked) return;
    previous.current = checked;
    if (observed.current !== checked) { observed.current = checked; setRevision(value => value + 1); }
  }, [checked]);
  const notify = useCallback((value: boolean) => {
    if (current.current.disabled) { observed.current = current.current.checked; setRevision(value => value + 1); return; }
    observed.current = value; current.current.change(value);
  }, []);
  return <ChoiceForm key={revision} label={label} initial={checked} disabled={disabled} change={notify} inline={inline}/>;
}
function ChoiceForm({ label, initial, disabled, change, inline }: { inline: boolean; label: string; initial: boolean; disabled: boolean; change(value: boolean): void }) {
  const form = useForm({ schema: { fields: { selected: { type: 'boolean', label } } }, initialValues: { selected: initial } });
  return <form.Form onSubmit={() => {}}>{inline ? <Stack direction="row" align="center" gap="small"><Stack style={{ width: '24px', flexShrink: 0 }}><form.Checkbox name="selected" disabled={disabled} labelHidden/></Stack><Typography.Body>{label}</Typography.Body></Stack> : <form.Checkbox name="selected" disabled={disabled}/>}<form.WithState selection={{ values: ['selected'] }}>{state => <ChoiceObserver value={state.values.selected} change={change}/>}</form.WithState></form.Form>;
}
function ChoiceObserver({ value, change }: { value: boolean; change(value: boolean): void }) {
  const previous = useRef(value);
  useEffect(() => { if (previous.current !== value) { previous.current = value; change(value); } }, [value, change]);
  return null;
}
