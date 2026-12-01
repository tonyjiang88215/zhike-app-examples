import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { confirm, navigate, Destinations } from '@77-zhike/app-sdk/client';
import { NativeDOM, Stack, useConversation, type ConversationController } from '@77-zhike/app-sdk/ui';
import { presetLabels, newQuote, type Preset } from '../domain/presets.js';
import { TemplateBindings } from './components/TemplateBindings.js';
import { QuoteEntryStartup } from './components/QuoteTaskEntry.js';
import { QuoteHome, quoteModes } from './components/QuoteHome.js';
import { CompanyEditor } from './components/CompanyEditor.js';
import { useQuoteWorkspace } from './useQuoteWorkspace.js';
import { CatalogEditor } from './components/QuoteCatalog.js';
import { QuoteNavigation } from './components/QuoteNavigation.js';
import { SceneTemplateLibrary } from './components/SceneTemplateLibrary.js';
import { ProductDirectory } from './components/ProductDirectory.js';
import { matchesSavedQuote } from './savedQuoteState.js';
import { afterEvent } from './afterEvent.js';
import { QuoteEditor } from './QuoteEditor.js';
import { catalogRpc } from './catalogRpc.js';
import type { CatalogState } from '../domain/catalog.js';
import { quoteRpc } from './quoteRpc.js';
import type { QuotePreparation } from '../domain/preparation.js';
import type { QuoteDraft } from '../domain/draft.js';
import { QuoteDraftNavigation } from './components/QuoteDraftNavigation.js';
import { applyQuoteEdit, type QuoteEdit } from './quoteEditing.js';
import { DraftAutosave } from './components/DraftAutosave.js';
import { QuoteAssistant } from './components/QuoteAssistant.js';
import { quoteConversationScenario } from '../domain/storage.js';
import type { QuoteInput } from '../domain/quote.js';
import { applySceneTemplate, type SceneTemplate } from '../domain/templates.js';
import styles from './workbench.css?inline';

import readQuotePlan from '../server/functions/quote-plan.server';

export type QuotePage = 'quotation' | 'trial' | 'templates' | 'products' | 'quote-settings' | 'quote-editor';

