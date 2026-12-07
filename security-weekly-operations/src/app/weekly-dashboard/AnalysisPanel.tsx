import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Conversation, NativeDOM, Stack, useConversation, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { analysisQuestions, analysisScenario, isWeeklyEvidence, type WeeklyEvidence } from '../../shared/analysis.js';
import styles from './dashboard.css?inline';
import type { DashboardState } from '../../shared/dashboard.js';
import { showDialog } from '@77-zhike/app-sdk/client';
import { isWeeklyBrief } from '../../shared/brief.js';
import { assessmentPrompt, isCrossDomainDiagnosis, isExecutiveAssessment } from '../../shared/assessment.js';
import { BriefReport } from './BriefReport.js';
import { AssessmentReport } from './AssessmentReport.js';

const EvidenceContext=createContext<(evidence:WeeklyEvidence)=>void>(()=>{});
const AnalysisActivityContext=createContext<()=>void>(()=>{});
function EvidenceCard(view:ToolResultView){
  const open=useContext(EvidenceContext), markStarted=useContext(AnalysisActivityContext), evidence=view.result;
  useEffect(()=>{if(isWeeklyEvidence(evidence))markStarted();},[view.toolCallId,markStarted]);
  if(!isWeeklyEvidence(evidence))return null;
  const summary=evidence.dataKind==='unavailable'?'暂无明细':evidence.dataKind==='demo'?'演示':`${evidence.totalRows} 条`;
  return <NativeDOM label="分析数据依据" styles=".analysis-source{font-size:12px;min-width:0}.analysis-source button{min-height:32px;height:auto;max-width:100%;padding:4px 0;text-align:left;white-space:normal;justify-content:flex-start;font-size:12px;font-weight:400;color:var(--muted-foreground)}"><div className="analysis-source">
    <Button size="small" variant="link" icon="file-text" onClick={()=>{setTimeout(()=>open(evidence),0);}}>{`${evidence.title} · ${summary} · 查看依据`}</Button>
  </div></NativeDOM>;

}
function ReportCard(view:ToolResultView){
  const [error,setError]=useState('');
  const markStarted=useContext(AnalysisActivityContext);
  const report=view.result;
  useEffect(()=>{if(isWeeklyBrief(report))markStarted();},[view.toolCallId,markStarted]);
  if(!isWeeklyBrief(report))return null;
  return <NativeDOM label="分析报告" styles=".analysis-report button{min-height:32px;height:auto;max-width:100%;padding:4px 0;text-align:left;white-space:normal;justify-content:flex-start;font-size:12px}.analysis-report p{font-size:12px;color:var(--muted-foreground)}"><div className="analysis-report"><Button size="small" variant="link" icon="file-text" onClick={()=>{
    setError('');void showDialog({title:report.title,size:'wide',Dialog:()=> <BriefReport report={report}/>}).catch(()=>setError('报告暂时无法打开，请重试。'));
  }}>{`${report.title} · 打开报告`}</Button>{error&&<p role="alert">{error}</p>}</div></NativeDOM>;
}
function DiagnosisCard(view:ToolResultView){
  const markStarted=useContext(AnalysisActivityContext);
  const diagnosis=view.result;
  useEffect(()=>{if(isCrossDomainDiagnosis(diagnosis))markStarted();},[view.toolCallId,markStarted]);
  if(!isCrossDomainDiagnosis(diagnosis))return null;
  const resonantCount=diagnosis.resonanceRows.filter(r=>r.riskDims>=2).length;
  return <NativeDOM label="跨维共振诊断依据" styles=".analysis-diag{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:8px;border:1px solid var(--border,#dce4ec);background:color-mix(in srgb,var(--primary,#0d9488) 6%,var(--popover,#ffffff));font-size:12px;line-height:1.45;color:var(--muted-foreground,#64748b)}.analysis-diag strong{color:var(--foreground,#0f172a);font-weight:600}"><div className="analysis-diag">
    <span><strong>跨维共振透视</strong> · {diagnosis.scope}{diagnosis.project?` / ${diagnosis.project}`:''} · {diagnosis.resonanceRows.length} 个对象（{resonantCount} 项多维共振）· {diagnosis.redlines.length} 条红线（已核定）</span>
  </div></NativeDOM>;
}
function AssessmentCard(view:ToolResultView){
  const [error,setError]=useState('');
  const markStarted=useContext(AnalysisActivityContext);
  const report=view.result;
  useEffect(()=>{if(isExecutiveAssessment(report))markStarted();},[view.toolCallId,markStarted]);
  if(!isExecutiveAssessment(report))return null;
  const resonantCount=report.resonanceRows.filter(r=>r.riskDims>=2).length;
  const openLabel=`${report.title} · 打开深度评估报告`;
  return <NativeDOM label="AI 经营深度评估报告" styles=".analysis-assess{display:grid;gap:6px;padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--primary,#0d9488) 32%,var(--border,#dce4ec));background:color-mix(in srgb,var(--primary,#0d9488) 7%,var(--popover,#ffffff))}.analysis-assess-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0;border:0;background:none;text-align:left;cursor:pointer;font:600 13px/1.45 var(--font-sans,sans-serif);color:var(--primary,#0d9488)}.analysis-assess-btn:hover{text-decoration:underline}.analysis-assess-meta{margin:0;font-size:11.5px;line-height:1.45;color:var(--muted-foreground,#64748b)}.analysis-assess-err{margin:0;font-size:12px;color:#e11d48}"><div className="analysis-assess">
    <button type="button" className="analysis-assess-btn" onClick={()=>{
      setError('');void showDialog({title:report.title,size:'wide',Dialog:()=> <AssessmentReport report={report}/>}).catch(()=>setError('评估报告暂时无法打开，请重试。'));
    }}>{openLabel}</button>
    <p className="analysis-assess-meta">{resonantCount} 项多维共振 · {report.redlines.length} 条红线 · {report.meetingAgenda.length} 项周会追问 · {report.actionRecommendations.length} 项行动建议</p>
    {error&&<p className="analysis-assess-err" role="alert">{error}</p>}
  </div></NativeDOM>;
}
const toolRenderers={'read-weekly-evidence':EvidenceCard,'create-weekly-brief':ReportCard,'read-cross-domain-diagnosis':DiagnosisCard,'create-executive-assessment':AssessmentCard};
type Props={state:DashboardState;weekStart?:string;periodLabel?:string;draft:{id:number;text:string}|null;openEvidence:(evidence:WeeklyEvidence)=>void;clearProject:()=>void;mobile:boolean;embedded?:boolean;backToData:()=>void;collapse:()=>void};

