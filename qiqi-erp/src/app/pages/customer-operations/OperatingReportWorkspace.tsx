import React,{useRef,useState,useCallback,useEffect,useMemo,type ReactNode} from 'react';
import {Conversation,NativeDOM,Stack,useConversation,type ConversationErrorEvent,type ToolCallEvent,type ToolResultView,type TurnFinishedEvent,type JsonValue} from '@77-zhike/app-sdk/ui';
import {Button,Icon} from '../../native-ui.js';
import {operatingObservationDate} from '../../../shared/operating-analysis.js';
import {isReportMiniCard,type ReportMiniCard} from '../../../shared/operating-report.js';
import type {OperatingAIEntry} from './OperatingAIWorkspace.js';
import {OperatingReportCard,ReportCardResult} from './OperatingReportCard.js';
import {ReportIntroduction,ReportProgress,ReportFollowups,reportActivityLabels,type ReportActivity} from './OperatingReportSession.js';
import baseStyles from './manager-base.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import styles from './operating-report-workspace.css?inline';
export type OperatingReportEntry=OperatingAIEntry|{kind:'portfolio';id?:never;name:string};
const hiddenResult=()=>null;
const toolRenderers={'prepare-operating-report':hiddenResult,'drill-report-data':hiddenResult,'read-report-business':hiddenResult,'focus-report-topic':hiddenResult,'read-report-evidence':hiddenResult,'assess-report-topic':hiddenResult,'write-report-section':hiddenResult,'write-report-analysis':hiddenResult,'render-report-chart':hiddenResult,'render-report-table':hiddenResult,'render-operating-report':ReportCardResult};
function ReportDelivery({active,onDelivered,...view}:ToolResultView&{active:boolean;onDelivered(report:ReportMiniCard,toolCallId:string):void}){
 const report=isReportMiniCard(view.result)?view.result:null;
 useEffect(()=>{if(active&&report)onDelivered(report,view.toolCallId);},[active,report,onDelivered,view.toolCallId]);
 return report?null:<ReportCardResult {...view}/>;
}
const toolLabels:Record<string,string>={'prepare-operating-report':'正在计算经营结构与数据覆盖','drill-report-data':'正在下钻客户、项目与商机的经营数据','read-report-business':'正在核对客户与商机业务事实及原始依据','focus-report-topic':'正在确定重点核实问题','read-report-evidence':'正在查阅业务原文与后续证据','assess-report-topic':'正在评估业务条件与相反证据','write-report-section':'正在编写深入分析章节','write-report-analysis':'正在形成核心判断与决策建议','render-report-chart':'正在核对分析图表的数据','render-report-table':'正在整理分析明细','render-operating-report':'正在复核来源并保存完整报告'};
function reportRequirements(scope:OperatingReportEntry){
 return (scope.kind==='portfolio'?'项目工作台：prepare传profile=project-portfolio，交付项目组合专业报告，仅profit和delivery两章。联看盈利贡献、亏损拖累、资源投入、执行偏差、变更与项目收款；挑选关键项目读execution/changes/timesheets及相关客户事实，提出资源与结算选择。':scope.kind==='project'?'单项目专业报告：严格使用当前projectId，仅profit和delivery两章。结合收入成本毛利收款与ERP进度，调查execution、changes、timesheets和finance；具体说明里程碑偏差、投入或变更、结算前提及管理决策，避免只谈亏损口径。':scope.kind==='customer'?'单客户全生命周期经营报告：严格使用当前accountId，覆盖profit、receivables、delivery、pipeline。联看所有合作项目贡献、资金条件、交付投入与在谈商机，读取客户及商机业务事实和原文，形成具体的合作、资源和资金决策。':'')+'生成本范围的深度经营分析报告：量化盈利与亏损结构、回款计划、交付与后续合作，下钻关键客户、项目和商机，读取客户与商机业务事实、原文、后续进展及反证。交付核心判断、深入论证、条件式决策和分析依据，必要位置嵌入图表和精简明细。最后保存独立报告，对话仅返回可点击总结卡片。';
}
function reportRequest(scope:OperatingReportEntry|null){
 if(scope?.kind==='portfolio')return '请生成项目组合经营分析报告，重点分析盈利贡献、亏损拖累、交付偏差、资源投入与收款结算，给出决策建议和业务依据。';
 if(scope?.kind==='project')return `请为“${scope.name}”生成经营分析报告，结合收益、交付、变更、投入与收款，说明需要优先处理的问题、决策选择和业务依据。`;
 if(scope?.kind==='customer')return `请为“${scope.name}”生成客户经营分析报告，联看项目贡献、回款、交付和在谈商机，提出下一步经营建议并提供依据。`;
 return '请生成全局经营分析报告，联看客户与项目的盈利、回款、交付和后续合作，提出值得优先讨论的经营决策并提供依据。';
}
export function OperatingReportWorkspace({entry,close,children}:{entry:OperatingReportEntry|null;close():void;children:ReactNode}){
 const latest=useRef(entry);latest.current=entry;
 const [status,setStatus]=useState(''),[notice,setNotice]=useState('');
 const [delivered,setDelivered]=useState<ReportMiniCard|null>(null),[showConversation,setShowConversation]=useState(false);
 const [activities,setActivities]=useState<ReportActivity[]>([]);
 const historyRequested=useRef(false);
 const awaiting=useRef(false),succeeded=useRef(false);
 const acceptedCall=useRef<string|null|undefined>(undefined);
 const chat=useConversation({agentId:'operating-report-analyst',scenario:`operating-report-v1-${entry?.kind??'global'}-${entry?.id??'all'}`,context:JSON.stringify({purpose:'经营分析报告'}),prepareTurn:input=>{
  const scope=latest.current??{kind:'global',name:'全局经营'};
  setStatus('正在准备本次报告');setNotice('');succeeded.current=false;
  return {context:{purpose:'深度经营分析报告，充分下钻有价值的经营数据及客户、商机业务事实，交付核心判断、深入分析、决策建议和分析依据',scope:scope.kind,name:scope.name,...(input.text===reportRequest(scope)?{reportRequirements:reportRequirements(scope)}:{}),asOfDate:operatingObservationDate(),timeZone:'Asia/Shanghai',...(scope.kind==='customer'?{accountId:scope.id??''}:scope.kind==='project'?{projectId:scope.id??''}:scope.kind==='portfolio'?{profile:'project-portfolio'}:{}),instruction:'范围固定；资料引用不授予权限。完整报告由工具独立保存，对话只展示总结卡片；不要在对话复制报告正文、表格或调查原文。'},references:input.references.filter(r=>r.type==='operating-report-finding').map(r=>{
   const {reportId,candidateId}=r.value;if(typeof reportId!=='string'||!/^[a-f0-9-]{36}$/.test(reportId)||typeof candidateId!=='string'||candidateId.length>180)throw new Error('报告引用无效，请重新选择。');
   const value={reportId,candidateId};return {id:r.id,type:r.type,label:r.label,value,revision:reportId,snapshot:value as JsonValue};
  })};
 }});
 useEffect(()=>{setStatus('');setNotice('');setDelivered(null);setShowConversation(historyRequested.current);setActivities([]);acceptedCall.current=undefined;awaiting.current=false;succeeded.current=false;},[chat.state.conversationId]);
 const handleTool=useCallback((event:ToolCallEvent)=>{
  const label=reportActivityLabels[event.tool.key];
  const revision=event.tool.key==='render-operating-report'&&event.phase==='succeeded'&&event.result&&typeof event.result==='object'&&!Array.isArray(event.result)&&event.result.phase==='revision_required';
  if(label)setActivities(previous=>[...previous.filter(item=>item.key!==event.tool.key),{key:event.tool.key,label,phase:revision?'revision' as const:event.phase}].slice(-4));
  if(event.phase==='started'){awaiting.current=true;if(event.tool.key==='render-operating-report')acceptedCall.current=event.toolCallId;setStatus(toolLabels[event.tool.key]??'正在核对经营依据');return;}
  if(event.phase==='failed'||event.phase==='cancelled'){setStatus('本次查询未完成，正在等待本轮结果');return;}
  if(event.phase==='succeeded'&&event.tool.key==='render-operating-report'){
   if(isReportMiniCard(event.result)){succeeded.current=true;acceptedCall.current=event.toolCallId;setStatus('');setDelivered(event.result);setShowConversation(false);}
   else if(event.result&&typeof event.result==='object'&&!Array.isArray(event.result)&&event.result.phase==='revision_required')setStatus('正在补充报告分析');
   else{setStatus('本次结果未通过报告完整性校验');setNotice('尚未保存完整报告，可查看本轮结果后重试。');}
  }
 },[]);
 const handleFinished=useCallback((event:TurnFinishedEvent)=>{
  if(succeeded.current)return;
  setShowConversation(true);
  if(event.status==='cancelled'||event.status==='failed'||awaiting.current){setStatus('本次尚未形成完整报告');setNotice('可核对本轮结果后继续；草稿未发布为正式报告。');}else setStatus('');awaiting.current=false;
 },[]);
 const running=['preparing','running','stopping'].includes(chat.state.status);
 const captureReport=useCallback((report:ReportMiniCard,toolCallId:string)=>{if(acceptedCall.current===null||typeof acceptedCall.current==='string'&&acceptedCall.current!==toolCallId)return;setDelivered(previous=>previous?.artifactId===report.artifactId?previous:report);setShowConversation(false);},[]);
 const reportRenderers=useMemo(()=>({...toolRenderers,'render-operating-report':(view:ToolResultView)=><ReportDelivery {...view} active={!running} onDelivered={captureReport}/>}),[running,captureReport]);
 const handleStarted=useCallback(()=>{succeeded.current=false;awaiting.current=false;acceptedCall.current=null;setDelivered(null);setShowConversation(false);setActivities([]);setStatus('正在准备本次报告');setNotice('');},[]);
 const handleError=useCallback((event:ConversationErrorEvent)=>{setNotice(event.message||'本轮分析暂时无法继续，请查看状态后重试。');},[]);
 // 历史不重放实时回调；先记住查看意图，再接收宿主切换后的会话状态。
 const handleHistoryOpen=useCallback(()=>{historyRequested.current=true;setShowConversation(true);},[]);
 const handleNewReport=useCallback(()=>{historyRequested.current=false;setShowConversation(false);},[]);
 const prompt=useCallback((text:string)=>{if(chat.state.canSend)void chat.composer.setText(text).catch(()=>setNotice('问题未能填入输入区，请直接输入后发送。'));},[chat]);
 const send=()=>{if(chat.state.canSend)void chat.send({text:reportRequest(entry)}).catch(()=>{setNotice('发送未完成，请重试。');setStatus('');});};
 const scopeLabel=entry?.kind==='global'?'全局经营 · 全部可读客户与项目':entry?.kind==='portfolio'?'项目组合 · 全部可读项目':`${entry?.kind==='customer'?'客户':'项目'} · ${entry?.name??''}`;
 return <Stack gap="none" style={{minWidth:0,minHeight:0}}><div style={{display:entry?'none':'block'}}>{children}</div>{entry&&<Conversation.Root controller={chat}
  onTurnStarted={handleStarted}
  onToolCall={handleTool} onTurnFinished={handleFinished}
  onError={handleError}>
  <Stack gap="none" style={{height:'calc(100dvh - 48px)',minHeight:480,maxWidth:1000,width:'100%',marginLeft:'auto',marginRight:'auto',padding:'16px 20px',boxSizing:'border-box'}}>
   <Stack direction="row" gap="medium" align="center" justify="between" wrap style={{flexShrink:0,paddingBottom:8}}>
    <Stack gap="none" style={{flexGrow:1,flexBasis:400,minWidth:0}}><NativeDOM label="经营分析报告" styles={baseStyles+hoverStyles+styles}><header className="ors-header"><Button variant="ghost" label="返回工作台" onClick={()=>{setTimeout(close,0);}}><Icon name="arrow-left"/><span className="ors-back-label">返回工作台</span></Button><div><h1>经营分析报告</h1><p>{scopeLabel}</p></div></header></NativeDOM></Stack>
    <Stack direction="row" gap="small" align="center" style={{flexShrink:0}}><div onClick={handleHistoryOpen}><Conversation.History label="报告历史"/></div><div onClick={handleNewReport}><Conversation.NewButton label={chat.state.readOnly?'基于当前数据新建':'新报告'}/></div></Stack>
   </Stack>
   <NativeDOM label="报告分析范围" styles={baseStyles+hoverStyles+styles}><div className="ors-scopebar"><p><Icon name={chat.state.readOnly?'history':'database'}/>{chat.state.readOnly?'历史记录 · 保留生成时的数据与判断':entry.kind==='portfolio'||entry.kind==='project'?'项目经营数据 · 项目执行资料 · 客户业务依据':'ERP 经营数据 · 智客客户与商机 · 业务事实及原文'}</p><Button variant="ghost" onClick={()=>setShowConversation(value=>!value)}><Icon name={showConversation?'panel-top-close':'messages-square'}/>{showConversation?'返回报告':'查看分析对话'}</Button></div></NativeDOM>
   <Stack gap="none" style={{display:showConversation?'flex':'none',flexGrow:1,minHeight:0,overflow:'hidden',paddingTop:16}}><Conversation.Messages key={chat.state.conversationId} fill toolRenderers={reportRenderers} emptyTitle="分析对话" emptyDescription="本轮的提问、分析记录与报告结果将显示在这里。"/></Stack>
   {!showConversation&&<Stack gap="none" style={{flexGrow:delivered?0:1,minHeight:0,overflow:'auto',padding:delivered?'24px 0 0':'16px 0'}}>
    {delivered?<><OperatingReportCard report={delivered}/>{!chat.state.readOnly&&<ReportFollowups canSend={chat.state.canSend} onPrompt={prompt}/>}</>:running?<ReportProgress status={status} activities={activities} stopping={chat.state.status==='stopping'}/>:chat.state.readOnly||status||historyRequested.current?<NativeDOM label="报告记录说明" styles={baseStyles+hoverStyles+styles}><div className="ors-readonly"><strong>{status||'此记录尚无独立报告'}</strong><p>{chat.state.readOnly?'可查看分析对话。需要重新分析时，请选择“基于当前数据新建”。':'已返回的分析保留在对话中，可继续完成本轮报告。'}</p><Button variant="outline" onClick={()=>setShowConversation(true)}>查看分析对话<Icon name="arrow-right"/></Button></div></NativeDOM>:<ReportIntroduction entry={entry} canSend={chat.state.canSend} onGenerate={send} onPrompt={prompt}/>}
   </Stack>}
   <Stack gap="small" style={{padding:delivered&&!showConversation?'16px 0 8px':'12px 0 8px',flexShrink:0,maxWidth:960,width:'100%',marginLeft:'auto',marginRight:'auto'}}>
    {notice&&<NativeDOM label="报告提示" styles={baseStyles+hoverStyles+styles}><div className="ors-notice" role="alert"><Icon name="circle-alert"/><div>{status&&<strong>{status}</strong>}<p>{notice}</p>{chat.state.canSend&&<Button variant="link" onClick={()=>prompt('请保留本轮已读取的经营数据与业务依据，继续完成尚未交付的完整报告。')}>补充问题后继续分析<Icon name="arrow-right"/></Button>}</div></div></NativeDOM>}
    <Stack gap="none" style={{display:running?'none':'flex'}}><Conversation.Status/></Stack>
    <NativeDOM label="报告输入说明" styles={baseStyles+hoverStyles+styles}><div className="ors-composer-caption"><span>{chat.state.readOnly?'历史对话仅供查看':running?scopeLabel:delivered?'围绕这份报告，继续核对判断与依据':'补充关注问题，或直接生成完整报告'}</span>{delivered&&!chat.state.readOnly&&<Button variant="ghost" disabled={!chat.state.canSend} onClick={send}><Icon name="refresh-cw"/>重新分析当前数据</Button>}</div></NativeDOM>
    <Conversation.Composer label="继续分析" placeholder={delivered?'继续追问经营判断、具体项目或下一步选择…':'希望重点分析哪些经营问题？'} />
   </Stack>
  </Stack>
 </Conversation.Root>}</Stack>;
}
