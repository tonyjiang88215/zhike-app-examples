import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useForm, type FieldArrayHandle } from '@77-zhike/app-sdk/forms';
import { FilterSelect } from '@77-zhike/app-sdk/ui';
import { assertDocumentSnapshotBudget, calculateDraftPricing, createDraftSnapshot, formatMoney, publicDocument, validateQuote, quoteIssues, reviewBasis, reviewIsCurrent, type QuoteInput, type QuoteSnapshot } from '../domain/quote.js';
import { type Preset } from '../domain/presets.js';
import type { useQuoteWorkspace } from './useQuoteWorkspace.js';
import { afterEvent } from './afterEvent.js';
import { mutateQuoteArray } from './mutateQuoteArray.js';
import { quoteSchema, quoteToValues, valuesToQuote, quoteLineToValues, quoteFormErrors, lineSource, type QuoteValues } from './quoteForm.js';
import { QuoteWorkspaceBar } from './components/QuoteWorkspaceBar.js';
import { QuoteBasics } from './components/QuoteBasics.js';
import { QuoteLines } from './components/QuoteLines.js';
import { QuotePayments } from './components/QuotePayments.js';
import { QuoteTerms } from './components/QuoteTerms.js';
import { CatalogPicker } from './components/QuoteCatalog.js';
import { QuoteComparison } from './components/QuoteComparison.js';
import { matchesSavedQuote } from './savedQuoteState.js';
import { EntrySummary } from './components/EntrySummary.js';
import { DraftAutosave } from './components/DraftAutosave.js';
import { QuoteModeIcon } from './components/QuoteModeIcon.js';
import { QuotePreviewAction } from './components/QuotePreviewAction.js';

