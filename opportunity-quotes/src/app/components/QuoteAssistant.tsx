import { useQuoteHistory } from '../useQuoteHistory.js';
import { QuoteHistoryContext, QuoteHistoryResult, historyResult } from './QuoteHistoryResult.js';
import { createQuoteAnnotation, prepareQuoteAnnotation } from '../quoteAnnotations.js';
import { useQuoteRevision } from '../useQuoteRevision.js';
import { showDialog } from '@77-zhike/app-sdk/client';
import { createDraftSnapshot, publicDocument, type QuoteSnapshot } from '../../domain/quote.js';
import { QuoteCanvasReviewActions, QuoteRevisionChoices } from './QuoteCanvasReviewActions.js';
import { QuotePreviewAction } from './QuotePreviewAction.js';
import { QuoteProposalEvidence } from './QuoteProposalEvidence.js';
import reviewStyles from '../task-view.css?inline';
import evidenceStyles from '../ai-proposal.css?inline';
import type { QuoteRevision } from '../../domain/quote-revision.js';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { JsonValue } from '@77-zhike/app-sdk';
import { Conversation, useConversation, NativeDOM, Stack, SplitLayout, Typography, Button, DescriptionList, type PreparedConversationReference, type ConversationController, type ToolResultView, type ToolCallEvent, type TurnStartedEvent, type TurnFinishedEvent, type ConversationErrorEvent } from '@77-zhike/app-sdk/ui';
import { applySuggestion, quoteDraftVersion, hasQuoteChanges, selectSuggestion, suggestionGroups, type QuoteSuggestion, type SuggestionGroup } from '../../domain/assistant.js';
import { preparationHash, type QuotePreparation } from '../../domain/preparation.js';
import type { DocumentContext } from '../../domain/document.js';
import { QuoteTaskSuggestion } from './QuoteTaskSuggestion.js';
import { QuoteEntryHeading, QuoteEntryContext } from './QuoteTaskEntry.js';
import { QuoteTaskCanvas } from './QuoteTaskCanvas.js';
import { QuoteTaskHeader } from './QuoteTaskHeader.js';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteDraft } from '../../domain/draft.js';
import type { CatalogState } from '../../domain/catalog.js';
import { afterEvent } from '../afterEvent.js';
import { quoteToValues } from '../quoteForm.js';
import { quoteRpc } from '../quoteRpc.js';
import { buildQuoteAssistantContext, buildPreparationContext, quoteAssistantSignature, quoteInputRevision, type QuoteAssistantSource } from '../quoteAssistantContext.js';
import { validateProposal, proposalChoices, companionInput, initialInput, type QuoteProposal, type Alternative } from '../../domain/quote-proposals.js';
import { QuoteCompanion } from './QuoteCompanion.js';
import { QuoteAlternatives } from './QuoteAlternatives.js';
import { QuoteSuggestionPanel } from './QuoteSuggestionPanel.js';
import { assertLocalProposal, validQuoteAITarget, taskProposalPending, sameQuoteTarget, targetLabel, type QuoteAITarget, type QuoteEdit } from '../quoteEditing.js';
import type { CanvasEditing } from './QuoteCanvasLine.js';
import { useQuoteRecovery, type QuoteRepairContext } from '../useQuoteRecovery.js';
import { canReviewInline } from '../quoteInlineReview.js';
import { QuoteSuggestionContext, QuoteSuggestionResult } from './QuoteSuggestionResult.js';

const toolRenderers = { 'suggest-quote': QuoteSuggestionResult, 'quote-history': QuoteHistoryResult };
// 正式宿主可能尚未提供局部控制器；仅通过公开导出选择既有Conversation路径。
const useSupportedConversation = typeof useConversation === 'function' ? useConversation : () => null;

