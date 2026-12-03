import React from 'react';
import { Button, Icon } from '../../native-ui.js';
import { Hint } from '../../workbench-ui.js';
import type { OperatingEconomics, OperatingProjectEconomics } from '../../../shared/operating-economics.js';
import type { Project } from '../../../shared/project-workbench.js';

/** 不能用客户名或项目名联表；缓存编号变化时不展示旧项目读数。 */
export function projectEconomics(state: OperatingEconomics | null, project: Pick<Project, 'id' | 'code'>): OperatingProjectEconomics | null {
  return state?.status === 'ready' ? state.items.find(item => item.id === project.id && item.code === project.code) ?? null : null;
}
export const projectMoney = (value: number | null) => value === null ? '—' : (value / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function ProjectEconomicsSummary({ project, state, error, retry, finance, showProgress = true }: {
  project: Project; state: OperatingEconomics | null; error: string; retry: () => void; finance?: () => void; showProgress?: boolean;
}) {
  const item = projectEconomics(state, project), progress = item?.progressRate;
  const validProgress = typeof progress === 'number' && Number.isFinite(progress) && progress >= 0 && progress <= 1;
  const pending = !error && (!state || state.status === 'empty' || state.status === 'refreshing');
  const unavailable = error || (state?.status === 'not-configured' ? '尚未配置项目经营报表。' : state?.status === 'ready' && !item ? '本项目暂无可用的经营报表读数。' : '');
  return <section className="pd-economics" aria-label="整个项目经营摘要" aria-busy={pending}>
    <div className="pd-economics-heading"><h2>经营结果</h2><span>整个项目 · 万元 · {state?.currencyCode ?? 'CNY'}</span>{finance && <Button variant="link" onClick={finance}>查看工时与收支<Icon name="arrow-up-right" /></Button>}</div>
    <dl className={`pd-economic-values${pending ? ' is-loading' : ''}`}>{([['income', '已入账收入'], ['cost', '已入账成本'], ['grossProfit', '已入账毛利']] as const).map(([key, label]) => <div key={key}><dt>{label}</dt><dd className={item?.[key] !== null && item?.[key] !== undefined && item[key]! < 0 ? 'pd-negative' : ''}>{pending ? <span className="pd-number-placeholder" aria-label={`${label}读取中`} /> : projectMoney(item?.[key] ?? null)}</dd></div>)}</dl>
    {showProgress && <div className="pd-progress-row"><div className="pd-project-progress"><div><span>ERP 项目进度</span><strong>{validProgress ? `${Math.round(progress * 1000) / 10}%` : '—'}</strong><Hint label="ERP项目进度口径">ERP项目进度率，与已完成阶段数量独立；读取企企ERP项目进度。</Hint></div><div className="pd-progress-track" role="progressbar" aria-label="ERP项目进度" aria-valuemin={0} aria-valuemax={100} {...(validProgress ? { 'aria-valuenow': progress * 100 } : { 'aria-valuetext': pending ? '读取中' : '暂无读数' })}>{validProgress && <span style={{ width: `${progress * 100}%` }} />}</div></div><div className="pd-project-plan"><span>项目原计划</span><span><time dateTime={project.plannedStart ?? undefined}>{project.plannedStart ?? '—'}</time><span aria-hidden="true"> — </span><time dateTime={project.plannedFinish ?? undefined}>{project.plannedFinish ?? '—'}</time></span></div></div>}
    <div className="pd-economics-foot">{pending ? <span role="status">{state?.status === 'refreshing' ? '后台批量更新经营数据…' : '正在读取经营数据…'}</span> : unavailable ? <span role="status">{unavailable}</span> : <span>报表读取于 {state?.capturedAt ? new Date(state.capturedAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '—'}</span>}<Hint label="项目经营结果口径">金额来自项目利润报表，毛利直接采用报表读数，不用本页收入减成本重算。经营金额不随阶段筛选变化。</Hint>{error && <Button variant="link" onClick={retry}>重新读取</Button>}</div>
  </section>;
}
