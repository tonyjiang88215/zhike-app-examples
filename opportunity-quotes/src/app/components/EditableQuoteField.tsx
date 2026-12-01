import { useForm } from '@77-zhike/app-sdk/forms';
import { afterEvent } from '../afterEvent.js';
import { useCallback, useEffect, useRef, useState } from 'react';

/** 未确认的文字只留在字段内部；父级报价变化不会重置输入或光标。 */
export function EditableQuoteField({ identity, label, value, displayValue, actionLabel, placeholder = '点击补充', multiline = false, disabled = false, commit, pending }: { identity?: string; label: string; value: string; displayValue?: string; actionLabel?: string; placeholder?: string; multiline?: boolean; disabled?: boolean; commit(value: string, before: string): void; pending(key: string, active: boolean): void }) {
  const [editing, setEditing] = useState(false), [error, setError] = useState('');
  const source = useRef({ value, commit, pending, disabled }); source.current = { value, commit, pending, disabled };
  const before = useRef(value), key = useRef(identity ?? label);
  useEffect(() => () => source.current.pending(key.current, false), []);
  const open = useCallback(() => afterEvent(() => { if (source.current.value.length > 4000) { setError('内容较长，请从完整编辑器继续修改；原文已保留。'); return; } before.current = source.current.value; setError(''); setEditing(true); source.current.pending(key.current, true); }), []);
  const cancel = useCallback(() => afterEvent(() => { setEditing(false); setError(''); source.current.pending(key.current, false); }), []);
  const save = useCallback((next: string) => afterEvent(() => {
    try { if (source.current.disabled) return; source.current.commit(next, before.current); setEditing(false); setError(''); source.current.pending(key.current, false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '修改未完成，输入已保留。'); }
  }), []);
  const keyboard = useCallback((event: { key: string }) => { if (event.key === 'Escape') cancel(); }, [cancel]);
  return <div className={`quote-editable${editing ? ' is-editing' : ''}`} onKeyDown={keyboard}>
    {editing ? <QuoteFieldForm label={label} initial={before.current} multiline={multiline} disabled={disabled} save={save} cancel={cancel}/>
      : <button type="button" className={`quote-field-value${actionLabel ? ' is-action' : value ? '' : ' is-empty'}`} aria-label={`修改${label}`} aria-description={value ? value.slice(0, 160) : '未填写'} disabled={disabled} onClick={open}>{actionLabel ?? (value ? displayValue ?? value : placeholder)}</button>}{error && <p role="alert">{error}</p>}
  </div>;
}

/** 单行和多行输入交给公开 Form 控件在 Host 内维护，避免跨线程受控回显覆盖连续键入。 */
function QuoteFieldForm({ label, initial, multiline, disabled, save, cancel }: { label: string; initial: string; multiline: boolean; disabled: boolean; save(value: string): void; cancel(): void }) {
  const form = useForm({ schema: { fields: { text: { type: 'string', label: `编辑${label}`, maxLength: 10000 } } }, initialValues: { text: initial } });
  return <form.Form onSubmit={values => save(values.text)}>{multiline ? <form.TextArea name="text" disabled={disabled}/> : <form.TextInput name="text" labelHidden disabled={disabled}/>}<div className="quote-field-actions"><form.SubmitButton disabled={disabled}>保存</form.SubmitButton><button type="button" className="quiet" onClick={cancel}>取消</button></div></form.Form>;
}
