import React, { useEffect, useRef, useState } from 'react';
import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM, FilterSelect } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import styles from './manager-base.css?inline';
import readMap from '../../../server/functions/read-operating-map.server';
import readSummary from '../../../server/functions/read-operating-summary.server';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import readWorkbench from '../../../server/functions/read-operating-workbench.server';
import type readErp from '../../../server/functions/read-operating-erp.server';
import { LifecyclePortfolio, type PortfolioObservation } from './LifecyclePortfolio.js';
import { LifecycleWorkspace, type LifecycleCache } from './LifecycleWorkspace.js';
import { spaces, type OperatingSpace, type ManagementRole } from './lifecycle-model.js';
import managerStyles from './manager.css?inline';
import mobileStyles from './mobile.css?inline';
import lifecycleStyles from './lifecycle.css?inline';
import type { PortfolioMetric } from './portfolio-model.js';
import { RecordPanel, type Panel } from './records.js';
import { DirectorWorkspace } from './DirectorWorkspace.js';
import { CustomerBusinessView } from '../../customer-business-view.js';
import { OperatingWorkbench } from './OperatingWorkbench.js';
export function CustomerOperations({ params }: PageProps) {
  const [state, setState] = useState<{ items: OperatingDossier[]; readAt: string; accessBasis: 'app-grant' } | null>(null), [erp, setErp] = useState<Awaited<ReturnType<typeof readErp>> | null>(null);
  const [error, setError] = useState(''), [erpError, setErpError] = useState(''), [attempt, setAttempt] = useState(0);
  const [readDiagnostic, setReadDiagnostic] = useState(''), [detailError, setDetailError] = useState(''), [detailAttempt, setDetailAttempt] = useState(0);
  const [mapAttempt, setMapAttempt] = useState(-1), [detailLoadingId, setDetailLoadingId] = useState('');
  const directoryIds = useRef<string[]>([]), detailCache = useRef(new Map<string, OperatingDossier>());
  const sourceCache = useRef<LifecycleCache>({ projects: new Map(), relationships: new Map(), reviews: new Map(), drafts: new Map() });
  const [observation, setObservation] = useState<PortfolioObservation>({ query: '', issue: 'all', page: 0 });
  const [role, setRole] = useState<ManagementRole>('sales');
  const initialSpace = (): OperatingSpace => params.space && Object.hasOwn(spaces, params.space) ? params.space as OperatingSpace : !params.accountId ? 'portfolio' : params.section === 'relations' ? 'relationships' : ['history', 'review'].includes(params.section ?? '') ? 'review' : 'cooperation';
  const [space, setSpace] = useState<OperatingSpace>(initialSpace);
  const [cooperationMemory, setCooperationMemory] = useState<Record<string, string>>(() => params.accountId && params.cooperationId ? { [params.accountId]: params.cooperationId } : {});
  const [metric, setMetric] = useState<PortfolioMetric>('contract'), [focused, setFocused] = useState<string[]>([]);
  const toggleFocus = (id: string) => setFocused(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const [selectedId, setSelectedId] = useState(params.accountId ?? ''), [panel, setPanel] = useState<Panel | null>(null);
  const detail = space !== 'portfolio';
  useEffect(() => { setPanel(null); setSelectedId(params.accountId ?? ''); setSpace(initialSpace()); if (params.accountId && params.cooperationId) setCooperationMemory(current => ({ ...current, [params.accountId!]: params.cooperationId! })); }, [params.accountId, params.section, params.space, params.cooperationId]);
  const readFailed = (cause: unknown, phase: string) => {
    const candidate = cause && typeof cause === 'object' ? cause as { code?: unknown; name?: unknown; message?: unknown } : {};
    const identityChanged = candidate.message === 'operating_directory_changed';
    const code = identityChanged ? 'operating_directory_changed' : typeof candidate.code === 'string' && /^[a-z][a-z0-9_]{0,95}$/.test(candidate.code) ? candidate.code : 'client_read_failed';
    const name = typeof candidate.name === 'string' ? candidate.name.slice(0, 80) : 'Error';
    console.error('customer_operations_read_failed', { phase, code, name });
    setReadDiagnostic(`${phase} · ${code} · ${name}`);
    if (identityChanged) { setState(null); setErp(null); detailCache.current.clear(); directoryIds.current = []; }
    if (phase === 'customer' && !identityChanged) { setDetailError('客户复盘资料未能完整读取。请重试当前客户。'); return; }
    setError(identityChanged ? '客户读取范围已变化，请重新读取。' : phase === 'map' ? '客户组合地图暂未读取成功，请重新读取。' : '经营资料暂未读取完整，已保留可读地图，请重新读取。');
  };
  useEffect(() => {
    let active = true;
    setState(null); setErp(null); setError(''); setReadDiagnostic(''); setErpError(''); setPanel(null); setDetailLoadingId(''); setDetailError('');
    directoryIds.current = []; detailCache.current.clear(); sourceCache.current.projects.clear(); sourceCache.current.relationships.clear(); sourceCache.current.reviews.clear();
    // 首屏只有一次函数调用；不与正文、报价请求争用宿主与网络资源。
    readMap().then(value => {
      if (!active) return;
      directoryIds.current = value.directory.items.map(c => c.id);
      setState({ ...value.directory, items: value.directory.items.map(c => ({ ...c, contextLoading: true, summaryOnly: true, truth: { status: 'unavailable', reasons: [], facts: [], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: null }, events: [], opportunities: [], opportunityStatus: 'unavailable', quoteStatus: 'unavailable', sourceStates: { task: 'unavailable', note: 'unavailable', activity: 'unavailable' }, pendingConditions: null })) });
      setErp(value.erp);
      if (value.erpFailed) setErpError('ERP 来源未能读取，请核对来源、字段与客户关联后重试。');
      setMapAttempt(attempt);
    }, cause => { if (active) readFailed(cause, 'map'); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (mapAttempt !== attempt || !directoryIds.current.length) return;
    let active = true;
    readSummary().then(value => {
      if (!active) return;
      const loaded = new Map(value.items.map(c => [c.id, c]));
      if (loaded.size !== value.items.length || loaded.size !== directoryIds.current.length || directoryIds.current.some(id => !loaded.has(id))) throw new Error('operating_directory_changed');
      setState(current => current ? { ...value, items: directoryIds.current.map(id => detailCache.current.get(id) ?? loaded.get(id)!) } : null);
    }).catch(cause => {
      if (!active) return;
      setState(current => current ? { ...current, items: current.items.map(c => ({ ...c, contextLoading: false })) } : null);
      readFailed(cause, 'summary');
    });
    return () => { active = false; };
  }, [attempt, mapAttempt]);
  useEffect(() => {
    setDetailError('');
    if (mapAttempt !== attempt || !selectedId || !directoryIds.current.includes(selectedId)) return;
    if (detailCache.current.has(selectedId)) { setDetailLoadingId(''); return; }
    let active = true; setDetailLoadingId(selectedId);
    readWorkbench({ recordId: selectedId }).then(value => {
      if (!active) return;
      const customer = value.items[0];
      if (value.items.length !== 1 || customer?.id !== selectedId) throw new Error('operating_directory_changed');
      detailCache.current.set(selectedId, customer);
      setState(current => current ? { ...current, items: current.items.map(c => c.id === selectedId ? customer : c) } : null);
      setDetailLoadingId('');
    }).catch(cause => { if (active) { setDetailLoadingId(''); readFailed(cause, 'customer'); } });
    return () => { active = false; };
  }, [selectedId, attempt, mapAttempt, detailAttempt]);
  const items = state?.items ?? [], byId = new Map((erp?.status === 'ready' ? erp.items : []).map(e => [e.accountId, e]));
  const selectedRow = items.find(c => c.id === selectedId);
  const selected = selectedRow && detailLoadingId === selectedId ? { ...selectedRow, contextLoading: true } : selectedRow;
  const enter = (id: string) => { setPanel(null); setSelectedId(id); setSpace('cooperation'); };
  const select = (id: string) => { setPanel(null); setSelectedId(id); };
  const navigate = (value: OperatingSpace) => { setPanel(null); setSpace(value); };
  const icons = { portfolio: 'map', cooperation: 'git-branch', relationships: 'users', review: 'notebook-pen' } as const;
  return <NativeDOM label="客户经营" styles={styles + managerStyles + mobileStyles + lifecycleStyles}><main className="customer-operations-root manager-root lifecycle-root" onKeyDown={event => { if (event.key === 'Escape') setPanel(null); }}>
    <header className="lifecycle-app-header"><div className="lifecycle-app-identity"><Icon name="git-branch" /><div><strong>客户经营</strong><span>客户全生命周期经营</span></div></div><nav className="lifecycle-navigation" aria-label="经营空间">{Object.entries(spaces).map(([value, label]) => <Button variant="ghost" key={value} className={space === value ? 'selected' : ''} onClick={() => navigate(value as OperatingSpace)}><Icon name={icons[value as OperatingSpace]} />{label}</Button>)}</nav><div className="lifecycle-role-choice"><FilterSelect label="管理视角" value={role} onValueChange={value => setRole(value as ManagementRole)} options={[{ value: 'sales', label: '销售管理视角' }, { value: 'success', label: '客户成功视角' }]} /></div>{!detail && <Button variant="outline" disabled={!state && !error} onClick={() => setAttempt(v => v + 1)}>{!state && !error ? '正在读取' : '刷新资料'}</Button>}</header>
    <div className="lifecycle-page-content">
    {error && <div className="availability desktop-only" role="alert"><strong>{error}</strong><Button variant="outline" onClick={() => setAttempt(v => v + 1)}>重新读取客户</Button></div>}{!erp && !erpError && <p className="manager-meta" role="status">正在读取 ERP 经营快照，地图在来源就绪后呈现。</p>}{erpError && <div className="availability" role="alert"><p>{erpError}</p></div>}{erp?.status === 'not-configured' && <div className="availability" role="status">尚未配置 ERP 来源，请在 App 的客户经营设置中核对来源与编码关联。</div>}
    {!state && !error ? <div className="loading-surface" role="status"><div className="loading-chart" /><p>正在读取客户经营资料…</p></div> : !items.length && state ? <div className="availability"><h2>当前没有可读客户</h2><p>请核对安装授权和客户数据范围后刷新。</p></div> : state && <>{detail ? selected ? <LifecycleWorkspace key={selected.id + attempt} customer={selected} customers={items} erp={byId} space={space} role={role} cooperationKey={cooperationMemory[selected.id]} selectCooperation={key => { setPanel(null); setCooperationMemory(current => ({ ...current, [selected.id]: key })); }} selectCustomer={select} review={() => navigate('review')} relations={() => navigate('relationships')} back={() => navigate('portfolio')} refresh={() => setAttempt(value => value + 1)} open={setPanel} cache={sourceCache.current} /> : <><Button variant="ghost" onClick={() => navigate('portfolio')}>返回客户组合</Button><p>{selectedId ? '当前客户未能读取' : '请先从客户组合进入一位客户。'}</p></> : <LifecyclePortfolio items={items} erp={byId} selectedId={selectedId} select={select} enter={enter} metric={metric} setMetric={value => { setPanel(null); setMetric(value); }} focused={focused} toggleFocus={toggleFocus} role={role} observation={observation} change={value => { setPanel(null); setObservation(value); }} open={setPanel} />}</>}
    {error && <div className="availability" role="status"><p>{error}</p><details><summary>读取诊断</summary><p>{readDiagnostic}</p></details><Button variant="outline" onClick={() => setAttempt(v => v + 1)}>重新读取资料</Button></div>}
    {detailError && <div className="availability" role="alert"><p>{detailError}</p><Button variant="outline" onClick={() => { detailCache.current.delete(selectedId); setDetailAttempt(value => value + 1); }}>重试当前客户</Button></div>}
    {panel && <RecordPanel panel={panel} close={() => setPanel(null)} />}
    </div><nav className="lifecycle-phone-navigation" aria-label="手机经营空间">{Object.entries(spaces).map(([value, label]) => <Button variant="ghost" key={value} className={space === value ? 'selected' : ''} onClick={() => navigate(value as OperatingSpace)}><Icon name={icons[value as OperatingSpace]} /><span>{label}</span></Button>)}</nav>
  </main></NativeDOM>;
}

/** 保留已有带space参数的公开深链；首页与新版阅读统一走总监工作空间。 */
function CustomerOperationsEntry(props: PageProps) {
  if (props.params.section === 'erp-business') {
    return props.params.accountId && /^[A-Za-z0-9_-]{1,100}$/.test(props.params.accountId)
      ? <CustomerBusinessView key={props.params.accountId} object="accounts" recordId={props.params.accountId} />
      : <p>请选择有效的智客客户后查看经营数据。</p>;
  }
  return props.params.space && Object.hasOwn(spaces, props.params.space) ? <CustomerOperations {...props} /> : <OperatingWorkbench {...props} />;
}
export default definePage({ name: '客户经营', icon: 'building-2', order: 10, variant: 'full', showHeader: false, Page: CustomerOperationsEntry });
