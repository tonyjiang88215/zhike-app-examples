import React,{useContext,useEffect,useRef,useState,useCallback,type ReactNode} from 'react';
import {DataTable,type DataTableColumn,Conversation,NativeDOM,ScrollViewport,Stack,useConversation,type ConversationReference,type ToolResultView,type ToolCallEvent,type TurnFinishedEvent,type JsonValue} from '@77-zhike/app-sdk/ui';
import {Destinations} from '@77-zhike/app-sdk/client';
import {Button,Icon,Link,Chart} from '../../native-ui.js';
import {Hint} from '../../workbench-ui.js';
import {operatingObservationDate,parseOperatingQuery,type OperatingAnalysis,type OperatingQuery,type AnalysisSource} from '../../../shared/operating-analysis.js';
import type {OperatingEconomics} from '../../../shared/operating-economics.js';
import {OperatingDiagnosisResult,OperatingEvidenceSource as Source} from './OperatingDiagnosisResult.js';
import {AnalystContext} from './operating-analyst-context.js';
import type {DiagnosisLens,DiagnosisResult} from '../../../shared/operating-diagnosis.js';
import {useOperatingEconomics} from './useOperatingEconomics.js';
import baseStyles from './manager-base.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import styles from './operating-ai.css?inline';

export type OperatingAIEntry={kind:'global'|'customer'|'project';id?:string;name:string};
const fmt=(v:number|undefined)=>v===undefined?'—':new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(v);
function AnalysisResult({result,readOnly}:ToolResultView){
  const context=useContext(AnalystContext);
  if(!result||typeof result!=='object'||Array.isArray(result)||result.type!=='operating-analysis-v1')return null;
  const r=result as unknown as OperatingAnalysis,financial=r.view!=='receivables';
  const profitRows=r.rows.filter(row=>row.grossProfit!==undefined||row.knownValue!==undefined).slice(0,6);
  const money=(v:number|undefined)=>v===undefined?'—':fmt(v/10000);
  const unit=r.view==='receivables'?(r.metrics.find(m=>m.key==='contract-overdueReceivables')?.unit??'原记录币种'):r.currencyCode;
  type Row=OperatingAnalysis['rows'][number];
  const columns:DataTableColumn<Row>[]=[
    {id:'object',headerName:'对象',flex:3,minWidth:250,resizable:true,cellRenderer:({data:row})=><>{row.kind==='customer'?<Link destination={Destinations.appPage('operating-workbench',{params:{customerId:row.id}})}>{row.name}</Link>:<Link destination={Destinations.appPage('project-workbench',{params:{projectId:row.id}})}>{row.name}</Link>}<small>{row.accountName??(row.kind==='independent'?'未关联客户':'')}{row.code?` · ${row.code}`:''}</small></>},
    ...(financial?([
      {id:'income',headerName:'收入',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=>money(row.income)},
      {id:'cost',headerName:'成本',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=>money(row.cost)},
      {id:'profit',headerName:'毛利',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=><span className={(row.grossProfit??0)<0?'oa-loss':''}>{money(row.grossProfit)}{row.grossProfit===undefined&&(!r.query.metric||r.query.metric==='grossProfit')&&row.knownValue!==undefined&&<small>已知 {money(row.knownValue)}</small>}</span>},
      {id:'progress',headerName:'进度',width:115,resizable:true,cellRenderer:({data:row})=>row.progressRate===undefined?'—':`${fmt(row.progressRate*100)}%`}
    ] satisfies DataTableColumn<Row>[]):([{id:'fact',headerName:'收款计划逾期',flex:2,minWidth:200,resizable:true,cellRenderer:({data:row})=><>{money(row.value)}<small>{row.note}</small></>}] satisfies DataTableColumn<Row>[])),
    {id:'action',headerName:'继续分析',width:140,cellRenderer:({data:row})=><Button variant="link" disabled={!context?.canSend||readOnly} onClick={()=>context?.ask(`深入分析${row.name}，量化主要影响并查证背后的业务原因。`,row.kind==='customer'?{view:'overview',accountId:row.id}:{view:'profit',projectId:row.id,snapshot:r.snapshot},row.accountName??row.name)}>深入分析<Icon name="arrow-right"/></Button>}
  ];
  return <NativeDOM label="经营分析依据" styles={baseStyles+hoverStyles+styles}><details className="oa-result"><summary className="oa-result-summary"><strong>{r.view==='profit'?'经营贡献拆解':r.view==='delivery'?'交付与经营核对':r.view==='receivables'?'客户回款分析':'全局经营分析'}</strong><span>{r.scope}{r.capturedAt?` · 报表读取于 ${new Date(r.capturedAt).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})}`:''} · {r.totalRows}项</span><Icon name="chevron-down"/></summary>
    {r.status!=='ready'&&<p role="status">项目经营数据正在准备；本次已读的其他来源见回答。</p>}
    {r.metrics.length>0&&<dl className="oa-metrics">{r.metrics.slice(0,r.view==='overview'?8:4).map(m=><div key={m.key}><dt>{m.label}</dt><dd>{m.unit==='条'||m.unit==='个'?fmt(m.value):money(m.value)}<small>{m.unit==='条'||m.unit==='个'?m.unit:`万元 · ${m.unit}`}</small></dd>{m.value===undefined&&m.knownSubtotal!==undefined&&<small>已知小计 {m.unit==='条'||m.unit==='个'?fmt(m.knownSubtotal):money(m.knownSubtotal)}{m.unit==='条'||m.unit==='个'?m.unit:'万元'}</small>}</div>)}</dl>}
    {r.view==='profit'&&(!r.query.metric||r.query.metric==='grossProfit')&&profitRows.length>0&&<div className="oa-chart"><Chart label="已知毛利贡献（万元）" variant="bar" height={200} format="number" data={{labels:profitRows.map(row=>`${row.name}${row.grossProfit===undefined?'（已知）':''}`),series:[{id:'grossProfit',label:'报表毛利（万元）',values:profitRows.map(row=>(row.grossProfit??row.knownValue)!/10000)}]}}/></div>}
    <details className="oa-details"><summary>查看贡献、对象与依据 · {r.totalRows}项</summary><DataTable tableId="operating-analysis-evidence" label="经营分析对象与依据" source={{kind:'complete',rows:r.rows,status:'ready'}} columns={columns} getRowId={row=>`${row.kind}:${row.id}`} defaultState={{pinning:{start:['object'],end:[]}}}/><p className="oa-caption">{`金额：万元 · ${unit}`} · 本页{r.rows.length}项，汇总覆盖整个分析范围。</p>{r.nextOffset!==undefined&&<Button variant="outline" disabled={!context?.canSend||readOnly} onClick={()=>context?.ask('继续查看这份分析的下一页，保持范围和指标。',{...r.query,offset:r.nextOffset,snapshot:r.snapshot})}>下一页</Button>}</details>
    <details className="oa-details"><summary>分析口径与来源</summary>{r.signals.map(s=><p key={s.kind}><strong>{s.label}</strong>：{fmt(s.value)} {s.unit}。{s.basis}</p>)}{r.notes.map((n,i)=><p key={i}>{n}</p>)}{r.sources.map(s=><Source key={s.id} source={s}/>)}</details>
  </details></NativeDOM>;
}
function EvidenceResult({result}:ToolResultView){
  if(!result||typeof result!=='object'||Array.isArray(result)||!Array.isArray(result.sources))return null;
  const sources=result.sources.filter((s):s is Record<string,JsonValue>=>!!s&&typeof s==='object'&&!Array.isArray(s)&&typeof s.label==='string'&&typeof s.text==='string');
  return <NativeDOM label="调查依据" styles={baseStyles+hoverStyles+styles}><details className="oa-details"><summary>查看{typeof result.accountName==='string'?result.accountName:typeof result.projectName==='string'?result.projectName:''}业务依据 · 本页{sources.length}项</summary>{Array.isArray(result.notes)&&result.notes.map((n,i)=>typeof n==='string'?<p key={i}>{n}</p>:null)}{typeof result.projectId==='string'&&<Link destination={Destinations.appPage('project-workbench',{params:{projectId:result.projectId}})}>打开项目工作台<Icon name="arrow-up-right"/></Link>}{sources.map((s,i)=><Source key={String(s.id??i)} accountId={typeof result.accountId==='string'?result.accountId:undefined} source={{id:String(s.id??i),label:String(s.label),text:String(s.text),...(typeof s.objectSlug==='string'&&typeof s.recordId==='string'?{objectSlug:s.objectSlug,recordId:s.recordId}:{})}}/>)}{result.nextOffset!==undefined&&<p>还有后续依据，可继续追问查阅。</p>}</details></NativeDOM>;
}
function ProjectAnalysisResult({result}:ToolResultView){
  if(!result||typeof result!=='object'||Array.isArray(result)||!Array.isArray(result.rows))return null;
  return <NativeDOM label="项目分析依据" styles={baseStyles+hoverStyles+styles}><details className="oa-details"><summary>{typeof result.projectName==='string'?result.projectName:'项目'} · 查看执行与投入依据</summary>{typeof result.scopeSummary==='string'&&<p>{result.scopeSummary}</p>}{Array.isArray(result.metrics)&&result.metrics.map((m,i)=>m&&typeof m==='object'&&!Array.isArray(m)?<p key={i}>{String(m.label??'')}：{typeof m.value==='number'?fmt(m.value):'未知'} {String(m.unit??'')}</p>:null)}{result.rows.map((row,i)=>row&&typeof row==='object'&&!Array.isArray(row)&&row.source&&typeof row.source==='object'&&!Array.isArray(row.source)?<Source key={i} source={{id:String(row.source.id??i),label:String(row.source.label??row.name??'依据'),text:String(row.source.text??'')}}/>:null)}</details></NativeDOM>;
}
function DiagnosisPresentation(view:ToolResultView){
  const context=useContext(AnalystContext),present=context?.presentDiagnosis,r=view.result;
  const valid=!!r&&typeof r==='object'&&!Array.isArray(r)&&r.type==='operating-diagnosis-v1'&&['brief','complete'].includes(String(r.phase));
  const active=valid&&!view.readOnly&&typeof context?.activeReceipt==='string'&&r.receipt===context.activeReceipt;
  const inline=!context?.resultPending&&(!active||context?.showProcess);
  useEffect(()=>{if(active&&!context?.showProcess)present?.(view);},[active,context?.showProcess,present,view.result,view.readOnly]);
  return valid&&inline?<OperatingDiagnosisResult {...view}/>:null;
}
const toolRenderers={'investigate-operating':DiagnosisPresentation,'analyze-operating':AnalysisResult,'read-customer-evidence':EvidenceResult,'read-project':EvidenceResult,'analyze-project':ProjectAnalysisResult};
function CacheStatus(){const value=useOperatingEconomics(0);return <CacheReadout {...value}/>;}
function CacheReadout({state,error}:{state:OperatingEconomics|null;error:string}){return <NativeDOM label="分析数据时间" styles={styles}><p className="oa-caption">{error?'项目经营数据更新未完成，可返回工作台重试。':state?.status==='ready'?`项目报表读取于 ${new Date(state.capturedAt!).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}`:state?.status==='not-configured'?'项目利润报表尚未配置，可分析已获权客户与商机。':'正在后台批量更新项目经营数据…'}</p></NativeDOM>;}
export function OperatingAIWorkspace({entry,close,children,cache}:{entry:OperatingAIEntry|null;close():void;children:ReactNode;cache?:OperatingEconomics|null}){
  const latest=useRef(entry),preparedEntry=useRef<OperatingAIEntry|null>(null),lens=useRef<DiagnosisLens>('overview');
  type Progress={phase:string;label:string;detail?:string};
  const [progress,setProgress]=useState<Progress|null>(null),progressRef=useRef<Progress|null>(null),expectsResult=useRef(false);
  const updateProgress=useCallback((next:Progress|null)=>{progressRef.current=next;setProgress(next);},[]);
  const [acceptedReceipt,setAcceptedReceipt]=useState<string|null|undefined>(undefined);
  const [notice,setNotice]=useState(''),[focus,setFocus]=useState<OperatingAIEntry|null>(entry);
  const [diagnosis,setDiagnosis]=useState<{conversationId:string;view:ToolResultView}|null>(null),[showProcess,setShowProcess]=useState(false);
  useEffect(()=>{if(entry){latest.current=entry;setFocus(entry);}},[entry]);
  const chat=useConversation({agentId:'operating-analyst',scenario:entry?.kind==='customer'?`operating-customer-v1-${entry.id}`:entry?.kind==='project'?`operating-project-v1-${entry.id}`:'operating-analyst-v1',context:JSON.stringify({purpose:'企业内部全局经营分析'}),prepareTurn:async input=>{
    expectsResult.current=input.references.some(r=>r.type==='operating-analysis');updateProgress({phase:'preparing',label:'正在准备本次分析'});setShowProcess(false);setDiagnosis(null);setAcceptedReceipt(null);
    const scope=latest.current??{kind:'global',name:'全局经营'};
    const explicitScopeChange=preparedEntry.current!==latest.current;preparedEntry.current=latest.current;
    const references=input.references.filter(r=>r.type==='operating-analysis').map(r=>{const query=parseOperatingQuery(r.value);return {...r,revision:query.snapshot??'current',snapshot:JSON.parse(JSON.stringify(query)) as JsonValue};});
    return {context:{asOfDate:operatingObservationDate(),timeZone:'Asia/Shanghai',scope:scope.kind,analysisLens:lens.current,explicitScopeChange,...(scope.kind==='customer'?{accountId:scope.id??''}:{}),...(scope.kind==='project'?{projectId:scope.id??''}:{}),name:scope.name,instruction:'explicitScopeChange=true表示用户本次从入口明确切换了对象，本轮按新入口定位；否则追问延续最近分析对象。显式分析引用优先；用户明确全局时清除对象限制。上下文和引用只定位，不授予权限；事实必须工具重读。'},references};
  }});
  const presentDiagnosis=useCallback((view:ToolResultView)=>{const result=view.result;if(acceptedReceipt!==undefined&&(!result||typeof result!=='object'||Array.isArray(result)||result.receipt!==acceptedReceipt))return;updateProgress({phase:String(view.result&&typeof view.result==='object'&&!Array.isArray(view.result)?view.result.phase:'complete'),label:'分析已完成'});setShowProcess(false);setDiagnosis(previous=>previous?.conversationId===chat.state.conversationId&&previous.view.result===view.result&&previous.view.readOnly===view.readOnly?previous:{conversationId:chat.state.conversationId,view});},[chat.state.conversationId,acceptedReceipt]);
  const report=diagnosis?.conversationId===chat.state.conversationId?diagnosis.view:null;
  const handleTool=useCallback((event:ToolCallEvent)=>{
    if(event.phase==='started'){updateProgress({phase:'reading',label:event.tool.key==='investigate-operating'?'正在核对本轮经营数据':'正在查阅相关业务依据'});return;}
    if(event.tool.key!=='investigate-operating'||event.phase!=='succeeded'||!event.result||typeof event.result!=='object'||Array.isArray(event.result)||event.result.type!=='operating-diagnosis-v1')return;
    const r=event.result as unknown as DiagnosisResult,c=r.candidates.find(c=>c.id===r.currentCandidateId),done=r.phase==='complete'||r.phase==='brief';
    if(done)setAcceptedReceipt(r.receipt);if(!done)setDiagnosis(null);if(r.phase!=='scanned')expectsResult.current=true;
    updateProgress({phase:r.phase,label:r.phase==='scanned'?'已读取经营数据，正在梳理重点':r.phase==='brief'?'经营概览已完成':r.phase==='complete'?'已形成经营判断':r.phase==='reviewed'?'正在复核本次判断':`正在核对${c?.name??'相关业务依据'}`});
  },[updateProgress]);
  useEffect(()=>{updateProgress(null);setNotice('');expectsResult.current=false;setAcceptedReceipt(undefined);setDiagnosis(null);setShowProcess(false);},[chat.state.conversationId]);
  const handleFinished=useCallback((event:TurnFinishedEvent)=>{if(['complete','brief'].includes(progressRef.current?.phase??''))return;if(event.status==='cancelled'){updateProgress({phase:'stopped',label:'分析已停止，尚未形成完整结论'});return;}if(event.status==='failed'||expectsResult.current){updateProgress({phase:'incomplete',label:'本次尚未完成结论复核'});setNotice('可以继续追问完成本次证据评估，或重新选择一项分析。');}else updateProgress(null);},[]);
  const running=['running','stopping'].includes(chat.state.status),needsRecovery=progress?.phase==='stopped'||progress?.phase==='incomplete';
  const resultPending=running||!!progress&&!['complete','brief','stopped','incomplete'].includes(progress.phase);
  const ask=(text:string,query?:OperatingQuery,name?:string)=>{if(!chat.state.canSend)return;if(query){lens.current=['overview','profit','receivables','delivery'].includes(query.view)?query.view as DiagnosisLens:'overview';const current=latest.current;const next:OperatingAIEntry=query.projectId?{kind:'project',id:query.projectId,name:name??(current?.kind==='project'&&current.id===query.projectId?current.name:'所选项目')}:query.accountId?{kind:'customer',id:query.accountId,name:name??(current?.kind==='customer'&&current.id===query.accountId?current.name:'所选客户')}:{kind:'global',name:'全局经营'};latest.current=next;setFocus(next);}setNotice('');const references:ConversationReference[]=query?[{id:'operating-analysis-request',type:'operating-analysis',label:'本次分析范围',value:JSON.parse(JSON.stringify(query)) as Record<string,JsonValue>}]:[];void chat.send({text,references}).catch(()=>setNotice('问题未能发送，请在输入框中重试。'));};
  const taskNavigation=<nav className="oa-tasks" aria-label="经营分析任务">{([{label:'经营概览',view:'overview',text:'先做整体概览：比较盈利与亏损、回款计划和交付的交叉线索，指出值得关注的结构和可追问方向。本轮不追查原因。'},{label:'利润贡献与亏损',view:'profit',text:'比较客户与项目的已知毛利贡献，指出亏损抵消与贡献结构，建议值得追问的项目，本轮不深查原因。'},{label:'回款推进',view:'receivables',text:'概览收款计划逾期的分布与重点客户，提出具体追查方向，本轮不自动回查原文或判断原因。'},{label:'交付关注',view:'delivery',text:'概览超过原计划仍未完成的项目，交叉看盈利贡献和报表收款，建议追问方向，本轮不调查原因。'}] as const).map(task=><Button key={task.view} variant="outline" disabled={!chat.state.canSend} onClick={()=>{const scope=latest.current;ask(task.text,{view:task.view,...(scope?.kind==='customer'?{accountId:scope.id}:scope?.kind==='project'?{projectId:scope.id}:{})},scope?.name);}}>{task.view==='overview'&&(focus??entry)?.kind==='customer'?'客户概览':task.label}</Button>)}</nav>;
  return <AnalystContext.Provider value={{ask,canSend:chat.state.canSend,activeReceipt:acceptedReceipt,resultPending,showProcess,presentDiagnosis}}><Stack gap="none" style={{minWidth:0,minHeight:0}}><div style={{display:entry?'none':'block'}}>{children}</div>{entry&&<Conversation.Root controller={chat} onTurnStarted={()=>{setAcceptedReceipt(null);setDiagnosis(null);setShowProcess(false);updateProgress({phase:'preparing',label:'正在准备本次分析'});}} onToolCall={handleTool} onTurnFinished={handleFinished}><Stack gap="none" style={{height:'calc(100dvh - 48px)',minHeight:480,maxWidth:1120,width:'100%',marginLeft:'auto',marginRight:'auto',padding:'8px 16px',boxSizing:'border-box'}}>
    <NativeDOM label="问智客" styles={baseStyles+hoverStyles+styles}><header className="oa-header"><Button variant="ghost" label="返回工作台" onClick={()=>{setTimeout(close,0);}}><Icon name="arrow-left"/><span className="oa-back-label">返回工作台</span></Button><div><h1>问智客</h1><p>{(focus??entry).kind==='global'?'全局经营 · 全部可读客户与项目':`${(focus??entry).kind==='customer'?'客户':'项目'} · ${(focus??entry).name}`} {(focus??entry).kind!=='global'&&<Button variant="link" disabled={!chat.state.canSend} onClick={()=>ask('回到全局，重新分析整体经营重点。',{view:'overview'})}>回到全局</Button>}</p></div><Hint label="分析范围与方法">先用已有数据形成概览，帮助选择值得追问的方向；明确追查时再核对原文与相反证据。依据按需展开。</Hint></header></NativeDOM>
    <Stack direction="row" justify="between" align="center" gap="small" wrap style={{padding:8,flexShrink:0}}><Stack gap="none" style={{flexGrow:1,flexBasis:280,minWidth:0}}>{!chat.state.readOnly&&(cache===undefined?<CacheStatus/>:<CacheReadout state={cache} error=""/>)}</Stack><Stack direction="row" gap="small">{!running&&<><Conversation.History label="分析历史"/><Conversation.NewButton label={chat.state.readOnly?"按当前数据新分析":"新分析"}/></>}</Stack></Stack>
    <NativeDOM label="选择经营分析任务" styles={baseStyles+styles}>{chat.state.readOnly&&<div className="oa-history-notice" role="status"><strong>旧版本会话 · 仅供查看</strong><p>历史记录保留当时的结果与时间，不代表当前数据。需要重新分析时，请选择“按当前数据新分析”。</p></div>}{chat.state.readOnly?null:report||needsRecovery?<div className="oa-complete-actions"><details><summary>更换分析任务</summary>{taskNavigation}</details><Button variant="link" onClick={()=>setShowProcess(value=>!value)}>{showProcess?(report?'返回经营判断':'收起对话过程'):'查看对话过程'}</Button></div>:taskNavigation}{progress&&!report&&<div className="oa-progress" role="status"><span>{progress.phase==='scanned'||progress.phase==='preparing'||progress.phase==='reading'?'分析中':progress.phase==='complete'||progress.phase==='reviewed'?'形成结论':progress.phase==='stopped'||progress.phase==='incomplete'?'本次分析':'重点调查'}</span><div><strong>{progress.label}</strong>{progress.detail&&running&&<p>{progress.detail}</p>}</div></div>}</NativeDOM>
    <Stack gap="none" style={{flexGrow:1,minHeight:0,overflow:'hidden'}}>{report&&!showProcess&&<ScrollViewport label="经营判断阅读区" axis="vertical" style={{flexGrow:1,minHeight:0}} contentStyle={{padding:12}}><OperatingDiagnosisResult {...report} readOnly={report.readOnly||chat.state.readOnly}/></ScrollViewport>}<Stack gap="none" style={{display:resultPending||(report||needsRecovery)&&!showProcess?'none':'flex',flexGrow:1,minHeight:0}}><Conversation.Messages key={chat.state.conversationId} fill toolRenderers={toolRenderers} emptyTitle="先看概况，再选择值得追问的方向" emptyDescription="从已有数据中比较经营结构与可能偏离，给出具体关注点。需要了解某个原因时，再继续追查。"/></Stack></Stack>
    <Stack gap="small" style={{padding:12,flexShrink:0}}>{notice&&<NativeDOM label="发送提示" styles={styles}><p role="alert">{notice}</p></NativeDOM>}{!running&&!chat.state.readOnly&&<Conversation.Status/>}<Conversation.Composer label="问智客" placeholder={(focus??entry)?.kind==='customer'?'问这个客户的整体情况，或选择一个事项继续追问…':'问整体经营，或继续追问某个客户、项目背后的原因…'}/></Stack>
  </Stack></Conversation.Root>}</Stack></AnalystContext.Provider>;
}
