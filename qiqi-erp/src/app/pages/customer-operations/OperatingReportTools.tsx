import React from 'react';
import {DataTable,type DataTableColumn,NativeDOM,type ToolResultView} from '@77-zhike/app-sdk/ui';
import {Destinations} from '@77-zhike/app-sdk/client';
import {Button,Chart,Icon,Link} from '../../native-ui.js';
import {reportRowId,reportTitles,type ReportFigure,type ReportSectionKey,type ReportTable,type ReportChart,type ReportChartResult,type ReportTableResult} from '../../../shared/operating-report.js';
import type {AnalysisRow} from '../../../shared/operating-analysis.js';
import baseStyles from './manager-base.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import evidenceStyles from './operating-ai.css?inline';
import styles from './operating-report.css?inline';
const fmt=(v:number|undefined)=>v===undefined?'未提供':new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(v);
const money=(v:number|undefined)=>v===undefined?'—':fmt(v/10000);
function ObjectLink({row}:{row:AnalysisRow}){
 const destination=row.kind==='customer'?Destinations.record({object:'accounts',recordId:row.id}):row.kind==='opportunity'?Destinations.record({object:'opportunities',recordId:row.id}):Destinations.appPage('project-workbench',{params:{projectId:row.id}});
 return <><Link destination={destination}>{row.name}<Icon name="arrow-up-right"/></Link><small>{row.accountName??(row.kind==='independent'?'未归入智客客户':'')}{row.code?` · ${row.code}`:''}</small></>;
}
export function ReportDataTable({table,reportId,selected,clear}:{table:ReportTable;reportId:string;selected?:string;clear?():void}){
 const section=table.id.slice(6) as ReportSectionKey,rows=selected?table.rows.filter(r=>reportRowId(r)===selected):table.rows;
 const object:DataTableColumn<AnalysisRow>={id:'object',field:'name',headerName:section==='receivables'?'客户':section==='pipeline'?'商机':'项目',sortable:true,flex:3,minWidth:220,resizable:true,cellRenderer:({data})=><ObjectLink row={data}/>};
 const numeric=(key:'income'|'cost'|'grossProfit'|'received',label:string):DataTableColumn<AnalysisRow>=>({id:key,field:key,headerName:label,dataType:'number',valueGetter:r=>r[key]??null,sortable:true,align:'end',minWidth:110,flex:1,resizable:true,cellRenderer:({data})=><span className={(data[key]??0)<0?'oa-loss':''}>{money(data[key])}</span>});
 const columns:DataTableColumn<AnalysisRow>[]=[object,...(section==='profit'?[numeric('income','入账收入'),numeric('cost','入账成本'),numeric('grossProfit','报表毛利')]:section==='delivery'?[
  {id:'progress',field:'progressRate',headerName:'ERP进度',sortable:true,dataType:'number',minWidth:110,flex:1,cellRenderer:({data})=>data.progressRate===undefined?'未知':`${fmt(data.progressRate*100)}%`},
  {id:'plan',field:'plannedFinish',headerName:'原计划结束',sortable:true,dataType:'date',minWidth:130,flex:1,cellRenderer:({data})=>data.plannedFinish??'未提供'},numeric('grossProfit','报表毛利'),numeric('received','报表收款')
 ] satisfies DataTableColumn<AnalysisRow>[]:section==='receivables'?[
  {id:'overdue',field:'value',headerName:'计划逾期',sortable:true,dataType:'number',align:'end',minWidth:130,flex:1,cellRenderer:({data})=>money(data.value)},
  {id:'basis',field:'note',headerName:'合同口径与日期',minWidth:260,flex:3,resizable:true}
 ] satisfies DataTableColumn<AnalysisRow>[]:[
  {id:'progress',field:'note',headerName:'当前阶段与业务节点',minWidth:260,flex:3,resizable:true},
  {id:'close',field:'expectedCloseDate',headerName:'预计成交日期',sortable:true,dataType:'date',minWidth:140,flex:1,cellRenderer:({data})=>data.expectedCloseDate??'未提供'}
 ] satisfies DataTableColumn<AnalysisRow>[])];
 return <div className="or-table"><div className="or-table-heading"><strong>{selected?'图表所选对象':`全部${table.rows.length}项明细`}</strong>{selected&&<Button variant="link" onClick={clear}>显示全部</Button>}<span>{section==='pipeline'?'商机阶段非签约承诺；金额币种未明确，不汇总':`金额：万元 · ${table.unit}`}</span></div>{rows.length?<DataTable tableId={`report-${reportId}-${section}`} label={`${reportTitles[section]}明细`} source={{kind:'complete',rows,status:'ready'}} columns={columns} getRowId={reportRowId} pagination={rows.length>6} defaultState={{pagination:{page:1,pageSize:6},pinning:{start:['object'],end:[]}}} virtualization={{enabled:false}}/>:<p className="or-empty">{table.available?'本次可读范围没有明细；不据此推断经营健康。':'本范围没有独立可核验的数据，不以零值代替。'}</p>}</div>;
}
export function ReportCalculationTable({figures,reportId}:{figures:ReportFigure[];reportId:string}){
 const value=(f:ReportFigure)=>f.value===undefined?f.knownSubtotal===undefined?'未知':`已知 ${['%','个','条'].includes(f.unit)?fmt(f.knownSubtotal):money(f.knownSubtotal)}`:['%','个','条'].includes(f.unit)?fmt(f.value):money(f.value);
 const columns:DataTableColumn<ReportFigure>[]=[
  {id:'label',field:'label',headerName:'指标',minWidth:200,flex:2,resizable:true},
  {id:'value',field:'value',headerName:'计算结果',minWidth:140,flex:1,sortable:true,dataType:'number',align:'end',cellRenderer:({data})=><>{value(data)}<small>{['%','个','条'].includes(data.unit)?data.unit:`万元 · ${data.unit}`}</small></>},
  {id:'coverage',headerName:'覆盖范围',minWidth:160,flex:1,cellRenderer:({data})=>`${data.knownCount}项已知 · ${data.missingCount}项缺失`}
 ];
 return <DataTable tableId={`report-${reportId}-calculations`} label="指标计算与覆盖范围" source={{kind:'complete',rows:figures,status:'ready'}} columns={columns} getRowId={f=>f.id} renderExpandedRow={({data})=><p className="or-formula">{data.formula}</p>} pagination defaultState={{pagination:{page:1,pageSize:6}}} virtualization={{enabled:false}}/>;
}

