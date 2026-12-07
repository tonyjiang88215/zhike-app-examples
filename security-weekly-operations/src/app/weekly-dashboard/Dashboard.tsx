import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Destinations, navigate, type PageProps } from '@77-zhike/app-sdk/client';
import { Button, NativeDOM, ScrollViewport, SplitLayout, Stack, type NativeDOMEvent, type ScrollViewportSnapshot } from '@77-zhike/app-sdk/ui';
import readDashboard from '../../server/functions/read-weekly-dashboard.server';
import readFollowups from '../../server/functions/read-weekly-followups.server';
import saveFollowup from '../../server/functions/save-weekly-followup.server';
import type { WeeklyEvidence } from '../../shared/analysis.js';
import type { DashboardState, Detail, Followup, FollowupStore, SaveFollowupInput, Signal } from '../../shared/dashboard.js';
import { AnalysisEvidenceDetail, AnalysisPanel } from './AnalysisPanel.js';
import { createPresentation } from './presentation.js';
import { Markup } from './markup.js';
import styles from './dashboard.css?inline';

type DemoFollowup = { id: string; department: string; project: string; status: string; title: string; owner: string; due: string; target: string; baseline: string; actions: { date: string; title: string; text: string }[] };
type ErpMeta = { mode?: string; fetchedAt?: string; asOf?: string; selectedWeekStart?: string; period?: { priorStart: string; priorEnd: string; currentStart: string; currentEnd: string }; weekOptions?: Array<{ value: string; label: string }>; loadedSources?: string[]; unavailableSources?: Array<{ source: string; reason: string }> };
type Data = Awaited<ReturnType<typeof readDashboard>> & { snapshot: { demo: { followups: DemoFollowup[] }; erpMeta?: ErpMeta } };
type MobileTab = 'data' | 'signals' | 'followups' | 'inspector' | 'analysis';
type WorkbenchTab = 'focus' | 'inspector' | 'analysis';

const tabs = ['people', 'long', 'temporary', 'finance'] as const;
const longViews = ['overview', 'attendance', 'inspection', 'dynamics'] as const;
const unique = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
const message = (error: unknown) => error instanceof Error ? error.message : '读取或保存失败，请重试。';
const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