export function AnalysisPanel({state,weekStart,periodLabel,draft,openEvidence,clearProject,mobile,embedded=false,backToData,collapse}:Props){
  const displayPeriod=periodLabel||(state.week==='current'?'11/09–11/15':'11/02–11/08');
  const latest=useRef(state);latest.current=state;
  const latestWeekStart=useRef(weekStart);latestWeekStart.current=weekStart;
  const [notice,setNotice]=useState(''),[started,setStarted]=useState(false);
  const handled=useRef(0);
  const markStarted=useCallback(()=>setStarted(true),[]);
  const prepareTurn=useCallback(()=>{
    const current=latest.current;
    const ws=latestWeekStart.current||'';
    return {context:{scope:current.scope,week:current.week,...(ws?{weekStart:ws}:{}),tab:current.tab,project:current.selectedProject??'',signal:current.selectedSignal??'',
      instruction:'按当前范围和 weekStart 回答；调用 read-weekly-evidence、read-cross-domain-diagnosis、create-executive-assessment 或 create-weekly-brief 时务必透传 context 中的 weekStart（如有）；常规事实核对调用 read-weekly-evidence，跨板块深度经营体检先调用 read-cross-domain-diagnosis 再调用 create-executive-assessment；context 只定位，不是数据来源。'},references:[]};
  },[]);
  const chat=useConversation({agentId:'weekly-analyst',scenario:analysisScenario(state.scope,state.week),context:'周经营看板内的实时经营问答与分析。每轮按当前页面范围和所选周次（weekStart）调用工具读取最新依据。',prepareTurn});
  const questions=useMemo(()=>analysisQuestions(state),[state.scope,state.tab,state.selectedProject]);
  const assessmentLabel=state.selectedProject
    ?`对「${state.selectedProject}」做 360° 深度体检`
    :state.scope==='全公司'
      ?'生成老板周会 AI 深度体检'
      :`生成${state.scope} AI 深度评估`;
  useEffect(()=>{setStarted(false);setNotice('');},[chat.state.conversationId]);
  const send=useCallback((text:string)=>{
    if(!chat.state.canSend)return;
    setNotice('');setStarted(true);
    void chat.send({text}).catch(e=>{setStarted(false);setNotice(e instanceof Error?e.message:'问题未能发送，请重试。');});
  },[chat]);
  useEffect(()=>{
    if(!draft||handled.current===draft.id||!chat.state.canSend)return;
    handled.current=draft.id;
    void chat.composer.setText(draft.text,{mode:'replace'}).catch(()=>setNotice('未能填入问题，请直接在下方输入。'));
  },[draft,chat,chat.state.canSend]);
  return <EvidenceContext.Provider value={openEvidence}><AnalysisActivityContext.Provider value={markStarted}>
    <Conversation.Root controller={chat} title="经营分析" style={{height:'100%',minHeight:0}} onTurnStarted={()=>setStarted(true)} onError={e=>setNotice(e.message)}>
      <Stack gap="none" style={{height:'100%',minHeight:0}}>
        {embedded && !mobile ? (
          <Stack direction="row" align="center" justify="between" gap="small" style={{padding:'6px 12px',flexShrink:0}}>
            <Stack gap="none" style={{flexGrow:1,minWidth:0}}><NativeDOM label="经营分析范围" styles={styles}><div className="weekly-dashboard analysis-subbar"><span>{state.scope} · {displayPeriod}</span></div></NativeDOM></Stack>
            <Stack direction="row" align="center" gap="extraSmall" style={{flexShrink:0}}><Conversation.History label="历史对话"/><Conversation.NewButton label="新对话" iconOnly/></Stack>
          </Stack>
        ) : (
          <Stack direction="row" align="center" justify="between" gap="small" style={{padding:'10px 12px',flexShrink:0}}>
            <Stack direction="row" align="center" gap="small" style={{flexGrow:1,minWidth:0}}>
              {mobile&&<Button variant="ghost" icon="arrow-left" iconOnly label="返回看板" onClick={backToData}/>}
              <Stack gap="none" style={{flexGrow:1,minWidth:0}}><NativeDOM label="经营分析范围" styles={styles}><div className="weekly-dashboard analysis-heading"><h2>经营分析</h2><p>{state.scope} · {displayPeriod}</p></div></NativeDOM></Stack>
            </Stack>
            <Stack direction="row" align="center" gap="extraSmall" style={{flexShrink:0}}><Conversation.History label="历史对话"/><Conversation.NewButton label="新对话" iconOnly/>{!mobile&&<Button variant="ghost" icon="panel-right-close" iconOnly label="收起经营分析" onClick={collapse}/>}</Stack>
          </Stack>
        )}
        {state.selectedProject&&<NativeDOM label="当前分析项目" styles={styles}><div className="weekly-dashboard"><div className="analysis-project"><span>当前项目：{state.selectedProject}</span><Button variant="link" onClick={clearProject}>取消</Button></div></div></NativeDOM>}
        {!started&&<NativeDOM label="AI 深度经营评估入口" styles={styles}><div className="weekly-dashboard"><div className="analysis-assessment-cta">
          <button type="button" className="analysis-assessment-trigger" disabled={!chat.state.canSend} onClick={()=>{setTimeout(()=>send(assessmentPrompt(state)),0);}}>{assessmentLabel}</button>
          <p className="analysis-assessment-hint">拉通 7 维共振矩阵、客户回款敞口、红线与人工跟进，生成周会决策报告</p>
        </div></div></NativeDOM>}
        {!started&&<NativeDOM label="可以问的问题" styles={styles}><div className="weekly-dashboard"><div className="analysis-questions"><p>可以从这些问题开始</p>{questions.map(q=><button key={q} disabled={!chat.state.canSend} onClick={()=>{setTimeout(()=>send(q),0);}}>{q}</button>)}</div></div></NativeDOM>}
        <Stack gap="none" style={{flexGrow:1,minHeight:0,overflow:'hidden'}}><Conversation.Messages fill toolRenderers={toolRenderers} emptyTitle="点击问题开始分析" emptyDescription="也可以在下方输入，回答会附上依据。"/></Stack>
        <Stack gap="small" style={{padding:mobile?'8px 10px max(12px, env(safe-area-inset-bottom))':'8px 10px 12px',flexShrink:0}}>{notice&&<NativeDOM label="分析提示"><p role="alert">{notice}</p></NativeDOM>}<Conversation.Status/><Conversation.Composer label="经营分析提问" placeholder="问当前数据，继续追问原因和建议…"/></Stack>
      </Stack>
    </Conversation.Root>
  </AnalysisActivityContext.Provider></EvidenceContext.Provider>;
}

export function AnalysisEvidenceDetail({evidence}:{evidence:WeeklyEvidence}){
  return <><p className="detail-note">{evidence.source} · {evidence.scope}<br/>{evidence.period}{evidence.dataKind==='demo'?' · 演示补充':''}</p>
    <div className="detail-facts">{evidence.metrics.map(m=><div key={m.label}><label>{m.label}</label>{m.value}</div>)}</div>
    {!!evidence.rows.length&&<div className="table-wrap"><table><thead><tr>{evidence.columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{evidence.rows.map((row,i)=><tr key={i}>{row.map((value,j)=><td key={j}>{value}</td>)}</tr>)}</tbody></table></div>}
    <p className="detail-note">本次展示 {evidence.rows.length} 条，共 {evidence.totalRows} 条。{evidence.nextOffset>=0?'本页不是全部记录，可在对话中继续查询。':''}</p>
    {evidence.notes.map(note=><p className="detail-note" key={note}>{note}</p>)}
  </>;
}
