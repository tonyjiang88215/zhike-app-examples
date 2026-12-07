import { WorkbenchSearch as SearchInput } from '../../workbench-search.js';
import React, { useEffect, useState, useId } from 'react';
import { definePage, Destinations, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM, DataTable, Stack, type DataTableColumn } from '@77-zhike/app-sdk/ui';
import { Button, Icon, Link } from '../../native-ui.js';
import readMap from '../../../server/functions/read-operating-map.server';
import readProject from '../../../server/functions/read-project-workbench.server';
import type { OperatingProjectEconomics } from '../../../shared/operating-economics.js';
import { OperatingAIWorkspace, type OperatingAIEntry } from './OperatingAIWorkspace.js';
import { OperatingReportWorkspace } from './OperatingReportWorkspace.js';
import { useOperatingEconomics } from './useOperatingEconomics.js';
import { customerEconomics, economicsTotal } from './economics-model.js';
import styles from './operating-workbench.css?inline';
import baseStyles from './manager-base.css?inline';
import { EntityPreview, Hint } from '../../workbench-ui.js';
import hoverStyles from '../../workbench-ui.css?inline';
import { ProjectDeliveryPath } from '../project-workbench/ProjectDeliveryPath.js';
import deliveryStyles from '../project-workbench/project-delivery.css?inline';
import { CustomerProjectProgress } from './CustomerProjectProgress.js';
import { ErxCustomerPenetration } from '../../erx-customer-penetration.js';
import { openQiqiRecord } from '../../qiqi-record-link-ui.js';

type MapData = Awaited<ReturnType<typeof readMap>>;
type View = 'overview' | 'customers' | 'projects';

const money = (v: number | null | undefined) =>
  v == null ? '—' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(v / 10000);
const percent = (v: number | null | undefined) =>
  v == null ? '—' : `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(v * 100)}%`;
const dateLabel = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '未设置日期');

function Progress({ value }: { value: number | null }) {
  return (
    <div className="ow-progress">
      <span>{percent(value)}</span>
      {value !== null && <progress aria-label="项目进度" value={value} max={1} />}
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: number | null; note: string }) {
  return (
    <div className="ow-metric">
      <span className="ow-metric-label">
        {label}
        <Hint label={`${label}口径`}>{note}。金额单位为万元。</Hint>
      </span>
      <strong>
        {money(value)}
        <small>万元</small>
      </strong>
    </div>
  );
}

const projectRowId = (row: OperatingProjectEconomics) => row.id;

function ProjectTable({
  items,
  enter,
  compact = false,
  fill = false,
}: {
  items: OperatingProjectEconomics[];
  enter: (id: string) => void;
  compact?: boolean;
  fill?: boolean;
}) {
  const tableId = useId();
  const columns: DataTableColumn<OperatingProjectEconomics>[] = [
    {
      id: 'name',
      field: 'name',
      headerName: '项目',
      flex: 3,
      minWidth: 200,
      resizable: true,
      cellRenderer: ({ data: p }) =>
        compact ? (
          <span className="ow-compact-project-name">
            <span className="ow-project-dot" style={{ background: `var(--chart-${(items.indexOf(p) % 5) + 1},var(--primary))` }} aria-hidden="true" />
            <Button variant="link" onClick={() => enter(p.id)}>{p.name}</Button>
          </span>
        ) : (
          <>
            <EntityPreview
              title={p.name}
              rows={[
                ['项目编码', p.code],
                ['客户', p.accountName ?? '未关联客户项目'],
                ['项目进度', percent(p.progressRate)],
                ['已入账毛利', `${money(p.grossProfit)} 万元`],
              ]}
              action={() => enter(p.id)}
              actionLabel="打开项目"
            >
              <Button variant="link" onClick={() => enter(p.id)}>{p.name}</Button>
            </EntityPreview>
            <small>{p.code}{p.accountName ? ` · ${p.accountName}` : ''}</small>
          </>
        ),
    },
    ...(['income', 'cost', 'grossProfit'] as const).map((key, index) => ({
      id: key,
      field: key,
      headerName: ['已入账收入', '已入账成本', '已入账毛利'][index]!,
      dataType: 'number' as const,
      flex: 1,
      minWidth: 130,
      resizable: true,
      cellRenderer: ({ data: p }: { data: OperatingProjectEconomics }) => (
        <span className={key === 'grossProfit' && p.grossProfit !== null && p.grossProfit < 0 ? 'ow-loss' : ''}>
          {money(p[key])}
        </span>
      ),
    })),
    {
      id: 'progress',
      headerName: '项目进度',
      flex: 1,
      minWidth: 150,
      resizable: true,
      cellRenderer: ({ data: p }) => <Progress value={p.progressRate} />,
    },
  ];
  return (
    <div className={`ow-data-table${compact ? ' ow-project-table-compact' : fill && items.length > 6 ? ' ow-data-table-scroll ow-project-data-table-scroll' : ''}`}>
      <DataTable
        tableId={`projects-${tableId}`}
        label="项目经营明细，按 ERP 项目目录顺序"
        virtualization={{ enabled: !compact && items.length > 6 }}
        source={{ kind: 'complete', rows: items, status: 'ready' }}
        columns={columns}
        getRowId={projectRowId}
        defaultState={{ pinning: { start: ['name'], end: [] } }}
      />
    </div>
  );
}

