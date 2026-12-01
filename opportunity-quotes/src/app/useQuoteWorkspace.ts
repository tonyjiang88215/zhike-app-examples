import { emptyCompany, type CompanyState, type CompanyProfile, type DocumentContext } from '../domain/document.js';
import { useEffect, useRef, useState } from 'react';
import { quoteRpc as rpc, quoteErrorMessage as message } from './quoteRpc.js';
import type { QuotePreparation } from '../domain/preparation.js';
import type { QuoteTask } from '../domain/quote-task.js';
import type { QuoteProposal } from '../domain/quote-proposals.js';
import type { QuoteDraft } from '../domain/draft.js';
import { createDraftQueue } from './draftQueue.js';
import { validateQuote, type QuoteInput } from '../domain/quote.js';
import { emptyCatalog, type CatalogState, type QuoteCatalog } from '../domain/catalog.js';
import { quoteConversationScenario, type LoadedQuote, type OpportunityChoice, type VersionPage } from '../domain/storage.js';

/** UI 只传业务输入；身份与授权始终由 Server Function 决定。 */
export function useQuoteWorkspace(apply: (quote: LoadedQuote) => void, opportunityId = '', draftScenario?: string) {
  const [setupRequired, setSetupRequired] = useState(false);
  const [task, setTask] = useState<QuoteTask | null>(null), [quoteId, setQuoteId] = useState('');
  const [recoverableDraft, setRecoverableDraft] = useState<QuoteDraft | null>(null);
  const [recoverablePreparation, setRecoverablePreparation] = useState<QuotePreparation | null>(null), [preparationReady, setPreparationReady] = useState(false);
  const [draftReady, setDraftReady] = useState(false), [draftFault, setDraftFault] = useState('');
  const draftQueue = useRef(createDraftQueue(value => rpc<QuoteDraft>('draftPut', value)));
  const [busy, setBusy] = useState(true), [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState(''), [fault, setFault] = useState('');
  const [page, setPage] = useState<VersionPage>({ items: [], nextCursor: null });
  const [opportunity, setOpportunity] = useState<OpportunityChoice | null>(null);
  const [choices, setChoices] = useState<OpportunityChoice[]>([]);
  const [searching, setSearching] = useState(false), [searchedQuery, setSearchedQuery] = useState('');
  const searchGeneration = useRef(0);
  const [loaded, setLoaded] = useState<LoadedQuote | null>(null), [baseline, setBaseline] = useState<LoadedQuote | null>(null);
  const [catalog, setCatalog] = useState<CatalogState>(() => ({ catalog: emptyCatalog(), revision: 0 }));
  const [documentContext, setDocumentContext] = useState<DocumentContext | null>(null);
  const [company, setCompany] = useState<CompanyState>(() => ({ company: emptyCompany(), revision: 0 }));
  const [catalogAdmin, setCatalogAdmin] = useState(false);
  const lock = useRef(false), generation = useRef(0);
  type PendingSave = { fingerprint: string; operationKey: string; savedAt: string };
  const pending = useRef<PendingSave | null>(null), pendingByQuote = useRef(new Map<string, PendingSave | null>());
  useEffect(() => () => { generation.current++; searchGeneration.current++; }, []);
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setFault(''); setNotice('');
    const current = generation.current;
    try { await action(); return true; } catch (error) { if (current === generation.current) { setFault(message(error)); setSetupRequired(error instanceof Error && error.message.includes('报价工作区尚未初始化')); } return false; }
    finally { if (current === generation.current) setBusy(false); lock.current = false; }
  };
  const list = (cursor?: string | null) => opportunityId ? rpc<VersionPage>('listOpportunity', { opportunityId, ...(cursor ? { cursor } : {}) }) : rpc<VersionPage>('list', cursor ?? undefined);
  const refresh = (more = false) => run(async () => {
    if (opportunityId) setOpportunity(await rpc<OpportunityChoice>('opportunity', opportunityId));
    const result = await list(more ? page.nextCursor : undefined);
    setPage(previous => more ? { items: [...previous.items, ...result.items], nextCursor: result.nextCursor } : result);
    setCatalog(await rpc<CatalogState>('catalog')); setCompany(await rpc<CompanyState>('company'));
    setConnected(true); setSetupRequired(false);
    if (!loaded) { setDocumentContext(null); setDocumentContext(await rpc<DocumentContext>('documentContext', opportunityId || opportunity?.recordId || '')); } setNotice(result.items.length ? '已载入我的报价版本。' : '可以新建第一份报价。');
  });
  const initialize = () => run(async () => {
    await rpc('initialize'); setCompany(await rpc<CompanyState>('company')); setDocumentContext(await rpc<DocumentContext>('documentContext', opportunityId || opportunity?.recordId || '')); setCatalog(await rpc<CatalogState>('catalog')); setPage(await list()); setConnected(true); setSetupRequired(false); setNotice('报价功能已启用，请先配置企业目录与报价方资料。');
  });
  const manageCatalog = () => run(async () => { setCatalogAdmin(false); const result = await rpc<CatalogState>('catalogAdmin'); setCompany(await rpc<CompanyState>('companyAdmin')); setCatalog(result); setCatalogAdmin(true); });
  const saveCatalog = (value: QuoteCatalog) => run(async () => { setCatalog(await rpc<CatalogState>('saveCatalog', { catalog: value, expectedRevision: catalog.revision })); setNotice('企业目录已保存，新价格只用于之后选入的明细。'); });
  const saveCompany = (value: CompanyProfile) => run(async () => { setCompany(await rpc<CompanyState>('saveCompany', { company: value, expectedRevision: company.revision })); setNotice('企业抬头已保存；已有报价仍保留原抬头。新草稿请更新抬头后核对。'); });
  const reloadCompany = () => run(async () => { setCompany(await rpc<CompanyState>('company')); });
  const updateContext = () => run(async () => { setDocumentContext(null); const selectedId = opportunityId || opportunity?.recordId || ''; if (selectedId) setOpportunity(await rpc<OpportunityChoice>('opportunity', selectedId)); setDocumentContext(await rpc<DocumentContext>('documentContext', selectedId)); setNotice('已更新客户与企业抬头，请核对后保存新版本。'); });
  const selectOpportunity = (next: OpportunityChoice | null) => run(async () => {
    if (task && (!next || task.opportunityId && task.opportunityId !== next.recordId)) throw new Error('配套报价共用商机，更换商机请新建任务。');
    const context = await rpc<DocumentContext>('documentContext', next?.recordId ?? '');
    if (task && next) setTask(await rpc<QuoteTask>('taskBind', { scenario: task.scenario, opportunityId: next.recordId }));
    setOpportunity(next); setDocumentContext(context); setNotice(next ? '' : '已解除关联，客户抬头已清空。');
  });
  const reloadCatalog = () => run(async () => { setCatalog(await rpc<CatalogState>('catalog')); });
  const search = async (query: string) => {
    const request = ++searchGeneration.current;
    setChoices([]); setSearchedQuery(''); setFault('');
    if (!query.trim()) { setSearching(false); return; }
    setSearching(true);
    try {
      const result = await rpc<OpportunityChoice[]>('opportunities', query);
      if (request === searchGeneration.current) { setChoices(result); setSearchedQuery(query.trim()); }
    } catch (error) { if (request === searchGeneration.current) setFault(message(error)); }
    finally { if (request === searchGeneration.current) setSearching(false); }
  };
  const open = (recordId: string, comparison = false) => run(async () => {
    const result = await rpc<LoadedQuote>('load', recordId);
    if (opportunityId && result.version.opportunityId !== opportunityId) throw new Error('该报价不属于当前商机，请返回报价单列表重新选择。');
    if (comparison) { setBaseline(result); setNotice(`比较基准：${result.version.title}`); }
    else {
      const currentTask = await rpc<QuoteTask | null>('taskGet');
      let matched: QuoteDraft | undefined;
      if (currentTask?.scenario === quoteConversationScenario(result)) for (const ref of currentTask.quotes) { const draft = await rpc<QuoteDraft>('draftGet', { scenario: currentTask.scenario, quoteId: ref.id }); if (draft.sourceId === recordId) { matched = draft; break; } }
      if (currentTask && matched) { await rpc('taskActivate', { scenario: currentTask.scenario, quoteId: matched.quoteId }); setTask({ ...currentTask, activeId: matched.quoteId! }); setQuoteId(matched.quoteId!); }
      else { if (currentTask) await rpc('taskLeave', { scenario: currentTask.scenario }); setTask(null); setQuoteId(''); }
      pending.current = null; setLoaded(result); setDocumentContext(result.snapshot.document?.context ?? null); setOpportunity(result.version.opportunityId ? { recordId: result.version.opportunityId, displayLabel: result.version.opportunityName } : null);
      apply(result); setNotice('');
    }
  });
  const conversationScenario = task?.scenario ?? (loaded ? quoteConversationScenario(loaded) : draftScenario);
  const persistDraft = (input: QuoteInput, sourceId: string, selectedOpportunityId: string, scenario = conversationScenario) => draftQueue.current({ input, sourceId, opportunityId: selectedOpportunityId, ...(scenario ? { conversationScenario: scenario } : {}), ...(quoteId && scenario === task?.scenario ? { quoteId } : {}) });
  const save = (submittedInput: QuoteInput) => run(async () => {
    const input = validateQuote(submittedInput);
    const sourceId = loaded?.version.recordId ?? '', selectedOpportunityId = opportunityId || opportunity?.recordId || '', opportunityName = opportunity?.displayLabel ?? '';
    if (!selectedOpportunityId) throw new Error('试算不会保存业务数据，请先关联商机。');
    if (!documentContext) throw new Error('请先更新客户抬头并核对报价资料。');
    const fingerprint = JSON.stringify({ input, sourceId, opportunityId: selectedOpportunityId, opportunityName, documentContext, conversationScenario });
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, operationKey: crypto.randomUUID(), savedAt: new Date().toISOString() };
    const result = await rpc<LoadedQuote>('save', { input, sourceId, opportunityId: selectedOpportunityId, opportunityName, documentContext, ...(conversationScenario ? { conversationScenario } : {}), operationKey: pending.current.operationKey, savedAt: pending.current.savedAt });
    setLoaded(result); setDocumentContext(result.snapshot.document?.context ?? null); pending.current = null; setNotice('');
    // 列表刷新失败不会把已确认保存的版本伪装为保存失败。
    try { setPage(await list()); } catch { setNotice('新版本已保存。版本列表暂未刷新，请稍后刷新。'); }
  });
  const reset = () => { pendingByQuote.current.clear(); setTask(null); setQuoteId(''); pending.current = null; setLoaded(null); if (!opportunityId) setOpportunity(null); setDocumentContext(null); setBaseline(null); setNotice(''); setFault(''); if (connected) void run(async () => { setDocumentContext(await rpc<DocumentContext>('documentContext', opportunityId)); }); };
  const restoreDraft = (draft: QuoteDraft, applyDraft?: () => void) => run(async () => {
    if (opportunityId && draft.opportunityId !== opportunityId) throw new Error('该临时草稿属于另一商机，请从报价搭档入口恢复。');
    const source = draft.sourceId ? await rpc<LoadedQuote>('load', draft.sourceId) : null;
    const selected = draft.opportunityId ? await rpc<OpportunityChoice>('opportunity', draft.opportunityId) : null;
    const context = await rpc<DocumentContext>('documentContext', draft.opportunityId);
    const restoredTask = draft.quoteId ? await rpc<QuoteTask>('taskGet') : null;
    if (draft.quoteId && restoredTask) await rpc('taskActivate', { scenario: restoredTask.scenario, quoteId: draft.quoteId });
    setTask(restoredTask ? { ...restoredTask, activeId: draft.quoteId! } : null); setQuoteId(draft.quoteId ?? '');
    if (quoteId) pendingByQuote.current.set(quoteId, pending.current);
    pending.current = draft.quoteId ? pendingByQuote.current.get(draft.quoteId) ?? null : null; setLoaded(source); setOpportunity(selected); setDocumentContext(context); setBaseline(null);
    setDraftFault(''); setNotice('已恢复上次输入。'); applyDraft?.();
  });
  const createCompanion = (proposal: QuoteProposal, operationKey: string) => run(async () => { const result = await rpc<QuoteTask>('companionCreate', { proposal, operationKey }); setTask(result); setQuoteId(result.activeId); });
  const beginTask = async () => { const previous = await rpc<QuoteTask | null>('taskGet'); if (previous) await rpc('taskLeave', { scenario: previous.scenario }); setTask(null); setQuoteId(''); };
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { let active = true; void rpc<QuoteDraft | null>('draftGet').then(value => { if (active) setRecoverableDraft(value); }).catch(async error => { if (!active) return; setDraftFault(message(error)); try { const value = await rpc<QuoteTask | null>('taskGet'); if (active && value) { setTask(value); setQuoteId(value.activeId); } } catch { /* 保留原恢复错误，不伪造空草稿。 */ } }).finally(() => { if (active) setDraftReady(true); }); return () => { active = false; }; }, []);
  useEffect(() => { let active = true; void rpc<QuotePreparation | null>('preparationGet').then(value => { if (active) setRecoverablePreparation(value); }).catch(error => { if (active) setDraftFault(message(error)); }).finally(() => { if (active) setPreparationReady(true); }); return () => { active = false; }; }, []);
  return { flushDrafts: draftQueue.current.flush, recoverablePreparation, preparationReady, task, quoteId, createCompanion, beginTask, opportunityId, conversationScenario, setupRequired, company, saveCompany, reloadCompany, documentContext, updateContext, catalog, catalogAdmin, manageCatalog, saveCatalog, reloadCatalog, recoverableDraft, draftReady, draftFault, restoreDraft, persistDraft, busy, connected, notice, fault, page, choices, searching, searchedQuery, opportunity, selectOpportunity, loaded, baseline, refresh, initialize, search, open, save, reset };
}
