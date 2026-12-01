import React, { useEffect, useState } from 'react';
import { Destinations, showDialog, navigate, type AppDestination } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { Link, Icon } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { OperatingEvent } from '../../../server/customer-operations/model.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import readEvent from '../../../server/functions/read-operating-event.server';
import readEvidence from '../../../server/functions/read-operating-evidence.server';
import { recordDisplayText, dateLabel, statusLabels, yuan } from './view-model.js';
import { MobileMore } from './MobilePresentation.js';
import baseStyles from './manager-base.css?inline';
import mobileStyles from './mobile.css?inline';
export type Panel = { customer: OperatingDossier; kind: 'erp'; snapshot?: ErpCustomerSnapshot } | { customer: OperatingDossier; kind: 'fact'; refs: string[]; title: string } | { customer: OperatingDossier; kind: 'event'; event: OperatingEvent };
export type OpenPanel = (panel: Panel) => void;
const truthReasonLabels: Record<string, string> = {
  api_read_failed: '业务事实读取失败，请稍后刷新或核对接口授权',
  no_snapshot: '当前业务事实快照尚未生成',
  refresh_pending: '业务事实正在等待刷新',
  source_changed: '来源已更新，当前事实需要重新确认',
  incompatible_snapshot: '当前快照版本暂不支持读取',
  incomplete_coverage: '当前快照仅覆盖部分资料',
  future_snapshot: '快照时间需要核实',
  limited_states: '部分持续状态暂未展示',
};
export function Facts({ customer: c, open, limit = 20 }: { customer: OperatingDossier; open: OpenPanel; limit?: number }) {
  if (c.contextLoading) return <p role="status" className="context-skeleton">正在批量读取业务事实…</p>;
  return <>{c.truth.status !== 'ready' && <div className="availability" role="status"><strong>{statusLabels[c.truth.status]}</strong><p>{c.truth.reasons.map(reason => truthReasonLabels[reason]).filter(Boolean).join('；') || 'ERP、业务事实与任务分别按实际覆盖呈现。'}</p></div>}
    <div className="facts-list"><MobileMore key={c.id} initial={3} label="事实">{c.truth.facts.slice(0, limit).map((fact, i) => <div className="fact-row" key={i}><span className="dot" /><div><h3>{fact.title}</h3><time className="manager-meta">{dateLabel(fact.occurredAt)}</time>{fact.evidenceSummary && <p className="operating-fact-summary">{fact.evidenceSummary}</p>}<SourceButton className="text-link" disabled={!fact.evidenceRefs.length} open={open} panel={{ kind: 'fact', customer: c, title: fact.title, refs: fact.evidenceRefs }}>查看事实依据 <Icon name="arrow-up-right" /></SourceButton></div></div>)}</MobileMore></div>
    {c.truth.status === 'ready' && !c.truth.facts.length && <p className="muted">当前没有可读业务事实</p>}{c.truth.hasMoreFacts && <p className="data-caption">当前展示最近 20 条事实，更多记录请回查客户资料。</p>}</>;
}
export function TaskButton({ event }: { customer: OperatingDossier; event: OperatingEvent; open: OpenPanel }) {
  return <><Link className="record-link task-title" destination={Destinations.record({ object: 'tasks', recordId: event.id })}>{recordDisplayText(event.title)}</Link><span className="cell-secondary">{dateLabel(event.date)} 截止 · {event.status === 'Todo' ? '待办' : event.status === 'In Progress' ? '进行中' : event.status ?? '状态未提供'}</span></>;
}
export function RecordPanel({ panel, close }: { panel: Panel; close: () => void }) {
  return <aside className="inspector" aria-label="来源与记录详情"><div className="inspector-head"><h2>{panelTitle(panel)}</h2><button className="outline" autoFocus onClick={close}>关闭 <Icon name="x" /></button></div><RecordContent panel={panel} /></aside>;
}
const panelTitle = (panel: Panel) => panel.kind === 'erp' ? 'ERP 来源与口径' : panel.kind === 'fact' ? '业务事实依据' : '已有记录详情';
function SourceLink({ destination, children, follow }: { destination: AppDestination; children: React.ReactNode; follow?: (destination: AppDestination) => void }) {
  return follow ? <button className="native-button link" onClick={() => follow(destination)}>{children}</button> : <Link destination={destination}>{children}</Link>;
}
/** Dialog 中的记录跳转由关闭后的 Page 执行，遵循 SDK 的导航边界。 */
export function SourceButton({ panel, open, children, className = 'native-button link', disabled = false }: { panel: Panel; open: OpenPanel; children: React.ReactNode; className?: string; disabled?: boolean }) {
  const [error, setError] = useState('');
  const read = async () => {
    setError(''); let destination: AppDestination | undefined;
    try {
      const label = panelTitle(panel);
      // 固定标题保留客户身份；SDK标题限200字符，正文仍展示完整客户名。
      const title = `${panel.customer.name.slice(0, 200 - label.length - 3)} · ${label}`;
      await showDialog({ title, Dialog: ({ hideDialog }) => <NativeDOM label="记录与依据阅读" styles={baseStyles + mobileStyles}><div className="mobile-record-reader"><button className="native-button ghost mobile-reader-close" onClick={hideDialog}>返回客户复盘</button><RecordContent panel={panel} follow={value => { destination = value; hideDialog(); }} /></div></NativeDOM> });
      if (destination) await navigate(destination);
    } catch { setError('阅读页面未能打开，请重试。'); }
  };
  return <><button className={`${className} desktop-only`} disabled={disabled} onClick={() => open(panel)}>{children}</button><button className={`${className} mobile-only`} disabled={disabled} onClick={read}>{children}</button>{error && <p className="mobile-only" role="alert">{error}</p>}</>;
}
export function RecordContent({ panel, follow }: { panel: Panel; follow?: (destination: AppDestination) => void }) {
  const [eventBody, setEventBody] = useState<OperatingEvent | null>(null);
  const [state, setState] = useState<Awaited<ReturnType<typeof readEvidence>> | null>(null), [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setState(null); setEventBody(null); setError('');
    if (panel.kind === 'event' && panel.event.bodyRead === false && panel.event.kind !== 'task') readEvent({ accountId: panel.customer.id, recordId: panel.event.id, kind: panel.event.kind }).then(value => { if (active) setEventBody(value); }, () => { if (active) setError('记录正文未能读取，请重试或查看原记录。'); });
    if (panel.kind === 'fact') readEvidence({ recordId: panel.customer.id, evidenceRefs: panel.refs }).then(value => { if (active) setState(value); }, () => { if (active) setError('依据未能读取，请核对来源权限后重试。'); });
    return () => { active = false; };
  }, [panel, attempt]);
  const e = panel.kind === 'erp' ? panel.snapshot : undefined;
  return <><p className="source-tag">{panel.customer.name}</p>
    {panel.kind === 'erp' ? e ? <><dl className="source-grid">{[['客户编码', e.customerCode], ['快照日期', e.snapshotDate], [e.amountBasis === 'contract-outstanding' ? '合同原币金额' : '合同含税', yuan(e.contractGross)], ['合同无税', yuan(e.contractNet)], [e.amountBasis === 'contract-outstanding' ? '合同已回款' : '已收本币', yuan(e.received)], [e.amountBasis === 'contract-outstanding' ? '合同待回款' : '客户应收余额', yuan(e.outstanding)], [e.amountBasis === 'contract-outstanding' ? '收款计划逾期' : 'ERP 逾期应收', yuan(e.overdueReceivables)], ['ERP 逾期项目', e.overdueProjects ?? '未覆盖'], ['来源合同状态', e.contractStatus ?? '未覆盖'], ['工时金额', yuan(e.labor)], ['费用金额', yuan(e.expenses)], ['分摊金额', yuan(e.allocatedExpenses)], ['统计范围', e.scope ?? '未提供'], ['明细覆盖', e.coverage ?? '未提供']].map(([label, value]) => <div key={String(label)}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="source-boundary">{e.profitBoundary ?? '费用、工时与分摊可能重叠；不据此计算客户生命周期利润。'} 逾期应收与余额的期间、组成需分别核实。</p></> : <p className="availability">ERP 来源未读取，请核对来源配置及授权。</p> : panel.kind === 'event' ? <><h3>{recordDisplayText(panel.event.title)}</h3><p className="data-caption">{dateLabel(panel.event.date)} · {panel.event.status ?? '已有记录'}</p>{error ? <div role="alert"><p>{error}</p><button className="native-button outline" onClick={() => setAttempt(value => value + 1)}>重新读取此记录</button></div> : panel.event.bodyRead === false && !eventBody ? <p role="status">正在读取记录正文…</p> : <p className="event-body">{recordDisplayText(eventBody?.body ?? panel.event.body) || '记录正文未提供'}</p>}<SourceLink follow={follow} destination={Destinations.record({ object: panel.event.kind === 'task' ? 'tasks' : panel.event.kind === 'note' ? 'accounts' : 'activities', recordId: panel.event.kind === 'note' ? panel.customer.id : panel.event.id })}>{panel.event.kind === 'task' ? '进入原生任务处理' : panel.event.kind === 'note' ? '查看客户资料中的笔记' : '查看原记录'}</SourceLink><p className="data-caption">执行和更新使用原生记录入口。</p></> : <><h3>{panel.title}</h3>{error ? <div role="alert"><p>{error}</p><button className="native-button outline" onClick={() => setAttempt(value => value + 1)}>重新读取此记录</button></div> : !state ? <p role="status">正在读取精确事实依据…</p> : <>{state.sources.map(source => <article className="evidence-record" key={`${source.objectSlug}:${source.recordId}`}><h3>{source.title ?? '来源记录'}</h3><time>{dateLabel(source.occurredAt)}</time><p className="event-body">{source.excerpt ? recordDisplayText(source.excerpt) : '摘要未提供'}</p>{source.objectSlug === 'notes' && <details className="source-record-meta"><summary>来源信息</summary><p className="data-caption">来源笔记标识：{source.recordId}</p></details>}<SourceLink follow={follow} destination={Destinations.record({ object: source.objectSlug === 'notes' ? 'accounts' : source.objectSlug, recordId: source.objectSlug === 'notes' ? panel.customer.id : source.recordId })}>{source.objectSlug === 'notes' ? '查看客户资料中的笔记' : '查看原记录'}</SourceLink></article>)}{state.incomplete && <p className="availability">部分依据未能读取，当前记录不能代表完整依据。</p>}{!state.sources.length && <p className="muted">没有可读的来源记录。</p>}</>}</>}
  </>;
}
