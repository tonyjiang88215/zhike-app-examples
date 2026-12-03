import React, { useContext, useState } from 'react';
import { NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { Destinations } from '@77-zhike/app-sdk/client';
import { Hint } from '../../workbench-ui.js';
import { Button, Icon, Link, Chart } from '../../native-ui.js';
import { openQiqiRecord, type SupportedErpRecordType } from '../../qiqi-record-link-ui.js';
import type { OperatingQuery } from '../../../shared/operating-analysis.js';
import type { DiagnosisResult } from '../../../shared/operating-diagnosis.js';
import { AnalystContext } from './operating-analyst-context.js';
import baseStyles from './manager-base.css?inline';
import styles from './operating-ai.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';

const LAUNCHABLE = new Set<string>(['Customer', 'ArContract', 'Project', 'Reimburse', 'Receipt', 'Timesheet']);

export function OperatingEvidenceSource({
  source,
}: {
  source: { id?: string; label: string; text: string; objectSlug?: string; recordId?: string };
  accountId?: string;
}) {
  const [opening, setOpening] = useState(false);
  const canLaunch = Boolean(source.objectSlug && LAUNCHABLE.has(source.objectSlug) && source.recordId);
  return (
    <details className="oa-source">
      <summary>{source.label}</summary>
      <div>
        <pre>{source.text}</pre>
        {canLaunch && (
          <Button
            variant="link"
            disabled={opening}
            onClick={() => {
              setOpening(true);
              void openQiqiRecord({
                objectType: source.objectSlug as SupportedErpRecordType,
                objectId: source.recordId!,
                label: source.label,
              }).finally(() => setOpening(false));
            }}
          >
            在企企查看单据
            <Icon name="arrow-up-right" />
          </Button>
        )}
      </div>
    </details>
  );
}

export function OperatingDiagnosisResult({ result, readOnly }: ToolResultView) {
  const context = useContext(AnalystContext);
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.type !== 'operating-diagnosis-v1' || !['brief', 'complete'].includes(String(result.phase))) {
    return null;
  }
  const r = result as unknown as DiagnosisResult;
  const profits = r.candidates.filter(c => (c.theme === 'loss' || c.theme === 'contribution') && c.value !== undefined);
  if (r.phase === 'brief') {
    return (
      <NativeDOM label="经营概览结果" styles={baseStyles + hoverStyles + styles}>
        <section className="oa-diagnosis">
          <header className="oa-diagnosis-heading">
            <h2>{r.projectId ? '项目概览' : r.accountId ? '客户概览' : '经营概览'}</h2>
            <p>{r.scope} · 观察日 {r.asOfDate}{r.capturedAt ? ` · 报表读取于 ${new Date(r.capturedAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}` : ''}</p>
          </header>
          <p className="oa-brief-summary">{r.summary}</p>
          {(r.observations ?? []).map(o => {
            const query: OperatingQuery = {
              view: 'overview' as const,
              ...(o.projectId ? { projectId: o.projectId } : o.accountId ? { accountId: o.accountId } : r.projectId ? { projectId: r.projectId } : r.accountId ? { accountId: r.accountId } : {}),
            };
            return (
              <section className="oa-finding oa-brief-observation" key={o.id}>
                <header>
                  <h3>{o.title}</h3>
                  <Hint label={`${o.title}的比较口径`}>{o.basis}</Hint>
                </header>
                <p>{o.fact}</p>
                <div className="oa-brief-follow">
                  <span>{o.question}</span>
                  {o.projectId && context?.projectId !== o.projectId ? (
                    <Link destination={Destinations.appPage('project-workbench', { params: { projectId: o.projectId, ai: '1', aiQuestion: `追查：${o.question}`.slice(0, 600) } })}>
                      进入项目追查<Icon name="arrow-right" />
                    </Link>
                  ) : (
                    <Button
                      variant="link"
                      disabled={readOnly || !context?.canSend}
                      onClick={() => context?.ask(`追查：${o.question}`, query, r.candidates.find(c => c.kind === 'customer' && c.objectId === query.accountId)?.name ?? (query.accountId === r.accountId ? r.scope : undefined))}
                    >
                      继续追查<Icon name="arrow-right" />
                    </Button>
                  )}
                </div>
              </section>
            );
          })}
          <details className="oa-details">
            <summary>查看数据口径</summary>
            {r.checks.map((n, i) => <p key={i}>{n}</p>)}
          </details>
        </section>
      </NativeDOM>
    );
  }
  return (
    <NativeDOM label="经营诊断结果" styles={baseStyles + hoverStyles + styles}>
      <section className="oa-diagnosis">
        <header className="oa-diagnosis-heading">
          <h2>经营诊断</h2>
          <p>{r.scope} · {r.projectCount}个项目 · 观察日 {r.asOfDate}{r.capturedAt ? ` · 报表读取于 ${new Date(r.capturedAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}` : ''}</p>
        </header>
        {r.findings.length ? r.findings.map(f => {
          const c = r.candidates.find(item => item.id === f.candidateId);
          return (
            <section className="oa-finding" key={f.candidateId}>
              <header>
                <h3>{f.name}</h3>
                <div className="oa-finding-status">
                  <span className="oa-verdict">
                    {c?.theme === 'loss' ? '负毛利已确认' : c?.theme === 'collection' ? '收款计划已逾期' : c?.theme === 'delivery' ? '超过项目原计划' : c?.theme === 'contribution' ? '盈利贡献已定位' : f.verdict === 'supported' ? '业务条件有依据' : '业务事项待核实'}
                  </span>
                  <Hint label={`${f.name}的判断边界`}>{f.limit}</Hint>
                </div>
              </header>
              <p className="oa-impact">{f.fact}</p>
              <p className="oa-judgment">{f.claim}</p>
              <p className="oa-evidence-state">{f.verdict === 'supported' ? '实单依据支持上述具体事项，关联范围见判断边界。' : f.verdict === 'refuted' ? '本次解释受到反证，不据此推断其他原因。' : '业务原因或具体关联尚待核实。'}</p>
              <div className="oa-next">
                <strong>下一步</strong>
                <p>{f.nextAction}</p>
                {c && c.kind === 'project' && context?.projectId !== c.objectId ? (
                  <Link destination={Destinations.appPage('project-workbench', { params: { projectId: c.objectId, ai: '1', aiQuestion: `继续核对${f.name}：${f.nextAction}`.slice(0, 600) } })}>
                    继续核对<Icon name="arrow-right" />
                  </Link>
                ) : c ? (
                  <Button variant="link" disabled={readOnly || !context?.canSend} onClick={() => context?.ask(`继续核对${f.name}：${f.nextAction}`, { view: r.lens, ...(c.kind === 'customer' ? { accountId: c.objectId } : { projectId: c.objectId }) }, c.name)}>
                    继续核对<Icon name="arrow-right" />
                  </Button>
                ) : null}
              </div>
            </section>
          );
        }) : <p>当前可读来源没有形成对应调查候选。尚不能据此推断经营健康或所有事项均已完成。</p>}
        <details className="oa-details oa-path">
          <summary>查看调查路径与依据</summary>
          {r.findings.map(f => (
            <section className="oa-path-item" key={f.candidateId}>
              <h3>{f.name}</h3>
              <dl>
                <dt>核实问题</dt><dd>{f.question}</dd>
                <dt>支持条件</dt><dd>{f.supportTest}</dd>
                <dt>反证条件</dt><dd>{f.refuteTest}</dd>
              </dl>
              {f.quotes.map(q => <blockquote key={q.sourceId + q.quote}><p>“{q.quote}”</p><span className="oa-citation">{r.sources.find(s => s.id === q.sourceId)?.label ?? '实单依据'}</span></blockquote>)}
              {f.counterQuotes.map(q => <blockquote key={q.sourceId + q.quote}><p>反证：“{q.quote}”</p><span className="oa-citation">{r.sources.find(s => s.id === q.sourceId)?.label ?? '实单依据'}</span></blockquote>)}
            </section>
          ))}
          {r.sources.map(s => <OperatingEvidenceSource key={s.id} source={s} />)}
          {r.checks.map((s, i) => <p key={i}>{s}</p>)}
        </details>
        {profits.length > 0 && (
          <details className="oa-details">
            <summary>查看重点项目毛利贡献</summary>
            <div className="oa-chart">
              <Chart label="本次重点项目毛利（万元）" variant="bar" height={200} format="number" data={{ labels: profits.map(p => p.name), series: [{ id: 'profit', label: '报表毛利（万元）', values: profits.map(p => p.value! / 10000) }] }} />
            </div>
            <p className="oa-caption">本次扫描的重点项目，非全部项目；正负值共用零轴。毛利直接取报表。</p>
          </details>
        )}
      </section>
    </NativeDOM>
  );
}
