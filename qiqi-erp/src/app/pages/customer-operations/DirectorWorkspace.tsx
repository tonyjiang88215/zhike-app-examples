import React, { useEffect, useRef, useState } from 'react';
import { navigate, showDialog, type AppDestination, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM, FilterSelect, type JsonValue } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import readMap from '../../../server/functions/read-operating-map.server';
import readSummary from '../../../server/functions/read-operating-summary.server';
import readRecords from '../../../server/functions/read-director-records.server';
import saveRecord from '../../../server/functions/save-director-record.server';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { NativeDirectorFields } from '../../../server/customer-operations/director-fields.js';
import { directorScopeKey, validateDirectorData, type DirectorData, type DirectorEntry, type DirectorScope } from '../../../shared/director-records.js';
import { directorPages, type DirectorPage } from './director-model.js';
import { DirectorOverview } from './DirectorOverview.js';
import { DirectorClient } from './DirectorClient.js';
import readProjects from '../../../server/functions/read-operating-projects.server';
import type { ProjectRead } from './lifecycle-model.js';
import type { OverviewTab } from './overview-model.js';
import overviewStyles from './overview.css?inline';
import { DirectorPortfolio } from './DirectorPortfolio.js';
import { DirectorCustomer } from './DirectorCustomer.js';
import { DirectorSupport } from './DirectorSupport.js';
import { DirectorRevisit } from './DirectorRevisit.js';
import type { DirectorDraft } from './DirectorForms.js';
import type { DirectorCache, DirectorCustomerData } from './useDirectorCustomer.js';
import type { ManagementRole } from './lifecycle-model.js';
import { RecordContent, type OpenPanel } from './records.js';
import baseStyles from './manager-base.css?inline';
import styles from './director.css?inline';
type MapData = Awaited<ReturnType<typeof readMap>>;
function mergeEntries(current: DirectorEntry[], incoming: DirectorEntry[]) { return [...new Map([...current, ...incoming].map(e => [e.id, e])).values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.id.localeCompare(a.id)); }
export function DirectorWorkspace({ params }: PageProps) {
  const [map, setMap] = useState<MapData | null>(null), [customers, setCustomers] = useState<OperatingDossier[]>([]), [entries, setEntries] = useState<DirectorEntry[]>([]);
  const [nativeFields, setNativeFields] = useState<Record<string, NativeDirectorFields>>({});
  const [error, setError] = useState(''), [summaryError, setSummaryError] = useState(''), [recordError, setRecordError] = useState(''), [attempt, setAttempt] = useState(0), [recordsAttempt, setRecordsAttempt] = useState(0);
  const [recordCursor, setRecordCursor] = useState<string | null>(null), [recordLoading, setRecordLoading] = useState(true), morePending = useRef(false);
  const [page, setPage] = useState<DirectorPage>(params.accountId ? 'client' : 'reading'), [scope, setScope] = useState<DirectorScope | null>(params.accountId ? { recordId: params.accountId, cooperation: null } : null);
  const [role, setRole] = useState<ManagementRole>('sales'), [overviewTab, setOverviewTab] = useState<OverviewTab>('brief');
  const [clientId, setClientId] = useState(params.accountId ?? ''), [clientReturn, setClientReturn] = useState<DirectorPage>('reading');
  const [reviewTab, setReviewTab] = useState<'decision' | 'value'>('decision'), [reviewReturn, setReviewReturn] = useState<DirectorPage>('reading');
  const [projects, setProjects] = useState(new Map<string, ProjectRead>()), projectCache = useRef(new Map<string, ProjectRead>()), projectPending = useRef(new Map<string, Promise<ProjectRead>>());
  const cache = useRef<DirectorCache>({ generation: 0, customers: new Map(), pending: new Map() }), drafts = useRef(new Map<string, DirectorDraft>());
  const submissions = useRef(new Map<string, { fingerprint: string; submissionId: string }>()), saving = useRef(new Set<string>());
  const generation = useRef(0), [saveError, setSaveError] = useState('');
  useEffect(() => {
    let active = true; const epoch = ++generation.current; cache.current.generation = epoch;
    cache.current.customers.clear(); cache.current.pending.clear(); projectCache.current.clear(); projectPending.current.clear(); setProjects(new Map()); setMap(null); setCustomers([]); setEntries([]); setNativeFields({}); setError(''); setSummaryError(''); setRecordError(''); setSaveError(''); setRecordCursor(null); setRecordLoading(true);
    readMap().then(value => {
      if (!active) return;
      setMap(value); setCustomers(value.directory.items.map(c => ({ ...c, contextLoading: true, summaryOnly: true, truth: { status: 'unavailable', reasons: [], facts: [], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: null }, events: [], opportunities: [], opportunityStatus: 'unavailable', quoteStatus: 'unavailable', sourceStates: { task: 'unavailable', note: 'unavailable', activity: 'unavailable' }, pendingConditions: null })));
      // 独立补充状态摘要，不争用首屏目录与ERP轻量读取。
      readSummary().then(summary => {
        if (!active) return;
        const ids = value.directory.items.map(c => c.id);
        if (new Set(summary.items.map(c => c.id)).size !== ids.length || ids.some(id => !summary.items.some(c => c.id === id))) {
          // 目录发生变化时失效整个当前会话，避免将旧授权下的资料留在首屏。
          cache.current.generation = ++generation.current; cache.current.customers.clear(); cache.current.pending.clear();
          projectCache.current.clear(); projectPending.current.clear(); setProjects(new Map()); setMap(null); setCustomers([]); setEntries([]); setNativeFields({}); setError('客户可读范围已变化，请重新读取客户目录。'); return;
        }
        setCustomers(summary.items.map(c => cache.current.customers.get(c.id)?.customer ?? c));
      }).catch(() => { if (active) setSummaryError('经营状态摘要暂未补充完整，可继续查看已读客户与ERP来源，请重试。'); });
    }, () => { if (active) setError('客户目录与经营来源未能读取，请核对访问范围后重试。'); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (!map) return;
    let active = true; const epoch = generation.current; setRecordLoading(true); setRecordError('');
    readRecords({}).then(value => { if (active && generation.current === epoch) { setEntries(current => mergeEntries(current, value.items)); setRecordCursor(value.nextCursor); setNativeFields(current => ({ ...current, ...value.nativeFields })); if (value.unrecognized) setRecordError('部分管理笔记格式已变化，未作为客户确认；可在原生客户资料回查。'); } }, () => { if (active) setRecordError('管理安排索引暂未读取，经营来源保持。请重试管理资料。'); }).finally(() => { if (active) setRecordLoading(false); });
    return () => { active = false; };
  }, [map, recordsAttempt]);
  const accept = (value: DirectorCustomerData) => { setCustomers(current => current.map(c => c.id === value.customer.id ? value.coreOnly ? { ...c, name: value.customer.name, ownerId: value.customer.ownerId, opportunities: [...new Map([...c.opportunities, ...value.customer.opportunities].map(o => [o.id, o])).values()] } : value.customer : c)); setEntries(current => mergeEntries(current, value.entries)); if (value.nativeFields) setNativeFields(current => ({ ...current, [value.customer.id]: value.nativeFields! })); };
  const enter = (value: DirectorScope, tab: 'decision' | 'value' = 'decision') => { setSaveError(''); setScope(value); setReviewTab(tab); setReviewReturn(page === 'customer' ? reviewReturn : page); setPage('customer'); };
  const enterCustomer = (recordId: string) => { setSaveError(''); setClientId(recordId); setClientReturn(page === 'portfolio' ? 'portfolio' : 'reading'); setScope({ recordId, cooperation: null }); setPage('client'); };
  const loadProjects = (recordId: string): Promise<ProjectRead> => {
    const existing = projectCache.current.get(recordId); if (existing) return Promise.resolve(existing);
    const pending = projectPending.current.get(recordId); if (pending) return pending;
    const epoch = generation.current;
    const request = readProjects({ recordId }).then(value => {
      if (epoch === generation.current) { projectCache.current.set(recordId, value); setProjects(new Map(projectCache.current)); }
      return value;
    }).finally(() => { if (epoch === generation.current) projectPending.current.delete(recordId); });
    projectPending.current.set(recordId, request); return request;
  };
  const open: OpenPanel = async panel => {
    let destination: AppDestination | undefined;
    try { await showDialog({ title: `${panel.customer.name.slice(0, 130)} · 来源与依据`, Dialog: ({ hideDialog }) => <NativeDOM label="经营来源与依据" styles={baseStyles + styles + overviewStyles}><div className="director-root director-source-reader"><Button variant="ghost" onClick={hideDialog}>返回经营判断</Button><RecordContent panel={panel} follow={value => { destination = value; hideDialog(); }} /></div></NativeDOM> }); if (destination) await navigate(destination); }
    catch { setSaveError('来源阅读未能打开，请重试。'); }
  };
  const save = async (value: DirectorScope, raw: DirectorData, draftKey: string) => {
    if (saving.current.has(draftKey)) return false;
    const data = validateDirectorData(raw), fingerprint = JSON.stringify({ scope: value, data }), prior = submissions.current.get(draftKey);
    const submission = prior?.fingerprint === fingerprint ? prior : { fingerprint, submissionId: crypto.randomUUID() };
    submissions.current.set(draftKey, submission); saving.current.add(draftKey); setSaveError(''); const epoch = generation.current;
    try {
      const saved = await saveRecord({ scope: value, data: JSON.parse(JSON.stringify(data)) as JsonValue, submissionId: submission.submissionId });
      if (generation.current !== epoch) return true;
      setEntries(current => mergeEntries(current, [saved]));
      for (const customer of cache.current.customers.values()) if (customer.customer.id === value.recordId) customer.entries = mergeEntries(customer.entries, [saved]);
      if (submissions.current.get(draftKey)?.submissionId === submission.submissionId) drafts.current.delete(draftKey);
      return true;
    } catch { if (generation.current === epoch) setSaveError('管理记录尚未确认保存。输入已保留；如果本项依据刚有变化，请重新读取当前客户后再核对安排。'); return false; }
    finally { saving.current.delete(draftKey); }
  };
  const loadMore = async () => {
    if (!recordCursor || morePending.current) return;
    morePending.current = true; setRecordLoading(true); const epoch = generation.current;
    try { const value = await readRecords({ cursor: recordCursor }); if (generation.current === epoch) { setEntries(current => mergeEntries(current, value.items)); setRecordCursor(value.nextCursor); } }
    catch { if (generation.current === epoch) setRecordError('更早的管理资料未能读取，已读安排保留，请重试。'); }
    finally { morePending.current = false; if (generation.current === epoch) setRecordLoading(false); }
  };
  const erp = new Map((map?.erp?.status === 'ready' ? map.erp.items : []).map(e => [e.accountId, e]));
  const historyComplete = !recordLoading && !recordCursor && !recordError;
  const support = (value: DirectorScope) => { setScope(value); setPage('support'); };
  const icons = { reading: 'compass', portfolio: 'git-branch', revisit: 'notebook-pen' } as const;
  return <NativeDOM label="客户经营工作台" styles={baseStyles + styles + overviewStyles}><main className="director-root"><header className="director-app-header"><div><strong>客户经营</strong><span>客户全生命周期经营</span></div><nav aria-label="经营空间">{Object.entries(directorPages).map(([key, label]) => <Button variant="ghost" key={key} className={page === key ? 'selected' : ''} onClick={() => { setSaveError(''); setPage(key as DirectorPage); }}><Icon name={icons[key as keyof typeof icons]} />{label}</Button>)}</nav><div className="co-role-control"><FilterSelect label="管理角色" value={role} onValueChange={value => { setRole(value as ManagementRole); }} options={[{ value: 'sales', label: '销售总监' }, { value: 'success', label: '客户成功总监' }]} /></div><Button label="刷新资料" variant="outline" disabled={!map && !error} onClick={() => setAttempt(a => a + 1)}><Icon name="refresh-cw" /><span>刷新资料</span></Button></header><nav className="director-phone-nav" aria-label="手机经营空间">{Object.entries(directorPages).map(([key, label]) => <Button variant="ghost" key={key} className={page === key ? 'selected' : ''} onClick={() => setPage(key as DirectorPage)}><Icon name={icons[key as keyof typeof icons]} /><span>{label}</span></Button>)}</nav><div className="director-content">
    {error && <section className="director-empty" role="alert"><h2>客户经营资料需要重新读取</h2><p>{error}</p><Button variant="outline" onClick={() => setAttempt(a => a + 1)}>重新读取客户</Button></section>}{!map && !error && <section className="director-loading" role="status"><h1>客户经营工作台</h1><p>正在读取可读客户目录与ERP经营快照…</p></section>}
    {map && <>{summaryError && <p className="director-warning" role="status">{summaryError}<Button variant="link" onClick={() => setAttempt(a => a + 1)}>重试资料</Button></p>}{map.erpFailed && <p className="director-warning">ERP来源未能完整读取，客户与管理资料保持独立。</p>}{recordError && <p className="director-warning" role="status">{recordError}<Button variant="link" onClick={() => setRecordsAttempt(a => a + 1)}>重试管理资料</Button></p>}{saveError && <p className="director-warning" role="alert">{saveError}</p>}
      {<section className="co-session-view" hidden={page !== 'reading'}><DirectorOverview nativeFields={nativeFields} customers={customers} entries={entries} erp={erp} role={role} tab={overviewTab} changeTab={setOverviewTab} projects={projects} historyComplete={historyComplete} historyLoading={recordLoading} readMore={recordCursor ? loadMore : () => setRecordsAttempt(a => a + 1)} readAt={map.directory.readAt} enterCustomer={enterCustomer} enter={enter} open={open} /></section>}
      {<section className="co-session-view" hidden={page !== 'portfolio'}><DirectorPortfolio nativeFields={nativeFields} customers={customers} erp={erp} entries={entries} enter={value => enterCustomer(value.recordId)} /></section>}
      {clientId && customers.find(c => c.id === clientId) && <section className="co-session-view" hidden={page !== 'client'}><DirectorClient key={`${generation.current}:${clientId}`} customer={customers.find(c => c.id === clientId)!} snapshot={erp.get(clientId)} entries={entries} fields={nativeFields[clientId]} projects={projects.get(clientId)} loadProjects={loadProjects} enter={enter} back={() => setPage(clientReturn)} open={open} role={role} historyComplete={historyComplete} readAt={map.directory.readAt} /></section>}
      {page === 'customer' && scope && <section className="co-session-view"><DirectorCustomer key={`${directorScopeKey(scope)}:${reviewTab}`} initialTab={reviewTab} snapshot={erp.get(scope.recordId)} readAt={map.directory.readAt} scope={scope} initialCustomer={customers.find(c => c.id === scope.recordId)} entries={entries} cache={cache.current} accept={accept} choose={setScope} back={() => setPage(reviewReturn)} open={open} save={save} drafts={drafts.current} mirror={(key, value) => drafts.current.set(key, value)} role={role} support={() => support(scope)} /></section>}
      {page === 'support' && <DirectorSupport key={scope ? directorScopeKey(scope) : 'support'} scope={scope} customers={customers} cache={cache.current} entries={entries} accept={accept} enter={enter} />}
      {page === 'revisit' && <DirectorRevisit cache={cache.current} accept={accept} customers={customers} entries={entries} scope={scope} enter={enter} more={Boolean(recordCursor)} readMore={loadMore} loading={recordLoading} />}
    </>}</div></main></NativeDOM>;
}