export function ReportChartView({chart,selected,select}:{chart:ReportChart;selected?:string;select?(id:string):void}){
 const monetary=!['%','个','条'].includes(chart.unit),index=selected?chart.rowIds?.indexOf(selected):undefined;
 return <figure className="or-chart"><Chart label={`${chart.title}（${monetary?'万元 · ':''}${chart.unit}）`} variant="bar" height={280} format="number" data={{labels:chart.labels,series:[{id:chart.id,label:chart.title,values:chart.values.map(v=>v===null?null:monetary?v/10000:v)}]}} selectedIndex={index!==undefined&&index>=0?index:undefined} onSelect={chart.rowIds&&select?({index})=>{const id=chart.rowIds?.[index];if(id)select(id);}:undefined}/><figcaption>{chart.caption}{chart.rowIds&&select?' 可从图中选择对象核对同口径明细。':''}</figcaption></figure>;
}
export function ReportChartRenderer({result}:{result:ReportChartResult}){return <NativeDOM label="分析图表工具结果" styles={baseStyles+hoverStyles+evidenceStyles+styles}><div className="or-report"><ReportChartView chart={result.chart}/><p className="or-tool-meta">{result.scope} · 观察日 {result.asOfDate}</p></div></NativeDOM>;}
export function ReportTableRenderer({result}:{result:ReportTableResult}){return <NativeDOM label="分析表格工具结果" styles={baseStyles+hoverStyles+evidenceStyles+styles}><div className="or-report">{result.table?<ReportDataTable table={result.table} reportId={result.reportId}/>:result.figures?<ReportCalculationTable figures={result.figures} reportId={result.reportId}/>:null}<p className="or-tool-meta">{result.scope} · 观察日 {result.asOfDate}</p></div></NativeDOM>;}
export function ReportChartToolResult({result}:ToolResultView){if(!result||typeof result!=='object'||Array.isArray(result)||result.type!=='operating-report-chart-v1')return null;return <ReportChartRenderer result={result as unknown as ReportChartResult}/>;}
export function ReportTableToolResult({result}:ToolResultView){if(!result||typeof result!=='object'||Array.isArray(result)||result.type!=='operating-report-table-v1')return null;return <ReportTableRenderer result={result as unknown as ReportTableResult}/>;}
