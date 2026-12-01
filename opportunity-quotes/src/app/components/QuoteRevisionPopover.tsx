import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover, TextSelection, type TextSelectionMarkActivation, type TextSelectionValue } from '@77-zhike/app-sdk/ui';
import { useForm } from '@77-zhike/app-sdk/forms';
import { sameQuoteTarget, type QuoteAITarget } from '../quoteEditing.js';
import type { CanvasEditing } from './QuoteCanvasLine.js';

type Selection = { value: TextSelectionValue; source: string; part?: string };
/** App冻结原文与意见；浮层定位、键盘与录音归Host，修订仍需明确采用。 */
export function useQuoteRevisionPopover({ target, label, disabled, editing }: { target: QuoteAITarget; label: string; disabled: boolean; editing?: CanvasEditing }) {
  const [selection, setSelection] = useState<Selection>();
  const [phase, setPhase] = useState<'action' | 'editor'>('action');
  const [editingId, setEditingId] = useState(''), [editorKey, setEditorKey] = useState(0);
  const current = useRef({ target, disabled, editing, selection, editorKey, phase }); current.current = { target, disabled, editing, selection, editorKey, phase };
  const sending = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const close = useCallback(() => current.current.editing?.closeRequest(current.current.target), []);
  const changeOpen = useCallback((open: boolean) => {
    const now = current.current;
    if (!open) { now.editing?.closeRequest(now.target); return; }
    if (now.disabled || now.editing?.aiDisabled || now.editing?.busy) return;
    if (now.selection) setEditorKey(value => value + 1);
    setSelection(undefined); setEditingId(''); setPhase('editor'); now.editing?.request(now.target);
  }, []);
  const select = useCallback((value: TextSelectionValue | null, part?: string) => {
    const now = current.current;
    if (!value) { if (now.selection?.part === part && now.phase === 'action') { setSelection(undefined); now.editing?.closeRequest(now.target); } return; }
    if (now.disabled || !now.editing || now.editing.aiDisabled || now.editing.busy) return;
    if (!now.selection || now.selection.part !== part || now.selection.value.start !== value.start || now.selection.value.end !== value.end || now.selection.value.text !== value.text) setEditorKey(key => key + 1);
    setSelection({ value, source: now.editing.contextKey, part }); setPhase('action'); setEditingId(''); now.editing.request(now.target);
  }, []);
  const source = editing?.contextKey, references = editing?.references ?? [];
  useEffect(() => { if (selection && selection.source !== source) { setSelection(undefined); setEditorKey(key => key + 1); close(); } }, [source, selection, close]);
  const begin = useCallback(() => { const now = current.current; if (!now.disabled && !now.editing?.aiDisabled && !sending.current) setPhase('editor'); }, []);
  const submit = useCallback(async (comment: string) => {
    const snapshot = current.current, owner = snapshot.editing;
    if (sending.current || !alive.current || snapshot.disabled || !owner || owner.aiDisabled || owner.busy || !owner.isOpen(snapshot.target)) throw new Error('请等待助手就绪，输入已保留。');
    if (snapshot.selection && snapshot.selection.source !== owner.contextKey) throw new Error('报价已变化，请重新选择文字。');
    sending.current = true;
    try {
      await owner.sendAnnotation(snapshot.target, { comment, ...(snapshot.selection ? { text: snapshot.selection.value.text, part: snapshot.selection.part, start: snapshot.selection.value.start, end: snapshot.selection.value.end } : {}) });
      if (alive.current && current.current.editorKey === snapshot.editorKey) close();
    } finally { sending.current = false; }
  }, [close]);
  const activate = useCallback((value: TextSelectionMarkActivation) => {
    const now = current.current, reference = now.editing?.references.find(item => item.id === value.id);
    if (!reference || now.disabled || now.editing?.aiDisabled || now.editing?.busy) return;
    const context = reference.value.context as Record<string, unknown>;
    setSelection({ source: now.editing!.contextKey, part: String(context.part), value: { text: String(reference.value.text), anchor: value.anchor, start: Number(context.start), end: Number(context.end) } });
    setEditingId(value.id); setEditorKey(key => key + 1); setPhase('editor'); now.editing!.request(now.target);
  }, []);
  const blocked = disabled || !!editing?.aiDisabled || !!editing?.busy;
  return {
    handle: editing ? <span className={`quote-ai-handle${editing.isOpen(target) ? ' is-active' : ''}`}><Popover open={!!editing.isOpen(target)} onOpenChange={changeOpen} label={`用AI处理${label}`} icon="message-square" anchor={selection?.value.anchor} appearance={phase === 'action' ? 'selection' : 'revision'} disabled={blocked}>
      <QuoteRequestEditor key={editorKey} phase={phase} begin={begin} label={label} initial={String(references.find(reference => reference.id === editingId)?.value.comment ?? '')} disabled={blocked} submit={submit}/>
    </Popover></span> : null,
    selectable: (children: ReactNode, part?: string) => editing ? <TextSelection disabled={blocked} onSelectionChange={value => select(value, part)} onMarkActivate={activate} marks={references.filter(reference => reference.type === 'annotation').flatMap((reference, index) => {
      const context = reference.value.context as Record<string, unknown>;
      if (!context || context.scenario !== editing.scope.scenario || context.quoteId !== editing.scope.quoteId || context.versionKey !== editing.scope.versionKey || !sameQuoteTarget(context.target as QuoteAITarget, target) || part && context.part !== part) return [];
      return [{ id: reference.id, text: String(reference.value.text), start: Number(context.start), end: Number(context.end), ordinal: index + 1 }];
    })}>{children}</TextSelection> : children,
    panel: null,
  };
}
function QuoteRequestEditor({ phase, begin, label, initial, disabled, submit }: { phase: 'action' | 'editor'; begin(): void; label: string; initial: string; disabled: boolean; submit(comment: string): Promise<void> }) {
  const form = useForm({ schema: { fields: { request: { type: 'string', label: `对${label}的要求`, required: true, maxLength: 2000 } } }, initialValues: { request: initial } });
  return <form.Form onSubmit={async values => { try { await submit(values.request.trim()); return { ok: true }; } catch (cause) { return { ok: false, code: 'quote_request_failed', message: cause instanceof Error ? cause.message : '发送未完成，输入已保留。' }; } }}><div className="quote-comment-editor" hidden={phase !== 'editor'}>
    <form.TextArea name="request" labelHidden appearance="revision" placeholder="描述更改或提出问题" disabled={disabled}/>
  </div><div className="quote-selection-actions" hidden={phase !== 'action'}><button type="button" aria-label="请求更改" disabled={disabled} onClick={begin}>请求更改<span className="quote-shortcut" aria-label="Shift加Command或Ctrl加X">⇧⌘X</span></button></div></form.Form>;
}