/** 反馈跟随可见编辑值；采用权限仍使用完整草稿版本，不能以此替代。 */
function feedbackSignature(input: QuoteInput): string {
  return JSON.stringify(quoteToValues(input), (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
}
function background(source: QuoteAssistantSource) {
  try { return { context: buildQuoteAssistantContext(source), error: '' }; }
  catch (cause) { return { context: '', error: cause instanceof Error ? cause.message : '报价资料暂不可用，输入已保留。' }; }
}
type Candidate = { obsolete?: boolean; target?: QuoteAITarget; id: number; choices: (Alternative & { selected: SuggestionGroup[] })[]; active: number; base: string; companion?: QuoteProposal; initial?: QuoteProposal; preparationRevision?: string; operationKey: string; toolCallId: string };
type Entry = { start(): Promise<QuotePreparation>; recent?: QuoteDraft; resume(): void; openRecords(): void; openProducts(): void; error?: string };
export function QuoteAssistant({ entry, onBeforeInitial, onRevisionBarrier, onDraftsSettled, input, catalog, catalogRevision, customer, opportunity, scenario, quoteId = '', quotes, navigation, resources, onNewTask, onReviewSave, preparation, onInitial, documentContext, onCreate, versionKey, disabled, onApply, onController, onPrepare, onRefreshCatalog, onRefreshDraft, onEdit, undo, canUndo, draftStatus, saved, savedSnapshot, onPendingEditChange, children }: QuoteAssistantSource & { onDraftsSettled?(): Promise<void>; onRevisionBarrier?(flush: () => Promise<void>): void; entry?: Entry; onBeforeInitial?(): Promise<boolean>; saved?: boolean; savedSnapshot?: QuoteSnapshot; onPendingEditChange?(active: boolean): void; onEdit?(edit: QuoteEdit): void; undo?(): void; canUndo?: boolean; draftStatus?: ReactNode; navigation?: ReactNode; resources?(actions?: ReactNode): ReactNode; onNewTask?(): void; onReviewSave?(): void; preparation?: QuotePreparation | null; onInitial?(draft: QuoteDraft): Promise<boolean>; documentContext?: DocumentContext | null; onCreate?(proposal: QuoteProposal, operationKey: string): Promise<boolean>; scenario: string; versionKey: string; catalogRevision: number; disabled: boolean; onPrepare?(): Promise<void>; onRefreshCatalog?(): Promise<boolean>; onRefreshDraft?(input: QuoteInput): void; onApply(input: QuoteInput): void; onController?(controller: ConversationController | null, show?: () => void): void; children(proposal: ReactNode, revisionPending?: boolean): ReactNode }) {
  const source = { input, catalog, customer, opportunity, scenario, quoteId, quotes };
  const initialSource = useRef<{ scenario: string; quoteId: string; versionKey: string; input: QuoteInput } | undefined>(undefined);
  const localEdits = useRef(new Set<string>()), preparedTarget = useRef<QuoteAITarget | undefined>(undefined);
  const [requestTarget, setRequestTarget] = useState<QuoteAITarget | undefined>();
  const openRequest = useCallback((target: QuoteAITarget) => afterEvent(() => setRequestTarget(target)), []), closeRequest = useCallback((target?: QuoteAITarget) => afterEvent(() => setRequestTarget(previous => !target || sameQuoteTarget(previous, target) ? undefined : previous)), []);
  const [localTarget, setLocalTarget] = useState<QuoteAITarget | undefined>(), [localError, setLocalError] = useState(''), [pendingEdits, setPendingEdits] = useState(false);
  const pendingChange = useRef(onPendingEditChange); pendingChange.current = onPendingEditChange;
  const trackEdit = useCallback((key: string, active: boolean) => { if (active) localEdits.current.add(key); else localEdits.current.delete(key); setPendingEdits(localEdits.current.size > 0); pendingChange.current?.(localEdits.current.size > 0); }, []);
  const current = useRef({ input, catalog, catalogRevision, versionKey, disabled, quoteId, scenario }); current.current = { input, catalog, catalogRevision, versionKey, disabled, quoteId, scenario };
  const base = useRef(''), generation = useRef(0), applying = useRef(false);
  const activeTurn = useRef(''), receipt = useRef(0), preparedTurnToken = useRef('');
  const receivedViews = useRef(new Set<string>());
  const repairContext = useRef<QuoteRepairContext | undefined>(undefined);
  const repairFailure = useRef('');
  const refreshReceipt = useRef<{ scenario: string; quoteId: string; before: string; expected: string; finish(error?: Error): void } | undefined>(undefined);
  const preparing = !!entry || !!preparation;
  const [conversationStarted, setConversationStarted] = useState(!!preparation);
  const entryAction = useRef(entry); entryAction.current = entry;
  const openRecords = useCallback(() => entryAction.current?.openRecords(), []);
  const openProducts = useCallback(() => entryAction.current?.openProducts(), []);
  const preparationRef = useRef(preparation); if (!preparation && !entry) preparationRef.current = null;
  else if (preparation && (!preparationRef.current || preparationRef.current.scenario !== preparation.scenario)) preparationRef.current = preparation;
  const preparationBarrier = useRef<Promise<void>>(Promise.resolve());
  const [prepared, setPrepared] = useState(() => { try { return preparing ? { context: buildPreparationContext(scenario, catalog), error: '' } : background(source); } catch (cause) { return { context: '', error: cause instanceof Error ? cause.message : '目录暂不可用' }; } });
  const latestSource = useRef(source); latestSource.current = source;
  const prepareAction = useRef(onPrepare); prepareAction.current = onPrepare;
  const chat = useSupportedConversation({ agentId: 'quote-assistant', scenario, context: prepared.context,
    prepareTurn: async ({ text, references }) => {
      if (applying.current) throw new Error('正在处理本次修订，请稍后继续讨论。');
      await persistence.flush();
      if (localEdits.current.size) throw new Error('请先完成或取消正在编辑的字段，原输入已保留。');
      preparedTarget.current = undefined;
      if (!references.some(reference => reference.type === 'quote-target')) { setLocalTarget(undefined); setLocalError(''); repairContext.current = undefined; recovery.clear(); }
      if (entryAction.current && !preparationRef.current) {
        if (references.some(ref => ref.type !== 'quote-version')) throw new Error('当前尚无工作报价，请移除旧明细引用。');
        preparationRef.current = await entryAction.current.start();
      }
      if (preparationRef.current) {
        const selected = initialSource.current;
        if (references.some(ref => ref.type !== 'quote-version' && (ref.type !== 'annotation' || !selected))) throw new Error('当前尚无工作报价，请移除旧明细引用。');
        const revision = selected ? await quoteInputRevision(selected.input) : '';
        const preparedReferences = await Promise.all(references.map(ref => ref.type === 'annotation' ? prepareQuoteAnnotation(ref, selected!, revision) : quoteHistory.prepareReference(ref)));
        if (selected?.versionKey !== initialSource.current?.versionKey || selected?.input !== initialSource.current?.input) throw new Error('候选报价已变化，请重新选择。');
        const turnToken = crypto.randomUUID();
        const context: JsonValue = { kind: 'quote-preparation', turnToken, scenario, background: buildPreparationContext(scenario, latestSource.current.catalog), ...(selected ? { candidate: JSON.parse(JSON.stringify({ input: selected.input, revision })) as JsonValue } : {}) };
        preparedTurnToken.current = turnToken;
        return { context, references: preparedReferences };
      }
      if (repairContext.current) {
        try {
          const original = current.current;
          const remote = await quoteRpc<QuoteDraft | null>('draftGet', original.quoteId ? { scenario: original.scenario, quoteId: original.quoteId } : undefined);
          if (!remote || (remote.quoteId ?? '') !== original.quoteId || remote.conversationScenario !== original.scenario || await quoteDraftVersion(remote.input) !== await quoteDraftVersion(original.input)) throw new Error('已同步的报价已变化，请重新核对当前内容。');
          const freshCatalog = await quoteRpc<CatalogState>('catalog');
          if (freshCatalog.revision !== original.catalogRevision) {
            if (!onRefreshCatalog || !await onRefreshCatalog()) throw new Error('目录暂时无法更新，请稍后重试。');
            await new Promise<void>(resolve => afterEvent(resolve));
          }
          if (current.current.scenario !== original.scenario || current.current.quoteId !== original.quoteId || JSON.stringify(current.current.input) !== JSON.stringify(original.input)) throw new Error('报价已变化，请核对后重试。');
        } catch (cause) { repairFailure.current = cause instanceof Error ? cause.message : ''; throw cause; }
      }
      const source = latestSource.current, snapshot = current.current, revision = await quoteInputRevision(source.input);
      const serialized = JSON.stringify(source.input);
      const turnToken = crypto.randomUUID();
      const preparedTurn = {
        context: { kind: 'quote-editor' as const, turnToken, scenario, quoteId: source.quoteId, catalogRevision: snapshot.catalogRevision, revision, versionKey: snapshot.versionKey, background: buildQuoteAssistantContext(source), ...(repairContext.current ? { repair: repairContext.current } : {}) },
        references: await Promise.all(references.map(async (reference): Promise<PreparedConversationReference> => {
          if (reference.type === 'quote-version') return quoteHistory.prepareReference(reference);
          if (reference.type === 'quote-working') {
            if(reference.value.scenario!==scenario || reference.value.quoteId!==source.quoteId) throw new Error('工作报价引用已切换，请重新选择。');
            return {...reference,revision,snapshot:JSON.parse(JSON.stringify({input:source.input,sourceId:snapshot.versionKey})) as JsonValue};
          }
          if (reference.type === 'annotation') {
            if (references.some(item => item.type === 'quote-target')) throw new Error('请不要混合单次局部请求与待发送批注。');
            const prepared = prepareQuoteAnnotation(reference, { scenario, quoteId: source.quoteId ?? '', versionKey: snapshot.versionKey, input: source.input }, revision);
            preparedTarget.current = { kind: 'task' };
            return prepared;
          }
          if (!['quote-line', 'quote-target'].includes(reference.type) || reference.value.scenario !== scenario || (reference.value.quoteId ?? '') !== source.quoteId) throw new Error('引用不属于当前报价。');
          if (reference.type === 'quote-target') {
            const target = reference.value.target as QuoteAITarget;
            if (!validQuoteAITarget(target, source.input)) throw new Error('局部目标已失效，请重新选择。');
            if (preparedTarget.current) throw new Error('一次只处理一个局部目标。');
            preparedTarget.current = target;
            return { ...reference, revision, snapshot: { target, content: target.kind === 'task' ? { anchor: target.anchor ?? null, request: '在当前报价上落实这次客户反馈。没有要求变化的工作量、单价、优惠、税率和付款沿用原值，不重新提问；只问真正阻碍本次服务范围或金额确定的问题。' } : target.kind === 'line' ? source.input.lines.find(line => line.id === target.lineId)! : target.kind === 'field' ? source.input[target.field] ?? '' : '从企业目录新增', instruction: target.kind === 'task' ? '锚点用于理解上下文；相关明细与条款一次整理为同份suggest-quote候选，澄清也用suggest-quote.questions。用户明确后续确认且不影响本次价款的条件按该约定写入，不重复阻断；不猜数量、日期或承诺，不创建另一份报价、不自动采用或正式保存。' : '仅修改该目标；不得顺带改其他行或整单条件。' } };
          }
          const line = source.input.lines.find(item => item.id === reference.value.lineId);
          if (!line) throw new Error('引用的明细已删除，请重新选择。');
          const { id, name, description, unit, quantity, price, discount, kind, included } = line;
          return { ...reference, label: name || '未命名明细', revision, snapshot: { id, name, description, unit, quantity, price, discount, kind, included } };
        })),
      };
      if (!repairContext.current) await prepareAction.current?.();
      const latest = current.current;
      if (localEdits.current.size || latest.disabled || latest.scenario !== snapshot.scenario || latest.quoteId !== snapshot.quoteId || latest.versionKey !== snapshot.versionKey || JSON.stringify(latest.input) !== serialized || latest.catalogRevision !== snapshot.catalogRevision || preparationRef.current) throw new Error('报价在准备发送期间已变化，请核对后重新发送；输入已保留。');
      preparedTurnToken.current = turnToken;
      if (references.some(reference => reference.type === 'annotation')) {
        const target: QuoteAITarget = { kind: 'task' };
        setLocalTarget(target);
        recovery.track(target, JSON.stringify({ request: text, annotations: preparedTurn.references.map(reference => reference.snapshot) }));
      }
      return preparedTurn;
    },
  });
  useEffect(() => { onController?.(chat, () => afterEvent(() => { setAssistantOpen(true); setEditorOpen(false); })); return () => onController?.(null); }, [chat, onController]);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const contextStale = prepared.context !== quoteAssistantSignature(source);
  const [candidates, setCandidates] = useState<Record<string, Candidate | null>>({});
  const candidate = candidates[quoteId] ?? null;
  const initialCanvas = useMemo(() => {
    if (!candidate?.initial) return undefined;
    try { return initialInput(candidate.initial, catalog, () => `initial_${crypto.randomUUID().replaceAll('-', '')}`); } catch { return undefined; }
  }, [candidate?.initial, catalog]);
  const persistence = useQuoteRevision({ scenario, quoteId, enabled: !preparing, restore: revision => {
    receipt.current = Math.max(receipt.current, revision.id);
    const { sourceId, ...restored } = revision;
    setCandidates(previous => ({ ...previous, [quoteId]: { ...restored, obsolete: restored.obsolete || sourceId !== current.current.versionKey } }));
    setLocalTarget(revision.target); setReviewExpanded(true);
  } });
  useEffect(() => { onRevisionBarrier?.(async () => { if (applying.current) throw new Error('正在处理本次修订，请稍后再离开。'); await persistence.flush(); if (applying.current) throw new Error('正在处理本次修订，请稍后再离开。'); }); return () => onRevisionBarrier?.(async () => {}); }, [onRevisionBarrier, persistence.flush]);
  const persistCandidate = (value: Candidate, target = quoteId) => {
    if (!preparing && !value.initial && !value.companion && value.choices.every(choice => choice.patch.basis) && value.choices.some(choice => hasQuoteChanges(choice.patch))) persistence.save({ ...value, sourceId: sources.current.get(target) ?? versionKey } as QuoteRevision, target);
  };
  const setCandidate = (value: Candidate | null) => { if (value) persistCandidate(value); setCandidates(previous => ({ ...previous, [quoteId]: value })); };
  const sources = useRef(new Map<string, string>()), arrivals = useRef(new Map<string, number>());
  const turnSources = useRef(new Map<string, string>());
  const candidateRef = useRef(candidate); candidateRef.current = candidate;
  const [turnBusy, setBusy] = useState(false), [feedback, setFeedback] = useState({ text: '', signature: '' }), [adopting, setAdopting] = useState(false);
  const busy = turnBusy || !!chat && ['preparing', 'running', 'stopping'].includes(chat.state.status);
  useEffect(() => {
    const receipt = refreshReceipt.current;
    if (!receipt) return;
    const value = current.current, signature = JSON.stringify(value.input);
    if (localEdits.current.size || value.scenario !== receipt.scenario || value.quoteId !== receipt.quoteId || signature !== receipt.before && signature !== receipt.expected) receipt.finish(new Error('本地编辑或报价任务已变化，原要求已保留。'));
    else if (signature === receipt.expected && !value.disabled) receipt.finish();
  }, [input, disabled, quoteId, scenario, pendingEdits]);
  useEffect(() => () => refreshReceipt.current?.finish(new Error('报价页面已离开。')), []);
  const recovery = useQuoteRecovery({ scenario, quoteId, versionKey, catalogRevision, input, disabled: disabled || adopting, pending: pendingEdits, chat, refresh: async () => {
    const original = current.current;
    if (localEdits.current.size || original.disabled || !onRefreshDraft) throw new Error('请先完成当前编辑，原要求已保留。');
    const draft = await quoteRpc<QuoteDraft | null>('draftGet', original.quoteId ? { scenario: original.scenario, quoteId: original.quoteId } : undefined);
    if (!draft || (draft.quoteId ?? '') !== original.quoteId || draft.conversationScenario !== original.scenario || (draft.sourceId ?? '') !== original.versionKey) throw new Error('报价来源已变化，请从报价入口重新读取。');
    if (localEdits.current.size || current.current.disabled || current.current.scenario !== original.scenario || current.current.quoteId !== original.quoteId || JSON.stringify(current.current.input) !== JSON.stringify(original.input)) throw new Error('本地编辑已变化，已保留当前输入，请核对后再读取。');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => receipt.finish(new Error('报价同步尚未完成，原要求已保留，请稍后重试。')), 5000);
      const receipt = { scenario: original.scenario, quoteId: original.quoteId, before: JSON.stringify(original.input), expected: JSON.stringify(draft.input), finish(error?: Error) { clearTimeout(timer); if (refreshReceipt.current === receipt) refreshReceipt.current = undefined; error ? reject(error) : resolve(); } };
      refreshReceipt.current = receipt;
      onRefreshDraft(draft.input);
    });
  }, send: (target, text, repair) => sendLocalRequest(target, text, repair) });
  const setNotice = (text: string, value = current.current.input) => setFeedback({ text, signature: feedbackSignature(value) });
  const notice = feedback.signature === feedbackSignature(input) ? feedback.text : '';
  useEffect(() => { setFeedback(value => value.signature && value.signature !== feedbackSignature(input) ? { text: '', signature: '' } : value); }, [input]);
  useEffect(() => { setFeedback({ text: '', signature: '' }); }, [chat?.state.conversationId]);
  const [assistantOpen, setAssistantOpen] = useState(true);
  const quoteHistory = useQuoteHistory({chat,scenario,quoteId,prepare:onPrepare,disabled:disabled||busy||pendingEdits,show:()=>{setAssistantOpen(true);setEditorOpen(false);}});
  const [selectionView, setSelectionView] = useState<{ id: number; active: number; open: boolean }>();
  useEffect(() => {
    if (sources.current.has(quoteId) && sources.current.get(quoteId) !== versionKey) { setCandidate(null); setNotice(''); }
    sources.current.set(quoteId, versionKey);
  }, [versionKey, quoteId]);
  const [reviewingSave, setReviewingSave] = useState(false);
  const [editorOpen, setEditorOpen] = useState(!preparing && !input.lines.length), [editorVisited, setEditorVisited] = useState(!preparing && !input.lines.length), [reviewExpanded, setReviewExpanded] = useState(false);
  const openEditor = useCallback(() => afterEvent(() => { setReviewingSave(false); setEditorVisited(true); setEditorOpen(true); }), []);
  const closeEditor = useCallback(() => afterEvent(() => setEditorOpen(false)), []);
  useEffect(() => () => { generation.current++; }, []);
  const receive = async (event: ToolCallEvent) => {
    recovery.tool(event);
    if (event.turnId === activeTurn.current && event.tool.key === 'quote-history' && event.phase === 'succeeded') { const result=historyResult(event.result); if(result?.kind==='registration' && typeof result.id==='string') quoteHistory.setPendingId(result.id); }
    if (event.turnId !== activeTurn.current || event.tool.key !== 'suggest-quote' || event.phase !== 'succeeded' || event.result === undefined) return;
    await receiveResult(event.result, event.toolCallId, event.turnId);
  };
  const receiveResult = async (result: unknown, toolCallId: string, turnId?: string, turnToken?: string) => {
    if (candidateRef.current?.toolCallId === toolCallId || preparedTarget.current && !recovery.canReceive()) return;
    const epoch = generation.current, arrival = ++receipt.current;
    try {
      const proposal = validateProposal(result, true);
      if (proposal.basis && proposal.basis.catalogRevision !== current.current.catalogRevision) {
        const fresh = await quoteRpc<CatalogState>('catalog');
        if (fresh.revision === proposal.basis.catalogRevision && fresh.paged && onRefreshCatalog && await onRefreshCatalog()) {
          current.current = { ...current.current, catalog: fresh.catalog, catalogRevision: fresh.revision };
        }
      }
      const snapshot = current.current;
      if (preparedTarget.current) assertLocalProposal(proposal, preparedTarget.current);
      const basis = proposal.basis, target = basis?.quoteId ?? '';
      if (preparationRef.current) {
        await preparationBarrier.current;
        const preparedSource = preparationRef.current;
        if (turnToken && turnToken !== preparedTurnToken.current || !preparedSource || !basis || basis.quoteId || basis.scenario !== preparedSource.scenario || basis.catalogRevision !== current.current.catalogRevision || basis.draftVersion !== await preparationHash({ scenario: preparedSource.scenario, revision: preparedSource.revision }) || turnId !== undefined && activeTurn.current !== turnId || generation.current !== epoch) return;
        if (proposal.companion || proposal.alternatives) throw new Error('请先形成首份报价。');
        if (proposal.initial) initialInput(proposal, current.current.catalog, () => `initial_${crypto.randomUUID().replaceAll('-', '')}`);
        setCandidate({ id: arrival, choices: [{ name: '本轮需求', reason: '', patch: proposal.initial ? { basis } : proposal, selected: [] }], active: 0, base: JSON.stringify(current.current.input), preparationRevision: preparedSource.revision, ...(proposal.initial ? { initial: proposal } : {}), operationKey: crypto.randomUUID(), toolCallId });
        setNotice(''); return;
      }
      if (proposal.initial) return;
      // 无报价变更的全局检查由工具消息独立承载，不投影为文档中的候选。
      if (!preparedTarget.current && !hasQuoteChanges(proposal)) { setNotice(''); return; }

      if (turnSources.current.has(target) && turnSources.current.get(target) !== sources.current.get(target)) return;
      arrivals.current.set(target, arrival);
      if (basis && basis.scenario !== snapshot.scenario) return;
      let sourceInput = snapshot.input;
      if (target !== snapshot.quoteId) {
        if (!target || !basis) return;
        const draft = await quoteRpc<QuoteDraft>('draftGet', { scenario: basis.scenario, quoteId: target }); sourceInput = draft.input;
      }
      const serialized = JSON.stringify(sourceInput);
      const valid = !basis || basis.catalogRevision === snapshot.catalogRevision && basis.draftVersion === await quoteDraftVersion(sourceInput);
      if (valid && preparedTarget.current && !proposal.alternatives && !proposal.companion && hasQuoteChanges(proposal)) applySuggestion(sourceInput, proposal, () => `preview-${crypto.randomUUID()}`, snapshot.catalog);
      if (valid && proposal.alternatives) for (const choice of proposalChoices(proposal)) applySuggestion(sourceInput, choice.patch, () => `preview-${crypto.randomUUID()}`, snapshot.catalog);
      if (valid && proposal.companion) companionInput(proposal, sourceInput, snapshot.catalog, () => `preview-${crypto.randomUUID()}`);
      if (turnToken && turnToken !== preparedTurnToken.current || generation.current !== epoch || arrivals.current.get(target) !== arrival || current.current.scenario !== snapshot.scenario || turnSources.current.has(target) && turnSources.current.get(target) !== sources.current.get(target)) return;
      if (preparedTarget.current && !recovery.canReceive()) return;
      const choices = proposal.companion ? [{ name: proposal.companion.name, reason: '', patch: { basis } }] : proposalChoices(proposal);
      const received: Candidate = { ...(preparedTarget.current ? { target: preparedTarget.current } : {}), id: arrival, choices: choices.map(choice => ({ ...choice, selected: [] })), active: 0, base: basis ? serialized : base.current, ...(!valid ? { obsolete: true } : {}), ...(proposal.companion ? { companion: proposal } : {}), operationKey: crypto.randomUUID(), toolCallId }; persistCandidate(received, target); setCandidates(previous => ({ ...previous, [target]: received })); if (preparedTarget.current) { if (valid) recovery.accepted(); else recovery.invalid('报价或目录版本已变化，请重新读取当前报价。'); } setNotice('');
    } catch (cause) { const message = cause instanceof Error ? cause.message : '建议未通过校验，请让助手重新整理。'; if (preparedTarget.current) { recovery.invalid(message, /格式|不支持|只处理当前报价|选择范围|版本依据|不能混合|重复调整/.test(message)); } else setNotice(message); }
  };
  // 工具消息可独立于实时观察回调到达；只接收本次发送的结果，历史重绘不激活。
  const receiveViewAction = useRef<(view: ToolResultView) => Promise<void>>(async () => {});
  receiveViewAction.current = async view => {
    const context = view.turnContext && typeof view.turnContext === 'object' && !Array.isArray(view.turnContext) ? view.turnContext : {};
    if (view.readOnly || !preparedTurnToken.current || context.turnToken !== preparedTurnToken.current || receivedViews.current.has(view.toolCallId) || dismissed.has(view.toolCallId)) return;
    receivedViews.current.add(view.toolCallId);
    if (candidateRef.current?.toolCallId !== view.toolCallId) await receiveResult(view.result, view.toolCallId, undefined, preparedTurnToken.current);
  };
  const receiveView = useCallback((view: ToolResultView) => receiveViewAction.current(view), []);
  const option = candidate?.choices[candidate.active];
  const stale = !!candidate && (candidate.obsolete || candidate.base !== JSON.stringify(input) || !!preparationRef.current && candidate.preparationRevision !== preparationRef.current.revision || !!option!.patch.basis && option!.patch.basis.catalogRevision !== catalogRevision);
  let next: QuoteInput | undefined, fullNext: QuoteInput | undefined, selectedPatch: QuoteSuggestion | null = null, invalid = '';
  if (candidate && !stale && hasQuoteChanges(option!.patch)) {
    try {
      // 未选部分仍须通过完整领域校验，不能用选择绕过伪造目录或非法行。
      let previewIndex = 0;
      fullNext = applySuggestion(input, option!.patch, () => { let id: string; do { id = `preview-${candidate.id}-${previewIndex++}`; } while (input.lines.some(line => line.id === id)); return id; }, catalog);
      selectedPatch = selectSuggestion(option!.patch, option!.selected);
      next = selectedPatch ? applySuggestion(input, selectedPatch, () => `preview-${crypto.randomUUID()}`, catalog) : input;
    }
    catch (cause) { invalid = cause instanceof Error ? cause.message : '建议不能填入当前报价'; }
  }
  const reject = async () => {
    if (applying.current || disabled || busy || recovery.pending || !candidate) return;
    const chosen = candidate;
    applying.current = true; setAdopting(true);
    try {
      if (!chosen.initial && !chosen.companion && chosen.choices.every(choice => choice.patch.basis) && chosen.choices.some(choice => hasQuoteChanges(choice.patch))) await persistence.resolve('revisionDismiss', chosen.operationKey);
      await new Promise<void>(resolve => afterEvent(() => {
        if (candidateRef.current === chosen) { recovery.clear(); generation.current++; setDismissed(previous => new Set([...previous, chosen.toolCallId])); setCandidate(null); if (chosen.target) setRequestTarget(undefined); setNotice('已保留原报价。'); }
        resolve();
      }));
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : '尚未保存放弃操作，请重试。'); }
    finally { applying.current = false; setAdopting(false); }
  };
  const select = (selected: SuggestionGroup[]) => {
    if (applying.current || disabled || busy || recovery.pending || recoveryFailed || stale || invalid || !candidate || candidateRef.current !== candidate) return;
    setCandidate({ ...candidate, choices: candidate.choices.map((choice, index) => index === candidate.active ? { ...choice, selected } : choice) });
  };
  const choose = (active: number) => { if (!applying.current && !disabled && !busy && !recovery.pending && !recoveryFailed && candidate && candidateRef.current === candidate) setCandidate({ ...candidate, active }); };
  const adopt = async (all = false) => {
    if (applying.current || disabled || busy || recovery.pending || recoveryFailed || !candidate || stale || invalid || !all && !selectedPatch || candidateRef.current !== candidate) return;
    applying.current = true; setAdopting(true); setNotice('');
    const chosen = candidate, patch = all ? selectSuggestion(candidate.choices[candidate.active]!.patch, suggestionGroups(candidate.choices[candidate.active]!.patch))! : selectedPatch!, target = quoteId, epoch = generation.current, signature = JSON.stringify(current.current.input);
    try {
      if (chosen.target) { assertLocalProposal(patch, chosen.target); if (chosen.target.kind === 'task' && (taskProposalPending(chosen.choices[chosen.active]!.patch) || suggestionGroups(chosen.choices[chosen.active]!.patch).some(group => !chosen.choices[chosen.active]!.selected.includes(group)))) throw new Error('请先补齐待确认条件，再整组核对这次关联调整。'); }
      await onDraftsSettled?.();
      const basis = chosen.choices[chosen.active]!.patch.basis;
      if (basis) {
        const draft = await quoteRpc<QuoteDraft | null>('draftGet', basis.quoteId ? { scenario: basis.scenario, quoteId: basis.quoteId } : undefined);
        const remoteCatalog = await quoteRpc<CatalogState>('catalog');
        if (!draft || draft.quoteId !== basis.quoteId || draft.conversationScenario !== scenario || await quoteDraftVersion(draft.input) !== basis.draftVersion || remoteCatalog.revision !== basis.catalogRevision) throw new Error('已同步报价或目录已更新，请重新读取并生成建议。');
      }
      if (generation.current !== epoch || current.current.quoteId !== target || candidateRef.current !== chosen || signature !== JSON.stringify(current.current.input) || chosen.base !== signature || current.current.disabled) throw new Error('报价已修改，请重新生成建议。');
      const value = basis ? (await persistence.resolve('revisionAdopt', chosen.operationKey, all)).input : applySuggestion(current.current.input, patch, () => `line_${crypto.randomUUID().replaceAll('-', '')}`, current.current.catalog);
      await new Promise<void>((resolve, reject) => afterEvent(() => {
        try {
          if (generation.current !== epoch || current.current.quoteId !== target || candidateRef.current !== chosen || JSON.stringify(current.current.input) !== signature || current.current.disabled) throw new Error('报价已修改，请重新生成建议。');
          candidateRef.current = null; setDismissed(previous => new Set([...previous, chosen.toolCallId])); setCandidate(null); if (chosen.target) setRequestTarget(undefined); onApply(value); recovery.clear(); setNotice('已采用调整，草稿已更新。', value); resolve();
        } catch (cause) { reject(cause); }
      }));
    } catch (cause) { const message = cause instanceof Error ? cause.message : '填入失败，请重试。'; if (chosen.target && /已同步报价或目录已更新/.test(message)) recovery.invalid(message); else setNotice(message); }
    finally { applying.current = false; setAdopting(false); }
  };
  let companionDraft: QuoteInput | undefined;
  if (candidate?.companion && !stale) { try { let n = 0; companionDraft = companionInput(candidate.companion, input, catalog, () => `companion_${++n}`); } catch (cause) { invalid = cause instanceof Error ? cause.message : '配套报价暂不可用。'; } }
  const create = async () => {
    if (applying.current || disabled || busy || stale || invalid || !candidate?.companion || !onCreate || candidateRef.current !== candidate) return;
    applying.current = true; setAdopting(true); setNotice('');
    try { if (await onCreate(candidate.companion, candidate.operationKey)) { setDismissed(previous => new Set([...previous, candidate.toolCallId])); setCandidate(null); setNotice('已创建配套草稿，可切换核对；正式保存请逐份执行。'); } else setNotice('配套创建未完成，当前报价已保留。请核对页面提示后重试。'); }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : '配套创建失败，当前输入已保留。'); }
    finally { applying.current = false; setAdopting(false); }
  };
  const adoptInitial = async () => {
    const chosen = candidateRef.current;
    if (!chosen?.initial || !onInitial || disabled || busy || stale || applying.current) return;
    applying.current = true; setAdopting(true); setNotice('');
    try {
      if (onBeforeInitial && !await onBeforeInitial()) return;
      const draft = await quoteRpc<QuoteDraft>('initialAdopt', { proposal: chosen.initial, operationKey: chosen.operationKey });
      if (candidateRef.current !== chosen || current.current.scenario !== draft.conversationScenario) throw new Error('任务已切换，请从当前报价恢复。');
      if (await onInitial(draft)) { setDismissed(previous => new Set([...previous, chosen.toolCallId])); setCandidate(null); setNotice('已采用为当前工作报价，正式保存仍需核对。', draft.input); }
      else setNotice('草稿已写入，页面暂未恢复。可重试读取，不会重复创建。');
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : '首次采用失败，讨论已保留。'); }
    finally { applying.current = false; setAdopting(false); }
  };
  const firstAction = useRef(adoptInitial); firstAction.current = adoptInitial;
  const adoptFirst = useCallback(() => { void firstAction.current(); }, [candidate?.id]);
  const refreshSource = useRef({ source, disabled, busy }); refreshSource.current = { source, disabled, busy };
  const refreshContext = useCallback(() => {
    const current = refreshSource.current;
    if (current.disabled || current.busy) return;
    afterEvent(() => {
      let next; try { next = preparationRef.current ? { context: buildPreparationContext(preparationRef.current.scenario, refreshSource.current.source.catalog), error: '' } : background(refreshSource.current.source); } catch (cause) { next = { context: '', error: cause instanceof Error ? cause.message : '目录暂不可用。' }; }
      if (next.error) { setNotice(next.error); return; }
      setPrepared(next); setNotice('讨论资料已更新；点击加号开始采用新资料的对话，已有历史保持原背景。');
    });
  }, []);
  const inspectResult = async (view: ToolResultView) => {
    if (view.readOnly || current.current.disabled || busy) return;
    if (candidateRef.current?.toolCallId === view.toolCallId) { review(); return; }
    await receiveResult(view.result, view.toolCallId);
    review();
  };
  const send = async (text: string) => { try { setNotice(''); await chat?.send({ text }); } catch (cause) { setNotice(cause instanceof Error ? cause.message : '发送未成功'); } };
  const sendAction = useRef(send); sendAction.current = send;
  const checkQuote = useCallback(() => { void sendAction.current('检查当前报价的遗漏和待确认事项，不修改报价。'); }, []);
  const explainQuote = useCallback(() => { void sendAction.current('请按本轮最新报价资料解释费用构成和含税总额；不能计算时说明待修正项。'); }, []);
  const collapse = useCallback(() => afterEvent(() => setAssistantOpen(false)), []);
  const discuss = useCallback(() => afterEvent(() => setAssistantOpen(true)), []);
  const review = useCallback(() => afterEvent(() => { setAssistantOpen(true); setEditorOpen(false); setReviewExpanded(true); }), []);
  const toggleReview = useCallback(() => afterEvent(() => setReviewExpanded(value => !value)), []);
  const referenceAction = useRef<((lineId: string) => Promise<void>) | null>(null);
  referenceAction.current = chat ? async lineId => {
    const snapshot = current.current, line = snapshot.input.lines.find(item => item.id === lineId);
    if (!line || snapshot.disabled || !chat.state.canSend) return;
    try {
      await chat.composer.addReference({ id: `quote-line:${snapshot.scenario}:${snapshot.quoteId}:${line.id}`, type: 'quote-line', label: line.name || '未命名明细', value: { scenario: snapshot.scenario, quoteId: snapshot.quoteId, lineId: line.id } });
      afterEvent(() => { setAssistantOpen(true); setEditorOpen(false); });
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : '明细引用未添加，请重试。'); }
  } : null;
  const referenceLine = useCallback(async (lineId: string) => { await referenceAction.current?.(lineId); }, []);
  const split = useCallback(() => afterEvent(() => setAssistantOpen(true)), []);
  const adoptAll = async () => { if (candidate && !candidate.target && !candidate.initial && !candidate.companion && candidate.choices.length === 1 && hasQuoteChanges(candidate.choices[0]!.patch) && !taskProposalPending(candidate.choices[0]!.patch)) await adopt(true); };
  const actions = useRef({ adopt, adoptAll, reject, create }); actions.current = { adopt, adoptAll, reject, create };
  // 选择重绘保持原节点回调有效；新候选替换时重新绑定，旧事件不能作用到新候选。
  const adoptSelected = useCallback(() => { void actions.current.adopt(); }, [candidate?.id, candidate?.active, quoteId]);
  const adoptAllSelected = useCallback(() => { if (candidateRef.current?.id !== candidate?.id || candidateRef.current?.active !== candidate?.active || current.current.quoteId !== quoteId) return; void actions.current.adoptAll(); }, [candidate?.id, candidate?.active, quoteId]);
  const createSelected = useCallback(() => { void actions.current.create(); }, [candidate?.id, quoteId]);
  const keepOriginal = useCallback(() => { void actions.current.reject(); }, [candidate?.id, candidate?.active, quoteId]);
  const sendLocalRequest = async (target: QuoteAITarget, text: string, repair?: QuoteRepairContext) => {
    if (!chat || !chat.state.canSend || localEdits.current.size) throw new Error('请先完成当前编辑，或等待助手就绪。');
    setLocalTarget(target); setLocalError(''); repairContext.current = repair; repairFailure.current = '';
    try { await chat.send({ text: repair || target.kind === 'task' ? text : `仅处理「${targetLabel(target, input)}」：${text}。保持其他内容不变，提出建议，不正式保存。`, references: [{ id: `quote-target:${scenario}:${quoteId}:${JSON.stringify(target)}`, type: 'quote-target', label: targetLabel(target, input), value: { scenario, quoteId, target } }] }); }
    catch (cause) { const error = repair && repairFailure.current ? new Error(repairFailure.current) : cause; setLocalError(error instanceof Error ? error.message : '发送失败，原输入已保留。'); throw error; }
  };
  const sendLocal = recovery.begin;
  const recoveryFailed = !!recovery.view && ['failed', 'changed'].includes(recovery.view.phase);
  const directCanvasReview = !!candidate && !candidate.target && !candidate.initial && !candidate.companion && candidate.choices.length === 1 && (!canReviewInline(option!.patch, input) || !taskProposalPending(option!.patch)) && hasQuoteChanges(option!.patch);
  const reviewInput = (candidate?.target?.kind === 'task' || directCanvasReview) && !stale && !invalid && !busy && !recovery.pending && !recoveryFailed && !taskProposalPending(option!.patch) ? fullNext : undefined;
  const renderAdjustment = (compact = false) => candidate?.target?.kind === 'task' ? <QuoteTaskSuggestion key={candidate.id} inPlace={!!reviewInput} patch={option!.patch} input={input} catalog={catalog} selected={option!.selected} select={select} stale={stale} disabled={disabled || busy || adopting || pendingEdits || recovery.pending || recoveryFailed} invalid={invalid} adopt={adoptSelected} reject={keepOriginal}/> : candidate && !candidate.companion && !candidate.initial && <QuoteSuggestionPanel adoptAll={adoptAllSelected} key={`${candidate.id}-${candidate.active}`} inPlace={!compact && directCanvasReview && !!reviewInput} embedded={compact} compact={compact} review={review} documentContext={documentContext} patch={option!.patch} selected={option!.selected} select={select} input={input} next={next} catalog={catalog} stale={stale} disabled={disabled || busy || adopting || pendingEdits || recovery.pending || recoveryFailed} invalid={invalid} adopt={adoptSelected} reject={keepOriginal} discuss={discuss} />;
  const inlineReview = chat && candidate && !candidate.target && !candidate.initial && !candidate.companion && candidate.choices.length === 1 && canReviewInline(option!.patch, input) ? { toolCallId: candidate.toolCallId, content: renderAdjustment(true) } : undefined;
  initialSource.current = preparing && candidate?.initial && !stale && initialCanvas ? { scenario, quoteId, versionKey: `candidate:${candidate.operationKey}`, input: initialCanvas } : undefined;
  const annotationSource = initialSource.current ?? current.current;
  const sendAnnotation: CanvasEditing['sendAnnotation'] = async (target, request) => {
    const snapshot = initialSource.current ?? current.current;
    if (!request.comment.trim() || !chat?.state.canSend || localEdits.current.size || current.current.disabled) throw new Error('请完成修改要求，或等待助手就绪。');
    const signature = JSON.stringify(snapshot.input);
    const reference = await createQuoteAnnotation({ scenario: snapshot.scenario, quoteId: snapshot.quoteId, versionKey: snapshot.versionKey, input: snapshot.input }, target, request);
    const latest = initialSource.current ?? current.current;
    if (latest.scenario !== snapshot.scenario || latest.quoteId !== snapshot.quoteId || latest.versionKey !== snapshot.versionKey || JSON.stringify(latest.input) !== signature) throw new Error('报价已变化，请重新选择文字。');
    // 只提交本次原文；保留主输入及其他尚未发送的批注。
    if (chat.state.references?.some(item => item.id === reference.id)) await chat.composer.addReference(reference);
    setAssistantOpen(true);
    await chat.send({ text: request.comment.trim(), references: [reference] });
  };
  const canvasEditing: CanvasEditing | undefined = (!preparing && onEdit || initialSource.current) ? {
    sendAnnotation, contextKey: JSON.stringify([scenario, quoteId, annotationSource.versionKey, annotationSource.input]), scope: { scenario, quoteId, versionKey: annotationSource.versionKey }, references: chat?.state.references ?? [], removeAnnotation: async id => { if (!chat?.state.canSend) throw new Error('请等待助手就绪。'); await chat.composer.removeReference(id); }, annotate: async (target, request) => {
      const snapshot = initialSource.current ?? current.current;
      if (!chat?.state.canSend || localEdits.current.size || current.current.disabled) throw new Error('请先完成当前编辑，或等待助手就绪。');
      const signature = JSON.stringify(snapshot.input);
      const reference = await createQuoteAnnotation({ scenario: snapshot.scenario, quoteId: snapshot.quoteId, versionKey: snapshot.versionKey, input: snapshot.input }, target, request);
      const latest = initialSource.current ?? current.current;
      if (latest.scenario !== snapshot.scenario || latest.quoteId !== snapshot.quoteId || latest.versionKey !== snapshot.versionKey || JSON.stringify(latest.input) !== signature) throw new Error('报价已变化，请重新选择。');
      const existing = request.comment === undefined ? chat.state.references?.find(item => item.id === reference.id) : undefined;
      await chat.composer.addReference(existing ?? reference); setAssistantOpen(true); return reference.id;
    }, change: preparing ? undefined : onEdit, pending: trackEdit, awaiting: target => !!candidate && sameQuoteTarget(target, candidate.target) && taskProposalPending(option!.patch), responseId: target => candidate && sameQuoteTarget(target, candidate.target) ? candidate.toolCallId : '', request: openRequest, closeRequest, isOpen: target => sameQuoteTarget(target, requestTarget), send: sendLocal, busy: busy && !recoveryFailed || adopting || recovery.pending || !!chat && chat.state.status !== 'idle', aiDisabled: !chat || !chat.state.canSend || pendingEdits,
    recovery: target => sameQuoteTarget(target, recovery.target) ? recovery.view : undefined, retry: recovery.retry, discard: target => { if (sameQuoteTarget(target, recovery.target)) afterEvent(() => { recovery.clear(); generation.current++; activeTurn.current = ''; preparedTurnToken.current = ''; preparedTarget.current = undefined; setCandidate(null); setLocalError(''); setRequestTarget(undefined); setNotice('已保留原报价。'); }); },
    error: localError, active: target => sameQuoteTarget(target, localTarget),
    review: target => reviewInput ? undefined : candidate && sameQuoteTarget(target, candidate.target) ? <>{notice && <p role="status">{notice}</p>}{renderAdjustment(canReviewInline(option!.patch, input))}</> : sameQuoteTarget(target, localTarget) && notice ? <p role="status">{notice}</p> : undefined,
  } : undefined;
  const proposal = <>{candidate && !candidate.target && !candidate.companion && !candidate.initial && hasQuoteChanges(option!.patch) && !reviewInput && <><div className="task-pending"><span>{stale ? '本轮结果已过期' : '有待确认调整'}</span><button type="button" className="quiet" aria-expanded={reviewExpanded} onClick={toggleReview}>{reviewExpanded ? '收起本轮结果' : '查看本轮调整'}</button></div><div hidden={!reviewExpanded}>{renderAdjustment()}</div></>}</>;

  let canvasInput: QuoteInput | undefined = preparing ? undefined : input;
  if (candidate?.initial && !stale) canvasInput = initialCanvas;
  const initialReview = candidate?.initial ? { patch: candidate.initial, input, stale, disabled: disabled || busy || adopting, adopt: adoptFirst } : undefined;
  // Host可能已排队上一帧回调；稳定句柄通过ref读取当前业务状态，避免重绘使终态丢失。
  const lifecycle = useRef({ started: (_event: TurnStartedEvent) => {}, finished: (_event: TurnFinishedEvent) => {}, error: (_event: ConversationErrorEvent) => {}, tool: async (_event: ToolCallEvent) => {} });
  lifecycle.current = { started: event => { setConversationStarted(true); if (preparedTarget.current && !recovery.started(event)) return; generation.current++; activeTurn.current = event.turnId; turnSources.current = new Map(sources.current); base.current = JSON.stringify(current.current.input); if (!preparedTarget.current) recovery.clear(); setReviewExpanded(false); setBusy(true); setNotice(''); if (preparationRef.current) { preparationBarrier.current = quoteRpc<QuotePreparation>('preparationAdvance', { scenario }).then(value => { if (preparationRef.current?.scenario === value.scenario) preparationRef.current = value; }).catch(cause => { setNotice(cause instanceof Error ? cause.message : '需求尚未同步，请重试。'); throw cause; }); return preparationBarrier.current; } }, finished: event => { if (localTarget && event.turnId !== activeTurn.current) return; recovery.finished(event); setBusy(false); }, error: event => { if (event.turnId && event.turnId !== activeTurn.current || event.conversationId && chat && event.conversationId !== chat.state.conversationId) return; if (localTarget) recovery.interrupt('本次请求未确认完成，请等待助手就绪后重试。', event); else setNotice(event.message); if (localTarget || event.phase === 'request') setBusy(false); }, tool: receive };
  const turnStarted = useCallback((event: TurnStartedEvent) => lifecycle.current.started(event), []);
  const turnFinished = useCallback((event: TurnFinishedEvent) => lifecycle.current.finished(event), []);
  const turnError = useCallback((event: ConversationErrorEvent) => lifecycle.current.error(event), []);
  const toolReceived = useCallback((event: ToolCallEvent) => lifecycle.current.tool(event), []);
  const landing = !!entry && !conversationStarted && !candidate && !turnBusy;
  const discussionOnly = preparing && !candidate;
  const proposalOnly = !assistantOpen && !discussionOnly;
  const toolbarDisabled = disabled || busy || adopting || pendingEdits || recovery.pending || persistence.loading;
  const awaitingRevision = !!candidate && !candidate.initial && !candidate.companion && hasQuoteChanges(option!.patch);
  useEffect(() => { if (awaitingRevision) setEditorOpen(false); }, [candidate?.id, awaitingRevision]);
  const evidencePatch = candidate?.initial ?? option?.patch;
  const linkedReview = candidate?.target?.kind === 'task';
  const sameSelection = candidate && selectionView?.id === candidate.id && selectionView.active === candidate.active;
  const selectionOpen = !!reviewInput && !!(sameSelection ? selectionView.open : linkedReview);
  const partialReview = !!option?.selected.length || selectionOpen || linkedReview;
  const selectionCommands = useRef({ choose: () => {}, close: () => {} });
  selectionCommands.current = { choose: () => { if (!toolbarDisabled && candidate) afterEvent(() => { setSelectionView({ id: candidate.id, active: candidate.active, open: true }); setAssistantOpen(true); }); }, close: () => { if (candidate) afterEvent(() => setSelectionView({ id: candidate.id, active: candidate.active, open: false })); } };
  const chooseSelection = useCallback(() => selectionCommands.current.choose(), [candidate?.id, candidate?.active]);
  const closeSelection = useCallback(() => selectionCommands.current.close(), [candidate?.id, candidate?.active]);
  let currentDocument: ReturnType<typeof publicDocument> | null = null, revisionDocument: ReturnType<typeof publicDocument> | null = null;
  try {
    if (canvasInput) currentDocument = saved && savedSnapshot && !candidate?.initial ? publicDocument(savedSnapshot) : publicDocument(createDraftSnapshot(canvasInput), documentContext);
    if (reviewInput) revisionDocument = publicDocument(createDraftSnapshot(reviewInput), documentContext);
  } catch { /* 保留半输入，预览不可伪造旧结果。 */ }
  const workspaceCommands = useRef({ edit: () => {}, save: () => {}, undo: () => {}, evidence: () => {} });
  workspaceCommands.current = {
    edit: () => { if (!toolbarDisabled && !initialReview) openEditor(); },
    save: () => { if (!toolbarDisabled && !awaitingRevision && !initialReview) { afterEvent(() => { setReviewingSave(true); setEditorVisited(true); setEditorOpen(true); onReviewSave?.(); }); } },
    undo: () => { if (!toolbarDisabled && !awaitingRevision && canUndo) undo?.(); },
    evidence: () => {
      if (toolbarDisabled || !candidate) return;
      const patch = evidencePatch!;
      void showDialog({ title: '生成依据', Dialog: ({ hideDialog }) => <Stack gap="medium"><NativeDOM label="报价生成依据" styles={reviewStyles + evidenceStyles}><QuoteProposalEvidence patch={patch} input={input} catalog={catalog} stale={stale} changing={!candidate.initial && hasQuoteChanges(patch)} expanded/></NativeDOM><Button variant="ghost" onClick={hideDialog}>返回报价</Button></Stack> }).catch(cause => setNotice(cause instanceof Error ? cause.message : '生成依据暂时无法打开，请重试。'));
    },
  };
  const editWorkspace = useCallback(() => workspaceCommands.current.edit(), []), saveWorkspace = useCallback(() => workspaceCommands.current.save(), []), undoWorkspace = useCallback(() => workspaceCommands.current.undo(), []), showEvidence = useCallback(() => workspaceCommands.current.evidence(), []);
  const regenerateCandidate = async () => {
    if (!chat?.state.canSend || disabled || busy || adopting || pendingEdits) return;
    try { await chat.send({ text: '请按我最近一次报价要求重新生成可核对的报价候选，保留已明确的条件，不正式保存。', references: [] }); }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : '尚未重新生成，请保留原对话后重试。'); }
  };
  const previewDisabled = disabled || adopting || pendingEdits || persistence.loading;
  const preview = (label: string, document: typeof currentDocument, candidate = false, menu = false) => <QuotePreviewAction document={document} candidate={candidate} saved={!!saved && !candidate} disabled={previewDisabled || !document} invalid={editWorkspace} trigger={open => menu ? <DescriptionList.Menu.Item label={label} icon="eye" onSelect={open}/> : <Button variant="ghost" disabled={previewDisabled || !document} onClick={open}>{label}</Button>}/>;
  const workspaceRevision = awaitingRevision && (directCanvasReview || linkedReview) && suggestionGroups(option!.patch).length > 0;
  const toolbarActions = workspaceRevision && candidate ? <QuoteCanvasReviewActions preview={preview('完整修改预览', revisionDocument, true)} groups={suggestionGroups(option!.patch)} selected={option!.selected} next={next} currency={input.currency} partial={partialReview} linked={linkedReview} disabled={toolbarDisabled} unavailable={!!stale || !!invalid || recoveryFailed || taskProposalPending(option!.patch)} choose={chooseSelection} adopt={adoptSelected} adoptAll={adoptAllSelected} reject={keepOriginal}/> : initialReview ? <>{preview('客户版预览', currentDocument, true)}<Button variant="default" disabled={toolbarDisabled || initialReview.stale} onClick={adoptFirst}>采用此报价</Button></> : !preparing && <>{!awaitingRevision && <>{preview('客户版预览', currentDocument)}<Button variant="default" disabled={toolbarDisabled} onClick={saveWorkspace}>核对并保存</Button></>}</>;
  const toolbarMenu = <>{!preparing && quoteHistory.menu}{awaitingRevision && <>{preview('原报价预览', currentDocument, false, true)}{revisionDocument && preview('完整修改预览', revisionDocument, true, true)}</>}{!preparing && !initialReview && <><DescriptionList.Menu.Item label="编辑明细与条件" icon="pencil" onSelect={editWorkspace}/>{!awaitingRevision && undo && canUndo && <DescriptionList.Menu.Item label="撤销修改" icon="undo-2" onSelect={undoWorkspace}/>}</>}{evidencePatch && (evidencePatch.facts?.length || evidencePatch.matches?.length || evidencePatch.checks?.length) ? <DescriptionList.Menu.Item label="生成依据" icon="book-open" onSelect={showEvidence}/> : null}</>;

  return <QuoteHistoryContext.Provider value={quoteHistory.context}><QuoteSuggestionContext.Provider value={{ input, versionKey, quoteId, catalog, catalogRevision, preparation: preparationRef.current, disabled: disabled || busy || adopting || recovery.pending, dismissed, inlineReview, onResult: receiveView, onReview: inspectResult }}>
  <Conversation.Root {...chat ? { controller: chat } : { agentId: 'quote-assistant', scenario, context: prepared.context }} title="报价搭档" style={{ height: '100%', minHeight: 0 }}
    onTurnStarted={turnStarted} onTurnFinished={turnFinished} onError={turnError} onToolCall={toolReceived}>
    <Stack gap="none" style={{ height: '100%', minHeight: 0 }}>
      <QuoteTaskHeader entry={landing} entryNavigation={landing ? { records: openRecords, products: openProducts } : undefined} actions={toolbarActions} reviewing={!!workspaceRevision} status={persistence.status ? <Typography.Caption>{persistence.status === '修订已保存' ? '修改建议已暂存' : persistence.status}</Typography.Caption> : awaitingRevision ? <Typography.Caption>有待核对修订</Typography.Caption> : undefined} resources={resources?.(toolbarMenu)} openAssistant={proposalOnly ? split : undefined} newQuote={onNewTask && !preparing ? onNewTask : undefined} disabled={toolbarDisabled}/>
      {persistence.failed && <Button variant="ghost" onClick={persistence.retry}>{persistence.status.startsWith('修订读取') ? '重新读取修订' : '重试保存修订'}</Button>}
      {quoteHistory.notice && <Typography.Caption>{quoteHistory.notice}</Typography.Caption>}
      {notice && <Typography.Caption>{notice}</Typography.Caption>}
      {pendingEdits && <Typography.Caption>当前字段尚未确认，金额仍按原工作报价显示。请完成或取消编辑。</Typography.Caption>}
      <Stack gap="none" style={{ flexGrow: 1, minHeight: 0, width: '100%', maxWidth: discussionOnly ? '940px' : '100%', marginLeft: discussionOnly ? 'auto' : undefined, marginRight: discussionOnly ? 'auto' : undefined }}>
      <SplitLayout resizable fillHeight={!discussionOnly} asideHidden={proposalOnly} persistenceKey="quote-assistant">
        <SplitLayout.Main>
        <Stack gap="none" style={{ display: discussionOnly ? 'none' : 'flex', flexGrow: 2, flexBasis: 'min(100%, 600px)', minWidth: 'min(100%, 320px)', minHeight: 0 }}>
          {navigation}
          {candidate?.companion && <QuoteCompanion proposal={candidate.companion} input={companionDraft} stale={stale} invalid={invalid} disabled={disabled || busy || adopting} create={createSelected} reject={keepOriginal} discuss={discuss}/ >}
          {candidate && candidate.choices.length > 1 && <QuoteAlternatives key={candidate.id} choices={candidate.choices} active={candidate.active} input={input} catalog={catalog} stale={stale} disabled={disabled || busy || adopting} choose={choose}/ >}
          {preparing && candidate?.initial && stale && !busy && chat && <Stack direction="row" gap="small" align="center" wrap><Typography.Caption>尚无可采用的新报价候选，可按最近一次需求重新生成。</Typography.Caption><Button variant="outline" disabled={disabled || adopting || pendingEdits || !chat.state.canSend} onClick={regenerateCandidate}>重新生成候选</Button></Stack>}
          {persistence.loading && <Typography.Body>正在恢复待核对修改…</Typography.Body>}<Stack style={{ display: editorOpen || persistence.loading ? 'none' : 'flex' }}><QuoteTaskCanvas review={reviewInput} input={canvasInput} original={preparation ? undefined : input} candidate={!!candidate?.initial && !stale} editing={canvasEditing} catalog={catalog} saved={saved && !candidate?.initial} draftStatus={!editorOpen ? draftStatus : undefined} onReference={chat && !preparation ? referenceLine : undefined} referenceDisabled={disabled || busy || adopting || !chat?.state.canSend} proposal={proposal} initialReview={initialReview} disabled={disabled || busy || adopting}/></Stack>
          {editorOpen && <Stack gap="extraSmall" style={{ padding: '16px 24px 0' }}><Stack direction="row" justify="between" align="center" gap="small" wrap><Typography.Title level={2}>{reviewingSave ? '核对并保存报价' : '编辑报价'}</Typography.Title><Button variant="ghost" onClick={closeEditor}>返回报价结果</Button></Stack><Typography.Caption>{reviewingSave ? '核对客户、交付范围和付款条件，完成商务复核后保存。' : '调整明细与条件，返回后继续围绕这份报价讨论。'}</Typography.Caption></Stack>}
          <Stack style={{ display: editorOpen ? 'flex' : 'none' }}>{!preparing && editorVisited && children(undefined, awaitingRevision)}</Stack>
        </Stack>
        </SplitLayout.Main>
        <SplitLayout.Aside>
        <Stack gap="medium" style={{ display: proposalOnly ? 'none' : 'flex', height: landing ? 'auto' : discussionOnly ? 'calc(100dvh - 180px)' : '100%', minHeight: 0, minWidth: 0, width: '100%', padding: landing ? 'clamp(32px, 6vh, 64px) 24px 32px' : '20px', justifyContent: landing ? 'flex-start' : undefined, backgroundColor: 'var(--background)' }}>
          <Stack direction="row" align="center" justify="between" style={{ flexShrink: 0, display: landing ? 'none' : 'flex' }}><Typography.Title level={2}>{selectionOpen ? '选择修订' : preparing && !candidate ? '为客户准备报价' : '继续讨论'}</Typography.Title><Stack direction="row" gap="extraSmall" align="center">{selectionOpen ? <Button variant="ghost" onClick={closeSelection}>收起选择</Button> : <><Conversation.History label="历史对话"/><Conversation.NewButton iconOnly label="新对话"/></>}{!discussionOnly && <Button icon="panel-right-close" iconOnly label="收起助手" variant="ghost" onClick={collapse}/>}</Stack></Stack>
          <Stack gap="medium" style={{ display: selectionOpen ? 'flex' : 'none', minHeight: 0, overflow: 'auto' }}>
            {reviewInput && candidate && <QuoteRevisionChoices groups={suggestionGroups(option!.patch)} selected={option!.selected} select={select} next={next} currency={input.currency} linked={linkedReview} disabled={toolbarDisabled || stale || !!invalid}/>}
          </Stack>
          <Stack gap="medium" style={{ display: selectionOpen ? 'none' : 'flex', flexGrow: 1, minHeight: 0, height: '100%', justifyContent: landing ? 'flex-start' : undefined }}>
          {landing && <QuoteEntryHeading opportunity={opportunity} catalog={catalog}/>}

          <Stack gap="none" style={{ display: landing ? 'none' : 'flex', flexGrow: 1, minWidth: 0, width: '100%', maxWidth: '100%', minHeight: 0, overflowX: 'hidden', overflowY: 'auto' }}>{prepared.error ? <Typography.Body>{prepared.error}</Typography.Body> : <Conversation.Messages fill {...chat ? { toolRenderers } : {}} emptyTitle={preparing ? '从客户需求开始' : awaitingRevision ? '先核对本轮修改' : '接着处理客户反馈'} emptyDescription={preparing ? '描述客户需要什么，或添加需求资料。我会结合企业目录确认关键条件，形成报价。' : awaitingRevision ? '修改前后已在报价中标出。可以直接采用，或继续补充要求；采用前保留原报价。' : `当前正在处理「${input.title || '当前报价'}」。直接告诉我要调整的内容，例如“第一项数量改为 3，其他不变”。修改会先展示差异，采用后才更新报价。`}/>}</Stack>
          {!preparing && chat && <Stack direction="row" gap="extraSmall" wrap><Button variant="ghost" disabled={disabled || !chat.state.canSend} onClick={checkQuote}>检查报价遗漏</Button><Button variant="ghost" disabled={disabled || !chat.state.canSend} onClick={explainQuote}>解释当前金额</Button></Stack>}
          {candidate && !chat && <Button variant="secondary" onClick={review}>{candidate.companion ? '审阅配套报价' : candidate.initial ? '审阅首份报价' : hasQuoteChanges(option!.patch) ? '审阅方案调整' : '查看本轮结果'}</Button>}
          {notice && preparing && <Typography.Body>{notice}</Typography.Body>}
          {contextStale && !preparation && !chat && <Button variant="ghost" disabled={disabled || busy} onClick={refreshContext}>更新讨论资料</Button>}
          {prepared.error && <Button variant="ghost" disabled={disabled || busy} onClick={refreshContext}>更新讨论资料</Button>}
          {entry?.error && <Typography.Body>{entry.error}</Typography.Body>}
          <Conversation.Status/>{!chat && entry && !preparation ? <Button disabled={disabled || busy} onClick={async () => { try { const value = await entryAction.current?.start(); if (value) preparationRef.current = value; } catch (cause) { setNotice(cause instanceof Error ? cause.message : '需求暂未开始，请重试。'); } }}>开始需求讨论</Button> : !prepared.error && <Conversation.Composer appearance={landing ? 'paper' : 'default'} minRows={landing ? 5 : 1} label={landing ? '客户需求' : '发送给报价搭档'} placeholder={landing ? '粘贴客户的消息，或描述这次要报价的内容…' : preparing ? '补充需求，或上传文档、图片…' : '客户想调整什么？直接说，或粘贴客户反馈…'}/>}
          {landing && <QuoteEntryContext draft={entry?.recent} disabled={disabled || busy || !!chat && !chat.state.canSend} resume={() => entryAction.current?.resume()} openRecords={openRecords}/>}
          </Stack>
        </Stack>
        </SplitLayout.Aside>
      </SplitLayout>
      </Stack>
    </Stack>
  </Conversation.Root></QuoteSuggestionContext.Provider></QuoteHistoryContext.Provider>;
}