function FinancialMetrics({ items, scope }: { items: OperatingProjectEconomics[]; scope: string }) {
  return (
    <section className="ow-financial-group">
      <div className="ow-financial-heading">
        <h2 className="ow-title-with-hint">
          项目入账
          <Hint label="项目入账说明">收入、成本与毛利分别取企企项目利润报表，不由页面相减。金额范围为{scope}。</Hint>
        </h2>
        <p>{scope}</p>
      </div>
      <div className="ow-metrics ow-three">
        <Metric label="已入账收入" value={economicsTotal(items, 'income')} note="项目利润报表" />
        <Metric label="已入账成本" value={economicsTotal(items, 'cost')} note="项目利润报表" />
        <Metric label="已入账毛利" value={economicsTotal(items, 'grossProfit')} note="按报表口径汇总" />
      </div>
    </section>
  );
}

function ProjectDetail({
  project,
  back,
  backLabel,
  report,
}: {
  project: OperatingProjectEconomics;
  back: () => void;
  backLabel: string;
  report(): void;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readProject>> | null>(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('all');
  const [openingErp, setOpeningErp] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    setStage('all');
    readProject({ projectId: project.id }).then(
      v => {
        if (live) {
          if (v.project.id !== project.id) {
            setError('项目资料不一致，请重新打开项目。');
            return;
          }
          setData(v);
        }
      },
      () => {
        if (live) setError('项目阶段暂未读取，请重新打开项目。');
      },
    );
    return () => {
      live = false;
    };
  }, [project.id]);

  return (
    <>
      <Button variant="ghost" onClick={back}>
        <Icon name="arrow-left" />
        {backLabel}
      </Button>
      <div className="ow-heading">
        <div>
          <h1>{project.name}</h1>
          <p>
            {project.code}
            {project.accountName ? ` · ${project.accountName}` : ''}
            {data?.project.owner ? ` · 负责人 ${data.project.owner}` : ''}
          </p>
        </div>
        <div className="ow-heading-actions">
          <Button variant="outline" onClick={report}>经营分析报告</Button>
          <Link destination={Destinations.appPage('project-workbench', { params: { projectId: project.id, ai: '1' } })}>
            问智客<Icon name="sparkles" />
          </Link>
          <Link destination={Destinations.appPage('project-workbench', { params: { projectId: project.id } })}>
            打开项目工作台<Icon name="arrow-up-right" />
          </Link>
          <Button
            variant="outline"
            disabled={openingErp}
            onClick={() => {
              setOpeningErp(true);
              void openQiqiRecord({ objectType: 'Project', objectId: project.id, label: project.name }).finally(() => setOpeningErp(false));
            }}
          >
            去企企查看项目<Icon name="arrow-up-right" />
          </Button>
        </div>
      </div>
      <div className="ow-project-read-progress">
        <span>ERP 项目进度</span>
        <Progress value={project.progressRate} />
        {data && (
          <Hint label="项目执行资料更新时间">
            执行资料读取于 {new Date(data.readAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}。
          </Hint>
        )}
      </div>
      <FinancialMetrics items={[project]} scope="当前项目" />
      <div className="ow-panel">
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">正在读取项目阶段…</p>}
        {data && <ProjectDeliveryPath value={data} stage={stage} changeStage={setStage} title="交付阶段" />}
      </div>
    </>
  );
}

export function OperatingWorkbench({ params }: PageProps) {
  const initialCustomerId = params.customerId ?? params.accountId ?? '';
  const [view, setView] = useState<View>(initialCustomerId ? 'customers' : 'overview');
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [projectId, setProjectId] = useState('');
  const [map, setMap] = useState<MapData | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [showSource, setShowSource] = useState(false);
  const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(() => new Set());
  const [analyst, setAnalyst] = useState<OperatingAIEntry | null>(null);
  const [report, setReport] = useState<OperatingAIEntry | null>(null);
  const [query, setQuery] = useState('');
  const [unlinked, setUnlinked] = useState(false);
  const [openingCustomerErp, setOpeningCustomerErp] = useState(false);

  const economics = useOperatingEconomics(attempt);

  useEffect(() => {
    const nextCustomer = params.customerId ?? params.accountId ?? '';
    if (nextCustomer) {
      setCustomerId(nextCustomer);
      setView('customers');
    }
  }, [params.customerId, params.accountId]);

  useEffect(() => {
    let live = true;
    setError('');
    setMap(null);
    readMap({ forceRefresh: attempt > 0 })
      .then(v => {
        if (live) setMap(v);
      })
      .catch(() => {
        if (live) setError('企企客户与应收合同快照暂未读取完整，请重试。');
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const items = economics.state?.items ?? [];
  const groups = customerEconomics(items).sort((a, b) => Math.abs(b.grossProfit ?? 0) - Math.abs(a.grossProfit ?? 0));
  const erp = new Map((map?.erp?.status === 'ready' ? map.erp.items : []).map(e => [e.accountId, e]));
  const allCustomers = map?.directory.items ?? [];
  const selectedDirectoryCustomer = allCustomers.find(c => c.id === customerId);
  const group = groups.find(g => g.id === customerId);
  const project = items.find(p => p.id === projectId);

  const navigate = (next: View) => {
    setView(next);
    setCustomerId('');
    setProjectId('');
    setQuery('');
  };
  const enterCustomer = (id: string) => {
    setView('customers');
    setProjectId('');
    setCustomerId(id);
  };
  const enterProject = (id: string) => {
    setView('projects');
    setProjectId(id);
  };

  type CustomerRow = {
    id: string;
    name: string;
    projects: OperatingProjectEconomics[];
    income: number | null;
    cost: number | null;
    grossProfit: number | null;
  };
  const mergedCustomerRows: CustomerRow[] = [
    ...groups,
    ...allCustomers
      .filter(c => !groups.some(g => g.id === c.id))
      .map(c => ({ id: c.id, name: c.name, projects: [], income: null, cost: null, grossProfit: null })),
  ];
  const filteredGroups = mergedCustomerRows.filter(
    g => !query || g.name.includes(query) || g.projects.some(p => p.name.includes(query) || p.code.includes(query)),
  );
  const filteredProjects = items.filter(
    p => (!unlinked || !p.customerId) && (!query || p.name.includes(query) || p.code.includes(query) || p.accountName?.includes(query)),
  );

  const status = economics.state?.status;

  const customerTable = (limit?: number) => {
    const rowsSource = limit ? groups.slice(0, limit) : filteredGroups;
    const columns: DataTableColumn<CustomerRow>[] = [
      {
        id: 'name',
        field: 'name',
        headerName: '企企客户',
        flex: 3,
        minWidth: 200,
        resizable: true,
        cellRenderer: ({ data: g }) => (
          <EntityPreview
            title={g.name}
            rows={[
              ['关联项目', g.projects.length],
              ['生效/结案合同', erp.get(g.id)?.contractCount ?? '—'],
              ['已入账毛利', `${money(g.grossProfit)} 万元`],
            ]}
            action={() => enterCustomer(g.id)}
            actionLabel="穿透客户经营"
          >
            <Button variant="link" onClick={() => enterCustomer(g.id)}>{g.name}</Button>
          </EntityPreview>
        ),
      },
      ...(['income', 'cost', 'grossProfit'] as const).map((key, index) => ({
        id: key,
        field: key,
        headerName: ['已入账收入', '已入账成本', '已入账毛利'][index]!,
        dataType: 'number' as const,
        flex: 1,
        minWidth: 125,
        resizable: true,
        cellRenderer: ({ data: g }: { data: CustomerRow }) => (
          <span className={key === 'grossProfit' && g.grossProfit !== null && g.grossProfit < 0 ? 'ow-loss' : ''}>
            {money(g[key])}
          </span>
        ),
      })),
      ...(!limit
        ? ([
            {
              id: 'outstanding',
              headerName: '合同待回款',
              flex: 1,
              minWidth: 125,
              resizable: true,
              align: 'end',
              cellRenderer: ({ data: g }) => money(erp.get(g.id)?.outstanding),
            },
            {
              id: 'overdue',
              headerName: '收款计划逾期',
              flex: 1,
              minWidth: 125,
              resizable: true,
              align: 'end',
              cellRenderer: ({ data: g }) => (
                <span className={(erp.get(g.id)?.overdueReceivables ?? 0) > 0 ? 'ow-loss' : ''}>
                  {money(erp.get(g.id)?.overdueReceivables)}
                </span>
              ),
            },
          ] satisfies DataTableColumn<CustomerRow>[])
        : []),
      {
        id: 'progress',
        headerName: '项目进度',
        flex: 2,
        minWidth: 210,
        resizable: true,
        cellRenderer: ({ data: g, expanded, setExpanded }) => (
          <CustomerProjectProgress
            projects={g.projects}
            customerId={g.id}
            customerName={g.name}
            currencyCode={economics.state?.currencyCode ?? 'CNY'}
            expanded={expanded}
            onToggle={() => setExpanded(!expanded)}
          />
        ),
      },
    ];
    return (
      <div className={`ow-data-table ow-customer-table${!limit && rowsSource.length > 6 ? ' ow-data-table-scroll' : ''}`}>
        <DataTable
          key={limit ? 'overview' : 'details'}
          tableId={limit ? 'customer-overview' : 'customer-details'}
          label="客户经营表现"
          virtualization={{ enabled: !limit && rowsSource.length > 6 }}
          source={{
            kind: 'complete',
            rows: rowsSource,
            status: map || status === 'ready' ? 'ready' : economics.error ? 'error' : 'loading',
          }}
          columns={columns}
          getRowId={g => g.id}
          showExpandToggle={false}
          state={{ expanded: Object.fromEntries([...expandedCustomers].map(id => [id, true as const])) }}
          onStateChange={({ changedKeys, nextState }) => {
            if (changedKeys.includes('expanded')) setExpandedCustomers(new Set(Object.keys(nextState.expanded)));
          }}
          defaultState={{ pinning: { start: ['name'], end: [] } }}
          renderExpandedRow={({ data: g }) => (
            <section aria-label={`${g.name}的项目明细`}>
              <ProjectTable items={g.projects} enter={enterProject} compact />
            </section>
          )}
        />
      </div>
    );
  };

  const baseCurrency = economics.state?.currencyCode ?? 'CNY';
  const currencyBuckets = map?.erp.byCurrency ?? [];
  const primaryContractBucket =
    currencyBuckets.find(b => b.currencyCode === baseCurrency) ??
    (currencyBuckets.length === 1 ? currencyBuckets[0] : undefined);
  const radarCurrency = primaryContractBucket?.currencyCode ?? baseCurrency;
  const unmixedCurrencies = currencyBuckets
    .map(b => b.currencyCode)
    .filter(code => code !== radarCurrency);

  const sumSnapshot = (key: 'contractGross' | 'received' | 'outstanding' | 'overdueReceivables') => {
    if (currencyBuckets.length > 0) {
      return primaryContractBucket ? primaryContractBucket[key] : null;
    }
    const active = [...erp.values()].filter(e => e.contractCount > 0);
    if (!active.length) return map ? 0 : null;
    const currencies = new Set(active.map(e => e.currencyCode ?? 'MULTI'));
    if (currencies.size !== 1 || currencies.has('MULTI')) return null;
    const values = active.map(e => e[key]);
    return values.some(v => v === null) ? null : values.reduce<number>((n, v) => n + (v ?? 0), 0);
  };

  const profitable = [...groups]
    .filter(g => g.grossProfit !== null)
    .sort((a, b) => Math.abs(b.grossProfit!) - Math.abs(a.grossProfit!))
    .slice(0, 6);
  const maxProfit = Math.max(1, ...profitable.map(g => Math.abs(g.grossProfit!)));
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const linked = items.filter(p => p.accountId);
  const delivery = items
    .filter(p => p.progressRate !== null && p.progressRate < 1 && (p.nextStage?.plannedFinish ?? p.plannedFinish ?? '') >= today)
    .sort((a, b) => String(a.nextStage?.plannedFinish ?? a.plannedFinish ?? '9999').localeCompare(String(b.nextStage?.plannedFinish ?? b.plannedFinish ?? '9999')))
    .slice(0, 6);

  const selectedCustomerName = selectedDirectoryCustomer?.name ?? group?.name ?? '当前客户';

  return (
    <OperatingReportWorkspace entry={report} close={() => setReport(null)}>
      <OperatingAIWorkspace cache={economics.state} entry={analyst} close={() => setAnalyst(null)}>
        <Stack gap="none" style={{ minWidth: 0, minHeight: 0 }}>
          <NativeDOM label="企业经营工作台" styles={baseStyles + styles + hoverStyles + deliveryStyles}>
            <div className="ow-shell">
              <main className="ow-main">
                <header className="ow-top">
                  <strong className="ow-workspace-name">企业经营</strong>
                  <nav className="ow-nav" aria-label="企业经营导航">
                    {([
                      ['overview', '经营总览'],
                      ['customers', '客户经营明细'],
                      ['projects', '项目经营'],
                    ] as const).map(([key, label]) => (
                      <Button key={key} variant="ghost" className={view === key && !customerId && !projectId ? 'ow-selected' : ''} onClick={() => navigate(key)}>
                        {label}
                      </Button>
                    ))}
                  </nav>
                  <div className="ow-top-actions">
                    <Button variant="outline" className="ow-text-action" onClick={() => setReport({ kind: 'global', name: '全局经营' })}>
                      <Icon name="file-chart-column" />经营分析报告
                    </Button>
                    <Button variant="outline" className="ow-text-action" onClick={() => setAnalyst({ kind: 'global', name: '全局经营' })}>
                      <Icon name="sparkles" />问智客
                    </Button>
                    {economics.state?.capturedAt && <span className="ow-updated">已更新</span>}
                    <Button variant="ghost" label="数据来源与口径" onClick={() => setShowSource(v => !v)}>
                      <Icon name="info" />
                    </Button>
                    <span className="ow-refresh-action">
                      <Button variant="ghost" label="刷新企业经营" onClick={() => setAttempt(n => n + 1)}>
                        <Icon name="refresh-cw" />
                      </Button>
                      <span className="ow-action-tip">重新读取经营数据</span>
                    </span>
                  </div>
                </header>

                <div className="ow-content">
                  {showSource && (
                    <section className="ow-panel">
                      <h2>经营数据口径（纯 ERX 企企 ERP 直连）</h2>
                      <p>
                        收入、成本与毛利汇总企企 ERP 项目利润报表已入账数值，空白明细保留横线；客户合同与逾期收款直接汇总当前成员可见的正向应收合同与收款计划，不依赖任何外部 CRM 映射。金额单位为万元，本位币为 {economics.state?.currencyCode ?? 'CNY'}
                        {economics.state?.capturedAt ? `（最近更新：${new Date(economics.state.capturedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}）` : ''}。
                      </p>
                    </section>
                  )}
                  {error && (
                    <p className="ow-alert" role="alert">
                      {error}
                      <Button variant="link" onClick={() => setAttempt(n => n + 1)}>重试</Button>
                    </p>
                  )}
                  {economics.error && (
                    <p className="ow-alert" role="alert">
                      <Icon name="circle-alert" />
                      {economics.error}
                      <Button variant="link" onClick={() => setAttempt(n => n + 1)}>重试更新</Button>
                    </p>
                  )}
                  {status === 'not-configured' && (
                    <p className="ow-alert">
                      {economics.state?.failureReason === 'report_not_found'
                        ? '当前企企租户未启用标准预置「项目利润」报表方案（EXNMX562C4600CJ），暂无法读取项目入账毛利；应收合同与单客户穿透可正常浏览。'
                        : economics.state?.failureReason === 'report_access_denied'
                          ? '当前企企账号无权导出「项目利润」报表，请联系企企管理员核对报表数据权限。'
                          : '企企「项目利润」报表暂未读取成功，可稍后点击右上角刷新重试。'}
                    </p>
                  )}
                  {(!status || status === 'empty' || status === 'refreshing') && !economics.error && (
                    <p className="ow-refresh" role="status">
                      正在后台更新项目经营数据{economics.state?.total ? ` · ${economics.state.completed}/${economics.state.total} 个项目` : ''}，可先浏览应收合同与客户明细。
                    </p>
                  )}

                  {project ? (
                    <ProjectDetail
                      key={project.id}
                      project={project}
                      report={() => setReport({ kind: 'project', id: project.id, name: project.name })}
                      backLabel={customerId ? '返回客户经营' : '返回项目经营'}
                      back={() => {
                        setProjectId('');
                        if (customerId) setView('customers');
                      }}
                    />
                  ) : customerId ? (
                    <>
                      <Button variant="ghost" onClick={() => setCustomerId('')}>
                        <Icon name="arrow-left" />返回客户经营明细
                      </Button>
                      <div className="ow-heading">
                        <div>
                          <h1>{selectedCustomerName}</h1>
                          <p>
                            {status === 'ready' ? (group?.projects.length ?? 0) : '—'} 个关联项目 · {erp.get(customerId)?.contractCount ?? '—'} 份应收合同
                          </p>
                        </div>
                        <div className="ow-heading-actions">
                          <Button variant="outline" onClick={() => setReport({ kind: 'customer', id: customerId, name: selectedCustomerName })}>
                            经营分析报告
                          </Button>
                          <Button variant="outline" onClick={() => setAnalyst({ kind: 'customer', id: customerId, name: selectedCustomerName })}>
                            <Icon name="sparkles" />问智客
                          </Button>
                          <Button
                            variant="outline"
                            disabled={openingCustomerErp}
                            onClick={() => {
                              setOpeningCustomerErp(true);
                              void openQiqiRecord({ objectType: 'Customer', objectId: customerId, label: selectedCustomerName }).finally(() => setOpeningCustomerErp(false));
                            }}
                          >
                            去企企查看客户<Icon name="arrow-up-right" />
                          </Button>
                        </div>
                      </div>
                      {group?.projects.length ? (
                        <section className="ow-panel">
                          <div className="ow-section-head">
                            <h2 className="ow-title-with-hint">
                              客户项目利润表
                              <Hint label="客户项目排序说明">取自企企项目利润报表，点击项目可查看交付阶段或跳往项目工作台。</Hint>
                            </h2>
                            <small>金额：万元 · {economics.state?.currencyCode ?? 'CNY'}</small>
                          </div>
                          <ProjectTable items={group.projects} enter={enterProject} />
                        </section>
                      ) : null}
                    </>
                  ) : view === 'overview' ? (
                    <>
                      <div className="ow-heading">
                        <div>
                          <h1>企业经营总览</h1>
                          <p>
                            {map ? allCustomers.length : '—'} 位企企客户 · {status === 'ready' ? items.length : '—'} 个可见项目（含 {status === 'ready' ? items.length - linked.length : '—'} 个未关联客户项目）
                          </p>
                        </div>
                        <small>金额：万元 · {economics.state?.currencyCode ?? 'CNY'}</small>
                      </div>

                      <section className="ow-metric-group">
                        <div className="ow-financial-heading">
                          <h2>应收合同与回款雷达</h2>
                          <p>
                            企企正向应收合同口径（实时 · {radarCurrency}
                            {unmixedCurrencies.length ? `，另有 ${unmixedCurrencies.join('/')} 合同不跨币种混加` : ''}）
                          </p>
                        </div>
                        <div className="ow-metrics">
                          <Metric label="合同金额" value={sumSnapshot('contractGross')} note="生效与结案正向应收合同累计" />
                          <Metric label="已回款" value={sumSnapshot('received')} note="应收合同已回款累计" />
                          <Metric label="待回款" value={sumSnapshot('outstanding')} note="尚未收回的合同金额" />
                          <Metric label="收款计划逾期" value={sumSnapshot('overdueReceivables')} note="计划日期早于今日且未收齐的收款计划" />
                        </div>
                      </section>

                      <section className="ow-metric-group">
                        <div className="ow-financial-heading">
                          <h2>项目入账与交付</h2>
                          <p>企企项目利润报表口径 · 收入、成本与毛利分别取自报表</p>
                        </div>
                        <div className="ow-metrics">
                          <Metric label="已入账收入" value={economicsTotal(items, 'income')} note="全部可见项目汇总" />
                          <Metric label="已入账成本" value={economicsTotal(items, 'cost')} note="项目利润报表" />
                          <Metric label="已入账毛利" value={economicsTotal(items, 'grossProfit')} note="全部可见项目汇总" />
                          <div className="ow-metric">
                            <span className="ow-metric-label">
                              交付中项目
                              <Hint label="交付中项目口径">ERP 项目进度率小于 100% 的可见项目。</Hint>
                            </span>
                            <strong>
                              {status === 'ready' ? items.filter(p => p.progressRate !== null && p.progressRate < 1).length : '—'}
                              <small>个</small>
                            </strong>
                          </div>
                        </div>
                      </section>

                      <div className="ow-grid">
                        <section className="ow-panel">
                          <div className="ow-section-head">
                            <div>
                              <h2>客户项目毛利对比</h2>
                              <p>毛利影响前 6 位 · 亏损 ← 零轴 → 盈利 · 万元</p>
                            </div>
                            <Button variant="link" onClick={() => navigate('customers')}>客户经营明细</Button>
                          </div>
                          <div className="ow-profit-chart" role="group" aria-label="客户项目毛利对比">
                            {profitable.map(g => (
                              <div className="ow-profit-row" key={g.id}>
                                <EntityPreview
                                  title={g.name}
                                  rows={[
                                    ['关联项目', g.projects.length],
                                    ['已入账收入', `${money(g.income)} 万元`],
                                    ['已入账成本', `${money(g.cost)} 万元`],
                                  ]}
                                  action={() => enterCustomer(g.id)}
                                  actionLabel="打开客户四页签穿透"
                                >
                                  <Button variant="link" onClick={() => enterCustomer(g.id)}>{g.name}</Button>
                                </EntityPreview>
                                <div className="ow-profit-axis" aria-hidden="true">
                                  <span className="ow-profit-negative">
                                    {g.grossProfit! < 0 && <i style={{ width: `${(Math.abs(g.grossProfit!) / maxProfit) * 100}%` }} />}
                                  </span>
                                  <span className="ow-profit-positive">
                                    {g.grossProfit! >= 0 && <i style={{ width: `${(g.grossProfit! / maxProfit) * 100}%` }} />}
                                  </span>
                                </div>
                                <strong className={g.grossProfit! < 0 ? 'ow-loss' : ''}>{money(g.grossProfit)}</strong>
                              </div>
                            ))}
                            {!profitable.length && <p className="ow-empty">暂无可展示的项目毛利</p>}
                          </div>
                        </section>

                        <section className="ow-panel">
                          <div className="ow-section-head">
                            <div>
                              <h2>近期交付节点</h2>
                              <p>未来计划节点 · 最多 6 项 · 按日期先后</p>
                            </div>
                            <Button variant="link" onClick={() => navigate('projects')}>全部项目</Button>
                          </div>
                          {delivery.map(p => (
                            <article className="ow-delivery-item" key={p.id}>
                              <div className="ow-item-identity">
                                <Button variant="link" onClick={() => enterProject(p.id)}>{p.name}</Button>
                                <small>{p.accountName ?? '未关联客户项目'}</small>
                              </div>
                              <div className="ow-delivery-node">
                                <span>下一计划节点</span>
                                <strong>{p.nextStage?.name ?? '—'}</strong>
                                <time>{dateLabel(p.nextStage?.plannedFinish ?? p.plannedFinish ?? null)}</time>
                              </div>
                              <Progress value={p.progressRate} />
                            </article>
                          ))}
                          {!delivery.length && <p className="ow-empty">暂无符合当前范围的未来计划节点</p>}
                        </section>
                      </div>

                      <div className="ow-grid">
                        <section className="ow-panel">
                          <div className="ow-section-head">
                            <div>
                              <h2>客户经营表现</h2>
                              <p>点击客户进入「概况 / 项目与交付 / 合同与回款 / 成本与投入」四页签穿透</p>
                            </div>
                            <Button variant="link" onClick={() => navigate('customers')}>全部客户</Button>
                          </div>
                          {customerTable(6)}
                        </section>

                        <section className="ow-panel">
                          <div className="ow-section-head">
                            <div>
                              <h2>重点风险预警</h2>
                              <p>项目报表亏损与应收合同收款计划逾期</p>
                            </div>
                          </div>
                          {groups.filter(g => g.grossProfit !== null && g.grossProfit < 0).slice(0, 4).map(g => (
                            <article className="ow-attention-row" key={`loss-${g.id}`}>
                              <div className="ow-item-identity">
                                <Button variant="link" onClick={() => enterCustomer(g.id)}>{g.name}</Button>
                                <small>项目亏损 · {g.projects.length} 个关联项目</small>
                              </div>
                              <strong className="ow-loss">{money(g.grossProfit)}<small> 万元</small></strong>
                              <Button variant="link" onClick={() => enterCustomer(g.id)}>穿透核查</Button>
                            </article>
                          ))}
                          {[...erp.values()]
                            .filter(e => (e.overdueReceivables ?? 0) > 0)
                            .sort((a, b) => (b.overdueReceivables ?? 0) - (a.overdueReceivables ?? 0))
                            .slice(0, 4)
                            .map(e => (
                              <article className="ow-attention-row" key={`overdue-${e.accountId}`}>
                                <div className="ow-item-identity">
                                  <Button variant="link" onClick={() => enterCustomer(e.accountId)}>{e.customerName}</Button>
                                  <small>收款计划逾期 · 待回款 {money(e.outstanding)} 万元</small>
                                </div>
                                <strong className="ow-loss">{money(e.overdueReceivables)}<small> 万元</small></strong>
                                <Button variant="link" onClick={() => enterCustomer(e.accountId)}>核查合同</Button>
                              </article>
                            ))}
                          {!groups.some(g => g.grossProfit !== null && g.grossProfit < 0) && ![...erp.values()].some(e => (e.overdueReceivables ?? 0) > 0) && (
                            <p className="ow-empty">当前可见范围内暂无亏损项目或逾期收款计划</p>
                          )}
                        </section>
                      </div>
                    </>
                  ) : view === 'customers' ? (
                    <>
                      <div className="ow-heading">
                        <div>
                          <h1 className="ow-title-with-hint">
                            客户经营明细
                            <Hint label="客户经营明细说明">按项目毛利绝对值排序，点击客户名称可进入四页签财务与合同穿透。</Hint>
                          </h1>
                          <p>金额：万元 · {economics.state?.currencyCode ?? 'CNY'}</p>
                        </div>
                        <SearchInput placeholder="搜索客户或关联项目" label="搜索客户或关联项目" value={query} onValueChange={setQuery} />
                      </div>
                      {customerTable()}
                    </>
                  ) : (
                    <>
                      <div className="ow-heading">
                        <div>
                          <h1 className="ow-title-with-hint">
                            项目经营
                            <Hint label="项目经营排序说明">按 ERP 项目目录展示。收入、成本和毛利分别取自项目利润报表，未关联客户项目（如内部研发、管理或未填客户字段的项目）完整保留。</Hint>
                          </h1>
                          <p>金额：万元 · {economics.state?.currencyCode ?? 'CNY'}</p>
                        </div>
                        <SearchInput placeholder="搜索项目、编码或客户" label="搜索项目、编码或客户" value={query} onValueChange={setQuery} />
                      </div>
                      <div className="ow-project-tabs">
                        <Button variant={unlinked ? 'ghost' : 'outline'} onClick={() => setUnlinked(false)}>
                          全部项目（{status === 'ready' ? items.length : '—'}）
                        </Button>
                        <Button variant={unlinked ? 'outline' : 'ghost'} onClick={() => setUnlinked(true)}>
                          未关联客户项目（{status === 'ready' ? items.filter(p => !p.customerId).length : '—'}）
                        </Button>
                      </div>
                      <FinancialMetrics items={filteredProjects} scope={`当前${query || unlinked ? '筛选' : '全部'}的 ${filteredProjects.length} 个项目`} />
                      <section className="ow-panel">
                        <ProjectTable items={filteredProjects} enter={enterProject} fill />
                      </section>
                    </>
                  )}
                </div>
              </main>
            </div>
          </NativeDOM>

          {/* 客户详情穿透区：独立在工作台 NativeDOM 之外渲染四页签 CustomerBusinessDetail，避免嵌套 NativeDOM */}
          {customerId && !project ? (
            <div style={{ maxWidth: 1280, width: '100%', margin: '0 auto', padding: '0 24px 32px', boxSizing: 'border-box' }}>
              <ErxCustomerPenetration key={customerId} customerId={customerId} />
            </div>
          ) : null}
        </Stack>
      </OperatingAIWorkspace>
    </OperatingReportWorkspace>
  );
}

export default definePage({
  name: '企业经营',
  icon: 'building-2',
  order: 10,
  variant: 'full',
  showHeader: false,
  Page: OperatingWorkbench,
});
