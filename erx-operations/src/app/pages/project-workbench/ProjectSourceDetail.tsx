import React from 'react';
import { Button, Icon } from '../../native-ui.js';
import { executionLabel, type ProjectEvidence, type ProjectWorkbench } from '../../../shared/project-workbench.js';
import { projectChatSources } from '../../../shared/project-chat.js';

export function ProjectSourceDetail({ value, source, close, ask }: { value: ProjectWorkbench; source: ProjectEvidence; close(): void; ask(id: string): void }) {
  const task = value.tasks.status === 'ready' ? value.tasks.data.find(t => `task:${t.id}` === source.id) : undefined;
  const stage = value.project.stages.status === 'ready' ? value.project.stages.data.find(s => `stage:${s.id}` === source.id) : undefined;
  const report = value.reports.status === 'ready' ? value.reports.data.find(r => `report:${r.id}` === source.id) : undefined;
  const deliverable = value.deliverables.status === 'ready' ? value.deliverables.data.find(d => `deliverable:${d.id}` === source.id) : undefined;
  const stageName = (id: string | null) => !id ? '未关联阶段' : value.project.stages.status === 'ready' ? value.project.stages.data.find(s => s.id === id)?.name ?? '阶段资料不可读' : '阶段资料不可读';
  const hours = (n: number | null) => n === null ? '未提供' : `${n} 小时`;
  const kind = task ? '项目任务' : stage ? '项目阶段' : report ? '执行汇报' : deliverable ? '成果提交' : '项目来源';
  const facts: [string, string][] = task ? [['所属阶段', stageName(task.stageId)], ['执行状态', executionLabel(task.done, task.status)], ['人员', task.owners.join('、') || '未提供'], ['原计划开始', task.plannedStart ?? '未提供'], ['原计划结束', task.plannedFinish ?? '未提供'], ['任务资源计划工时', hours(task.plannedHours)], ['累计生效工时', hours(task.effectiveHours)]]
    : stage ? [['执行状态', executionLabel(stage.done, stage.status)], ['原计划开始', stage.plannedStart ?? '未提供'], ['原计划结束', stage.plannedFinish ?? '未提供'], ['实际完成', stage.actualFinish ?? '未提供'], ['计划工时', hours(stage.plannedHours)], ['累计生效工时', hours(stage.effectiveHours)], ['要求成果', stage.requiresDeliverable === null ? '未提供' : stage.requiresDeliverable ? '必须提交' : '未要求必须提交'], ['已提交数量', stage.submittedCount === null ? '未提供' : String(stage.submittedCount)]]
    : report ? [['所属阶段', stageName(report.stageId)], ['汇报人', report.author || '未提供'], ['业务日期', report.date ?? '未提供']]
    : deliverable ? [['所属阶段', stageName(deliverable.stageId)], ['提交人', deliverable.author || '未提供'], ['提交日期', deliverable.submittedAt ?? '未提供'], ['附件数量', deliverable.attachments === null ? '未提供' : String(deliverable.attachments)]] : [];
  const canAsk = source.id === 'project' || projectChatSources(value).some(item => item.id === source.id);
  return <section className="pw-source-detail" aria-label="来源回查">
    <header><div><Button variant="link" onClick={close}><Icon name="arrow-left" />返回项目审阅</Button><h2>{source.label}</h2><p>{kind}{source.internalOnly ? ' · 内部资料' : ''}</p></div><Button variant="ghost" label="关闭来源回查" onClick={close} autoFocus><Icon name="x" /></Button></header>
    <dl className="pw-source-facts">{facts.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
    {task ? <p className="pw-caption">工时为累计记录；任务分派人员不代表每人的实际工时。</p> : <div className="pw-source-body"><h3>{report ? '汇报内容' : deliverable ? '成果说明' : stage ? '阶段成果说明' : '来源内容'}</h3><pre>{report?.text || deliverable?.text || stage?.outcome || (facts.length ? '未提供正文。' : source.text)}</pre></div>}
    {deliverable && <p className="pw-caption">提交记录和附件数量不代表成果已验收。</p>}
    <footer><small>读取于 {new Date(value.readAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（上海）。</small>{canAsk && <Button variant="outline" onClick={() => ask(source.id === 'project' ? '' : source.id)}><Icon name="sparkles" />就此问智客</Button>}</footer>
  </section>;
}
