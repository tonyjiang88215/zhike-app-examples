import { useEffect, useMemo, useState } from 'react';
import { Destinations, navigate, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import rawPortfolio from '../../data/portfolio.json';
import rawDepartments from '../../data/departments.json';
import type { DeptWorkspaceConfig, KpiItem, PortfolioData, ProjectRecord } from './types.js';
import { CashflowAreaSvg, CostBulletCell, KpiCardView, MarginBridgeSvg, MiniGanttCell, RevCategoriesBarSvg, StageFunnelSvg } from './Charts.js';
import { AnalysisShell } from './AnalysisSidebar.js';
import styles from './cockpit.css?inline';

const portfolio = rawPortfolio as unknown as PortfolioData;
const deptMap = Object.fromEntries((rawDepartments as unknown as DeptWorkspaceConfig[]).map((d) => [d.key, d.name]));

export function ProjectPerspectivePage({ params }: PageProps) {
  const [detailId, setDetailId] = useState<string | null>(() => {
    const pid = params?.projectId ? String(params.projectId) : '';
    return portfolio.projects.some((p) => p.id === pid) ? pid : null;
  });
  const [fromDept, setFromDept] = useState<string>(() => (params?.fromDept ? String(params.fromDept) : ''));

  useEffect(() => {
    const pid = params?.projectId ? String(params.projectId) : '';
    if (pid && portfolio.projects.some((p) => p.id === pid)) {
      setDetailId(pid);
      setFromDept(params?.fromDept ? String(params.fromDept) : '');
    }
  }, [params?.projectId, params?.fromDept]);

  const [entity, setEntity] = useState('all');
  const [flow, setFlow] = useState('all');
  const [revCat, setRevCat] = useState('all');
  const [stageId, setStageId] = useState('all');
  const [exFilter, setExFilter] = useState('all');
  const [rightMode, setRightMode] = useState<'revcat' | 'stage' | 'bridge'>('revcat');
  const [selectedWbsId, setSelectedWbsId] = useState<string>('');

  const activeProject = useMemo(
    () => (detailId ? portfolio.projects.find((p) => p.id === detailId) ?? null : null),
    [detailId],
  );

  useEffect(() => {
    if (activeProject) {
      const def = activeProject.schedule.find((s) => s.st === 'blocked' || s.st === 'warn') || activeProject.schedule[0];
      setSelectedWbsId(def ? def.id : '');
    }
  }, [activeProject?.id]);

  const filteredProjects = useMemo(
    () =>
      portfolio.projects.filter((p) => {
        if (stageId !== 'all' && p.stageId !== stageId) return false;
        if (revCat !== 'all' && p.revCat !== revCat) return false;
        if (entity !== 'all' && p.entity !== entity) return false;
        if (flow !== 'all' && p.flow !== flow) return false;
        if (exFilter !== 'all' && !p.flags.includes(exFilter)) return false;
        return true;
      }),
    [stageId, revCat, entity, flow, exFilter],
  );

  const resetAll = () => {
    setEntity('all');
    setFlow('all');
    setRevCat('all');
    setStageId('all');
    setExFilter('all');
  };

  const handleBack = () => {
    if (fromDept && deptMap[fromDept]) {
      void navigate(Destinations.appPage('department-workspace', { params: { dept: fromDept } }));
      return;
    }
    setTimeout(() => {
      setDetailId(null);
      setFromDept('');
    }, 0);
  };

  if (activeProject) {
    return (
      <AnalysisShell
        agentKind="project"
        projectId={activeProject.id}
        projectName={activeProject.name}
        persistenceKey="lanzuo-project-analysis"
        renderMain={({ showOpenBtn, openChat }) => (
          <NativeDOM label="智联单项目计划时间线" styles={styles}>
            <div className="lz-cockpit">
              <SingleProjectDetail
                project={activeProject}
                allProjects={portfolio.projects}
                selectedWbsId={selectedWbsId}
                onSelectWbs={setSelectedWbsId}
                onSwitchProject={(id) => {
                  setFromDept('');
                  setDetailId(id);
                }}
                backLabel={fromDept && deptMap[fromDept] ? `← 返回${deptMap[fromDept]}` : '← 返回项目总览'}
                onBack={handleBack}
                showOpenBtn={showOpenBtn}
                onOpenChat={openChat}
              />
            </div>
          </NativeDOM>
        )}
      />
    );
  }

  const rightTitles = {
    revcat: { title: '收入分类：目标 vs 实绩', sub: '点击分类柱体可联动筛选下方在管项目明细' },
    stage: { title: '原生项目阶段转化漏斗', sub: '点击任一阶段梯形可过滤对应阶段项目' },
    bridge: { title: '毛利率桥：精算 vs 实绩', sub: '拆解 35.4% 精算毛利向 31.2% 实绩毛利的偏离动因' },
  }[rightMode];

  const activeChipText =
    stageId !== 'all'
      ? `${portfolio.nativeStages.find((s) => s.id === stageId)?.name || ''} ✕`
      : revCat !== 'all'
        ? `分类：${revCat} ✕`
        : '';

  return (
    <AnalysisShell
      agentKind="project"
      projectId={null}
      persistenceKey="lanzuo-project-analysis"
      renderMain={({ showOpenBtn, openChat }) => (
        <NativeDOM label="智联项目经营总览" styles={styles}>
          <div className="lz-cockpit">
            <div className="lz-wrap">
              <div className="lz-top-row">
                <div>
                  <div className="lz-title-line">
                    <h1 className="lz-h1">项目经营总览</h1>
                    <span className="lz-role-pill">GM / PMO</span>
                  </div>
                  <p className="lz-sub">统一基于企企ERP（含U8已同步供应链单据）统筹商机漏斗、收入毛利与单据自动回写进度。</p>
                </div>
                <div className="lz-chips">
                  {showOpenBtn ? (
                    <button type="button" className="lz-ai-open-btn" onClick={openChat}>AI 经营解读</button>
                  ) : null}
                  <button
                    type="button"
                    className="lz-chip"
                    onClick={() => void navigate(Destinations.appPage('department-workspace'))}
                  >
                    切换至部门经营工作台 →
                  </button>
                </div>
              </div>

          <section className="lz-filter-bar">
            <div className="lz-filter-group">
              <div>
                <span className="lz-field-label">起始日期</span>
                <input type="text" value="2026/01/01" readOnly className="lz-ctrl lz-num" style={{ width: 116 }} />
              </div>
              <div>
                <span className="lz-field-label">截止日期</span>
                <input type="text" value="2026/11/30" readOnly className="lz-ctrl lz-num" style={{ width: 116 }} />
              </div>
              <div>
                <span className="lz-field-label">签约主体</span>
                <select value={entity} onChange={(e) => setEntity(e.currentTarget.value)} className="lz-ctrl">
                  <option value="all">全部主体</option>
                  <option value="华东智联">华东智联</option>
                  <option value="华东渠道公司">华东渠道公司</option>
                  <option value="华东代工中心">华东代工中心 (IHE)</option>
                  <option value="华南智联">华南智联</option>
                </select>
              </div>
              <div>
                <span className="lz-field-label">交付流向</span>
                <select value={flow} onChange={(e) => setFlow(e.currentTarget.value)} className="lz-ctrl">
                  <option value="all">全部交付流向</option>
                  <option value="自厂配线">自厂配线整修</option>
                  <option value="直发客户">供应商直发现场</option>
                  <option value="驻厂运营">IHE驻厂运营</option>
                </select>
              </div>
              <span className="lz-dashed-tag">单据自动回写已启用</span>
            </div>
            <button type="button" className="lz-reset-btn" onClick={resetAll}>重置筛选</button>
          </section>

          <section className="lz-kpi-grid-6">
            {portfolio.kpis.map((k) => (
              <KpiCardView key={k.label} item={k} />
            ))}
          </section>

          <section className="lz-grid-2">
            <div className="lz-card lz-card-pad" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div className="lz-card-head">
                <div>
                  <h2 className="lz-h2">月度回款与现金流趋势</h2>
                  <p className="lz-card-sub">实绩回款流入 vs 计划基准（含 12月 ¥2,150万 WIP 释放预期）</p>
                </div>
                <div className="lz-legend-row">
                  <span><i className="lz-dot" style={{ background: '#6366f1' }} />实绩回款</span>
                  <span><i className="lz-dot" style={{ background: '#14b8a6' }} />计划回款</span>
                </div>
              </div>
              <CashflowAreaSvg />
            </div>

            <div className="lz-card lz-card-pad" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div className="lz-card-head">
                <div>
                  <h2 className="lz-h2">{rightTitles.title}</h2>
                  <p className="lz-card-sub">{rightTitles.sub}</p>
                </div>
                <div className="lz-seg">
                  <button type="button" className={`lz-seg-btn ${rightMode === 'revcat' ? 'active' : ''}`} onClick={() => setRightMode('revcat')}>收入分类</button>
                  <button type="button" className={`lz-seg-btn ${rightMode === 'stage' ? 'active' : ''}`} onClick={() => setRightMode('stage')}>阶段漏斗</button>
                  <button type="button" className={`lz-seg-btn ${rightMode === 'bridge' ? 'active' : ''}`} onClick={() => setRightMode('bridge')}>毛利桥</button>
                </div>
              </div>
              {rightMode === 'revcat' ? (
                <RevCategoriesBarSvg
                  items={portfolio.revCategories}
                  activeKey={revCat}
                  onSelect={(k) => {
                    setStageId('all');
                    setRevCat((prev) => (prev === k ? 'all' : k));
                  }}
                />
              ) : null}
              {rightMode === 'stage' ? (
                <StageFunnelSvg
                  stages={portfolio.nativeStages}
                  activeId={stageId}
                  onSelect={(id) => {
                    setRevCat('all');
                    setStageId((prev) => (prev === id ? 'all' : id));
                  }}
                />
              ) : null}
              {rightMode === 'bridge' ? <MarginBridgeSvg /> : null}
            </div>
          </section>

          <section className="lz-card" style={{ overflow: 'hidden' }}>
            <div className="lz-table-bar">
              <div className="lz-title-line">
                <h2 className="lz-h2">在管项目明细</h2>
                {activeChipText ? (
                  <button type="button" className="lz-role-pill" onClick={() => { setStageId('all'); setRevCat('all'); }}>
                    {activeChipText}
                  </button>
                ) : null}
                <div className="lz-legend-row" style={{ marginLeft: 6 }}>
                  <span><i className="lz-dot" style={{ background: '#e2e8f0' }} />计划</span>
                  <span><i className="lz-dot" style={{ background: '#6366f1' }} />单据点亮</span>
                  <span><i className="lz-dot" style={{ background: '#fb7185' }} />延期</span>
                  <span><i className="lz-diamond" style={{ background: '#10b981', marginRight: 4 }} />已收款</span>
                  <span><i className="lz-diamond" style={{ background: '#f59e0b', marginRight: 4 }} />待开票</span>
                </div>
              </div>
              <div className="lz-chips">
                {[
                  { k: 'all', label: '全部样本 (9)' },
                  { k: 'wip', label: 'WIP压款 (3)' },
                  { k: 'margin', label: '毛利破线 (2)' },
                  { k: 'zombie', label: '无订单超期 (1)' },
                  { k: 'lease', label: '租赁/IHE (4)' },
                ].map((ch) => (
                  <button key={ch.k} type="button" className={`lz-chip ${exFilter === ch.k ? 'active' : ''}`} onClick={() => setExFilter(ch.k)}>
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lz-table-scroll">
              <table className="lz-table lz-num">
                <thead>
                  <tr>
                    <th>项目 / 交付流向</th>
                    <th>当前节点与自动回写源</th>
                    <th style={{ width: 250 }}>Q1 — Q4 排期与里程碑</th>
                    <th className="lz-right">合同 / 已确认收入</th>
                    <th style={{ width: 138 }}>实绩成本 / 基准</th>
                    <th className="lz-right">实绩毛利</th>
                    <th className="lz-right">净现金 / WIP</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProjects.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--lz-muted)' }}>当前筛选条件下无匹配项目</td></tr>
                  ) : (
                    filteredProjects.map((p) => {
                      const drift = +(p.actM - p.planM).toFixed(1);
                      const dotBg = p.status === 'blocked' ? '#fb7185' : p.status === 'warn' ? '#f59e0b' : '#10b981';
                      return (
                        <tr key={p.id} className="lz-tr" onClick={() => { setTimeout(() => setDetailId(p.id), 0); }}>
                          <td>
                            <div className="lz-tone-strong">{p.name} →</div>
                            <div style={{ fontSize: 11, color: 'var(--lz-muted)', marginTop: 2 }}>{p.pm} · {p.revCat} · {p.flow}</div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <i style={{ width: 6, height: 6, borderRadius: 999, background: dotBg, display: 'inline-block' }} />
                              <span className="lz-tone-strong">{p.node}</span>
                            </div>
                            <div style={{ marginTop: 3, paddingLeft: 12 }}><span className={`lz-badge ${p.autoType}`}>{p.autoSrc}</span></div>
                          </td>
                          <td><MiniGanttCell p={p} /></td>
                          <td className="lz-right">
                            <div className="lz-tone-strong">¥{p.contract.toFixed(0)}万</div>
                            <div style={{ fontSize: 11, color: 'var(--lz-muted)' }}>确认 ¥{p.recRev.toFixed(0)}万</div>
                          </td>
                          <td><CostBulletCell p={p} /></td>
                          <td className="lz-right">
                            <div className={drift < -3 ? 'lz-tone-bad' : 'lz-tone-strong'}>{p.actM.toFixed(1)}%</div>
                            <div className={drift < -3 ? 'lz-tone-bad' : 'lz-tone-muted'} style={{ fontSize: 11 }}>{drift > 0 ? '+' : ''}{drift} pts</div>
                          </td>
                          <td className="lz-right">
                            <div className={p.netCash < 0 ? 'lz-tone-muted' : 'lz-tone-good'} style={{ fontWeight: 600 }}>{p.netCash > 0 ? '+' : ''}{p.netCash.toFixed(0)}万</div>
                            {p.wipBlocked > 0 ? <div className="lz-tone-accent" style={{ fontSize: 11 }}>待开票 {p.wipBlocked.toFixed(0)}万</div> : null}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </NativeDOM>
      )}
    />
  );
}

function SingleProjectDetail({
  project: p,
  allProjects,
  selectedWbsId,
  onSelectWbs,
  onSwitchProject,
  backLabel,
  onBack,
  showOpenBtn,
  onOpenChat,
}: {
  project: ProjectRecord;
  allProjects: ProjectRecord[];
  selectedWbsId: string;
  onSelectWbs: (id: string) => void;
  onSwitchProject: (id: string) => void;
  backLabel: string;
  onBack: () => void;
  showOpenBtn: boolean;
  onOpenChat: () => void;
}) {
  const drift = +(p.actM - p.planM).toFixed(1);
  const recvRate = Math.round((p.recv / p.contract) * 100);
  const hourRate = Math.round((p.hoursUsed / p.hoursBudget) * 100);
  const detailKpis: KpiItem[] = [
    { label: '合同与确认收入', main: `¥${p.contract.toFixed(0)}`, unit: '万', sub: `已确认 ¥${p.recRev.toFixed(0)}万`, tone: 'good', spark: 'up', sparkColor: '#10b981' },
    { label: '实绩成本 / 精算', main: `¥${p.actCost.toFixed(0)}`, unit: '万', sub: `基准 ¥${p.estCost.toFixed(0)}万`, tone: p.actCost > p.estCost * 1.03 ? 'bad' : 'muted', spark: 'wave', sparkColor: '#94a3b8' },
    { label: '实绩毛利率', main: `${p.actM.toFixed(1)}%`, sub: `${drift > 0 ? '+' : ''}${drift} pts vs 基准`, tone: drift < -3 ? 'bad' : 'good', spark: drift < -3 ? 'down' : 'up', sparkColor: '#6366f1' },
    { label: '已回款金额', main: `¥${p.recv.toFixed(0)}`, unit: '万', sub: `回款率 ${recvRate}%${p.wipBlocked > 0 ? ` · 待开票 ${p.wipBlocked.toFixed(0)}万` : ''}`, tone: p.wipBlocked > 0 ? 'accent' : 'good', spark: 'up', sparkColor: '#6366f1' },
    { label: '项目净现金', main: `${p.netCash > 0 ? '+' : ''}${p.netCash.toFixed(0)}`, unit: '万', sub: `实付采购 ¥${p.paidCash.toFixed(0)}万`, tone: p.netCash < 0 ? 'muted' : 'good', spark: p.netCash < 0 ? 'wave' : 'up', sparkColor: p.netCash < 0 ? '#94a3b8' : '#10b981' },
    { label: '累计工时投入', main: String(p.hoursUsed), unit: '人天', sub: `定额 ${p.hoursBudget}d (${hourRate}%)`, tone: hourRate > 110 ? 'bad' : 'good', spark: 'up', sparkColor: '#8b5cf6' },
  ];

  const activeNode = p.schedule.find((s) => s.id === selectedWbsId) || p.schedule[0];

  return (
    <div className="lz-wrap">
      <section className="lz-top-row">
        <div>
          <div className="lz-legend-row" style={{ marginBottom: 4 }}>
            <button type="button" className="lz-tone-accent" onClick={onBack}>{backLabel}</button>
            <span>/</span>
            <span>{p.code}</span>
            <span>·</span>
            <span>{p.entity}</span>
          </div>
          <div className="lz-title-line">
            <h1 className="lz-h1">{p.name}</h1>
            <span className="lz-badge">{p.revCat} · {p.mode}</span>
            <span className="lz-role-pill">流向：{p.flow}</span>
            <span className={`lz-badge ${p.status === 'blocked' ? 'miss' : p.status === 'warn' ? 'u8' : 'erp'}`}>
              {p.node}{p.slipDays > 0 ? ` · +${p.slipDays}d` : ' · 准点'}
            </span>
          </div>
        </div>
        <div className="lz-filter-group">
          <div style={{ fontSize: 12, color: 'var(--lz-muted)', marginRight: 6 }}>
            客户 <strong className="lz-tone-strong">{p.customer}</strong> · PM <strong className="lz-tone-strong">{p.pm}</strong>
          </div>
          <select value={p.id} onChange={(e) => onSwitchProject(e.currentTarget.value)} className="lz-ctrl lz-num">
            {allProjects.map((item) => (
              <option key={item.id} value={item.id}>{item.name} ({item.flow})</option>
            ))}
          </select>
          {showOpenBtn ? (
            <button type="button" className="lz-ai-open-btn" onClick={onOpenChat}>AI 穿透诊断</button>
          ) : null}
        </div>
      </section>

      <section className="lz-kpi-grid-6">
        {detailKpis.map((k) => <KpiCardView key={k.label} item={k} />)}
      </section>

      <section className="lz-card" style={{ overflow: 'hidden' }}>
        <div className="lz-table-bar">
          <h2 className="lz-h2">项目计划时间线（企企ERP单据与自定义表单自动回写完成日）</h2>
          <div className="lz-legend-row">
            <span className="lz-badge erp">企企ERP合同/订单</span>
            <span className="lz-badge u8">企企ERP供应链(U8同步)</span>
            <span className="lz-badge form">自定义表单回写</span>
            <span><i className="lz-diamond" style={{ background: '#10b981', marginRight: 4 }} />已收款</span>
            <span><i className="lz-diamond" style={{ background: '#f59e0b', marginRight: 4 }} />待开票</span>
          </div>
        </div>

        <div className="lz-timeline-split">
          <div className="lz-table-scroll">
            <div style={{ minWidth: 660 }}>
              <div className="lz-wbs-row" style={{ background: 'var(--lz-subtle)', cursor: 'default', fontSize: 11.5, color: 'var(--lz-muted)' }}>
                <div>WBS 节点 / 责任部门</div>
                <div className="lz-right" style={{ paddingRight: 12 }}>计划 / 单据回写日</div>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${p.months.length}, minmax(0, 1fr))`, textAlign: 'center', fontSize: 10.5 }}>
                  {p.months.map((m) => <span key={m}>{m}</span>)}
                </div>
              </div>
              {p.schedule.map((row) => {
                const isSel = row.id === activeNode?.id;
                const pW = Math.max(3, row.pRange[1] - row.pRange[0]);
                const actCol = row.st === 'warn' ? '#f59e0b' : '#6366f1';
                return (
                  <div key={row.id} className={`lz-wbs-row lz-num ${isSel ? 'selected' : ''}`} onClick={() => onSelectWbs(row.id)}>
                    <div style={{ paddingRight: 8 }}>
                      <div className="lz-tone-strong">{row.code}</div>
                      <div style={{ fontSize: 11, color: 'var(--lz-muted)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <span>{row.dept}</span>
                        <span className={`lz-badge ${row.srcCls}`}>{row.srcLabel}</span>
                      </div>
                    </div>
                    <div className="lz-right" style={{ paddingRight: 12, fontSize: 11.5 }}>
                      <div style={{ color: 'var(--lz-muted)' }}>{row.planText}</div>
                      <div className={row.st === 'blocked' ? 'lz-tone-bad' : row.st === 'done' ? 'lz-tone-good' : 'lz-tone-muted'}>{row.actText}</div>
                    </div>
                    <div style={{ position: 'relative', height: 28 }}>
                      <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${p.todayPos}%`, borderRight: '1px dashed #fb7185' }} />
                      <div style={{ position: 'absolute', top: 5, height: 6, borderRadius: 999, background: '#e2e8f0', left: `${row.pRange[0]}%`, width: `${pW}%` }} />
                      {row.aRange ? (
                        <div style={{ position: 'absolute', top: 14, height: 7, borderRadius: 999, background: actCol, left: `${row.aRange[0]}%`, width: `${Math.max(3, row.aRange[1] - row.aRange[0])}%` }} />
                      ) : null}
                      {row.overRange ? (
                        <div style={{ position: 'absolute', top: 14, height: 7, borderRadius: 999, background: '#fb7185', left: `${row.overRange[0]}%`, width: `${Math.max(2, row.overRange[1] - row.overRange[0])}%` }} />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {activeNode ? (
            <div className="lz-inspector lz-num">
              <div style={{ borderBottom: '1px solid var(--lz-line)', paddingBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--lz-muted)' }}>{activeNode.group}</span>
                  <span className={`lz-badge ${activeNode.srcCls}`}>{activeNode.srcLabel}</span>
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 4 }}>{activeNode.code}</div>
                <div style={{ fontSize: 11.5, color: 'var(--lz-muted)', marginTop: 2 }}>{activeNode.dept} · {activeNode.planText} → {activeNode.actText}</div>
              </div>
              <div>
                <div className="lz-field-label">单据自动抓取与核验</div>
                {activeNode.docs.map((d, i) => <div key={i} className="lz-info-box" style={{ marginBottom: 6 }}>{d}</div>)}
              </div>
              {activeNode.procure.length > 0 ? (
                <div>
                  <div className="lz-field-label">节点关联采购明细</div>
                  {activeNode.procure.map((pr, i) => (
                    <div key={i} className="lz-info-box" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <div><div className="lz-tone-strong">{pr.item}</div><div style={{ fontSize: 11, color: 'var(--lz-muted)' }}>{pr.st}</div></div>
                      <span className="lz-tone-strong">{pr.amt}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {activeNode.labor.length > 0 ? (
                <div>
                  <div className="lz-field-label">工时与差旅执行</div>
                  {activeNode.labor.map((lb, i) => (
                    <div key={i} className="lz-info-box" style={{ marginBottom: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="lz-tone-strong">{lb.who}</span><span>{lb.days} · {lb.exp}</span></div>
                      <div style={{ fontSize: 11, color: 'var(--lz-muted)', marginTop: 2 }}>{lb.note}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="lz-info-box"><span className="lz-field-label">资金与收款影响</span>{activeNode.cashNote}</div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="lz-grid-2">
        <div className="lz-card lz-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="lz-card-head" style={{ marginBottom: 2 }}>
            <h2 className="lz-h2">收入构成（存货分类映射）与收款闭环</h2>
            <span className="lz-num" style={{ fontSize: 12, color: 'var(--lz-muted)' }}>合同总额 ¥{p.contract.toFixed(2)}万</span>
          </div>
          {p.revMix.map((rm) => {
            const pct = p.contract > 0 ? Math.min(100, Math.round((rm.amt / p.contract) * 100)) : 0;
            return (
              <div key={rm.name} className="lz-num">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span><strong className="lz-tone-strong">{rm.name}</strong> <span style={{ color: 'var(--lz-muted)', fontSize: 11 }}>{rm.note}</span></span>
                  <span className="lz-tone-strong">¥{rm.amt.toFixed(2)}万</span>
                </div>
                <div className="lz-bullet-track"><div style={{ height: '100%', borderRadius: 999, width: `${Math.max(pct, 4)}%`, background: rm.amt === 0 ? '#fb7185' : '#7c5cfc' }} /></div>
              </div>
            );
          })}
          <div className="lz-ms-grid lz-num">
            {p.milestones.map((m) => (
              <div key={m.title} className="lz-info-box">
                <div style={{ fontSize: 11, color: 'var(--lz-muted)' }}>{m.title}</div>
                <div className={m.st === 'paid' ? 'lz-tone-good' : m.st === 'blocked' ? 'lz-tone-bad' : 'lz-tone-strong'} style={{ fontSize: 14, marginTop: 2 }}>¥{m.amt.toFixed(1)}万</div>
                <div style={{ fontSize: 10.5, color: 'var(--lz-muted)', marginTop: 2 }}>{m.sub}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="lz-card" style={{ overflow: 'hidden' }}>
          <div className="lz-table-bar">
            <h2 className="lz-h2">项目预算执行分析（精算预算 vs 实际执行 vs 预算余额）</h2>
          </div>
          <div className="lz-table-scroll">
            <table className="lz-table lz-num">
              <thead>
                <tr>
                  <th>预算维度</th>
                  <th className="lz-right">预算数</th>
                  <th className="lz-right">执行数</th>
                  <th className="lz-right">预算余额</th>
                  <th>执行说明</th>
                </tr>
              </thead>
              <tbody>
                {p.budgetRows.map((b) => {
                  const bal = +(b.budget - b.actual).toFixed(2);
                  return (
                    <tr key={b.dim}>
                      <td className="lz-tone-strong">{b.dim}</td>
                      <td className="lz-right lz-tone-muted">¥{b.budget.toFixed(2)}万</td>
                      <td className="lz-right lz-tone-strong">¥{b.actual.toFixed(2)}万</td>
                      <td className={`lz-right ${!b.isRev && bal < 0 ? 'lz-tone-bad' : 'lz-tone-good'}`}>
                        {bal > 0 ? '+' : ''}{bal.toFixed(2)}万
                      </td>
                      <td style={{ fontSize: 11.5, color: 'var(--lz-muted)' }}>{b.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