/** 将 ISO 时间格式化为北京时间 YYYY-MM-DD HH:mm，避免显示原始 UTC 字样。 */
function formatBeijingTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso.replace('T', ' ').slice(0, 16);
  try {
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(parsed));
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}`;
  } catch {
    const shanghai = new Date(parsed + 8 * 3600 * 1000).toISOString();
    return shanghai.replace('T', ' ').slice(0, 16);
  }
}

export function OwnerBoardPage(props: PageProps) { return <Dashboard {...props} view="owner" />; }
export function ManagerBoardPage(props: PageProps) { return <Dashboard {...props} view="manager" />; }

function Dashboard({ view, params }: PageProps & { view: 'owner' | 'manager' }) {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [weekStart, setWeekStart] = useState<string | undefined>(undefined);
  const forceRefreshRef = useRef(false);
  useEffect(() => {
    let live = true;
    const force = forceRefreshRef.current;
    forceRefreshRef.current = false;
    setError('');
    setRefreshing(true);
    const req = (force || weekStart) ? { ...(force ? { forceRefresh: true } : {}), ...(weekStart ? { weekStart } : {}) } : undefined;
    void readDashboard(req).then(
      d => { if (live) { setData({ ...d, snapshot: JSON.parse(d.snapshotJson) as Data['snapshot'] }); setRefreshing(false); } },
      e => { if (live) { setError(message(e)); setRefreshing(false); } }
    );
    return () => { live = false; };
  }, [attempt, weekStart]);

  const handleRefreshErp = useCallback(() => {
    forceRefreshRef.current = true;
    setAttempt(n => n + 1);
  }, []);

  const handleSelectWeekStart = useCallback((nextWeekStart: string) => {
    setWeekStart(nextWeekStart);
  }, []);

  if (!data) {
    return <ScrollViewport label="周经营看板" axis="vertical" style={{ height: '100%', minHeight: 0 }}>
      <NativeDOM label="周经营看板" styles={styles}><div className="weekly-dashboard">
        <div className="loading" role="status">{error || '正在加载周经营数据…'}{error && <p><button type="button" className="btn-secondary" onClick={() => setAttempt(n => n + 1)}>重新读取</button></p>}</div>
      </div></NativeDOM>
    </ScrollViewport>;
  }
  if (view === 'owner' && data.access.role !== 'owner') {
    return <ScrollViewport label="周经营看板" axis="vertical" style={{ height: '100%', minHeight: 0 }}>
      <NativeDOM label="周经营看板" styles={styles}><div className="weekly-dashboard">
        <div className="loading"><h2>当前账号只能查看本组数据</h2><button type="button" className="btn-primary" onClick={() => navigate(Destinations.appPage('weekly-operations'))}>进入本组看板</button></div>
      </div></NativeDOM>
    </ScrollViewport>;
  }
  return <Board data={data} refreshing={refreshing} view={view} params={params} onRefreshErp={handleRefreshErp} onSelectWeekStart={handleSelectWeekStart} />;
}

function Board({ data, refreshing, view, params, onRefreshErp, onSelectWeekStart }: { data: Data; refreshing: boolean; view: 'owner' | 'manager'; params: PageProps['params']; onRefreshErp: () => void; onSelectWeekStart: (weekStart: string) => void }) {
  const [state, setState] = useState<DashboardState>(() => ({
    isOwner: view === 'owner',
    isVisitingOwner: view === 'manager' && data.access.role === 'owner',
    scope: view === 'owner' ? '全公司' : data.access.role === 'owner' && data.access.departments.includes(String(params?.department)) ? String(params?.department) : data.access.department,
    departments: data.access.departments,
    week: params?.week === 'prior' ? 'prior' : 'current',
    tab: tabs.includes(params?.tab as DashboardState['tab']) ? params?.tab as DashboardState['tab'] : 'people',
    longView: longViews.includes(String(params?.longView) as typeof longViews[number]) ? String(params?.longView) : 'overview',
    inspectionView: 'projects',
    inspectionSearch: '',
    selectedSignal: null,
    selectedProject: null,
    certFilter: 'low',
    configDeptFilter: 'all',
    inspectionCategory: null,
    tempStageFilter: 'all',
    financeDeptFilter: 'all',
    financeCustomerFilter: null,
    financeAgeFilter: null,
    financeSearch: '',
    tableSorts: {},
    tableLimits: {},
  }));

  const [selectedSignal, setSelectedSignal] = useState<string | null>(null);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [analysisEvidence, setAnalysisEvidence] = useState<WeeklyEvidence | null>(null);
  const [analysisDraft, setAnalysisDraft] = useState<{ id: number; text: string } | null>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(true);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('focus');
  const [narrow, setNarrow] = useState(false);
  const dataScroll = useRef(0);
  const [scrollRequest, setScrollRequest] = useState<{ id: number; top: number }>();
  const [focus, setFocus] = useState<{ id: string; sequence: number }>();
  const [notice, setNotice] = useState('');
  const [mobileView, setMobileView] = useState<MobileTab>('data');

  const measureViewport = useCallback((value: ScrollViewportSnapshot) => {
    if (value.clientWidth > 0) {
      setNarrow(prev => (prev ? value.clientWidth < 580 : value.clientWidth < 540));
    }
    if (mobileView === 'data') dataScroll.current = value.scrollTop;
  }, [mobileView]);

  const selectMobileView = useCallback((next: MobileTab) => {
    setTimeout(() => {
      setMobileView(next);
      if (next === 'data') {
        setScrollRequest({ id: Date.now(), top: dataScroll.current });
      } else {
        setScrollRequest({ id: Date.now(), top: 0 });
      }
    }, 0);
  }, []);

  const [stores, setStores] = useState<Record<string, FollowupStore>>({});
  const [followError, setFollowError] = useState('');
  const [loadingFollow, setLoadingFollow] = useState(false);
  const [form, setForm] = useState<SaveFollowupInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [savedDetail, setSavedDetail] = useState<Followup | null>(null);

  const presentation = useMemo(() => createPresentation(data.snapshot, state), [data.snapshot, state]);
  const signals = presentation.signals as Signal[];
  const signal = useMemo(() => signals.find(x => x.id === selectedSignal), [signals, selectedSignal]);
  const asideHtml = useMemo(() => presentation.renderAside(selectedSignal), [presentation, selectedSignal]);
  const analysisState = useMemo(() => ({ ...state, selectedSignal, selectedProject }), [state, selectedSignal, selectedProject]);
  const scopeDepartments = state.isOwner ? data.access.departments : [state.scope];
  const records = scopeDepartments.flatMap(g => stores[g]?.records || []);

  const reloadFollowups = async () => {
    setLoadingFollow(true);
    setFollowError('');
    try {
      const batch = await readFollowups({ departments: scopeDepartments }) as Record<string, FollowupStore>;
      setStores(old => ({ ...old, ...batch }));
    } catch (e) {
      setFollowError(message(e));
    } finally {
      setLoadingFollow(false);
    }
  };
  useEffect(() => { void reloadFollowups(); }, [state.scope]);

  const go = (slug: string, department = state.scope, longViewOverride?: string) => {
    const lv = longViewOverride || state.longView;
    const base: Record<string, string> = state.tab === 'long'
      ? { tab: state.tab, week: state.week, longView: lv }
      : { tab: state.tab, week: state.week };
    const params: Record<string, string> = slug === 'weekly-leadership' ? base : { department, ...base };
    return navigate(Destinations.appPage(slug, { params }));
  };

  const closeInspector = useCallback(() => {
    setDetail(null);
    setForm(null);
    setSavedDetail(null);
    setAnalysisEvidence(null);
    setFormError('');
    setWorkbenchTab(t => t === 'inspector' ? 'focus' : t);
    setMobileView(v => v === 'inspector' ? 'data' : v);
  }, []);

  const revealInspector = useCallback(() => {
    setWorkbenchOpen(true);
    setWorkbenchTab('inspector');
    setMobileView('inspector');
  }, []);

  const openAnalysisEvidence = useCallback((evidence: WeeklyEvidence) => {
    if (evidence.scope !== '全公司' && !data.access.departments.includes(evidence.scope)) return;
    setDetail(null);
    setForm(null);
    setSavedDetail(null);
    setFormError('');
    setAnalysisEvidence(evidence);
    setWorkbenchOpen(true);
    setWorkbenchTab('inspector');
    setMobileView('inspector');
  }, [data.access.departments]);

  const change = (id: string, value: string) => {
    if (id === 'department' && data.access.role === 'owner' && data.access.departments.includes(value)) {
      setState(s => ({ ...s, scope: value, inspectionSearch: '', configDeptFilter: 'all', financeCustomerFilter: null, financeAgeFilter: null, financeSearch: '', tableLimits: {} }));
      setSelectedSignal(null);
      setSelectedProject(null);
      setAnalysisDraft(null);
      closeInspector();
      setFocus(undefined);
    }
    if (id === 'dept-open' && data.access.role === 'owner' && data.access.departments.includes(value)) {
      void go('weekly-operations', value);
    }
    if (id === 'week') {
      if (refreshing) return;
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        onSelectWeekStart(value);
      } else {
        setState(s => ({ ...s, week: value === 'prior' ? 'prior' : 'current' }));
      }
      setSelectedSignal(null);
      setAnalysisDraft(null);
      setAnalysisEvidence(null);
    }
    if (id === 'inspection-search') {
      setState(s => ({ ...s, inspectionSearch: value }));
    }
    if (id === 'finance-dept') {
      const nextDept = value || 'all';
      const isLiveMode = data.snapshot.erpMeta?.mode === 'live-graphql';
      setState(s => ({
        ...s,
        financeDeptFilter: nextDept,
        ...(!isLiveMode && nextDept !== 'all' && nextDept !== '管理二部' ? { financeCustomerFilter: null, financeAgeFilter: null } : {}),
      }));
    }
    if (id === 'finance-search') {
      setState(s => ({ ...s, financeSearch: value }));
    }
  };

  const todayIso = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

  const startFollowup = (project: string, existing?: Followup) => {
    const department = existing?.department || (state.isOwner ? data.access.department : state.scope);
    const targetProject = existing?.project || project || selectedProject || '';
    setForm({
      department,
      project: targetProject,
      title: existing?.title || signal?.title || '',
      owner: existing?.owner || data.currentUserName || '',
      due: existing?.due || todayIso(),
      status: existing?.status || '待推进',
      baseline: existing?.baseline || presentation.evidenceFor(targetProject || null),
      text: '',
      id: existing?.id || '',
      requestId: unique(),
      expectedRevision: stores[department]?.revision || 0,
    });
    setFormError('');
    setDetail(null);
    setSavedDetail(null);
    setAnalysisEvidence(null);
    revealInspector();
  };

  /** 切到问答分析时保留检视器上下文，方便管理者在依据与问答之间随时来回对照。 */
  const ask = () => {
    setAnalysisDraft({
      id: Date.now(),
      text: selectedProject
        ? `${selectedProject}目前有什么值得关注的问题？请核对数据，给出下一步建议。`
        : `请分析${state.scope}当前页签中值得关注的问题，并给出依据和下一步建议。`,
    });
    if (narrow) selectMobileView('analysis');
    else {
      setWorkbenchOpen(true);
      setWorkbenchTab('analysis');
    }
  };

  const action = (name: string, value: unknown) => {
    if (name === 'backowner' && data.access.role === 'owner') {
      void go('weekly-leadership');
      return;
    }
    if (name === 'tab' && tabs.includes(value as DashboardState['tab'])) {
      setMobileView('data');
      setState(s => ({ ...s, tab: value as DashboardState['tab'], configDeptFilter: 'all', inspectionCategory: null, tableLimits: {} }));
      setSelectedSignal(null);
      setSelectedProject(null);
      setFocus(undefined);
      setScrollRequest({ id: Date.now(), top: 0 });
      closeInspector();
      return;
    }
    if (name === 'longview') {
      setState(s => ({ ...s, longView: String(value), inspectionCategory: null }));
      setSelectedSignal(null);
      return;
    }
    if (name === 'inspectionview') {
      setState(s => ({ ...s, inspectionView: String(value) }));
      return;
    }
    if (name === 'certfilter') {
      const next = String(value) as NonNullable<DashboardState['certFilter']>;
      setState(s => ({ ...s, certFilter: next }));
      return;
    }
    if (name === 'configdept') {
      const deptVal = String(value || 'all');
      setState(s => ({ ...s, configDeptFilter: s.configDeptFilter === deptVal ? 'all' : deptVal }));
      return;
    }
    if (name === 'clearconfigdept') {
      setState(s => ({ ...s, configDeptFilter: 'all' }));
      return;
    }
    if (name === 'tempstage') {
      setState(s => ({ ...s, tempStageFilter: String(value || 'all') }));
      return;
    }
    if (name === 'financedept') {
      const deptVal = String(value || 'all');
      const isLiveMode = data.snapshot.erpMeta?.mode === 'live-graphql';
      setState(s => {
        const nextDept = s.financeDeptFilter === deptVal ? 'all' : deptVal;
        return {
          ...s,
          financeDeptFilter: nextDept,
          ...(!isLiveMode && nextDept !== 'all' && nextDept !== '管理二部' ? { financeCustomerFilter: null, financeAgeFilter: null } : {}),
        };
      });
      return;
    }
    if (name === 'financecust') {
      const custVal = String(value || '');
      const isLiveMode = data.snapshot.erpMeta?.mode === 'live-graphql';
      setState(s => {
        const nextCust = s.financeCustomerFilter === custVal ? null : custVal;
        return {
          ...s,
          financeCustomerFilter: nextCust,
          ...(!isLiveMode && s.isOwner && nextCust && s.financeDeptFilter !== 'all' && s.financeDeptFilter !== '管理二部' ? { financeDeptFilter: '管理二部' } : {}),
        };
      });
      return;
    }
    if (name === 'financeage') {
      const ageVal = String(value || '');
      const isLiveMode = data.snapshot.erpMeta?.mode === 'live-graphql';
      setState(s => {
        const nextAge = !ageVal || s.financeAgeFilter === ageVal ? null : ageVal;
        return {
          ...s,
          financeAgeFilter: nextAge,
          ...(!isLiveMode && s.isOwner && nextAge && s.financeDeptFilter !== 'all' && s.financeDeptFilter !== '管理二部' ? { financeDeptFilter: '管理二部' } : {}),
        };
      });
      return;
    }
    if (name === 'clearfinancefilter') {
      setState(s => ({ ...s, financeDeptFilter: 'all', financeCustomerFilter: null, financeAgeFilter: null, financeSearch: '' }));
      return;
    }
    if (name === 'sort' && value && typeof value === 'object' && 'table' in value && 'key' in value && 'dir' in value) {
      const { table, key, dir } = value as { table: string; key: string; dir: 'asc' | 'desc' };
      if (table && key && (dir === 'asc' || dir === 'desc')) {
        setState(s => ({ ...s, tableSorts: { ...(s.tableSorts || {}), [table]: { key, dir } } }));
      }
      return;
    }
    if (name === 'tablemore' && value && typeof value === 'object' && 'table' in value && 'limit' in value) {
      const { table, limit } = value as { table: string; limit: number };
      const nextLimit = Number(limit);
      if (table && Number.isFinite(nextLimit) && nextLimit > 0) {
        setState(s => ({ ...s, tableLimits: { ...(s.tableLimits || {}), [table]: nextLimit } }));
      }
      return;
    }
    if (name === 'jump') {
      setMobileView('data');
      setFocus({ id: String(value), sequence: Date.now() });
      return;
    }
    if (name === 'signal') {
      const s = signals.find(x => x.id === value);
      if (!s) return;
      setSelectedSignal(s.id);
      setSelectedProject(s.project || null);
      if (s.long && s.long !== state.longView) {
        setState(old => ({ ...old, longView: s.long! }));
      }
      setFocus({ id: s.target, sequence: Date.now() });
      const basisBanner = `<div class="signal-basis-box"><div class="signal-basis-head"><span class="badge good">${escHtml(s.kind)}</span>${s.department ? `<span class="tiny muted">${escHtml(s.department)}</span>` : ''}</div><p class="signal-basis-title">${escHtml(s.title)}</p><p class="signal-basis-text">${escHtml(s.basis)}</p></div>`;
      let nextDetail: Detail | null = null;
      if (s.project && !s.project.startsWith('示例·')) {
        const kind = s.id === 'repeat' ? 'inspection' : s.id === 'balance' ? 'balance' : 'attendance';
        const d = presentation.detail('detail', { name: s.project, kind, group: s.department || state.scope }) as Detail | null;
        if (d) nextDetail = { ...d, html: basisBanner + d.html };
      }
      if (!nextDetail) {
        nextDetail = {
          title: s.title,
          kicker: '本周重点 · 规则依据',
          html: `${basisBanner}<div class="detail-note">${escHtml(s.text)}</div><div class="list-actions"><button type="button" class="btn-primary" data-action="newfollowup" data-value="${escHtml(JSON.stringify(s.project || s.title))}">记录跟进</button><button type="button" class="btn-secondary" data-action="ask" data-value="${escHtml(JSON.stringify(s.id))}">经营分析</button></div>`,
        };
      }
      setDetail(nextDetail);
      setForm(null);
      setSavedDetail(null);
      setAnalysisEvidence(null);
      if (narrow) {
        setMobileView('data');
      } else {
        setWorkbenchOpen(true);
        setWorkbenchTab('inspector');
      }
      return;
    }
    if (name === 'clearSignal') {
      setSelectedSignal(null);
      return;
    }
    if (name === 'navigate') {
      const href = String(value);
      const sp = new URLSearchParams(href.split('?')[1] || '');
      const department = sp.get('department');
      const lv = sp.get('longView') || undefined;
      void go(href.startsWith('老板') ? 'weekly-leadership' : 'weekly-operations', department || data.access.department, lv);
      return;
    }
    if (name === 'department') {
      if (data.access.role === 'owner') void go('weekly-operations', String(value));
      return;
    }
    if (name === 'category') {
      const catVal = String(value || '');
      setState(s => ({ ...s, inspectionCategory: !catVal || s.inspectionCategory === catVal ? null : catVal }));
      return;
    }
    if (name === 'categoryitems') {
      setMobileView('data');
      setState(s => ({ ...s, longView: 'inspection', inspectionView: 'items' }));
      return;
    }
    if (name === 'newfollowup') {
      startFollowup(String(value || ''));
      return;
    }
    if (name === 'ask') {
      ask();
      return;
    }
    if (name === 'detail' && value && typeof value === 'object' && 'certBucket' in value) {
      const bucket = String((value as { certBucket?: string }).certBucket || '') as NonNullable<DashboardState['certFilter']>;
      if (['low', 'unknown', 'full'].includes(bucket)) {
        setState(s => (s.certFilter === 'all' || s.certFilter === bucket ? s : { ...s, certFilter: bucket }));
      }
    }
    if ((name === 'detail' || name === 'cashdetail' || name === 'temporarydetail') && value && typeof value === 'object' && 'name' in value) {
      setSelectedProject(String(value.name));
    }
    if (name === 'followup') {
      const f = data.snapshot.demo.followups.find((x: { id: string }) => x.id === value);
      if (f) setSelectedProject(f.project);
    }
    const next = presentation.detail(name, value) as Detail | null;
    if (next) {
      setDetail(next);
      setForm(null);
      setSavedDetail(null);
      setAnalysisEvidence(null);
      revealInspector();
    }
  };

  const actions = useRef({ action, change });
  actions.current = { action, change };
  // 宿主 navigate() 必须在事件回调同步栈内触发以保留 interaction owner；仅其余本地状态切换延后一个 tick 避免替换触发节点。
  const stableAction = useCallback((name: string, value: unknown) => {
    if (name === 'department' || name === 'navigate' || name === 'backowner') {
      actions.current.action(name, value);
      return;
    }
    setTimeout(() => actions.current.action(name, value), 0);
  }, []);
  const stableChange = useCallback((id: string, value: string) => actions.current.change(id, value), []);
  // 局部状态（检视器、工作台页签、提示条、表单输入）不透传给非相关区域，避免触发全页 Markup 重建。
  const lightOptions = useMemo(() => ({ action: stableAction, change: stableChange }), [stableAction, stableChange]);
  const mainFocus = focus && !['content', 'main', 'aside', 'inspector-panel'].includes(focus.id) ? focus : undefined;
  const mainOptions = useMemo(
    () => ({ action: stableAction, change: stableChange, focus: mainFocus, signal, selectedProject, scope: state.scope }),
    [stableAction, stableChange, mainFocus, signal, selectedProject, state.scope]
  );
  const renderLight = (html: string) => <Markup html={html} options={lightOptions} />;
  const renderMain = (html: string) => <Markup html={html} options={mainOptions} />;

  const updateForm = (key: keyof SaveFollowupInput, value: string) => setForm(f => f ? { ...f, [key]: value } : null);
  const formChange = useCallback((e: NativeDOMEvent) => {
    const { name, value } = e.currentTarget;
    setForm(f => f ? { ...f, [name]: value } : null);
  }, []);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setFormError('');
    try {
      const next = await saveFollowup(form);
      setStores(old => ({ ...old, [form.department]: next }));
      setSavedDetail(next.records.find(x => x.id === (form.id || form.requestId)) || null);
      setForm(null);
      setNotice('跟进已保存，下次进入仍可查看。');
    } catch (e) {
      setFormError(message(e));
    } finally {
      setBusy(false);
    }
  };

  let inspectorBody: ReactNode = null, inspectorTitle = '', inspectorKicker = '';
  if (detail) {
    inspectorTitle = detail.title;
    inspectorKicker = detail.kicker;
    inspectorBody = renderLight(detail.html);
  }
  if (analysisEvidence) {
    inspectorTitle = analysisEvidence.title;
    inspectorKicker = '分析使用的数据依据';
    inspectorBody = <AnalysisEvidenceDetail evidence={analysisEvidence} />;
  }
  if (savedDetail) {
    inspectorTitle = savedDetail.project + ' · ' + savedDetail.title;
    inspectorKicker = '人工跟进 · 已保存在工作空间';
    inspectorBody = <>
      <div className="detail-facts">
        <div><label>部门 / 负责人</label>{savedDetail.department} / {savedDetail.owner}</div>
        <div><label>复查日期 / 状态</label>{savedDetail.due} · {savedDetail.status}</div>
      </div>
      <h3>最初问题依据</h3>
      <p className="detail-note">{savedDetail.baseline}</p>
      <h3>过程记录（北京时间）</h3>
      {savedDetail.actions.map((a, i) => (
        <div className="saved-record" key={i}>
          <small className="num">{formatBeijingTime(a.date)} · {a.status}</small>
          <p>{a.text}</p>
        </div>
      ))}
      <div className="list-actions">
        <button type="button" className="btn-primary" onClick={() => { setTimeout(() => startFollowup(savedDetail.project, savedDetail), 0); }}>补充执行与复查记录</button>
        <button type="button" className="btn-secondary" onClick={() => { setTimeout(ask, 0); }}>经营分析</button>
      </div>
    </>;
  }
  if (form) {
    inspectorTitle = form.id ? '补充跟进记录' : '记录本次跟进';
    inspectorKicker = '人工交办 · 跨周持久保留';
    inspectorBody = <>
      <p className="detail-note">左侧数据保持可见，可边核对边填写交办、执行证据或复查结论。</p>
      {state.isOwner && !form.id && (
        <label className="form-field">所属部门
          <select value={form.department} onChange={e => { updateForm('department', e.currentTarget.value); setForm(f => f ? { ...f, department: e.currentTarget.value, expectedRevision: stores[e.currentTarget.value]?.revision || 0 } : null); }}>
            {data.access.departments.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
      )}
      <label className="form-field">关联项目<input className="search" name="project" value={form.project} readOnly={!!form.id} onChange={formChange} /></label>
      <label className="form-field">跟进事项<input className="search" name="title" value={form.title} onChange={formChange} /></label>
      <div className="form-grid">
        <label className="form-field">负责人<input className="search" name="owner" value={form.owner} onChange={formChange} /></label>
        <label className="form-field">复查日期<input className="search" name="due" placeholder={todayIso()} value={form.due} onChange={formChange} /></label>
      </div>
      <label className="form-field">本次记录<textarea name="text" value={form.text} placeholder="约定做什么、已完成哪些动作、有哪些证据、复查结果如何" onChange={formChange} /></label>
      <label className="form-field">当前状态
        <select name="status" value={form.status} onChange={formChange}>
          {['待推进', '进行中', '待复查', '已完成'].map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      {formError && <p role="alert" className="form-error">{formError}</p>}
      <div className="list-actions">
        <button type="button" className="btn-primary" disabled={busy || loadingFollow} onClick={() => void save()}>{busy ? '正在保存…' : '保存跟进'}</button>
        <button type="button" className="text-link" onClick={async () => {
          try {
            const current = await readFollowups(form.department) as FollowupStore;
            setStores(s => ({ ...s, [form.department]: current }));
            setForm(f => f ? { ...f, expectedRevision: current.revision } : null);
            setFormError('已刷新记录版本，请核对本次输入后再保存。');
          } catch (e) {
            setFormError(message(e));
          }
        }}>刷新记录版本</button>
      </div>
    </>;
  }

  const demoFollowups = useMemo(() => data.snapshot.demo.followups.filter(x => state.isOwner || x.department === state.scope), [data.snapshot.demo.followups, state.isOwner, state.scope]);
  const totalFollowups = records.length + demoFollowups.length;
  const hasInspector = Boolean(inspectorBody);
  const showAnalysisView = narrow ? mobileView === 'analysis' : workbenchTab === 'analysis';
  const showInspectorView = narrow ? mobileView === 'inspector' : workbenchTab === 'inspector';
  const showFocusView = narrow ? (mobileView === 'signals' || mobileView === 'followups') : workbenchTab === 'focus';

  const uiRef = useRef({
    narrow,
    selectMobileView,
    closeInspector,
    startFollowup,
  });
  uiRef.current = { narrow, selectMobileView, closeInspector, startFollowup };

  const switchWorkbenchTab = useCallback((next: WorkbenchTab) => {
    setTimeout(() => {
      if (uiRef.current.narrow) {
        setMobileView(next === 'analysis' ? 'analysis' : next === 'inspector' ? 'inspector' : 'signals');
      } else {
        setWorkbenchOpen(true);
        setWorkbenchTab(next);
      }
    }, 0);
  }, []);

  const onTabFocus = useCallback(() => switchWorkbenchTab('focus'), [switchWorkbenchTab]);
  const onTabInspector = useCallback(() => switchWorkbenchTab('inspector'), [switchWorkbenchTab]);
  const onTabAnalysis = useCallback(() => switchWorkbenchTab('analysis'), [switchWorkbenchTab]);
  const onBackToFocus = useCallback(() => {
    setTimeout(() => {
      setWorkbenchTab('focus');
      if (uiRef.current.narrow) setMobileView('signals');
    }, 0);
  }, []);
  const onCloseInspector = useCallback(() => { setTimeout(() => uiRef.current.closeInspector(), 0); }, []);
  const onInspectorKeyDown = useCallback((e: { key: string }) => { if (e.key === 'Escape') setTimeout(() => uiRef.current.closeInspector(), 0); }, []);
  const onStartEmptyFollowup = useCallback(() => uiRef.current.startFollowup(''), []);
  const onClearNotice = useCallback(() => { setTimeout(() => setNotice(''), 0); }, []);
  const onMobileData = useCallback(() => uiRef.current.selectMobileView('data'), []);
  const onMobileSignals = useCallback(() => uiRef.current.selectMobileView('signals'), []);
  const onMobileFollowups = useCallback(() => uiRef.current.selectMobileView('followups'), []);
  const onMobileInspector = useCallback(() => uiRef.current.selectMobileView('inspector'), []);

  return <SplitLayout
    resizable
    fillHeight={!narrow}
    persistenceKey="weekly-operations-analysis"
    mainHidden={narrow && mobileView !== 'data'}
    asideHidden={narrow ? mobileView === 'data' : !workbenchOpen}
  >
    <SplitLayout.Main>
      <ScrollViewport
        label="周经营看板"
        axis="vertical"
        style={{ height: '100%', minHeight: 0 }}
        onViewportChange={measureViewport}
        request={scrollRequest}
      >
        <NativeDOM label="周经营看板" styles={styles}><div className="weekly-dashboard">
          <main className="shell">
            <header className="cockpit-bar" id="heading">
              <div className="cockpit-row">
                {renderLight(presentation.header.heading)}
                <nav id="tabs" className="tabs" aria-label="经营页签">{renderLight(presentation.header.tabs)}</nav>
                {(narrow || !workbenchOpen) && (
                  <div className="cockpit-analysis-entry">
                    <Button
                      size="small"
                      icon={narrow ? 'message-square' : 'panel-right-open'}
                      label="展开经营分析"
                      variant="outline"
                      onClick={() => { if (narrow) selectMobileView('analysis'); else setTimeout(() => setWorkbenchOpen(true), 0); }}
                    >
                      {narrow ? '问答分析' : `工作台 (${signals.length})`}
                    </Button>
                  </div>
                )}
              </div>
              {notice && (
                <div id="toast" className="cockpit-notice" role="status">
                  <span>{notice}</span>
                  <button type="button" onClick={onClearNotice} aria-label="关闭提示">×</button>
                </div>
              )}
            </header>

            <nav className="mobile-workspace-switch" aria-label="查看内容">
              <button type="button" aria-pressed={mobileView === 'data'} onClick={onMobileData}>周会数据</button>
              <button type="button" aria-pressed={mobileView === 'signals'} onClick={onMobileSignals}>重点 <span>{signals.length}</span></button>
              <button type="button" aria-pressed={mobileView === 'followups'} onClick={onMobileFollowups}>跟进 <span aria-hidden="true">{totalFollowups}</span></button>
              {hasInspector && <button type="button" aria-pressed={mobileView === 'inspector'} onClick={onMobileInspector}>检视</button>}
            </nav>

            <div className="layout">
              <div id="main" tabIndex={-1}>{renderMain(presentation.main)}</div>
            </div>

            <footer className="native-footer">
              {(data.snapshot.erpMeta?.mode === 'live-graphql' || data.snapshot.erpMeta?.mode === 'live-openapi')
                ? <>周经营看板　数据实时同步自企企 ERP（基准日 {data.snapshot.erpMeta.asOf || '—'}{refreshing ? ' · 正在更新…' : data.snapshot.erpMeta.unavailableSources?.length ? ' · 部分指标暂不可用' : ''}）　<button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }} disabled={refreshing} onClick={onRefreshErp}>{refreshing ? '更新中…' : '刷新数据'}</button></>
                : '周经营看板　PoC · 历史 ERP 快照与已标注的演示补充数据严格隔离'}
            </footer>
          </main>
        </div></NativeDOM>
      </ScrollViewport>
    </SplitLayout.Main>
    <SplitLayout.Aside>
      <Stack gap="none" style={{ height: narrow ? 'calc(100dvh - 56px)' : '100%', minHeight: 0, backgroundColor: 'var(--background)' }}>
        {(!narrow || mobileView !== 'analysis') && (
          <Stack direction="row" align="center" justify="between" gap="extraSmall" style={{ padding: '8px 10px', flexShrink: 0 }}>
            {narrow && <Button variant="ghost" icon="arrow-left" iconOnly label="返回看板" onClick={onMobileData} />}
            <Stack gap="none" style={{ flexGrow: 1, minWidth: 0 }}>
              <NativeDOM label="右侧工作台切换" styles={styles}><div className="weekly-dashboard workbench-header-wrap">
                <div className="workbench-tabs" role="tablist" aria-label="右侧工作台视图">
                  <button type="button" role="tab" className={`wb-tab ${showFocusView ? 'active' : ''}`} aria-selected={showFocusView} onClick={onTabFocus}>
                    <span>重点与跟进</span>
                    <span className="wb-count num">{signals.length}</span>
                  </button>
                  <button type="button" role="tab" className={`wb-tab ${showInspectorView ? 'active' : ''}`} aria-selected={showInspectorView} onClick={onTabInspector}>
                    <span>依据检视</span>
                    {hasInspector && <i className="wb-dot" aria-hidden="true" />}
                  </button>
                  <button type="button" role="tab" className={`wb-tab ${showAnalysisView ? 'active' : ''}`} aria-selected={showAnalysisView} onClick={onTabAnalysis}>
                    <span>问答分析</span>
                  </button>
                </div>
              </div></NativeDOM>
            </Stack>
            {!narrow && <Button variant="ghost" icon="panel-right-close" iconOnly label="收起经营分析" onClick={() => { setTimeout(() => setWorkbenchOpen(false), 0); }} />}
          </Stack>
        )}

        {!showAnalysisView && (
          <ScrollViewport label="工作台内容" axis="vertical" style={{ flexGrow: 1, minHeight: 0 }}>
            <NativeDOM label="周经营右侧工作台" styles={styles}><div className="weekly-dashboard workbench-scroll-body">
              {showInspectorView && (
                hasInspector ? (
                  <section id="inspector-panel" className="aside-panel inspector-panel" role="region" aria-label={inspectorTitle} onKeyDown={onInspectorKeyDown}>
                    <div className="inspector-head">
                      <div className="inspector-title-wrap">
                        <div className="inspector-kicker-row">
                          <button type="button" className="inspector-back" onClick={onBackToFocus}>← 返回重点与跟进</button>
                          <span>{inspectorKicker}</span>
                        </div>
                        <h2 key={inspectorTitle}>{inspectorTitle}</h2>
                      </div>
                      <button type="button" className="icon-button" aria-label="关闭检视面板" onClick={onCloseInspector}>×</button>
                    </div>
                    <div id="drawer-body" className="inspector-body">{inspectorBody}</div>
                  </section>
                ) : (
                  <section className="aside-panel workbench-empty">
                    <h3>尚未选定检视对象</h3>
                    <p>在左侧看板点击任意项目名称、华夫格色块、预警卡片或本周重点信号，即可在此并排核对两周数据依据、逐日考勤或单据明细。</p>
                    <div className="list-actions">
                      <button type="button" className="btn-secondary" onClick={onTabFocus}>查看本周重点 ({signals.length})</button>
                      <button type="button" className="btn-primary" onClick={onTabAnalysis}>进入问答分析</button>
                    </div>
                  </section>
                )
              )}

              {showFocusView && (
                <div className="aside-cruise">
                  {(!narrow || mobileView === 'signals') && renderLight(asideHtml)}
                  {(!narrow || mobileView === 'followups') && (
                    <section id="followups-panel" className="aside-panel">
                      <div className="aside-heading">
                        <div className="aside-title-group"><h2>跟进与复查</h2><span className="count-pill">{totalFollowups} 条</span></div>
                        <button type="button" className="aside-add-btn" onClick={onStartEmptyFollowup}>+ 记录跟进</button>
                      </div>
                      <div className="aside-subtitle">交办、执行与复查跨周保留，不随实时数据覆盖</div>
                      <div id="recorded-followups-panel" className="followup-group">
                        <div className="followup-group-head"><span>已记录的跟进</span><span className="badge good">已保存 · {records.length}</span></div>
                        {loadingFollow && <p className="followup-empty">正在读取…</p>}
                        {followError && <div className="followup-empty" role="alert">{followError} <button type="button" className="text-link" onClick={() => void reloadFollowups()}>重试</button></div>}
                        {!loadingFollow && !followError && !records.length && <p className="followup-empty">会上点击“+ 记录跟进”或任意项目中的跟进按钮，事项将持久保留在此。</p>}
                        {records.map(f => (
                          <button type="button" className="signal saved-followup-item" key={f.id} onClick={() => { setDetail(null); setForm(null); setAnalysisEvidence(null); setSavedDetail(f); setSelectedProject(f.project); revealInspector(); }}>
                            <div className="signal-head"><span className="signal-type level-good">{state.isOwner ? f.department + ' · ' : ''}{f.status}</span><span className="tiny muted num">{f.due}</span></div>
                            <h3>{f.project} · {f.title}</h3>
                            <p>{f.owner} · 复查日 {f.due}</p>
                            <div className="signal-footer"><span>{f.actions.length} 次过程记录 · 右侧检视 →</span></div>
                          </button>
                        ))}
                      </div>
                      {demoFollowups.length > 0 && (
                        <div className="followup-group demo-group">
                          <div className="followup-group-head"><span>上次交办 · 本周复查</span><span className="badge demo">演示</span></div>
                          {demoFollowups.map(f => (
                            <button type="button" className="signal demo-followup-item" key={f.id} onClick={() => stableAction('followup', f.id)}>
                              <div className="signal-head"><span className="signal-type level-warn">{f.status}</span><span className="tiny muted num">{f.due.slice(5).replace('-', '/')} 前</span></div>
                              <h3>{f.project} · {f.title}</h3>
                              <p>{f.owner}{state.isOwner ? ` · ${f.department}` : ''}</p>
                              <div className="signal-footer"><span>查看两周复查过程 →</span></div>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
            </div></NativeDOM>
          </ScrollViewport>
        )}

        <Stack gap="none" style={{ display: showAnalysisView ? 'flex' : 'none', flexGrow: 1, minHeight: 0, overflow: 'hidden' }}>
          <AnalysisPanel
            key={state.scope + '-' + state.week}
            state={analysisState}
            weekStart={data.snapshot.erpMeta?.selectedWeekStart}
            periodLabel={data.snapshot.erpMeta?.period
              ? (state.week === 'current'
                  ? `${data.snapshot.erpMeta.period.currentStart.slice(5)}–${data.snapshot.erpMeta.period.currentEnd.slice(5)}`
                  : `${data.snapshot.erpMeta.period.priorStart.slice(5)}–${data.snapshot.erpMeta.period.priorEnd.slice(5)}`)
              : undefined}
            draft={analysisDraft}
            openEvidence={openAnalysisEvidence}
            mobile={narrow}
            embedded={!narrow}
            backToData={() => selectMobileView('data')}
            collapse={() => { setTimeout(() => setWorkbenchOpen(false), 0); }}
            clearProject={() => { setTimeout(() => { setSelectedProject(null); setSelectedSignal(null); }, 0); }}
          />
        </Stack>
      </Stack>
    </SplitLayout.Aside>
  </SplitLayout>;
}
