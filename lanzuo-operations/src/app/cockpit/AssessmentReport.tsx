import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type {
  LanzuoAssessmentReport as LanzuoReportData,
  RoleSignatureBlock,
} from '../../shared/assessment-types.js';
import styles from './assessment.css?inline';

function SignatureModuleView({ sig }: { sig: RoleSignatureBlock }) {
  if (sig.kind === 'ledger_reconcile') {
    return (
      <section className="mm-card mm-sig">
        <div className="mm-sig-head">
          <h2 className="mm-sig-title">📑 {sig.title}</h2>
          <p className="mm-sig-sub">{sig.subtitle}</p>
        </div>
        <div className="mm-rec-list">
          {sig.reconcileItems.map((item) => (
            <div className="mm-rec-row" key={item.stepLabel}>
              <span className="mm-rec-step">{item.stepLabel}</span>
              <span className={`mm-rec-amt mm-num ${item.tone}`}>{item.amountText}</span>
              <span className="mm-rec-detail">{item.detail}</span>
            </div>
          ))}
        </div>
      </section>
    );
  }

  const isBench = sig.kind === 'benchmark_contrast';
  return (
    <section className="mm-card mm-sig">
      <div className="mm-sig-head">
        <h2 className="mm-sig-title">{isBench ? '📊 ' : '⚖️ '}{sig.title}</h2>
        <p className="mm-sig-sub">{sig.subtitle}</p>
      </div>
      <div className="mm-vs-grid">
        <div className={`mm-opt ${isBench ? 'good-bench' : 'old'}`}>
          <div>
            <span className={`mm-pill ${isBench ? 'teal' : 'coral'}`}>{sig.leftTag}</span>
          </div>
          <div className="mm-opt-title">{sig.leftTitle}</div>
          <div className="mm-opt-metric mm-num">{sig.leftMetric}</div>
          <p className="mm-opt-note">{sig.leftNote}</p>
        </div>

        <div className="mm-vs-badge">{isBench ? '对照' : 'VS'}</div>

        <div className={`mm-opt ${isBench ? 'bad-bench' : 'good-bench'}`}>
          <div>
            <span className={`mm-pill ${isBench ? 'coral' : 'teal'}`}>{sig.rightTag}</span>
          </div>
          <div className="mm-opt-title">{sig.rightTitle}</div>
          <div className="mm-opt-metric mm-num">{sig.rightMetric}</div>
          <p className="mm-opt-note">{sig.rightNote}</p>
        </div>
      </div>
    </section>
  );
}

export function LanzuoAssessmentReport({ report }: { report: LanzuoReportData }) {
  return (
    <NativeDOM label={report.title} styles={styles}>
      <article className={`lz-memo accent-${report.accent}`}>
        {/* 顶部角色身份与差异化分析目标声明 */}
        <div className="mm-goal-bar">
          <span className="mm-role-tag">👤 {report.roleBadge}</span>
          <span className="mm-goal-text">{report.analysisGoal}</span>
        </div>

        {/* 1. 本角色核心定性判断 + 针对性改善目标 */}
        <section className="mm-card mm-hero">
          <div>
            <div className="mm-hero-meta">
              <span className="mm-pill role">{report.verdictLabel}</span>
              <span className="mm-pill">企企ERP（含U8同步单据）同源核定</span>
            </div>
            <h1 className="mm-verdict-h1">{report.verdictHeadline}</h1>
            <p className="mm-verdict-sub">{report.verdictSummary}</p>
          </div>

          <div className="mm-roi-box">
            <div className="mm-roi-title">{report.roiTitle}</div>
            {report.impactPills.map((p) => (
              <div className="mm-roi-row" key={p.label}>
                <span>{p.label}</span>
                <span className={`mm-roi-val mm-num ${p.tone}`}>{p.value}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 2. 本角色视角的跨表诊断结论与专属处方 */}
        <div className="mm-sec-label">
          <span>{report.findingsSectionTitle}</span>
          <span>共 {report.findings.length} 条角色专属研判</span>
        </div>

        <div className="mm-findings">
          {report.findings.map((f, idx) => {
            const pillTone = f.severity === 'opportunity' ? 'teal' : f.severity === 'high' ? 'coral' : 'amber';
            return (
              <section className="mm-card mm-finding-card" key={`${f.entity}-${idx}`}>
                <div>
                  <div className="mm-finding-top">
                    <span className={`mm-pill ${pillTone}`}>研判 0{idx + 1} · {f.tag}</span>
                    <span className="mm-pill role">{f.entity}</span>
                  </div>
                  <h3 className="mm-finding-h3">{f.headline}</h3>

                  <div className="mm-chain-strip">
                    {f.evidencePills.map((ep, i) => (
                      <span key={ep} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="mm-chain-node">{ep}</span>
                        {i < f.evidencePills.length - 1 ? (
                          <span className="mm-chain-sep">{i === 0 ? '×' : '➔'}</span>
                        ) : null}
                      </span>
                    ))}
                  </div>

                  <p className="mm-finding-body">{f.analysis}</p>
                </div>

                <div className="mm-rx-box">
                  <span className="mm-rx-cap">{report.rxLabel}</span>
                  <div className="mm-rx-text">{f.recommendation}</div>
                </div>
              </section>
            );
          })}
        </div>

        {/* 3. 随角色职责变化的专属特色业务模块（方案比选 / 红黑标杆对照 / 三账剥离调节） */}
        <SignatureModuleView sig={report.signatureBlock} />

        {/* 4. 本角色职权范围内的执行决议表 */}
        <section className="mm-card mm-decisions">
          <div className="mm-dec-head">
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>{report.decisionSectionTitle}</h2>
            <span className="mm-pill role">企企ERP原单验收</span>
          </div>
          <div className="mm-table-wrap">
            <table className="mm-table">
              <thead>
                <tr>
                  <th>时效</th>
                  <th>责任人 / 单元</th>
                  <th>本角色督办事项</th>
                  <th>必调企企ERP单据</th>
                  <th>量化验收目标</th>
                </tr>
              </thead>
              <tbody>
                {report.decisions.map((d, i) => (
                  <tr key={`${d.owner}-${i}`}>
                    <td>
                      <span className={`mm-pill ${d.priority === 'immediate' ? 'coral' : 'amber'}`}>
                        {d.priority === 'immediate' ? '立即执行' : '机制门禁'}
                      </span>
                    </td>
                    <td><strong>{d.owner}</strong></td>
                    <td>{d.decision}</td>
                    <td><span className="mm-pill role">{d.erpDoc}</span></td>
                    <td style={{ fontWeight: 650, color: 'var(--mm-teal)' }}>{d.expectedEffect}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </article>
    </NativeDOM>
  );
}