type View = 'edit' | 'compare' | 'preview';
const validMode = (value?: string): Preset => value && Object.hasOwn(presetLabels, value) ? value as Preset : 'equipment';
export function QuoteWorkbench({ page = 'quotation', opportunityId = '', startNew = false, mode, recordId = '', savedSourceId = '', planId = '', confirmRecordReplacement = false, records = false, manual = false, initialManagingProducts = false }: { page?: QuotePage; opportunityId?: string; startNew?: boolean; mode?: string; recordId?: string; savedSourceId?: string; planId?: string; confirmRecordReplacement?: boolean; records?: boolean; manual?: boolean; initialManagingProducts?: boolean }) {
  const [acknowledgedInput, setAcknowledgedInput] = useState<QuoteInput | null>(null);
  const [canvasPending, setCanvasPending] = useState(false);
  const [saveReviewRequest, setSaveReviewRequest] = useState(0);
  const [preparation, setPreparation] = useState<QuotePreparation | null>(null);
  const preparationStarting = useRef(false);
  const [preset, setPreset] = useState<Preset>(validMode(mode));
  const [initialInput, setInitialInput] = useState<QuoteInput>(() => newQuote(validMode(mode)));
  const [assistantScenario, setAssistantScenario] = useState(() => `quote:${crypto.randomUUID()}`);
  const [assistantInput, setAssistantInput] = useState<QuoteInput>(initialInput);
  const [session, setSession] = useState(0), [hasEditing, setHasEditing] = useState(false);
  const [editingBusy, setEditingBusy] = useState(false), [hasDraft, setHasDraft] = useState(false), [available, setAvailable] = useState(false);
  const viewActions = useMemo(() => ({ edit: () => afterEvent(() => setView('edit')), compare: () => afterEvent(() => setView('compare')) }), []);
  const [view, setView] = useState<View>('edit'), [navigationBusy, setNavigationBusy] = useState(false), [navigationFault, setNavigationFault] = useState('');
  const [templateDirty, setTemplateDirty] = useState(false), [catalogDirty, setCatalogDirty] = useState(false), [companyDirty, setCompanyDirty] = useState(false), [managingProducts, setManagingProducts] = useState(initialManagingProducts);
  const assistantController = useRef<{ chat: ConversationController; show(): void } | null>(null);
  const bindAssistant = useCallback((chat: ConversationController | null, show: () => void = () => {}) => { assistantController.current = chat ? { chat, show } : null; }, []);
  const history = useRef<QuoteInput[]>([]), histories = useRef(new Map<string, QuoteInput[]>());
  const currentInput = useRef<QuoteInput | null>(null), initializing = useRef(false), leaving = useRef(false);
  const onStatus = useCallback((dirty: boolean, ready: boolean, busy: boolean) => { setHasDraft(dirty); setAvailable(ready); setEditingBusy(busy); }, []);
  const captureInput = useCallback((input: QuoteInput) => { currentInput.current = input; setAssistantInput(input); setAcknowledgedInput(value => value && JSON.stringify(value) === JSON.stringify(input) ? value : null); }, []);
  const applyInput = (input: QuoteInput, acknowledged = false) => { setAcknowledgedInput(acknowledged ? input : null); currentInput.current = input; setAssistantInput(input); setInitialInput(input); setPreset(input.mode ?? 'equipment'); setSession(value => value + 1); setHasDraft(false); setHasEditing(true); setView('edit'); };
  const replaceInput = (input: QuoteInput) => { if (currentInput.current) history.current = [...history.current.slice(-9), structuredClone(currentInput.current)]; applyInput(input); };
  const undo = () => { const previous = history.current.pop(); if (previous) afterEvent(() => applyInput(previous)); };
  const workspace = useQuoteWorkspace(quote => { setAssistantScenario(quoteConversationScenario(quote)); applyInput(quote.snapshot.input); }, opportunityId, assistantScenario);
  const editingPage = page === 'trial' || page === 'quote-editor' || page === 'quotation' && hasEditing;
  const setupDirty = catalogDirty || companyDirty || templateDirty;
  const hasTaskDrafts = !!workspace.task || !!workspace.recoverableDraft?.quoteId;
  const revisionBarrier = useRef<() => Promise<void>>(async () => {});
  const bindRevisionBarrier = useCallback((flush: () => Promise<void>) => { revisionBarrier.current = flush; }, []);
  const persistCurrent = async (creatingCompanion = false) => {
    if (!creatingCompanion) await revisionBarrier.current();
    if (canvasPending) throw new Error('请先完成或取消当前字段编辑，原输入已保留。');
    if (!hasEditing || !currentInput.current) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const input = currentInput.current, signature = JSON.stringify(input);
      await workspace.persistDraft(input, workspace.loaded?.version.recordId ?? '', workspace.opportunity?.recordId ?? opportunityId);
      if (JSON.stringify(currentInput.current) === signature) return;
    }
    throw new Error('报价仍在更新，请稍后重试；输入会继续暂存。');
  };
  const guardSettings = async () => !setupDirty || await confirm({ title: '放弃未保存的设置修改？', description: '报价草稿会保留；当前目录或报价方修改尚未保存。', confirmLabel: '放弃设置修改' });
  const go = async (target: QuotePage, extra: Record<string, string> = {}) => {
    if (leaving.current || workspace.busy || editingBusy || !await guardSettings()) return;
    leaving.current = true; setNavigationBusy(true); setNavigationFault('');
    try {
      await persistCurrent();
      const closedSource = hasEditing ? currentInput.current && matchesSavedQuote(currentInput.current, workspace.loaded, { opportunityId: workspace.opportunity?.recordId ?? opportunityId, opportunityName: workspace.opportunity?.displayLabel ?? '', documentContext: workspace.documentContext }) ? workspace.loaded!.version.recordId : '' : savedSourceId;
      await navigate(Destinations.appPage(target, { params: { ...(opportunityId ? { opportunityId } : {}), ...(closedSource ? { savedSourceId: closedSource } : {}), ...(target === 'products' ? { returnPage: editingPage ? 'trial' : 'quotation' } : {}), ...extra } }));
    } catch (cause) { setNavigationFault(`${cause instanceof Error ? cause.message : '页面暂时无法打开。'} 当前输入已保留，请重试。`); }
    finally { leaving.current = false; setNavigationBusy(false); }
  };
  const launchTrial = async (nextMode: Preset, input?: QuoteInput) => {
    if (leaving.current || !await guardSettings()) return;
    const previous = currentInput.current ?? workspace.recoverableDraft?.input;
    if ((hasTaskDrafts || hasDraft || !hasEditing && !!previous?.lines.length && !(savedSourceId && workspace.recoverableDraft?.sourceId === savedSourceId)) && !await confirm({ title: '替换当前报价草稿？', description: hasTaskDrafts ? '将离开本次配套报价任务；各份未正式保存的草稿将无法从当前入口继续。取消可回到原任务。' : '未正式保存的修改将被替换，已保存版本保留。取消可继续当前报价。' })) return;
    leaving.current = true; setNavigationBusy(true); setNavigationFault('');
    try {
      // 先保存新的空白/模板草稿，再跳转；新建不会携带旧报价的版本身份。
      const next = input ?? newQuote(nextMode);
      const scenario = `quote:${crypto.randomUUID()}`;
      await persistCurrent(); await workspace.beginTask();
      await workspace.persistDraft(next, '', opportunityId, scenario);
      if (page === 'trial') { workspace.reset(); currentInput.current = null; history.current = []; histories.current.clear(); setAssistantScenario(scenario); applyInput(next); return; }
      await navigate(Destinations.appPage('trial', { params: opportunityId ? { opportunityId } : {} }));
    } catch (cause) { setNavigationFault(`${cause instanceof Error ? cause.message : '新报价暂时无法开始。'} 当前页面保留。`); }
    finally { leaving.current = false; setNavigationBusy(false); }
  };
  const launchTemplate = async (template: SceneTemplate) => {
    let catalog = workspace.catalog;
    try { if (catalog.paged) catalog = await catalogRpc<CatalogState>('selectTemplate', { templateId: template.id }); }
    catch (error) { setNavigationFault(error instanceof Error ? error.message : '模板目录暂时无法读取。'); return; }
    const result = applySceneTemplate(template, catalog.catalog);
    if (result.missing.length && !await confirm({ title: '模板建议目录尚未全部配置', description: `有 ${result.missing.length} 项未配置或币种不匹配。继续只带入已匹配明细与服务框架，请补选并核对。`, confirmLabel: '使用框架并补选' })) return;
    await launchTrial(template.mode, result.input);
  };
  const openSaved = async (id: string) => {
    if ((hasTaskDrafts || hasDraft || workspace.recoverableDraft?.input.lines.length && !(savedSourceId && workspace.recoverableDraft?.sourceId === savedSourceId)) && !await confirm({ title: '打开已保存报价？', description: hasTaskDrafts ? '打开其他报价可能离开当前配套任务；请先逐份保存需要保留的报价。取消可继续原任务。' : '当前未保存的草稿将被替换；已保存的历史版本保留。' })) return;
    await go('quote-editor', { recordId: id });
  };
  const returnToOpportunity = async () => {
    if (!await guardSettings()) return;
    setNavigationBusy(true); setNavigationFault('');
    try { await persistCurrent(); await navigate(Destinations.record({ object: 'opportunities', recordId: opportunityId })); }
    catch (cause) { setNavigationFault(`${cause instanceof Error ? cause.message : '商机暂时无法打开。'} 当前输入已保留。`); }
    finally { setNavigationBusy(false); }
  };
  useEffect(() => {
    if (!editingPage || initializing.current || !workspace.connected || workspace.busy || !workspace.draftReady) return;
    initializing.current = true;
    void (async () => {
      if ((planId || confirmRecordReplacement) && workspace.draftFault) throw new Error('当前工作草稿暂不可读，请先恢复或处理原草稿，再带入报价。');
      if (planId) {
        const plan = await readQuotePlan({ planId }) as unknown as import('../domain/draft.js').QuoteDraft;
        if ((workspace.recoverableDraft || workspace.task) && !await confirm({ title: '带入这份报价方案？', description: '继续编辑将替换当前工作草稿；已保存版本保留。请先保存需要保留的草稿。', confirmLabel: '带入并编辑' })) { await navigate(Destinations.appPage('quote-document-view', { params: { planId } })); return; }
        if (await workspace.restoreDraft(plan)) { await workspace.beginTask(); setAssistantScenario(`quote:${crypto.randomUUID()}`); applyInput(plan.input); }
        return;
      }
      if (recordId) {
        if (confirmRecordReplacement && (workspace.recoverableDraft || workspace.task) && !await confirm({ title: '编辑这个已保存版本？', description: '继续将替换当前工作草稿；已保存版本保留。请先保存需要保留的草稿。', confirmLabel: '继续编辑' })) { await navigate(Destinations.appPage('quote-document-view', { params: { recordId } })); return; }
        await workspace.open(recordId); return;
      }
      if (workspace.draftFault) { setNavigationFault(`上次草稿无法读取：${workspace.draftFault}。请保留其他编辑页面，返回报价单重试。`); return; }
      const draft = workspace.recoverableDraft;
      if (draft && !startNew) { if (await workspace.restoreDraft(draft)) { setAssistantScenario(draft.conversationScenario ?? `quote:${crypto.randomUUID()}`); applyInput(draft.input); } }
      else { await workspace.beginTask(); workspace.reset(); applyInput(newQuote(validMode(mode))); }
    })().catch(cause => setNavigationFault(cause instanceof Error ? cause.message : '方案读取失败，请返回重新生成。'));
  }, [editingPage, workspace.connected, workspace.busy, workspace.draftReady]);
  useEffect(() => { if ((page === 'quote-settings' || page === 'products' && initialManagingProducts) && workspace.connected && !workspace.busy && !initializing.current) { initializing.current = true; void workspace.manageCatalog(); } }, [page, workspace.connected, workspace.busy]);
  const beginPreparation = async (scenario = `quote:${crypto.randomUUID()}`, fromEntry = false): Promise<QuotePreparation> => {
    if (leaving.current || workspace.busy || hasEditing && editingBusy || !await guardSettings()) throw new Error('报价正在同步，请稍后重试；需求输入已保留。');
    if ((hasEditing || hasTaskDrafts || !fromEntry && workspace.recoverableDraft) && !await confirm({ title: '开始新的报价任务？', description: hasTaskDrafts ? '继续将离开当前配套任务，请先逐份保存需要保留的报价。取消会保留输入和原任务。' : '请先保存需要保留的报价。继续将离开当前工作草稿，已保存版本保留。' })) throw new Error('原报价已保留，需求尚未发送。');
    leaving.current = true; setNavigationBusy(true); setNavigationFault('');
    try {
      await persistCurrent();
      const previousTask = await quoteRpc<import('../domain/quote-task.js').QuoteTask | null>('taskGet');
      const value = await quoteRpc<QuotePreparation>('preparationBegin', { scenario, opportunityId, ...(previousTask ? { previousTaskScenario: previousTask.scenario } : {}) });
      initializing.current = true; workspace.reset(); currentInput.current = null; history.current = []; histories.current.clear();
      setHasEditing(false); setHasDraft(false); setEditingBusy(false); setAvailable(false); setAssistantScenario(scenario); setPreparation(value); return value;
    } catch (cause) { setNavigationFault(cause instanceof Error ? cause.message : '任务暂时无法开始，原工作保留。'); throw cause; }
    finally { leaving.current = false; setNavigationBusy(false); }
  };
  useEffect(() => {
    if (page !== 'quotation' || records || manual || hasEditing || preparation || preparationStarting.current || !workspace.connected || workspace.busy || !workspace.draftReady || !workspace.preparationReady || workspace.draftFault) return;
    const saved = workspace.recoverablePreparation;
    if (!startNew && saved && !saved.adoption && (!opportunityId || saved.opportunityId === opportunityId) && (!workspace.recoverableDraft || saved.updatedAt > workspace.recoverableDraft.updatedAt)) { initializing.current = true; setAssistantScenario(saved.scenario); setPreparation(saved); return; }
    // 新宿主在首次发送前建立准备任务，打开首页不离开原工作；旧宿主沿用原准备流程。
    if (typeof useConversation === 'function' || hasTaskDrafts) return;
    preparationStarting.current = true;
    void quoteRpc<QuotePreparation>('preparationBegin', { scenario: assistantScenario, opportunityId }).then(value => { initializing.current = true; setPreparation(value); }).catch(cause => setNavigationFault(cause instanceof Error ? cause.message : '需求准备暂不可用。')).finally(() => { preparationStarting.current = false; });
  }, [page, records, manual, startNew, hasEditing, preparation, workspace.connected, workspace.busy, workspace.draftReady, workspace.preparationReady, workspace.draftFault]);
  const beforeInitial = async () => !workspace.recoverableDraft || !!workspace.recoverableDraft.quoteId || await confirm({ title: '采用为新的工作报价？', description: '这会替换最近的临时草稿，已保存报价和历史版本保留。取消可保留原草稿和本次候选。', confirmLabel: '采用新报价' });
  const adoptInitial = async (draft: QuoteDraft) => workspace.restoreDraft(draft, () => { initializing.current = true; setAssistantScenario(draft.conversationScenario!); setPreparation(null); applyInput(draft.input); });
  const switchQuote = async (quoteId: string) => {
    if (!workspace.task || quoteId === workspace.quoteId || leaving.current || workspace.busy || navigationBusy || editingBusy) return;
    leaving.current = true; setNavigationBusy(true); setNavigationFault('');
    try {
      await persistCurrent();
      const draft = await quoteRpc<QuoteDraft>('draftGet', { scenario: workspace.task.scenario, quoteId });
      histories.current.set(workspace.quoteId, history.current);
      await workspace.restoreDraft(draft, () => { history.current = histories.current.get(quoteId) ?? []; applyInput(draft.input); });
    } catch (cause) { setNavigationFault(`${cause instanceof Error ? cause.message : '报价切换失败'}，当前输入已保留。`); }
    finally { leaving.current = false; setNavigationBusy(false); }
  };
  const createCompanion = async (proposal: Parameters<typeof workspace.createCompanion>[0], operationKey: string) => {
    if (leaving.current) return false; leaving.current = true; setNavigationBusy(true);
    try { await persistCurrent(true); return await workspace.createCompanion(proposal, operationKey); }
    finally { leaving.current = false; setNavigationBusy(false); }
  };
  const title = page === 'quotation' ? manual ? '手动录入报价' : records ? '报价记录' : '报价搭档' : page === 'templates' ? '报价模板库' : page === 'products' ? '产品与服务' : page === 'quote-settings' ? '报价设置' : '报价编辑';
    const restoring = editingPage && !hasEditing && !workspace.fault && !navigationFault;
  const viewControls = <button type="button" className="quiet" disabled={!available || editingBusy} onClick={view === 'compare' ? viewActions.edit : viewActions.compare}>{view === 'compare' ? '编辑报价' : '方案比较'}</button>;
  const pageActions = <>{opportunityId && <button type="button" className="quiet back-link" onClick={() => { void returnToOpportunity(); }}>返回商机</button>}{page === 'trial' && <button type="button" className="quiet" onClick={() => { void launchTrial(preset); }}>新建空白试算</button>}</>;
  const quoteScope = preparation?.scenario ?? workspace.task?.scenario ?? (workspace.loaded ? quoteConversationScenario(workspace.loaded) : assistantScenario);
  const navigation = <QuoteNavigation page={page} disabled={workspace.busy || navigationBusy || editingBusy || restoring} go={(target, params) => go(target, params)} />;
  const content = (proposal?: ReactNode, revisionPending = false) => <NativeDOM label="报价搭档" styles={styles}><main className={`quote-app multipage-app${editingPage ? ' quote-workspace-page' : ''}`}>{!editingPage && !preparation && navigation}<fieldset className="workspace-controls" disabled={workspace.busy || navigationBusy || restoring}>
    {navigationFault && <p role="alert" className="error-notice">{navigationFault}</p>}
    {!preparation && !(editingPage && hasEditing) && <header className={`page-head${editingPage && hasEditing ? ' task-head' : ''}`}><div>{opportunityId && <button type="button" className="quiet back-link" onClick={() => { void returnToOpportunity(); }}>返回商机</button>}<h1 className={editingPage && hasEditing ? 'sr-only' : undefined}>{title}</h1></div>{page === 'quotation' ? <button type="button" className="primary" disabled={!workspace.connected} onClick={() => go('quotation', { intent: 'new' })}>新建报价</button> : null}{page === 'trial' && hasEditing && <button type="button" className="quiet" onClick={() => { void launchTrial(preset); }}>新建空白试算</button>}</header>}
    {page === 'quotation' && manual ? <section className="mode-choice"><h2>选择计价方式</h2><div className="quote-mode-grid">{quoteModes.map(item => <button type="button" className={`quote-mode mode-${item.mode}`} key={item.mode} aria-label={`开始${presetLabels[item.mode as Preset]}报价`} onClick={() => launchTrial(item.mode as Preset)}><h3>{item.name}</h3><strong>{item.rule}</strong><p>{item.scene}</p></button>)}</div></section> : page === 'quotation' && records ? <QuoteHome workspace={workspace} hasDraft={false} resume={() => { void go('trial'); }} open={id => { void openSaved(id); }} trial={launchTrial} template={launchTemplate} /> : null}
    {page === 'quotation' && records && workspace.recoverableDraft && <div className="draft-resume"><div><strong>{workspace.recoverableDraft.input.title || '最近工作'}</strong></div><button type="button" disabled={!workspace.draftReady} onClick={() => { void go('trial'); }}>继续编辑</button></div>}
    {page === 'templates' && <SceneTemplateLibrary disabled={!workspace.connected || workspace.busy} useTemplate={template => { void launchTemplate(template); }} />}
    {page === 'products' && (managingProducts ? <CatalogEditor key={workspace.catalog.revision} state={workspace.catalog} busy={workspace.busy} editable={workspace.catalogAdmin && workspace.connected} save={workspace.saveCatalog} reload={workspace.reloadCatalog} onDirtyChange={setCatalogDirty} /> : <ProductDirectory state={workspace.catalog} disabled={!workspace.connected} manage={() => { void workspace.manageCatalog().then(ok => { if (ok) setManagingProducts(true); }); }} />)}
    {page === 'quote-settings' && <><CompanyEditor key={`company_${workspace.company.revision}`} state={workspace.company} busy={workspace.busy} editable={workspace.catalogAdmin && workspace.connected} save={workspace.saveCompany} reload={workspace.reloadCompany} onDirtyChange={setCompanyDirty} />{workspace.catalog.paged ? <p>已有模板组合继续按目录当前价格使用；新版目录的模板组合配置暂未开放。</p> : <TemplateBindings key={`templates_${workspace.catalog.revision}`} catalog={workspace.catalog.catalog} disabled={!workspace.catalogAdmin || !workspace.connected || workspace.busy} save={workspace.saveCatalog} onDirtyChange={setTemplateDirty} />}</>}
    {!editingPage && workspace.draftFault && <p className="error-notice" role="alert">上次工作暂时无法读取：{workspace.draftFault}。请刷新页面重试，原工作不会被替换。</p>}
    {!editingPage && workspace.fault && <p className="error-notice" role="alert">{workspace.fault}</p>}
    {editingPage && !hasEditing && <div className="quote-empty" role="status"><h2>{workspace.busy || !workspace.draftReady ? '正在恢复报价' : '报价暂时无法打开'}</h2><p>{workspace.fault || navigationFault || '正在读取目录、草稿与客户资料。'}</p></div>}
    {editingPage && hasEditing && <QuoteEditor revisionPending={revisionPending} acknowledged={acknowledgedInput} reviewRequest={saveReviewRequest} key={session} initialInput={initialInput} preset={preset} workspace={workspace} view={view} openView={target => afterEvent(() => setView(target))} onStatus={onStatus} onInput={captureInput} navigationBusy={navigationBusy} viewControls={viewControls} pageActions={pageActions} replace={replaceInput} undo={undo} canUndo={history.current.length > 0} onReference={typeof useConversation === 'function' ? async lineId => {
      try {
        const line = currentInput.current?.lines.find(item => item.id === lineId), assistant = assistantController.current;
        if (!line || !assistant) throw new Error('报价搭档尚未就绪，请稍后重试。');
        assistant.show();
        await assistant.chat.composer.addReference({ id: `quote-line:${quoteScope}:${workspace.quoteId}:${line.id}`, type: 'quote-line', label: line.name || '未命名明细', value: { scenario: quoteScope, quoteId: workspace.quoteId, lineId: line.id } });
      } catch (cause) { setNavigationFault(cause instanceof Error ? cause.message : '引用未添加'); }
    } : undefined} />}
  </fieldset></main></NativeDOM>;
  const entry = page === 'quotation' && !records && !manual && !hasEditing;
  if (entry && (!workspace.connected || !workspace.draftReady || !workspace.preparationReady || workspace.draftFault)) return <QuoteEntryStartup opportunity={workspace.opportunity?.displayLabel} loading={workspace.busy || !workspace.draftReady || !workspace.preparationReady} setupRequired={workspace.setupRequired} error={workspace.draftFault || workspace.fault || navigationFault} retry={() => { void go('quotation', { ...(startNew ? { intent: 'new' } : {}), retry: crypto.randomUUID() }); }} initialize={() => { void workspace.initialize(); }}/>;
  if (!entry && !preparation && (!editingPage || !hasEditing)) return editingPage && workspace.task ? <Stack><QuoteDraftNavigation task={workspace.task} disabled={workspace.busy || navigationBusy} choose={id => { void switchQuote(id); }}/>{content()}</Stack> : content();
  return <QuoteAssistant savedSnapshot={workspace.loaded?.snapshot} onDraftsSettled={workspace.flushDrafts} onRevisionBarrier={bindRevisionBarrier} entry={entry ? { start: () => beginPreparation(assistantScenario, true), recent: workspace.recoverableDraft && (!opportunityId || workspace.recoverableDraft.opportunityId === opportunityId) ? workspace.recoverableDraft : undefined, resume: () => go('trial'), openRecords: () => { void go('quotation', { intent: 'records' }); }, openProducts: () => { void go('products'); }, error: navigationFault } : undefined} onBeforeInitial={beforeInitial} onPendingEditChange={setCanvasPending} saved={matchesSavedQuote(assistantInput, workspace.loaded, { opportunityId: workspace.opportunity?.recordId ?? opportunityId, opportunityName: workspace.opportunity?.displayLabel ?? '', documentContext: workspace.documentContext })} onEdit={(edit: QuoteEdit) => { if (!currentInput.current || workspace.busy || navigationBusy || editingBusy) throw new Error('报价正在更新，请稍后重试。'); replaceInput(applyQuoteEdit(currentInput.current, edit, workspace.catalog.catalog)); }} undo={undo} canUndo={history.current.length > 0} draftStatus={hasEditing && !preparation && <DraftAutosave multiple={!!workspace.task} acknowledged={acknowledgedInput} input={assistantInput} sourceId={workspace.loaded?.version.recordId ?? ''} opportunityId={workspace.opportunity?.recordId ?? ''} persist={workspace.persistDraft}/>} onPrepare={persistCurrent} onRefreshCatalog={workspace.reloadCatalog} onRefreshDraft={input => { history.current = []; histories.current.delete(workspace.quoteId); applyInput(input, true); }} onReviewSave={() => { setView('edit'); setSaveReviewRequest(value => value + 1); }} preparation={preparation} onInitial={adoptInitial} documentContext={workspace.documentContext} resources={actions => <QuoteNavigation page={page} compact disabled={workspace.busy || navigationBusy || editingBusy} go={(target, params) => go(target, params)}>{actions}</QuoteNavigation>} onNewTask={() => go('quotation', { intent: 'new' })} key={quoteScope} input={assistantInput} catalog={workspace.catalog.catalog} catalogRevision={workspace.catalog.revision} quoteId={workspace.quoteId} quotes={workspace.task?.quotes} navigation={workspace.task ? <QuoteDraftNavigation task={workspace.task} disabled={workspace.busy || navigationBusy || editingBusy} choose={id => { void switchQuote(id); }}/> : undefined} onCreate={createCompanion} customer={workspace.documentContext?.customer?.name} opportunity={workspace.opportunity?.displayLabel} scenario={quoteScope} versionKey={workspace.loaded?.version.recordId ?? ''} disabled={workspace.busy || navigationBusy || !preparation && editingBusy} onApply={replaceInput} onController={bindAssistant}>{(proposal, revisionPending) => content(proposal, revisionPending)}</QuoteAssistant>;
}
