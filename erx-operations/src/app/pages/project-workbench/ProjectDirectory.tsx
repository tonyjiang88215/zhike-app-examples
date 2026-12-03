import {WorkbenchSearch as SearchInput} from '../../workbench-search.js';
import React, { useEffect, useRef, useState } from 'react';
import { DataTable, type DataTableColumn, FilterSelect, ScrollViewport, type ScrollViewportRequest, type ScrollViewportSnapshot } from '@77-zhike/app-sdk/ui';
import { Destinations } from '@77-zhike/app-sdk/client';
import { Button, Icon, Link } from '../../native-ui.js';
import { ProjectGantt } from './ProjectGantt.js';
import { stageTiming } from './delivery.js';
import { orderProjects, projectGroupLabel, type ProjectGroup, type ProjectSort, type ProjectView } from './project-display.js';
import { currentStage, stageIssue, type ProjectDirectory as Directory, type ProjectTab } from '../../../shared/project-workbench.js';
import type { TimelineView } from './project-navigation.js';

import {EntityPreview} from '../../workbench-ui.js';
import { useProjectEvent } from './useProjectEvent.js';

export type ProjectFilter = 'all' | 'week' | 'late' | 'missing' | 'effort';
export function ProjectViewSwitch({ view, changeView }: { view: ProjectView; changeView: (view: ProjectView) => void }) {
  const select = useProjectEvent((value: string) => changeView(value as ProjectView));
  return <div className="pw-directory-view"><FilterSelect label="项目视图" value={view} onValueChange={select} options={[{ value: 'timeline', label: '交付时间线' }, { value: 'list', label: '项目清单' }]} /></div>;
}
export function ProjectDirectory({ value, query, filter, changeQuery, changeFilter, enter, page, view, sort, group, changeView, changeSort, changeGroup, timeline, changeTimeline, refresh, active = true, report }: {
  value: Directory; query: string; filter: ProjectFilter; changeQuery: (value: string) => void; changeFilter: (value: ProjectFilter) => void;
  enter: (id: string, tab?: ProjectTab) => void; page: (offset: number) => void;
  view: ProjectView; sort: ProjectSort; group: ProjectGroup; changeView: (view: ProjectView) => void; changeSort: (sort: ProjectSort) => void; changeGroup: (group: ProjectGroup) => void;
  timeline: TimelineView; changeTimeline: (value: TimelineView) => void;
  refresh: () => void; active?: boolean; report?():void;
}) {
  const listPosition = useRef({ left: 0, top: 0 }), listSequence = useRef(0);
  const [listRequest, setListRequest] = useState<ScrollViewportRequest>();
  useEffect(() => { if (active) setListRequest({ id: ++listSequence.current, ...listPosition.current }); }, [active]);
  const observeList = useProjectEvent((snapshot: ScrollViewportSnapshot) => {
    if (!active || snapshot.clientWidth <= 0 || listRequest && snapshot.appliedRequestId !== listRequest.id) return;
    listPosition.current = { left: snapshot.scrollLeft, top: snapshot.scrollTop };
  });
  const sortChange = useProjectEvent((value: string) => changeSort(value as ProjectSort));
  const groupChange = useProjectEvent((value: string) => changeGroup(value as ProjectGroup));
  const filterChange = useProjectEvent((value: string) => changeFilter(value as ProjectFilter));
  const queryChange = useProjectEvent((value: string) => changeQuery(value.slice(0, 80)));
  const today = value.asOfDate, date = new Date(`${today}T00:00:00Z`), monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7); const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
  const weekStart = monday.toISOString().slice(0, 10), weekEnd = sunday.toISOString().slice(0, 10);
  const rows = orderProjects(value.items.filter(p => {
    const s = currentStage(p), late = s?.done === false && s.plannedFinish && s.plannedFinish < today, missing = s?.requiresDeliverable === true && s.submittedCount === 0;
    return (!query || `${p.name} ${p.code} ${p.customer} ${p.owner}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())) && (filter === 'all' || filter === 'week' && s?.plannedFinish && s.plannedFinish >= weekStart && s.plannedFinish <= weekEnd && s.done !== true || filter === 'late' && late || filter === 'missing' && missing || filter === 'effort' && stageIssue(p, today).some(item => item.internalOnly));
  }), sort, group, today);
  type Row=Directory['items'][number];
  const columns:DataTableColumn<Row>[]=[
    {id:'project',headerName:'项目 / 客户',flex:3,minWidth:220,resizable:true,cellRenderer:({data:p})=><><EntityPreview title={p.name} rows={[['客户',p.customer||'—'],['负责人',p.owner||'—'],['原计划开始',p.plannedStart??'—'],['原计划结束',p.plannedFinish??'—']]} action={()=>enter(p.id)} actionLabel="打开项目"><Button variant="link" onClick={()=>enter(p.id)}>{p.name}</Button></EntityPreview><small>{p.customer||'客户未提供'} · {p.code||p.id}</small></>},
    {id:'stage',headerName:'当前阶段',flex:1.3,minWidth:155,resizable:true,cellRenderer:({data:p})=>currentStage(p)?.name??(p.stages.status==='unavailable'?'阶段资料不可读':'未指定阶段')},
    {id:'owner',field:'owner',headerName:'负责人',flex:1,minWidth:110,resizable:true,cellRenderer:({data:p})=>p.owner||'未提供'},
    {id:'finish',headerName:'阶段原计划结束',width:160,resizable:true,cellRenderer:({data:p})=>currentStage(p)?.plannedFinish??'未提供'},
    {id:'timing',headerName:'阶段执行',flex:1.2,minWidth:150,resizable:true,cellRenderer:({data:p})=>{const s=currentStage(p),timing=s&&stageTiming(s,today);return <span className={`pw-timing ${timing?.kind??'unknown'}`}>{timing?.label??'待核对'}</span>;}},
    {id:'issues',headerName:'待核对',flex:1.2,minWidth:155,resizable:true,cellRenderer:({data:p})=>{const items=stageIssue(p,today);return <Button variant="link" onClick={()=>enter(p.id)}>{items.length?`${items.length} 项核对事项`:'查看进展'}</Button>;}}
  ];
  const week = value.items.filter(p => { const s = currentStage(p); return s?.plannedFinish && s.plannedFinish >= weekStart && s.plannedFinish <= weekEnd && s.done !== true; }).sort((a, b) => currentStage(a)!.plannedFinish!.localeCompare(currentStage(b)!.plannedFinish!));
  const issues = value.items.flatMap(p => stageIssue(p, today).map(item => ({ project: p, item })));
  const missing = value.items.filter(p => { const s = currentStage(p); return s?.requiresDeliverable === true && s.submittedCount === 0; });
  const late = value.items.filter(p => { const s = currentStage(p); return s?.done === false && s.plannedFinish && s.plannedFinish < today; });
  const investment = new Set(issues.filter(x => x.item.internalOnly).map(x => x.project.id)).size;
  const actions = <div className="pw-directory-actions"><div className="pw-directory-filter"><FilterSelect label="项目筛选" value={filter} onValueChange={filterChange} options={([['all', '全部项目', value.items.length], ['week', '本周阶段', week.length], ['late', '阶段逾期', late.length], ['missing', '成果待提交', missing.length], ['effort', '工时偏差', investment]] as const).map(([value, label, count]) => ({ value, label: `${label} · ${count}` }))} /></div><details className="pw-view-settings"><summary aria-label="视图设置"><Icon name="sliders-horizontal" /></summary><div className="pw-view-options"><div className="pw-select-label">排序<FilterSelect label="项目排序" value={sort} onValueChange={sortChange} options={[{ value: 'finish', label: '阶段结束日' }, { value: 'late', label: '逾期优先' }, { value: 'name', label: '项目名称' }]} /></div><div className="pw-select-label">分组<FilterSelect label="项目分组" value={group} onValueChange={groupChange} options={[{ value: 'none', label: '不分组' }, { value: 'customer', label: '按客户' }, { value: 'owner', label: '按负责人' }]} /></div><small>观察日 {today} · 本页 {value.items.length} 个项目。统计与搜索仅限当前 ERP 页。</small>{value.items.some(p => p.stages.status === 'unavailable') && <small>部分阶段资料不可读，关注项只统计可读来源。</small>}<Link destination={Destinations.appPage('customer-operations')}>客户经营<Icon name="arrow-up-right" /></Link></div></details></div>;
  return <div className={`pw-portfolio${!rows.length || view === 'list' && rows.length <= 6 ? ' pw-short-results' : ''}`}>
    <header className="pw-app-header"><div className="pw-app-identity"><Icon name="layers" /><h1>项目工作台</h1></div>{report&&<Button variant="outline" className="pw-directory-report" onClick={report}><Icon name="file-chart-column"/>经营分析报告</Button>}<ProjectViewSwitch view={view} changeView={changeView} /><Button variant="ghost" className="pw-directory-refresh" label="刷新目录" onClick={refresh}><Icon name="refresh-cw" /></Button><div className="pw-directory-search"><SearchInput maxLength={80} label="筛选本页项目" placeholder="搜索本页项目" value={query} onValueChange={queryChange} /></div>{actions}</header><p className="pw-directory-scope">本页 {value.items.length} 个项目{value.total!==null?` · ERP 返回总数 ${value.total}`:''} · 搜索与筛选仅作用于本页</p>
    {!rows.length ? <div className="pw-empty"><h2>{value.items.length ? '没有匹配项目' : '本页暂无项目'}</h2><p>{value.items.length ? '可清除本页条件，或切换项目页继续查看。' : '可刷新目录或返回上一页核对可读项目。'}</p>{(query || filter !== 'all') && <Button variant="outline" onClick={() => { changeQuery(''); changeFilter('all'); }}>清除本页筛选</Button>}</div> : view === 'timeline' ? <ProjectGantt active={active} projects={rows} asOfDate={today} enter={enter} group={group} state={timeline} change={changeTimeline} /> : <><div className="pw-table-scroll pw-directory-scroll"><ScrollViewport label="可双向滚动的项目清单" request={listRequest} onViewportChange={observeList}><DataTable tableId="project-directory" label="项目目录" source={{kind:'complete',rows,status:'ready'}} columns={columns} getRowId={p=>p.id} getRowGroup={group==='none'?undefined:p=>({id:projectGroupLabel(p,group),label:projectGroupLabel(p,group)})} defaultState={{pinning:{start:['project'],end:[]}}} virtualization={{enabled:false}}/></ScrollViewport></div></>}
    <div className="pw-pagination"><small>按{({finish:'阶段结束日升序',late:'逾期优先、阶段结束日升序',name:'项目名称'} as const)[sort]} · 本页匹配 {rows.length} / {value.items.length} 个 · ERP 返回总数 {value.total}；本页统计不代表全企业汇总{group !== 'none' ? '。分组按 ERP 显示名称' : ''}</small><div><Button variant="outline" disabled={!value.offset} onClick={() => page(Math.max(0, value.offset - 30))}>上一页</Button><span>{value.items.length ? value.offset + 1 : 0}—{value.offset + value.items.length}</span><Button variant="outline" disabled={!value.hasMore} onClick={() => page(value.offset + value.items.length)}>下一页</Button></div></div>
  </div>;
}
