import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { ExecutiveAssessment } from '../../shared/assessment.js';
import styles from './assessment.css?inline';

const modeLabels = {
  owner: '老板周会视角',
  department: '部门经理视角',
  project: '单项目 360° 会诊',
} as const;

const focusLabels = {
  comprehensive: '全板块综合体检',
  finance: '回款与资金敞口侧重',
  compliance: '合规与用工红线侧重',
  operations: '现场配置与品保侧重',
} as const;

const covStatusLabel = {
  available: ['完整可用', 'good'],
  partial: ['部分覆盖', 'warn'],
  unavailable: ['暂缺明细', 'danger'],
} as const;

export function AssessmentReport({ report }: { report: ExecutiveAssessment }) {
  const periodText = report.week === 'current' ? '2026.11.09 – 11.15（本期）' : '2026.11.02 – 11.08（上期）';
  const thisWeekActions = report.actionRecommendations.filter(a => a.horizon === 'this_week');
  const preventiveActions = report.actionRecommendations.filter(a => a.horizon === 'preventive');
  const dims = report.resonanceRows[0]?.cells.map(c => c.dim) ?? ['配置', '持证', '超龄', '考勤', '督导', '动态', '资金'];

  return (
    <NativeDOM label={report.title} styles={styles}>
      <article className="exec-assessment">
        <header className="ea-header">
          <div className="ea-top-tags">
            <span className="ea-eyebrow">周经营驾驶舱 · AI 经营深度评估</span>
            <span className="ea-pill accent">{modeLabels[report.mode]}</span>
            <span className="ea-pill">{focusLabels[report.focus]}</span>
          </div>
          <h1>{report.title}</h1>
          <div className="ea-meta-row">
            <span>评估范围：{report.scope}{report.project ? ` / ${report.project}` : ''} · 所选周 {periodText}</span>
            <div className="ea-trust-pills">
              <span className="ea-pill good">数据与矩阵由系统实时核定</span>
              <span className="ea-pill accent">研判与追问由 AI 实时生成</span>
            </div>
          </div>
        </header>

        <section className="ea-verdict">
          <div className="ea-verdict-head">
            <span className="ea-pill accent">AI 经营定调</span>
            <span className="ea-pill">基于下方同源事实实时推理</span>
          </div>
          <p>{report.executiveVerdict}</p>
        </section>

        <div className="ea-kpis">
          {report.kpis.map(k => (
            <div className="ea-kpi" key={k.label}>
              <div className="ea-kpi-label">{k.label}</div>
              <div className={`ea-kpi-val ea-num ${k.tone}`}>{k.value}</div>
              <div className="ea-kpi-note">{k.note}</div>
            </div>
          ))}
        </div>

        <section className="ea-section">
          <div className="ea-sec-head">
            <div className="ea-sec-title">
              <span className="ea-sec-idx">01</span>
              <div>
                <h2>跨维风险共振矩阵</h2>
                <p className="ea-sec-sub">横跨 7 个运营与财务维度自动对齐，直观定位“多维同时亮灯”的重点对象</p>
              </div>
            </div>
            <span className="ea-pill good">系统实时计算 · 零手工改数</span>
          </div>
          {report.resonanceRows.length > 0 ? (
            <>
              <p className="ea-mobile-hint">左右滑动查看完整 7 维矩阵</p>
              <div className="ea-table-scroll" tabIndex={0} role="region" aria-label="跨维风险共振矩阵">
                <table className="ea-matrix">
                  <thead>
                    <tr>
                      <th>{report.mode === 'owner' ? '部门' : '项目'}</th>
                      <th>共振</th>
                      {dims.map(d => <th key={d}>{d}</th>)}
                      <th>跟进</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.resonanceRows.map(row => (
                      <tr key={`${row.department}-${row.entity}`}>
                        <td className="ea-entity-cell">
                          {row.entity}
                          {report.mode !== 'owner' && <span className="ea-entity-sub">{row.department}</span>}
                        </td>
                        <td>
                          <span className={`ea-pill ea-num ${row.riskDims >= 4 ? 'danger' : row.riskDims >= 2 ? 'warn' : 'good'}`}>
                            {row.riskDims} 维
                          </span>
                        </td>
                        {row.cells.map(c => (
                          <td key={c.dim}>
                            <span className={`ea-heat ${c.level}`}>{c.label}</span>
                          </td>
                        ))}
                        <td>
                          <span className={`ea-pill ${row.followupStatus === 'tracked' ? 'good' : row.followupStatus === 'untracked' ? 'warn' : ''}`}>
                            {row.followupStatus === 'tracked' ? '已跟进' : row.followupStatus === 'untracked' ? '待立项' : '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="ea-sec-sub">当前精确范围暂无可对齐的跨维项目明细。</p>
          )}
          <div className="ea-followup-bar">
            <span><strong>跟进闭环核对：</strong>{report.followupSummary.note}</span>
            {report.followupSummary.untrackedHighRisk.length > 0 && (
              <span>高风险待立项：{report.followupSummary.untrackedHighRisk.join('、')}</span>
            )}
          </div>
        </section>

        <section className="ea-section">
          <div className="ea-sec-head">
            <div className="ea-sec-title">
              <span className="ea-sec-idx">02</span>
              <div>
                <h2>AI 核心跨维研判</h2>
                <p className="ea-sec-sub">聚焦高反差、多维叠加与商业影响最大的管理矛盾（引用实体均已通过系统白名单核验）</p>
              </div>
            </div>
            <span className="ea-pill accent">AI 深度研判 · 待业务核实</span>
          </div>
          <div className="ea-findings-grid">
            {report.priorityFindings.map((f, idx) => (
              <div className={`ea-finding-card ${f.severity}`} key={`${f.entity}-${idx}`}>
                <div className="ea-finding-meta">
                  <span className={`ea-pill ${f.severity === 'high' ? 'danger' : 'warn'}`}>
                    {f.severity === 'high' ? '高优关注' : '重点核查'}
                  </span>
                  <span className="ea-pill accent">{f.entity}</span>
                  <span className="ea-pill">{f.department}</span>
                </div>
                <h3>{f.headline}</h3>
                <p className="ea-finding-rationale">{f.rationale}</p>
                <div className="ea-finding-boundary"><strong>判断边界：</strong>{f.boundary}</div>
              </div>
            ))}
          </div>
        </section>

        {(report.accountExposures.length > 0 || report.redlines.length > 0) && (
          <section className="ea-section">
            <div className="ea-sec-head">
              <div className="ea-sec-title">
                <span className="ea-sec-idx">03</span>
                <div>
                  <h2>资金×履约联动敞口与管理红线</h2>
                  <p className="ea-sec-sub">将大额未收余额与现场服务瑕疵、跨周复现及项目动态并列核对</p>
                </div>
              </div>
              <span className="ea-pill good">系统实时核定</span>
            </div>

            {report.accountExposures.length > 0 && (
              <div className="ea-exposure-grid">
                {report.accountExposures.map(exp => (
                  <div className="ea-exposure-card" key={`${exp.department}-${exp.account}`}>
                    <div className="ea-exposure-top">
                      <div>
                        <h3>{exp.account}</h3>
                        <span className="ea-pill">{exp.department}</span>
                      </div>
                      <span className="ea-exposure-money ea-num">{exp.outstandingLabel}</span>
                    </div>
                    <div className="ea-exposure-meta">
                      {exp.agingNote} · 基准：{exp.basisDate}
                      {exp.projects.length > 1 ? ` · 含 ${exp.projects.join('、')}` : ''}
                    </div>
                    <div className="ea-signal-tags">
                      {exp.serviceSignals.length > 0
                        ? exp.serviceSignals.map(s => <span className="ea-pill warn" key={s}>{s}</span>)
                        : <span className="ea-pill good">当前已采集现场维度未见明显瑕疵</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {report.redlines.length > 0 && (
              <div className="ea-redline-list">
                {report.redlines.map((r, i) => (
                  <div className={`ea-redline-item ${r.severity}`} key={`${r.kind}-${r.entity}-${i}`}>
                    <div className="ea-redline-main">
                      <strong>{r.title}</strong>
                      <div className="ea-redline-detail">{r.detail}</div>
                    </div>
                    <span className="ea-redline-period">{r.department} · {r.period}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="ea-section">
          <div className="ea-sec-head">
            <div className="ea-sec-title">
              <span className="ea-sec-idx">04</span>
              <div>
                <h2>周会现场追问清单与下周行动优先级</h2>
                <p className="ea-sec-sub">可直接用于周一经营复盘会点名核对，每条追问均附带必核原始单据</p>
              </div>
            </div>
            <span className="ea-pill accent">AI 决策参谋建议</span>
          </div>

          <div className="ea-agenda-list">
            {report.meetingAgenda.map((item, idx) => (
              <div className="ea-agenda-item" key={`${item.target}-${idx}`}>
                <span className="ea-agenda-num ea-num">{idx + 1}</span>
                <div>
                  <div className="ea-finding-meta">
                    <span className="ea-pill accent">{item.target}</span>
                    <span className="ea-pill">{item.topic}</span>
                  </div>
                  <div className="ea-agenda-q">{item.question}</div>
                  <div className="ea-agenda-ev"><strong>必核原单：</strong>{item.evidenceToCheck}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="ea-actions-split">
            <div className="ea-action-col">
              <h3>本周必办（立即推进）</h3>
              <ul className="ea-action-list">
                {(thisWeekActions.length ? thisWeekActions : report.actionRecommendations).map((a, i) => (
                  <li key={`tw-${i}`}>
                    <div><span className="ea-pill danger">{a.target}</span> {a.action}</div>
                    <span className="ea-action-outcome">验证标准：{a.expectedOutcome}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="ea-action-col">
              <h3>提前预警（防范恶化）</h3>
              <ul className="ea-action-list">
                {preventiveActions.length > 0 ? preventiveActions.map((a, i) => (
                  <li key={`pv-${i}`}>
                    <div><span className="ea-pill warn">{a.target}</span> {a.action}</div>
                    <span className="ea-action-outcome">验证标准：{a.expectedOutcome}</span>
                  </li>
                )) : (
                  <li>当前重点事项均已归入「本周必办」优先队列，请在下周复盘会上复核关闭状态。</li>
                )}
              </ul>
            </div>
          </div>
        </section>

        <section className="ea-section">
          <div className="ea-sec-head">
            <div className="ea-sec-title">
              <span className="ea-sec-idx">05</span>
              <div>
                <h2>数据覆盖度与严谨口径声明</h2>
                <p className="ea-sec-sub">透明披露各模块真实快照日期与覆盖边界，缺失项如实标注不补零、不臆断</p>
              </div>
            </div>
          </div>
          <div className="ea-table-scroll">
            <table className="ea-cov-table">
              <thead>
                <tr>
                  <th>业务模块</th>
                  <th>数据期间 / 快照日期</th>
                  <th>覆盖状态</th>
                  <th>口径与边界说明</th>
                </tr>
              </thead>
              <tbody>
                {report.dataCoverage.map(c => {
                  const [label, tone] = covStatusLabel[c.status];
                  return (
                    <tr key={c.module}>
                      <td><strong>{c.module}</strong></td>
                      <td className="ea-num">{c.period}</td>
                      <td><span className={`ea-pill ${tone}`}>{label}</span></td>
                      <td>{c.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="ea-notes">
            {report.notes.map(n => <li key={n}>{n}</li>)}
          </ul>
        </section>

        <footer className="ea-footer">
          本评估基于看板同源历史快照与工作区已保存人工跟进记录实时生成；报告已随本轮对话存档，可随时回放复核。
        </footer>
      </article>
    </NativeDOM>
  );
}
