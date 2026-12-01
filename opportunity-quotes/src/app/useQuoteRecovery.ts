import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConversationController, ToolCallEvent, TurnFinishedEvent, TurnStartedEvent } from '@77-zhike/app-sdk/ui';
import type { QuoteInput } from '../domain/quote.js';
import { sameQuoteTarget, validQuoteAITarget, type QuoteAITarget } from './quoteEditing.js';
import { afterEvent } from './afterEvent.js';

export type QuoteRepairContext = { request: string; reason: string };
export type QuoteRecoveryView = { phase: 'working' | 'queued' | 'repairing' | 'ready' | 'failed' | 'changed'; message: string; reason: string; refresh?: boolean };
type Issue = { reason: string; repairable: boolean };
type Source = { scenario: string; quoteId: string; versionKey: string; catalogRevision: number; input: QuoteInput; disabled: boolean; pending: boolean };
type Session = { id: number; target: QuoteAITarget; request: string; source: Source; signature: string; conversationId: string; attempt: number; turnId: string; turns: Set<string>; finished: boolean; settled: boolean; succeeded: boolean; stopped: boolean; refresh: boolean; issue?: Issue };
type Options = Source & { chat: ConversationController | null; refresh?(): Promise<void>; send(target: QuoteAITarget, text: string, repair?: QuoteRepairContext): Promise<void> };

