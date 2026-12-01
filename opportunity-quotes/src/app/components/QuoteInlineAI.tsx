import { useQuoteRevisionPopover } from './QuoteRevisionPopover.js';
import type { ReactNode } from 'react';
import { afterEvent } from '../afterEvent.js';
import { useCallback, useRef, useState } from 'react';
import type { QuoteAITarget } from '../quoteEditing.js';
import type { CanvasEditing } from './QuoteCanvasLine.js';
import { useForm } from '@77-zhike/app-sdk/forms';

/** 入口与结果分开放置；全页目标由助手持有，当前输入留在稳定的对象组件中。 */
function useLegacyQuoteAIBlock({ target, label, disabled, editing }: { target: QuoteAITarget; label: string; disabled: boolean; editing?: CanvasEditing }) {
  const [visited, setVisited] = useState(false), [writing, setWriting] = useState(false), [fault, setFault] = useState('');
  const current = useRef({ target, disabled, editing }); current.current = { target, disabled, editing };
  const open = useCallback(() => afterEvent(() => { setVisited(true); current.current.editing?.request(current.current.target); }), []);
  const close = useCallback(() => current.current.editing?.closeRequest(), []);
  const submit = useCallback(async (text: string) => {
    const snapshot = current.current;
    if (!text.trim() || snapshot.disabled || !snapshot.editing || snapshot.editing.aiDisabled || snapshot.editing.busy || !snapshot.editing.isOpen(snapshot.target)) throw new Error('请等待当前编辑或请求完成，输入已保留。');
    try { setFault(''); setWriting(false); await snapshot.editing.send(snapshot.target, text); } catch (cause) { setWriting(false); setFault(cause instanceof Error ? cause.message : '未能发送，请重试。'); throw cause; }
  }, []);
  const retry = useCallback(async () => { const value = current.current; if (value.disabled || value.editing?.busy || !value.editing?.isOpen(value.target)) return; try { setFault(''); await value.editing?.retry?.(value.target); } catch (cause) { setFault(cause instanceof Error ? cause.message : '暂时无法重试，输入已保留。'); } }, []);
  const keep = useCallback(() => { const value = current.current; if (!value.disabled && value.editing?.isOpen(value.target) && ['failed', 'changed'].includes(value.editing?.recovery?.(value.target)?.phase ?? '')) value.editing?.discard?.(value.target); }, []);
  const rewrite = useCallback(() => setWriting(true), []);
  const shown = editing?.isOpen(target) ?? false, active = editing?.active(target) ?? false, busy = !!editing?.busy;
  const result = editing?.review(target), blocked = disabled || !!editing?.aiDisabled || busy;
  const responseId = editing?.responseId(target) ?? '';
  const recovery = editing?.recovery?.(target), failed = !!recovery && ['failed', 'changed'].includes(recovery.phase);
  const acceptedResponse = useRef('');
  if (!recovery || recovery.phase === 'ready') acceptedResponse.current = responseId;
  const responseKey = acceptedResponse.current;
  const showInput = !busy && (writing || !!editing?.awaiting(target) || !result && !failed);
  return {
    handle: editing ? <button type="button" className={`quote-ai-handle${shown ? ' is-active' : ''}`} aria-label={`用AI处理${label}`} aria-expanded={shown} title="根据客户反馈调整报价" disabled={blocked} onClick={open}><svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-5 4v-4Z"/><path d="M8 9h8M8 13h5"/></svg></button> : null,
    panel: visited ? <div className="quote-inline-ai" hidden={!shown}><div className="quote-local-request" aria-label={`${label}的AI编辑`}>
      <p role="alert" hidden={!failed || writing}>{recovery?.message}</p>
      <details open={!failed} hidden={busy && !failed || writing || !result}><summary hidden={!failed}>查看上次建议（尚未采用）</summary>{result}</details>
      <div hidden={!failed || writing}><div className="quote-field-actions"><button type="button" aria-label={recovery?.refresh ? '读取最新报价并重试' : '重试这次调整'} disabled={blocked} onClick={retry}>{recovery?.refresh ? '读取最新报价并重试' : '重试'}</button><button type="button" className="quiet" disabled={blocked} onClick={rewrite}>补充要求</button><button type="button" className="quiet" aria-label="保留原报价并结束调整" disabled={disabled} onClick={keep}>保留原报价</button></div><details><summary>查看原因</summary><p>{recovery?.reason}</p></details></div>
      <div hidden={!showInput}><QuoteFeedbackForm key={responseKey} label={label} disabled={blocked} busy={busy} awaiting={!!editing?.awaiting(target)} submit={submit} close={close}/></div>
      {active && busy && !failed && <p role="status">{recovery?.message || '正在核对相关报价内容…'}</p>}{!failed && (fault || active && editing?.error) && <p role="alert">{fault || editing?.error}</p>}
      <div className="quote-field-actions" hidden={showInput || busy || failed}><button type="button" className="quiet" disabled={blocked} onClick={rewrite}>继续调整</button><button type="button" className="quiet" onClick={close}>收起</button></div>
    </div></div> : null,
  };
}
function QuoteFeedbackForm({ label, disabled, busy, awaiting, submit, close }: { label: string; disabled: boolean; busy: boolean; awaiting: boolean; submit(text: string): Promise<void>; close(): void }) {
  const form = useForm({ schema: { fields: { request: { type: 'string', label: `对${label}的要求`, maxLength: 2000 } } }, initialValues: { request: '' } });
  return <form.Form onSubmit={async values => { try { await submit(values.request); return { ok: true }; } catch (cause) { return { ok: false, code: 'quote_request_failed', message: cause instanceof Error ? cause.message : '发送未完成，输入已保留。' }; } }}><form.TextArea name="request" resizable disabled={disabled} placeholder={awaiting ? '补充这条信息，继续完成本次调整…' : '粘贴客户反馈，或说明这次要调整什么…'}/><form.WithState selection={{ values: ['request'], submitting: true }}>{state => <div className="quote-field-actions"><form.SubmitButton disabled={disabled || state.submitting || !state.values.request.trim()}>生成建议</form.SubmitButton><button type="button" className="quiet" disabled={busy || state.submitting} onClick={close}>收起</button></div>}</form.WithState></form.Form>;
}
export function QuoteInlineAI(props: { target: QuoteAITarget; label: string; disabled: boolean; editing?: CanvasEditing }) {
  const block = useQuoteAIBlock(props);
  return <div className="quote-ai-inline-entry">{block.handle}{block.panel}</div>;
}

export function useQuoteAIBlock(props: { target: QuoteAITarget; label: string; disabled: boolean; editing?: CanvasEditing }) {
  const legacy = useLegacyQuoteAIBlock(props), popover = useQuoteRevisionPopover(props);
  return props.target.kind === 'task' && props.target.anchor ? popover : { ...legacy, selectable: (children: ReactNode, _part?: string) => children };
}
