import React, { useEffect, useState } from 'react';
import { Destinations, type PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { Button, Icon, Link } from '../../native-ui.js';
import { openQiqiRecord } from '../../qiqi-record-link-ui.js';
import readWorkbench from '../../../server/functions/read-project-workbench.server';
import { projectEvidence, projectTabs, type ProjectEvidence, type ProjectTab, type ProjectWorkbench } from '../../../shared/project-workbench.js';
import type { ReviewPeriod } from '../../../shared/project-review.js';
import { ProjectFinanceView, ProjectOverview, ProjectResults, ProjectTasks } from './ProjectViews.js';
import { ProjectEconomicsSummary, projectEconomics } from './ProjectEconomicsSummary.js';
import { ProjectSection } from './ProjectSection.js';
import { useOperatingEconomics } from '../customer-operations/useOperatingEconomics.js';
import overviewStyles from './project-overview.css?inline';
import deliveryStyles from './project-delivery.css?inline';
import { useProjectEvent } from './useProjectEvent.js';
import { ProjectSourceDetail } from './ProjectSourceDetail.js';
import { ProjectAIWorkspace, type ProjectAIEntry } from './ProjectAIWorkspace.js';
import type { ProjectTasksState } from './ProjectViews.js';
import styles from './project-workbench.css?inline';
import refinementStyles from './project-refinement.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import detailStyles from './project-detail.css?inline';
import ganttStyles from './project-gantt.css?inline';
import { ganttTooltipStyles } from './ProjectGantt.js';

function routeTab(value: string | undefined): ProjectTab { return value && Object.hasOwn(projectTabs, value) ? value as ProjectTab : 'overview'; }
function routeStage(value: string | undefined) { return value && value.length <= 200 ? value : 'all'; }
function routePeriod(value: string | undefined): ReviewPeriod { return value === '7d' || value === 'all' ? value : '30d'; }
function ProjectOriginal({ value }: { value: ProjectWorkbench }) {
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  return <div><Button variant="link" pending={pending} onClick={async () => {
    setPending(true); setError('');
    try { await openQiqiRecord({ objectType: 'Project', objectId: value.project.id, billTypeId: value.project.billTypeId, label: '打开 ERP 原项目' }); }
    catch (cause) { if (!(cause instanceof Error) || cause.message !== 'runtime_external_navigation_cancelled') setError('原项目暂时无法打开，请核对企企连接与单据类型后重试。'); }
    finally { setPending(false); }
  }}>打开 ERP 原项目<Icon name="arrow-up-right" /></Button>{error && <p role="alert">{error}</p>}</div>;
}
export function ProjectDetailPage({ params, back, report }: PageProps & { back(): void; report?(id:string,name:string):void }) {
  const projectId = params.projectId ?? '';
  const [sections, setSections] = useState(() => ({ tasks: routeTab(params.tab) === 'tasks', results: routeTab(params.tab) === 'results', finance: routeTab(params.tab) === 'finance' }));
  const [reveal, setReveal] = useState<{ name: ProjectTab; sequence: number }>({ name: 'overview', sequence: 0 });
  const toggleSection = (name: keyof typeof sections) => setSections(value => ({ ...value, [name]: !value[name] }));
  const [taskView, setTaskView] = useState<ProjectTasksState>({ query: '', execution: 'all', page: 0 });
  const [detail, setDetail] = useState<ProjectWorkbench | null>(null);
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const [economicsAttempt, setEconomicsAttempt] = useState(0);
  const economics = useOperatingEconomics(economicsAttempt, params.readOnly !== '1');
  const retryEconomics = () => setEconomicsAttempt(value => value + 1);
  const [stageSelection, setStageSelection] = useState<{ projectId: string; stage: string } | null>({ projectId: params.projectId ?? '', stage: routeStage(params.stage) });
  const [source, setSource] = useState<ProjectEvidence | null>(null);
  const [reviewPeriod, setReviewPeriod] = useState<ReviewPeriod>(routePeriod(params.reviewPeriod));
  const [aiEntry, setAiEntry] = useState<ProjectAIEntry | null>(()=>params.ai==='1'?{focus:'',sequence:1,...(params.aiQuestion?{question:params.aiQuestion.slice(0,600)}:{})}:null);
  useEffect(() => { setSections({ tasks: routeTab(params.tab) === 'tasks', results: routeTab(params.tab) === 'results', finance: routeTab(params.tab) === 'finance' }); }, [projectId, params.tab]);
  useEffect(() => { setTaskView({ query: '', execution: 'all', page: 0 }); }, [projectId]);
  useEffect(() => { setStageSelection({ projectId: params.projectId ?? '', stage: routeStage(params.stage) }); }, [params.projectId, params.stage]);
  useEffect(() => { setReviewPeriod(routePeriod(params.reviewPeriod)); }, [params.projectId, params.reviewPeriod]);
  useEffect(() => {
    let active = true; setError(''); setSource(null); setDetail(null);
    readWorkbench({ projectId }).then(value => { if (active) { if (value.project.id !== projectId) throw new Error('project_identity_changed'); setDetail(value); } })
      .catch(() => { if (active) setError('当前项目未能读取，请核对 ERP 授权与项目可读范围后重试。'); });
    return () => { active = false; };
  }, [projectId, attempt]);
  const go = (nextTab: ProjectTab, nextStage = stage) => {
    setTimeout(() => { if (nextTab !== 'overview') { setSections(value => ({ ...value, [nextTab]: true })); setReveal(value => ({ name: nextTab, sequence: value.sequence + 1 })); } setSource(null); setStageSelection({ projectId, stage: nextStage }); }, 0);
  };
  const current = detail?.project.id === projectId ? detail : null;
  const selection = stageSelection?.projectId === projectId ? stageSelection.stage : 'all';
  const selectedStage = selection === 'current' ? current?.project.currentStageId || 'all' : selection;
  const validStage = selectedStage === 'all' || selectedStage === 'unassigned' || current?.project.stages.status === 'ready' && current.project.stages.data.some(s => s.id === selectedStage);
  const stage = validStage ? selectedStage : 'all';
  const changeStage = (id: string) => { setStageSelection({ projectId, stage: id }); setTaskView(v => ({ ...v, page: 0 })); };
  useEffect(() => { if (current && !validStage) setStageSelection({ projectId, stage: 'all' }); }, [current, validStage]);
  const open = (id: string) => { const evidence = current && projectEvidence(current).find(item => item.id === id); if (evidence) setSource(evidence); };
  const refresh = () => { setDetail(null); setSource(null); setAttempt(n => n + 1); };
  const openAI = (focus = '') => { setTimeout(() => { setSource(null); setAiEntry(previous => ({ focus, sequence: (previous?.sequence ?? 0) + 1 })); }, 0); };
  const handleKeyDown = useProjectEvent((event: { key: string }) => { if (event.key === 'Escape' && source) setSource(null); });
  const content = <NativeDOM label="项目详情" styles={styles + ganttStyles + ganttTooltipStyles + detailStyles + refinementStyles + hoverStyles + overviewStyles + deliveryStyles}><main className={`pw-root pw-detail${aiEntry ? ' pw-ai-embedded' : ''}`} onKeyDown={handleKeyDown}>
    <header className="pw-detail-header">
      <Button variant="ghost" label="返回项目目录" className="pw-detail-back" onClick={back}><Icon name="arrow-left" /><span>项目工作台</span></Button>
      <div className="pw-detail-title"><h1 title={current?.project.name}>{current?.project.name ?? '项目详情'}</h1>{current&&<p><span>{current.project.customer||'客户未提供'}</span><span>负责人 {current.project.owner||'未提供'}</span></p>}</div>
      <div className="pw-detail-actions">
        <Button variant="ghost" label="刷新项目" disabled={!current && !error} onClick={refresh}><Icon name="refresh-cw" /></Button>
        {current && <details className="pw-project-info"><summary aria-label="项目资料"><Icon name="info" /></summary><div className="pw-project-info-body"><h2>项目资料</h2><dl><div><dt>客户</dt><dd>{current.project.customer || '未提供'}</dd></div><div><dt>项目编号</dt><dd>{current.project.code || current.project.id}</dd></div><div><dt>负责人</dt><dd>{current.project.owner || '未提供'}</dd></div><div><dt>项目原计划</dt><dd>{current.project.plannedStart ?? '未提供'}—{current.project.plannedFinish ?? '未提供'}</dd></div></dl><ProjectOriginal key={current.project.id} value={current} /><Link destination={Destinations.appPage('customer-operations')}>客户经营<Icon name="arrow-up-right" /></Link></div></details>}
        {report&&<Button variant="outline" disabled={!current} onClick={()=>{if(current)report(current.project.id,current.project.name);}}><Icon name="file-chart-column"/>经营分析报告</Button>}
        <Button variant="outline" disabled={!current} onClick={() => openAI()}><Icon name="sparkles" />问智客</Button>
      </div>
    </header>
    <div className="pw-detail-body" role="region" aria-label="项目内容" tabIndex={0}>
      {error ? <section className="pw-error" role="alert"><Icon name="shield-alert" /><h2>项目资料暂不可用</h2><p>{error}</p><Button variant="outline" onClick={refresh}>重新读取</Button></section> : current ? <>
        <div style={{ display: source ? 'none' : 'block' }}>
          <ProjectEconomicsSummary project={current.project} state={economics.state} error={economics.error} retry={retryEconomics} />
          {stage !== 'all' && <p className="pw-reading-scope">执行资料范围：{stage === 'unassigned' ? '未关联阶段' : current.project.stages.status === 'ready' ? current.project.stages.data.find(item => item.id === stage)?.name ?? '所选阶段' : '所选阶段'}</p>}
          <ProjectOverview value={current} stage={stage} changeStage={changeStage} period={reviewPeriod} changePeriod={setReviewPeriod} open={open} tab={(next, nextStage) => go(next, nextStage ?? stage)} askAI={openAI} economics={projectEconomics(economics.state, current.project)} retry={refresh}
            tasks={<ProjectSection id="pd-tasks" focus={reveal.name === 'tasks' ? reveal.sequence : 0} title="任务明细" caption={current.tasks.status === 'ready' ? `项目共 ${current.tasks.data.length} 项` : '来源暂不可读'} expanded={sections.tasks} toggle={() => toggleSection('tasks')} action="任务明细"><ProjectTasks value={current} stage={stage} open={open} state={taskView} change={setTaskView} /></ProjectSection>}
            finance={<ProjectSection id="pd-finance" focus={reveal.name === 'finance' ? reveal.sequence : 0} title="收支与投入" caption="合同、收入确认、回款与工时" expanded={sections.finance} toggle={() => toggleSection('finance')} action="收支明细"><ProjectFinanceView key={current.readAt} value={current} stage={stage} open={setSource} /></ProjectSection>}
            results={<ProjectSection id="pd-results" focus={reveal.name === 'results' ? reveal.sequence : 0} title="全部汇报与成果" caption={current.reports.status === 'ready' && current.deliverables.status === 'ready' ? `${current.reports.data.length} 条汇报 · ${current.deliverables.data.length} 条成果` : '部分来源暂不可读'} expanded={sections.results} toggle={() => toggleSection('results')} action="汇报与成果"><ProjectResults value={current} stage={stage} open={open} /></ProjectSection>}
          />
        </div>{source && <ProjectSourceDetail value={current} source={source} close={() => { setTimeout(() => setSource(null), 0); }} ask={openAI} />}
      </> : <div className="pw-loading" role="status"><h2>正在读取项目资料…</h2><p>核对项目、阶段、任务、汇报与成果来源。</p></div>}
    </div>
  </main></NativeDOM>;
  return current ? <ProjectAIWorkspace key={current.project.id} value={current} scope={{ stage, period: reviewPeriod }} entry={aiEntry} close={() => setAiEntry(null)} inspect={open}>{content}</ProjectAIWorkspace> : content;
}