/** 局部只读建议的一次纠错预算；运输结果未知和人工改动不得自动重发。 */
export function useQuoteRecovery(options: Options) {
  const latest = useRef(options); latest.current = options;
  const session = useRef<Session | undefined>(undefined);
  const pending = useRef(false);
  const syncing = useRef(false);
  const sequence = useRef(0), [view, setView] = useState<QuoteRecoveryView>();
  const sameSource = (value: Session) => {
    const now = latest.current;
    return now.scenario === value.source.scenario && now.quoteId === value.source.quoteId && now.versionKey === value.source.versionKey && now.chat?.state.conversationId === value.conversationId && JSON.stringify(now.input) === value.signature && !now.pending && validQuoteAITarget(value.target, now.input);
  };
  const fail = (value: Session, reason: string, changed = false, refresh = false) => {
    if (session.current !== value) return;
    value.settled = true; value.stopped = true; value.refresh = refresh; value.issue = { reason, repairable: false }; pending.current = false;
    setView({ phase: changed ? 'changed' : 'failed', message: changed ? '当前报价任务已变化，请核对后重试。' : '这次调整未完成，原报价未改动。', reason, refresh });
  };
  const settle = (value: Session, status: TurnFinishedEvent['status']) => {
    if (session.current !== value || value.settled) return;
    value.settled = true;
    if (!sameSource(value)) { fail(value, '本次调整期间报价、当前会话或编辑目标已变化。', true); return; }
    if (status === 'cancelled') { fail(value, '本次处理已停止，可以补充要求后重试。'); return; }
    if (value.succeeded && !value.issue) { pending.current = false; setView({ phase: 'ready', message: '', reason: '' }); return; }
    if (value.issue?.repairable && value.attempt === 0) { pending.current = true; setView({ phase: 'queued', message: '正在重新核对并调整…', reason: '' }); }
    else fail(value, value.issue?.reason ?? '助手尚未返回可核对的调整，可以重试或补充要求。');
  };
  const track = useCallback((target: QuoteAITarget, request: string) => {
    const now = latest.current;
    const value: Session = { id: ++sequence.current, target, request, source: now, signature: JSON.stringify(now.input), conversationId: now.chat?.state.conversationId ?? '', attempt: 0, turnId: '', turns: new Set(), finished: false, settled: false, succeeded: false, stopped: false, refresh: false };
    session.current = value; pending.current = true; setView({ phase: 'working', message: '', reason: '' });
    return value;
  }, []);
  const begin = useCallback(async (target: QuoteAITarget, request: string) => {
    const now = latest.current;
    if (pending.current || !now.chat?.state.canSend || now.disabled || now.pending || !validQuoteAITarget(target, now.input)) throw new Error('请先完成当前编辑，或等待助手就绪。');
    const previous = session.current;
    const resume = previous?.stopped && sameQuoteTarget(previous.target, target) && previous.source.scenario === now.scenario && previous.source.quoteId === now.quoteId;
    const value: Session = { id: ++sequence.current, target, request, source: now, signature: JSON.stringify(now.input), conversationId: now.chat.state.conversationId, attempt: 0, turnId: '', turns: new Set(), finished: false, settled: false, succeeded: false, stopped: false, refresh: false };
    session.current = value; pending.current = true; setView({ phase: 'working', message: '', reason: '' });
    try { await now.send(target, request, resume ? { request, reason: previous.issue?.reason ?? '重新核对本次调整。' } : undefined); } catch (cause) { const reason = cause instanceof Error ? cause.message : '发送未成功，原输入已保留。'; fail(value, reason, /报价.*变化|已同步/.test(reason), /已同步的报价.*变化/.test(reason)); throw cause; }
  }, []);
  const started = (event: TurnStartedEvent) => {
    const value = session.current;
    if (!value) return true;
    if (value.stopped || event.conversationId !== value.conversationId || value.turns.has(event.turnId)) return false;
    value.turns.add(event.turnId);
    value.turnId = event.turnId; value.finished = false; value.settled = false; value.succeeded = false; value.issue = undefined;
    return true;
  };
  const invalid = (reason: string, repairable = true) => {
    const value = session.current; if (!value || value.stopped) return;
    value.issue = { reason: reason.slice(0, 500), repairable }; value.succeeded = false;
    if (value.finished) { value.settled = false; settle(value, 'completed'); }
  };
  const accepted = () => { const value = session.current; if (value && !value.stopped) { value.succeeded = true; value.issue = undefined; if (value.finished) { pending.current = false; setView({ phase: 'ready', message: '', reason: '' }); } } };
  const tool = (event: ToolCallEvent) => {
    const value = session.current;
    if (!value || value.stopped || event.turnId !== value.turnId || event.conversationId !== value.conversationId || !['suggest-quote', 'read-quote'].includes(event.tool.key) || !['failed', 'cancelled'].includes(event.phase)) return;
    const repairable = event.phase === 'failed' && ['app_agent_tool_arguments_invalid', 'app_agent_tool_result_invalid'].includes(event.error?.code ?? '');
    value.issue = { repairable, reason: repairable ? '工具参数或结果格式未通过校验，请重新读取报价后修正。' : '本次工具调用未完成，请核对当前状态后重试。' };
  };
  const finished = (event: TurnFinishedEvent) => {
    const value = session.current;
    if (!value || event.turnId !== value.turnId || event.conversationId !== value.conversationId || value.finished) return;
    value.finished = true; settle(value, event.status);
  };
  const interrupt = (reason: string, event: { turnId?: string; conversationId?: string } = {}) => { const value = session.current; if (value && !value.stopped && (!event.turnId || event.turnId === value.turnId) && (!event.conversationId || event.conversationId === value.conversationId) && !(value.finished && value.succeeded)) { value.issue = { reason, repairable: false }; fail(value, reason); } };
  const clear = useCallback(() => { session.current = undefined; pending.current = false; setView(undefined); }, []);
  const actions = useRef({ begin, clear }); actions.current = { begin, clear };
  const retry = useCallback(async (target: QuoteAITarget) => {
    const value = session.current, now = latest.current;
    if (!value || !sameQuoteTarget(target, value.target) || pending.current || now.disabled || now.pending || !now.chat?.state.canSend) return;
    if (value.refresh) {
      if (!now.refresh) throw new Error('请重新读取当前报价后继续，原要求已保留。');
      pending.current = true; syncing.current = true; setView({ phase: 'working', message: '正在读取最新报价…', reason: '' });
      try { await now.refresh(); } catch (cause) { fail(value, cause instanceof Error ? cause.message : '读取未完成，原要求已保留。', true, true); throw cause; }
      finally { pending.current = false; syncing.current = false; }
      if (session.current !== value) return;
    }
    await actions.current.begin(target, value.request);
  }, []);

  useEffect(() => {
    const value = session.current, now = latest.current;
    if (view?.phase === 'queued' && value && !sameSource(value)) { fail(value, '本次调整期间报价或编辑目标已变化。', true); return; }
    if (view?.phase !== 'queued' || !value || value.attempt || now.disabled || now.pending || now.chat?.state.status !== 'idle' || !now.chat.state.canSend) return;
    value.attempt = 1; setView({ phase: 'repairing', message: '正在重新核对并调整…', reason: '' });
    afterEvent(() => { void (async () => {
      try {
        if (session.current !== value || value.succeeded && !value.issue) return;
        if (!sameSource(value)) { fail(value, '本次调整期间报价或当前会话已变化。', true); return; }
        const fresh = latest.current;
        if (fresh.disabled || !fresh.chat?.state.canSend || fresh.chat.state.status !== 'idle') { fail(value, '助手暂时无法继续，请就绪后重试。'); return; }
        value.turnId = ''; value.finished = false; value.settled = false;
        await fresh.send(value.target, '继续修正这次报价调整。', { request: value.request, reason: value.issue?.reason ?? '请重新核对当前报价与本次调整范围。' });
      } catch (cause) { const message = cause instanceof Error ? cause.message : ''; fail(value, /报价.*变化|已同步/.test(message) ? '已同步的报价已变化，请重新核对当前内容。' : '暂时无法继续处理，原报价和输入已保留。', /报价.*变化|已同步/.test(message), /已同步的报价.*变化/.test(message)); }
    })(); });
  }, [view?.phase, options.disabled, options.pending, options.chat?.state.status, options.chat?.state.canSend]);
  useEffect(() => { const value = session.current; if (value && pending.current && !syncing.current && !sameSource(value)) fail(value, '本次调整期间报价、当前会话或编辑目标已变化。', true); }, [options.input, options.pending, options.scenario, options.quoteId, options.versionKey, options.chat?.state.conversationId]);
  useEffect(() => () => { session.current = undefined; }, []);
  return { begin, track, started, tool, invalid, accepted, finished, interrupt, clear, retry, view, canReceive: () => !session.current?.stopped, target: session.current?.target, pending: !!view && ['working', 'queued', 'repairing'].includes(view.phase) };
}
