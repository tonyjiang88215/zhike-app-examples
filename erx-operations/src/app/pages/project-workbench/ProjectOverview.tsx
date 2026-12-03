import React, { type ReactNode } from 'react';
import { FilterSelect } from '@77-zhike/app-sdk/ui';
import { Hint } from '../../workbench-ui.js';
import { useProjectEvent } from './useProjectEvent.js';
import { Button, Icon } from '../../native-ui.js';
import { ProjectDeliveryPath } from './ProjectDeliveryPath.js';
import { ProjectRows } from './ProjectRows.js';
import { orderedProjectStages } from './project-display.js';
import type { StageViewProps } from './ProjectStageScope.js';
import { projectRecentRecords, reviewScopeName, scopedProjectReviewItems, type ProjectRecentRecord, type ReviewPeriod } from '../../../shared/project-review.js';
import type { ProjectTab, ProjectWorkbench } from '../../../shared/project-workbench.js';
import type { OperatingProjectEconomics } from '../../../shared/operating-economics.js';
import { projectMoney } from './ProjectEconomicsSummary.js';

export const reviewPeriodLabels = { '7d': '最近7天', '30d': '最近30天', all: '全部记录' } as const;
const recordKinds = { report: '执行汇报', deliverable: '成果提交', task: '任务实际完成' } as const;
export function ProjectOverview({ value, stage, changeStage, period, changePeriod, open, tab, askAI, preparing = false, economics, retry, tasks, finance, results }: StageViewProps & {
  value: ProjectWorkbench; period: ReviewPeriod; changePeriod: (period: ReviewPeriod) => void; open: (id: string) => void;
  tab: (tab: ProjectTab, stage?: string) => void; askAI: (focus?: string) => void; preparing?: boolean; economics?: OperatingProjectEconomics | null; retry: () => void; tasks: ReactNode; finance: ReactNode; results: ReactNode;
}) {
  const periodChange = useProjectEvent((value: string) => changePeriod(value as ReviewPeriod));
  const recent = projectRecentRecords(value, { stage, period }), allRecent = projectRecentRecords(value, { stage, period: 'all' }), stages = orderedProjectStages(value.project);
  const scopeName = reviewScopeName(value, stage);
  const issues = scopedProjectReviewItems(value, { stage, period }).filter(item => {
    if (item.recordDate !== undefined || item.id === 'project-summary') return false;
    const phase = item.id.startsWith('stage:') ? stages.find(phase => `stage:${phase.id}` === item.id) : null;
    return !phase || phase.id === value.project.currentStageId || phase.done === true || Boolean(phase.plannedFinish && phase.plannedFinish < value.asOfDate);
  });
  const loss = economics?.grossProfit !== null && economics?.grossProfit !== undefined && economics.grossProfit < 0;
  const unavailable = (['reports', 'deliverables', 'tasks'] as const).filter(key => value[key].status === 'unavailable');
  const hasRecords = Boolean(allRecent.dated.length || recent.undated.length || recent.future.length);
  const showRecord = (r: ProjectRecentRecord) => {
    const title = r.kind === 'report' && r.text ? r.text.split('\n')[0]!.slice(0, 100) : r.title;
    const body = r.kind === 'report' ? r.text.slice(title.length).trim() : r.text;
    return <article className="pd-business-record" key={r.id}><div className="pd-record-meta"><time dateTime={r.date ?? undefined}>{r.date ?? '日期未提供'}</time><span>{recordKinds[r.kind]} · {r.author || '人员未提供'}</span></div><div className="pd-record-content"><h3>{title}</h3>{body && <p className="pw-recent-excerpt">{body}</p>}<small>{r.stageId ? stages.find(s => s.id === r.stageId)?.name ?? '阶段资料不可读' : '未关联阶段'}</small></div><Button variant="link" onClick={() => open(r.sourceId)}>查看原始记录<Icon name="arrow-up-right" /></Button></article>;
  };
  return <div className="pd-overview">
    <ProjectDeliveryPath value={value} stage={stage} changeStage={changeStage} open={open} tab={tab} />
    {tasks}
    {(loss || issues.length > 0) && <section className="pd-attention"><header className="pd-section-heading"><div><h2>需要关注</h2><span>{scopeName}{loss ? ' · 含整个项目经营结果' : ''}</span></div><Button variant="link" disabled={preparing} onClick={() => askAI('project')}>问智客<Icon name="arrow-up-right" /></Button></header>
      {loss && <article className="pd-loss"><div><h3>项目已入账毛利为负</h3><p>已入账毛利 <strong>{projectMoney(economics!.grossProfit)} 万元</strong>，可结合工时与收支核对。</p></div><Button variant="link" onClick={() => tab('finance', stage)}>查看经营依据<Icon name="arrow-up-right" /></Button></article>}
      <ProjectRows key={stage} items={issues} size={3} label="核对事项" render={item => <details className="pd-review-item" key={item.id}><summary><div><h3>{item.title}</h3><p>{item.fact}</p></div><Icon name="chevron-down" /></summary><div className="pd-review-detail"><p>{item.question}</p><div className="pd-stage-actions">{item.refs.map(id => <Button key={id} variant="link" onClick={() => open(id)}>查看原始依据</Button>)}<Button variant="link" disabled={preparing} onClick={() => askAI(item.refs[0] ?? 'project')}>分析这件事</Button></div></div></details>} />
    </section>}
    {finance}
    {hasRecords && <section className="pd-recent"><header className="pd-section-heading"><div><h2>最近业务记录</h2><span>{scopeName} · {recent.dated.length} 条有日期记录</span></div><div className="pw-select-label">期间<FilterSelect label="近况期间" value={period} disabled={preparing} onValueChange={periodChange} options={Object.entries(reviewPeriodLabels).map(([value, label]) => ({ value, label }))} /></div></header>
      <ProjectRows key={`${stage}:${period}`} items={recent.dated} size={5} label="近期记录" render={showRecord} />
      {!recent.dated.length && allRecent.dated.length > 0 && <p className="pd-compact-empty">本期间暂无记录。<Button variant="link" disabled={preparing} onClick={() => changePeriod('all')}>查看 {allRecent.dated.length} 条历史记录</Button></p>}
      {!!recent.undated.length && <details className="pw-undated-records"><summary>{recent.undated.length} 条未注明日期的记录</summary><ProjectRows key={stage} items={recent.undated} size={5} label="无日期记录" render={showRecord} /></details>}
      {!!recent.future.length && <p className="pd-source-notice">另有 {recent.future.length} 条未来业务日期的记录，未计入已发生进展。</p>}
      <div className="pw-inline-help"><span>业务日期从新到旧</span><Hint label="近期记录口径">汇报为原作者陈述，成果提交不代表客户验收。原计划与累计投入不按记录期间裁剪。</Hint><Button variant="link" onClick={() => tab('results', stage)}>全部汇报与成果</Button></div>
    </section>}
    {unavailable.length > 0 ? <div className="pd-source-notice" role="status"><Icon name="info" /><span>{unavailable.map(key => ({ reports: '汇报', deliverables: '成果', tasks: '任务' })[key]).join('、')}暂未能完整读取，已保留其他可用资料。</span><Button variant="link" onClick={retry}>重新读取</Button></div> : null}
    {!hasRecords && <div className="pd-compact-empty"><div className="pw-select-label">记录期间<FilterSelect label="近况期间" value={period} disabled={preparing} onValueChange={periodChange} options={Object.entries(reviewPeriodLabels).map(([value, label]) => ({ value, label }))} /></div><span>{unavailable.length ? '其余可读来源暂无业务记录。' : stage === 'all' ? '暂无汇报、成果与任务完成记录。' : '此阶段暂无汇报、成果与任务完成记录。'}</span><Button variant="link" onClick={() => tab('results', stage)}>查看汇报与成果</Button>{stage !== 'all' && <Button variant="link" onClick={() => changeStage('all')}>查看整个项目</Button>}</div>}
    {results}
    <details className="pd-read-details"><summary>资料与读取时间</summary><p>执行资料读取于 {new Date(value.readAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}；经营数据读取时间见上方摘要。</p><Button variant="link" onClick={() => open('project')}>查看项目原始资料</Button></details>
  </div>;
}