function EditorStatus({ dirty, available, busy, onStatus }: { dirty: boolean; available: boolean; busy: boolean; onStatus(dirty: boolean, available: boolean, busy: boolean): void }) {
  useEffect(() => { onStatus(dirty, available, busy); }, [dirty, available, busy, onStatus]);
  return null;
}
function InputObserver({ input, change }: { input: QuoteInput; change(input: QuoteInput): void }) {
  useEffect(() => change(input), [JSON.stringify(input), change]);
  return null;
}
function formSignature(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right))) : item);
}
export function QuoteEditor({ revisionPending = false, acknowledged, reviewRequest = 0, initialInput, preset, workspace, view, openView, onStatus, onInput, replace, undo, canUndo, navigationBusy, viewControls, pageActions, onReference }: { revisionPending?: boolean; acknowledged?: QuoteInput | null; reviewRequest?: number; initialInput: QuoteInput; preset: Preset; workspace: ReturnType<typeof useQuoteWorkspace>; view: string; openView(view: 'edit' | 'compare' | 'preview'): void; onStatus(dirty: boolean, available: boolean, busy: boolean): void; onInput(input: QuoteInput): void; replace(input: QuoteInput): void; undo(): void; canUndo: boolean; navigationBusy: boolean; viewControls: ReactNode; pageActions: ReactNode; onReference?(lineId: string): Promise<void> }) {
  const [section, setSection] = useState<'lines' | 'payments' | 'terms'>('lines');
  useEffect(() => { if (reviewRequest) { setSection('terms'); setFocusLine(''); } }, [reviewRequest]);
  const sectionActions = useMemo(() => ({ lines: () => afterEvent(() => setSection('lines')), payments: () => afterEvent(() => setSection('payments')), terms: () => afterEvent(() => setSection('terms')) }), []);
  const [baselineId, setBaselineId] = useState('');
  const [focusLine, setFocusLine] = useState('');
  const projectArray = useRef<FieldArrayHandle<QuoteValues['projectItems'][number]> | null>(null);
  const [projectState, setProjectState] = useState({ ready: false, pending: false });
  const registerProjects = useCallback((handle: FieldArrayHandle<QuoteValues['projectItems'][number]>) => {
    projectArray.current = handle;
    setProjectState(previous => previous.ready === handle.ready && previous.pending === handle.pending ? previous : { ready: handle.ready, pending: handle.pending });
  }, []);
  const [operationError, setOperationError] = useState('');
  const [review, setReview] = useState(initialInput.commercialReview ?? { scope: '', terms: '' });
  const reviewRef = useRef(review); reviewRef.current = review;
  const initialReview = useRef(review);
  const initialValues = useMemo(() => quoteToValues(initialInput), [initialInput]);
  const initialSignature = useMemo(() => formSignature(initialValues), [initialValues]);
  const reviewInput = useRef(initialInput);
  const acknowledge = useCallback(() => setReview(reviewBasis(reviewInput.current)), []);
  const [rules, setRules] = useState(new Map(initialInput.lines.map(line => [line.id, line.tier])));
  const rulesRef = useRef(rules); rulesRef.current = rules;
  const initialRules = useRef(rules);
  const loadedRef = useRef(workspace.loaded); loadedRef.current = workspace.loaded;
  const serviceContractEnabled = useRef(!!initialInput.serviceContract);
  const toInput = (values: Parameters<typeof valuesToQuote>[0]) => {
    if (values.serviceStart) serviceContractEnabled.current = true;
    const base = valuesToQuote(values, sources.current, { mode: initialInput.mode, templateId: initialInput.templateId }, rulesRef.current, serviceContractEnabled.current);
    // 新草稿不能把未绑定成果的项目明细降级成旧格式；旧快照保留读取兼容。
    if (base.mode === 'project' && !base.projectItems && !loadedRef.current) base.projectItems = [];
    try { if (loadedRef.current && !loadedRef.current.snapshot.input.commercialReview && JSON.stringify(validateQuote(base)) === JSON.stringify(loadedRef.current.snapshot.input)) return base; } catch { /* 旧件一旦修改，按本轮核对规则保存新版本。 */ }
    return { ...base, commercialReview: reviewRef.current };
  };
  const versions = workspace.page.items.filter(version => version.state === 'ready');
  const selectedBaseline = versions.find(version => version.recordId === baselineId) ?? workspace.baseline?.version;
  const candidates = versions.slice(-99);
  if (selectedBaseline && !candidates.some(version => version.recordId === selectedBaseline.recordId)) { if (candidates.length === 99) candidates.pop(); candidates.push(selectedBaseline); }
  const baselineOptions = [{ value: 'choose-baseline', label: '选择已保存报价' }, ...candidates.map(version => ({ value: version.recordId, label: version.title }))];
  const requestedBaseline = baselineId || workspace.baseline?.version.recordId || 'choose-baseline';
  const baselineValue = baselineOptions.some(option => option.value === requestedBaseline) ? requestedBaseline : 'choose-baseline';
  const sources = useRef(new Map(initialInput.lines.map(line => [line.id, lineSource(line)])));
  const form = useForm({ schema: quoteSchema, initialValues, validationMode: 'onSubmit', validate: values => {
    const input = toInput(values);
    try { validateQuote(input); } catch (cause) { return quoteFormErrors(input, cause instanceof Error ? cause.message : '请核对报价。'); }
  } });
  const submitContext = useRef({ toInput, save: workspace.save, revisionPending }); submitContext.current = { toInput, save: workspace.save, revisionPending };
  // 提交锁会先触发页面重渲染；回调身份保持稳定，内容仍读取最新表单与上下文。
  const submit = useCallback(async (values: Parameters<typeof valuesToQuote>[0]) => {
    const current = submitContext.current;
    if (current.revisionPending) return { ok: false as const, code: 'quote_revision_pending', message: '请先采用本次修改或保留原报价，再保存。' };
    const saved = await current.save(current.toInput(values));
    return saved ? { ok: true as const } : { ok: false as const, code: 'quote_save_failed', message: '保存未完成，输入已保留，请核对提示后重试。' };
  }, []);
  return <form.Form onSubmit={submit}><form.WithState selection={{ values: true, submitting: true }}>{state => {
    const input = toInput(state.values);
    // 表单可派生缺省值供校验，但未编辑时不能把这些值回写到修订基线。
    const observedInput = reviewRef.current === initialReview.current && rulesRef.current === initialRules.current && formSignature(state.values) === initialSignature ? initialInput : input;
    reviewInput.current = input;
    const changed = !matchesSavedQuote(input, workspace.loaded, { opportunityId: workspace.opportunityId || workspace.opportunity?.recordId || '', opportunityName: workspace.opportunity?.displayLabel ?? '', documentContext: workspace.documentContext });
    const dirty = workspace.loaded ? changed : input.lines.length > 0 || JSON.stringify({ ...input, commercialReview: undefined }) !== JSON.stringify({ ...initialInput, commercialReview: undefined });
    const issues = quoteIssues(input);
    const reviewCurrent = reviewIsCurrent(input);
    const disabled = workspace.busy || state.submitting || navigationBusy;
    let snapshot: QuoteSnapshot | undefined, error = '';
    try { snapshot = workspace.loaded && !changed ? workspace.loaded.snapshot : createDraftSnapshot(input); if (changed && workspace.documentContext) assertDocumentSnapshotBudget({ ...snapshot, ...(workspace.conversationScenario ? { conversationScenario: workspace.conversationScenario } : {}) }, workspace.documentContext); }
    catch (cause) { snapshot = undefined; error = cause instanceof Error ? cause.message : '报价无法计算，请核对输入。'; }
    let pricing: QuoteSnapshot | undefined;
    try { pricing = snapshot ?? ( { schemaVersion: 1, pricingVersion: 'quote-pricing.v1', input, totals: calculateDraftPricing(input) }); } catch { /* 无效计价不能展示旧金额。 */ }
    const effectiveMode = input.mode;
    const saveHint = revisionPending ? '请先采用本次修改或保留原报价，再保存。' : !workspace.connected ? '报价配置尚未就绪。' : !input.lines.length ? '先从目录选入产品或服务。' : !snapshot ? '请修正明细、计价或付款比例。' : !workspace.catalog.catalog.confirmed ? '请管理员启用产品目录。' : !workspace.opportunity ? '试算不保存；关联商机后可保存正式报价。' : !workspace.documentContext ? '客户资料未读取，请更新客户抬头后重试。' : !workspace.documentContext.company.name.trim() ? '请管理员完善报价方名称。' : !workspace.documentContext.customer ? '请先在商机中关联客户。' : !input.delivery.trim() ? '填写本次报价的交付范围或时间。' : !reviewCurrent ? '范围或商务条件有变化，请复核后保存。' : '';
    const saveLabel = workspace.loaded ? '保存为新版本' : '保存报价';
    return <><InputObserver input={observedInput} change={onInput} /><EditorStatus dirty={dirty} busy={disabled} available={!!pricing} onStatus={onStatus} /><><QuoteWorkspaceBar viewControls={<>{viewControls}<QuotePreviewAction document={pricing && !issues.some(issue => issue.section === 'payments') ? publicDocument(!changed && workspace.loaded ? workspace.loaded.snapshot : pricing, changed ? workspace.documentContext : null) : null} saved={!!workspace.loaded && !changed} disabled={disabled || !input.lines.length} invalid={() => { openView('edit'); const issue = issues.find(issue => issue.section === 'payments' || ['quantity', 'price', 'discount', 'months', 'tax', 'minimum', 'threshold', 'abovePrice'].includes(issue.field)) ?? issues[0]; afterEvent(() => { setSection(issue?.section ?? 'payments'); setFocusLine(issue?.lineId ?? ''); }); }} /></>} pageActions={pageActions} disabled={disabled} workspace={workspace} changed={changed} saveHint={saveHint} amount={pricing ? formatMoney(pricing.totals.total, input.currency) : input.lines.length ? '待修正' : '待添加明细'} completeDelivery={workspace.opportunity && workspace.documentContext?.company.name.trim() && workspace.documentContext?.customer && snapshot && !input.delivery.trim() ? () => { openView('edit'); afterEvent(() => setSection('terms')); } : undefined} saveControl={<form.SubmitButton disabled={disabled || revisionPending || !workspace.connected || !workspace.opportunity || !snapshot || !input.delivery.trim() || !workspace.catalog.catalog.confirmed || !workspace.documentContext?.company.name.trim() || !workspace.documentContext?.customer || !reviewCurrent || !changed}>{saveLabel}</form.SubmitButton>} />
      {error && input.lines.length > 0 && <div className="error-notice" role="alert"><strong>{issues.length ? '报价中有待完成内容' : '请核对报价'}</strong><p>{error} {'输入已保留，可从核对清单定位。'}</p></div>}
      <div hidden={view !== 'edit'} className={`editor-layout mode-${effectiveMode ?? 'legacy'}`}><section className="editor">
      <div className="editor-heading"><div><h2>{input.title || '未命名方案'}</h2><span className={`entry-mode-tag mode-${effectiveMode}`}>{effectiveMode && <QuoteModeIcon mode={effectiveMode} />}{effectiveMode ? ({ equipment: '设备产品', distribution: '分销批发', project: '项目服务', recurring: '周期服务' })[effectiveMode] : '通用报价'}</span></div><div hidden={!!workspace.loaded && !changed}><DraftAutosave acknowledged={acknowledged} multiple={!!workspace.task} input={observedInput} sourceId={workspace.loaded?.version.recordId ?? ''} opportunityId={workspace.opportunity?.recordId ?? ''} persist={workspace.persistDraft} /></div></div>
      <QuoteBasics form={form} input={input} disabled={disabled} needsCorrection={issues.some(issue => ['title', 'validUntil', 'tax'].includes(issue.field) && !issue.lineId)} />
      <nav className="section-tabs" aria-label="编辑内容">{([['lines', '报价明细'], ['payments', '付款计划'], ['terms', '交付条款']] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={section === key} className={section === key ? 'selected' : ''} disabled={disabled} onClick={sectionActions[key]}>{label}</button>)}</nav>
      <div className="editor-body"><div hidden={section !== 'lines'}><form.FieldArray name="lines">{array => {
        const add = async (line: import('../domain/quote.js').QuoteLine) => {
          const projects = projectArray.current;
          if (!projects?.ready || projects.pending) throw new Error('明细仍在更新，请稍后重试。');
          setOperationError('');
          sources.current.set(line.id, lineSource(line)); setRules(previous => new Map(previous).set(line.id, line.tier));
          const result = await mutateQuoteArray(() => array.append(quoteLineToValues(line)));
          if (!result.ok) { sources.current.delete(line.id); throw new Error(result.message); }
          if (!line.name.trim()) setFocusLine(line.id);
          if (input.mode === 'project') {
            const added = await mutateQuoteArray(() => projects.append({ lineId: line.id, basis: line.unit === '人天' ? 'effort' : 'quantity', outcome: '', acceptance: '' }));
            if (!added.ok) { if (result.rowKey) { const reverted = await mutateQuoteArray(() => array.remove(result.rowKey!)); if (!reverted.ok) throw new Error(`成果未加入，明细回退未确认：${reverted.message}。请核对现有明细后再操作。`); } sources.current.delete(line.id); throw new Error(added.message); }
          }
        };
        const remove = async (rowKey: string, lineId: string) => {
          const projects = projectArray.current;
          if (!projects?.ready || projects.pending) { setOperationError('明细仍在更新，请稍后重试。'); return; }
          setOperationError('');
          const project = projects.rows.find(item => item.value.lineId === lineId);
          if (project) { const result = await mutateQuoteArray(() => projects.remove(project.key)); if (!result.ok) { setOperationError(result.message); return; } }
          const result = await mutateQuoteArray(() => array.remove(rowKey));
          if (!result.ok) { if (project) { const restored = await mutateQuoteArray(() => projects.append(project.value)); if (!restored.ok) setOperationError(`明细仍保留，但成果恢复失败：${restored.message}；请重新载入或恢复草稿后核对。`); } setOperationError(previous => previous || result.message); }
          if (result.ok) sources.current.delete(lineId);
        };
        return <><div className="entry-toolbar">{input.mode === 'recurring' && <div className="contract-fields"><form.PlainDateInput name="serviceStart" disabled={disabled || array.pending} /><form.TextInput name="months" disabled={disabled || array.pending} /><form.Select name="billing" disabled={disabled || array.pending} /></div>}{input.lines.some(line => line.kind === 'tier') && <div className="entry-volume-mode"><form.Select name="volumeMode" disabled={disabled || array.pending} /></div>}<button type="button" className="quiet" disabled={disabled || !canUndo} onClick={undo}>撤销明细操作</button><CatalogPicker state={workspace.catalog} input={input} preset={preset} allModes={!input.mode} disabled={disabled || array.pending || projectState.pending || !array.ready || !projectState.ready} add={add} reload={workspace.reloadCatalog} /></div>{operationError && <p className="error-notice" role="alert">{operationError}</p>}<QuoteLines onReference={onReference} form={form} array={array} projectState={projectState} registerProjects={registerProjects} input={input} disabled={disabled} add={add} remove={remove} focusLine={focusLine} clearFocus={() => setFocusLine('')} editRules={(id, next) => setRules(previous => new Map(previous).set(id, next))} replace={replace} batchDiscount={state.values.batchDiscount} /><EntrySummary input={input} pricing={pricing} /></>;
      }}</form.FieldArray></div><div hidden={section !== 'payments'}><QuotePayments form={form} input={input} snapshot={snapshot ?? pricing} disabled={disabled} /></div><div hidden={section !== 'terms'}><QuoteTerms mode={effectiveMode} form={form} values={state.values} disabled={disabled} /><section className="commercial-review"><h3>确认本次商业承诺</h3><p>{reviewCurrent ? '本次范围与商务条件已核对。' : '请核对新增产品与服务、成果、排除范围和付款条件是否一致。原有条款由您决定如何修改。'}</p><button type="button" className="outline" disabled={disabled || reviewCurrent || !input.lines.length} onClick={acknowledge}>{reviewCurrent ? '已核对' : '已核对范围与商务条件'}</button></section></div></div>
    </section><div className="entry-checklist"><h3>待完成</h3>{issues.slice(0, 4).map((issue, index) => <button type="button" className="checklist-item" key={index} onClick={() => { openView('edit'); setSection(issue.section); setFocusLine(issue.lineId ?? ''); }}>{issue.index !== undefined ? `第${issue.index + 1}项 · ` : ''}{issue.message}</button>)}{!input.delivery.trim() && <button type="button" className="checklist-item" onClick={() => { openView('edit'); setSection('terms'); }}>填写交付安排</button>}{!reviewCurrent && <button type="button" className="checklist-item" onClick={() => { openView('edit'); setSection('terms'); }}>复核范围与商务条件</button>}{!issues.length && input.delivery.trim() && reviewCurrent && <p>已核对</p>}</div></div>{view === 'compare' && (pricing ? <><section className="baseline-picker"><button type="button" className="outline" disabled={disabled} onClick={() => { void workspace.refresh(); }}>刷新历史报价</button><div className="sdk-field"><FilterSelect label="比较基准" value={baselineValue} disabled={disabled} onValueChange={value => setBaselineId(value === 'choose-baseline' ? '' : value)} placeholder="选择已保存报价" options={baselineOptions} /></div><button type="button" className="outline" disabled={disabled || baselineValue === 'choose-baseline'} onClick={() => { void workspace.open(baselineValue, true); }}>载入比较基准</button>{workspace.page.nextCursor && <button type="button" className="quiet" onClick={() => { void workspace.refresh(true); }}>加载更多报价</button>}</section>{workspace.baseline ? <QuoteComparison current={pricing} baseline={workspace.baseline.snapshot} currentCustomer={workspace.documentContext?.customer?.name} currentContext={{ opportunityId: workspace.opportunity?.recordId ?? '', customerId: workspace.documentContext?.customer?.accountId }} baselineContext={{ opportunityId: workspace.baseline.version.opportunityId, customerId: workspace.baseline.snapshot.document?.context.customer?.accountId }} /> : <div className="quote-empty"><h2>选择一份报价作为比较基准</h2><p>金额、明细、付款和交付条件将逐项并列核对。</p></div>}</> : <p className="empty">请返回编辑报价，修正输入后再查看。</p>)}</></>;
  }}</form.WithState></form.Form>;
}
