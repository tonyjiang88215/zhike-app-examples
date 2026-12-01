import { useEffect, useState } from 'react';
import { Destinations, navigate, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import rawDepartments from '../../data/departments.json';
import type { DeptKey, DeptWorkspaceConfig } from './types.js';
import { DeptChartCard, KpiCardView } from './Charts.js';
import { AnalysisShell } from './AnalysisSidebar.js';
import styles from './cockpit.css?inline';

const departments = rawDepartments as unknown as DeptWorkspaceConfig[];
const validKeys = new Set<string>(departments.map((d) => d.key));

export function DepartmentPerspectivePage({ params }: PageProps) {
  const [activeDept, setActiveDept] = useState<DeptKey>(() => {
    const req = params?.dept ? String(params.dept) : '';
    return validKeys.has(req) ? (req as DeptKey) : 'sales';
  });

  useEffect(() => {
    const req = params?.dept ? String(params.dept) : '';
    if (validKeys.has(req)) setActiveDept(req as DeptKey);
  }, [params?.dept]);

  const cfg = departments.find((d) => d.key === activeDept) ?? departments[0];
  if (!cfg) return null;

  const openProjectFromDept = (projId: string) => {
    void navigate(Destinations.appPage('project-overview', { params: { projectId: projId, fromDept: cfg.key } }));
  };

  return (
    <AnalysisShell
      agentKind="department"
      dept={cfg.key}
      deptName={cfg.name}
      persistenceKey="lanzuo-dept-analysis"
      renderMain={({ showOpenBtn, openChat }) => (
        <NativeDOM label="智联部门经营工作台" styles={styles}>
          <div className="lz-cockpit">
            <div className="lz-wrap">
              <div className="lz-top-row">
                <div>
                  <div className="lz-title-line">
                    <h1 className="lz-h1">{cfg.name}</h1>
                    <span className="lz-role-pill">{cfg.shortRole}</span>
                  </div>
                  <p className="lz-sub">{cfg.scopeHint}</p>
                </div>
                <div className="lz-chips">
                  {showOpenBtn ? (
                    <button type="button" className="lz-ai-open-btn" onClick={openChat}>AI 部门诊断</button>
                  ) : null}
                  <button
                    type="button"
                    className="lz-chip"
                    onClick={() => void navigate(Destinations.appPage('project-overview'))}
                  >
                    切换至项目经营总览 →
                  </button>
                </div>
              </div>

          <section className="lz-filter-bar" style={{ alignItems: 'center' }}>
            <div className="lz-chips">
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lz-muted)', marginRight: 4 }}>切换部门视角：</span>
              {departments.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  className={`lz-chip ${d.key === cfg.key ? 'active' : ''}`}
                  onClick={() => { setTimeout(() => setActiveDept(d.key), 0); }}
                >
                  {d.name}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 12, color: 'var(--lz-muted)' }}>按角色部门权限隔离可见范围</span>
          </section>

          <section className="lz-kpi-grid-4">
            {cfg.kpis.map((k) => (
              <KpiCardView key={k.label} item={k} />
            ))}
          </section>

          <section className="lz-grid-2">
            <DeptChartCard spec={cfg.charts[0]} />
            <DeptChartCard spec={cfg.charts[1]} />
          </section>

          <section className="lz-card" style={{ overflow: 'hidden' }}>
            <div className="lz-table-bar">
              <div className="lz-title-line">
                <h2 className="lz-h2">{cfg.todosTitle}</h2>
                <span className="lz-role-pill lz-num">{cfg.todosBadge}</span>
              </div>
              <span style={{ fontSize: 12, color: 'var(--lz-muted)' }}>点击任意行可穿透至对应项目的计划时间线</span>
            </div>
            <div className="lz-table-scroll">
              <table className="lz-table lz-num">
                <thead>
                  <tr>
                    <th>本部门责任人</th>
                    <th>关联项目</th>
                    <th>本部门介入 WBS 节点</th>
                    <th>待处理事项 / 待回写单据</th>
                    <th className="lz-right">计划截止</th>
                    <th className="lz-right">节点状态</th>
                    <th>业务影响</th>
                  </tr>
                </thead>
                <tbody>
                  {cfg.todos.map((t, idx) => {
                    const isLate = t.delay.startsWith('+');
                    const badImpact = t.impact.includes('侵蚀') || t.impact.includes('逾期') || t.impact.includes('占压');
                    return (
                      <tr key={idx} className="lz-tr" onClick={() => openProjectFromDept(t.projId)}>
                        <td>
                          <div className="lz-tone-strong">{t.owner}</div>
                          <div style={{ fontSize: 11, color: 'var(--lz-muted)' }}>{t.role}</div>
                        </td>
                        <td className="lz-tone-accent">{t.proj} →</td>
                        <td className="lz-tone-strong">{t.wbs}</td>
                        <td>{t.gap}</td>
                        <td className="lz-right lz-tone-muted">{t.due}</td>
                        <td className={`lz-right ${isLate ? 'lz-tone-bad' : t.delay === '正常' ? 'lz-tone-good' : 'lz-tone-accent'}`}>{t.delay}</td>
                        <td className={badImpact ? 'lz-tone-bad' : 'lz-tone-good'} style={{ fontSize: 12 }}>{t.impact}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lz-card" style={{ overflow: 'hidden' }}>
            <div className="lz-table-bar">
              <h2 className="lz-h2">{cfg.ledgerTitle}</h2>
              <span className="lz-num" style={{ fontSize: 12, color: 'var(--lz-muted)' }}>{cfg.ledgerSub}</span>
            </div>
            <div className="lz-table-scroll">
              <table className="lz-table lz-num">
                <thead>
                  <tr>
                    {cfg.columns.map((col, idx) => (
                      <th key={idx} className={cfg.rows[0]?.cells[idx]?.align === 'right' ? 'lz-right' : ''}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cfg.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="lz-tr" onClick={() => openProjectFromDept(row.projId)}>
                      {row.cells.map((c, cIdx) => {
                        const cls =
                          c.tone === 'strong' ? 'lz-tone-strong'
                          : c.tone === 'accent' ? 'lz-tone-accent'
                          : c.tone === 'good' ? 'lz-tone-good'
                          : c.tone === 'bad' ? 'lz-tone-bad'
                          : c.tone === 'warn' ? 'lz-tone-warn'
                          : c.tone === 'muted' ? 'lz-tone-muted'
                          : '';
                        return (
                          <td key={cIdx} className={c.align === 'right' ? 'lz-right' : ''}>
                            {c.tone === 'badge-miss' ? (
                              <span className="lz-badge miss">{c.text}</span>
                            ) : c.tone === 'badge-ok' ? (
                              <span className="lz-badge erp">{c.text}</span>
                            ) : (
                              <div>
                                <div className={cls}>{c.text}</div>
                                {c.sub ? <div style={{ fontSize: 11, color: 'var(--lz-muted)' }}>{c.sub}</div> : null}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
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
