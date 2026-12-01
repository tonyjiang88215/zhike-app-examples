import React, { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { Button as HostButton, Conversation, NativeDOM, ScrollViewport, SplitLayout, Stack, useConversation, type ConversationReference, type ToolResultView, type ToolCallEvent, type TurnFinishedEvent, type JsonValue } from '@77-zhike/app-sdk/ui';
import {Hint} from '../../workbench-ui.js';
import hoverStyles from '../../workbench-ui.css?inline';
import refinementStyles from './project-refinement.css?inline';
import { Button, Icon } from '../../native-ui.js';
import type { ProjectReviewScope } from '../../../shared/project-review.js';
import type { ProjectWorkbench } from '../../../shared/project-workbench.js';
import type { ProjectAnalysisInput } from '../../../shared/project-analysis.js';
import {OperatingDiagnosisResult} from '../customer-operations/OperatingDiagnosisResult.js';
import {AnalystContext} from '../customer-operations/operating-analyst-context.js';
import {parseOperatingQuery,type OperatingQuery} from '../../../shared/operating-analysis.js';
import { prepareProjectReferences, projectAnalysisRequest, projectSourceReference, projectChatSources } from '../../../shared/project-chat.js';
import { reviewDraftRevision } from '../../../shared/project-assistant.js';
import { ProjectAIContext, projectToolRenderers } from './ProjectAIResults.js';
import { ProjectAIReferences } from './ProjectAIReferences.js';
import baseStyles from './project-workbench.css?inline';
import styles from './project-ai.css?inline';

export type ProjectAIEntry = { focus: string; sequence: number; question?:string };
const defer = (action: () => void) => { setTimeout(action, 0); };
function projectScenario(id: string) { return `project-chat-v2-${reviewDraftRevision({ title: id, sections: [] }).slice(6)}`; }

export function ProjectAIWorkspace({ value, scope, entry, close, inspect, children }: {
  value: ProjectWorkbench; scope: ProjectReviewScope; entry: ProjectAIEntry | null; close(): void; inspect(id: string): void; children: ReactNode;
}) {
  const [notice, setNotice] = useState(''),[compact,setCompact]=useState(false);
  const [acceptedReceipt,setAcceptedReceipt]=useState<string|null|undefined>(undefined);
  const [progress,setProgress]=useState<string|null>(null),[showProcess,setShowProcess]=useState(false);
  const [diagnosis,setDiagnosis]=useState<{conversationId:string;view:ToolResultView}|null>(null),completed=useRef(false),expectsDiagnosis=useRef(false);

  const latest = useRef({ value, scope }); latest.current = { value, scope };
  const appliedEntry = useRef<ProjectAIEntry | null>(null);
  const chat = useConversation({
    agentId: 'project-assistant', scenario: projectScenario(value.project.id),
    context: JSON.stringify({ projectId: value.project.id, projectName: value.project.name, purpose: '企业内部项目执行与投入管理' }),
    prepareTurn: async input => {
      setAcceptedReceipt(null);completed.current=false;expectsDiagnosis.current=false;setProgress('正在准备本次分析');setDiagnosis(null);setShowProcess(false);
      const { value: v, scope: s } = latest.current;
      const references = prepareProjectReferences(v, input.references);
      const owners = v.tasks.status === 'ready' ? [...new Map(v.tasks.data.flatMap(t => t.assignees).map(p => [p.id, p])).values()].slice(0, 100) : [];
      return { context: { projectId: v.project.id, projectName: v.project.name, stage: s.stage, period: s.period, asOfDate: v.asOfDate, owners, instruction: '页面阶段与期间仅是新话题默认。追问按最近讨论，旧结果引用是显式范围；资料引用只提供定位符，事实必须由工具重读。用户本句明确改口优先于默认和引用。' }, references };
    },
  });
  const presentDiagnosis=useCallback((view:ToolResultView)=>{const result=view.result;if(acceptedReceipt!==undefined&&(!result||typeof result!=='object'||Array.isArray(result)||result.receipt!==acceptedReceipt))return;completed.current=true;setProgress(null);setShowProcess(false);setDiagnosis(previous=>previous?.conversationId===chat.state.conversationId&&previous.view.result===view.result&&previous.view.readOnly===view.readOnly?previous:{conversationId:chat.state.conversationId,view});},[chat.state.conversationId,acceptedReceipt]);
  const report=diagnosis?.conversationId===chat.state.conversationId?diagnosis.view:null;
  useEffect(()=>{setProgress(null);setNotice('');completed.current=false;setAcceptedReceipt(undefined);setDiagnosis(null);setShowProcess(false);},[chat.state.conversationId]);
  const handleTool=useCallback((event:ToolCallEvent)=>{
    if(event.phase==='started'){setProgress(event.tool.key==='investigate-operating'?'正在核对项目经营数据':event.tool.key==='analyze-project'?'正在比较项目执行与投入':'正在查阅项目依据');return;}
    if(event.phase==='succeeded'){
      const r=event.result;if(r&&typeof r==='object'&&!Array.isArray(r)&&r.projectId===value.project.id&&r.type==='operating-diagnosis-v1'){
        if(r.phase!=='scanned')expectsDiagnosis.current=true;completed.current=['brief','complete'].includes(String(r.phase));if(completed.current)setAcceptedReceipt(String(r.receipt));setProgress(completed.current?null:r.phase==='scanned'?'已读取经营数据，正在梳理重点':'正在核对具体事项与依据');
      }else setProgress('已读取相关数据，正在整理回答');
    }
  },[value.project.id]);
  const handleFinished=useCallback((event:TurnFinishedEvent)=>{
    if(event.status==='cancelled'){setProgress('分析已停止，可以调整问题后继续');return;}
    if(event.status==='failed'){setProgress('本次分析未完成，请稍后重新发送');return;}
    setProgress(expectsDiagnosis.current&&!completed.current?'本次分析未完成结论复核，可以继续核对或重新提问':null);
  },[]);
  const choose = async (id: string) => {
    if (!chat.state.canSend) return;
    setNotice('');
    try { await chat.composer.addReference(projectSourceReference(latest.current.value, id)); }
    catch { setNotice('资料引用未能加入，请重新选择当前项目的可读资料。'); throw new Error('project_chat_reference_changed'); }
  };
  useEffect(() => {
    if (entry && chat.state.canSend && appliedEntry.current !== entry) {
      appliedEntry.current = entry;
      if(entry.focus)void choose(entry.focus).catch(() => {});
      if(entry.question)void chat.composer.setText(entry.question).catch(()=>setNotice('追问未能预填，请在下方输入。'));
    }
  }, [entry, chat.state.canSend]);
  const ask = async (text: string, request?: ProjectAnalysisInput) => {
    if (!chat.state.canSend) return;
    setNotice('');
    const references: ConversationReference[] = request ? [{ id: 'project-analysis-request', type: 'project-analysis', label: '沿用这份结果的范围', value: JSON.parse(JSON.stringify(projectAnalysisRequest(request))) as Record<string, JsonValue> }] : [];
    try { await chat.send({ text, references }); }
    catch { setNotice('这条问题未能发送，输入仍可在下方继续编辑，请重试。'); }
  };
  const askOperating=(text:string,query?:OperatingQuery)=>{if(!chat.state.canSend)return;try{const q=parseOperatingQuery(query??{view:'profit',projectId:value.project.id});if(q.projectId!==value.project.id||q.accountId)throw new Error('project_chat_reference_changed');const snapshot=JSON.parse(JSON.stringify(q));void chat.send({text,references:[{id:'operating-analysis-request',type:'operating-analysis',label:'当前项目经营范围',value:snapshot}]}).catch(()=>setNotice('问题未能发送，请在输入框重试。'));}catch{setNotice('该分析不属于当前项目，请重新选择当前项目资料。');}};
  const running = chat.state.status === 'running' || chat.state.status === 'stopping',needsRecovery=progress?.includes('未完成')||progress?.startsWith('分析已停止');
  const resultPending=running||progress!==null&&!needsRecovery;
  return <ProjectAIContext.Provider value={{ projectId: value.project.id, canSend: chat.state.canSend, ask, inspect, sourceIds: ['project', ...projectChatSources(value).map(item => item.id)] }}>
    <AnalystContext.Provider value={{ask:askOperating,canSend:chat.state.canSend,projectId:value.project.id,activeReceipt:acceptedReceipt,resultPending,showProcess,presentDiagnosis}}><Conversation.Root controller={chat} onTurnStarted={()=>{setAcceptedReceipt(null);completed.current=false;setDiagnosis(null);setShowProcess(false);setProgress('正在准备本次分析');}} onToolCall={handleTool} onTurnFinished={handleFinished}>
      <ScrollViewport label="项目与分析工作区" axis="vertical" style={{height:'calc(100dvh - 48px)',minWidth:0,minHeight:480}} onViewportChange={snapshot=>{if(snapshot.clientWidth>0)setCompact(snapshot.clientWidth<960);}}>
      <SplitLayout resizable fillHeight={!compact} asideHidden={!entry} persistenceKey="project-workbench-assistant">
        <SplitLayout.Main><div style={{display:compact&&entry?'none':'block'}}>{children}</div></SplitLayout.Main>
        <SplitLayout.Aside><Stack gap="none" style={{ height: compact?'calc(100dvh - 48px)':'100%', minHeight: 0, minWidth: 0, overflow: 'hidden', boxSizing: 'border-box', backgroundColor: 'var(--background)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)' }}>
          <Stack direction="row" gap="small" align="center" justify="between" style={{ padding: '12px 16px', flexShrink: 0, flexWrap: 'wrap' }}>
            <Stack gap="none" style={{ flexGrow: 1, flexBasis: 140, minWidth: 140 }}><NativeDOM label="问智客" styles={styles+refinementStyles+hoverStyles}><div className="pw-ai-heading"><h2 className="pw-ai-chat-title"><Icon name="sparkles" />问智客</h2><Hint label="调整助手宽度">拖动左侧分隔线调整宽度；聚焦分隔线后也可用方向键调整。</Hint></div></NativeDOM></Stack>
            <Stack direction="row" gap="extraSmall" align="center" style={{ flexShrink: 0 }}>{!running&&<><Conversation.History label="对话历史" /><Conversation.NewButton label={chat.state.readOnly?"按当前数据新分析":"新对话"} iconOnly={!chat.state.readOnly} /></>}<HostButton variant="ghost" label="收起问智客" icon="x" onClick={() => defer(close)} /></Stack>
          </Stack>
          <NativeDOM label="当前项目" styles={baseStyles + styles+refinementStyles+hoverStyles}><div className="pw-ai-context"><span>当前项目</span><div title={value.project.name}><Button key={entry?.sequence ?? 0} autoFocus={Boolean(entry)} label={`查看当前项目：${value.project.name}`} variant="link" onClick={() => defer(close)}>{value.project.name}</Button></div></div></NativeDOM>
          <NativeDOM label="项目分析状态" styles={baseStyles+styles+refinementStyles+hoverStyles}><div className="pw-ai-reading-state">{chat.state.readOnly&&<div className="pw-ai-history-notice" role="status"><strong>旧版本会话 · 仅供查看</strong><p>历史回答不代表当前数据。请在上方选择“按当前数据新分析”继续。</p></div>}{(report||needsRecovery)&&!running&&<Button variant="link" onClick={()=>setShowProcess(v=>!v)}>{showProcess?(report?'返回项目判断':'收起对话过程'):'查看对话过程'}</Button>}{progress&&<p role="status">{progress}</p>}</div></NativeDOM>
          <Stack gap="none" style={{ flexGrow: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>{report&&!showProcess&&<ScrollViewport label="项目判断阅读区" axis="vertical" style={{flexGrow:1,minHeight:0}} contentStyle={{padding:16}}><OperatingDiagnosisResult {...report} readOnly={report.readOnly||chat.state.readOnly}/></ScrollViewport>}<Stack gap="none" style={{display:resultPending||(report||needsRecovery)&&!showProcess?'none':'flex',flexGrow:1,minHeight:0}}><Conversation.Messages key={chat.state.conversationId} fill toolRenderers={projectToolRenderers} emptyTitle="先了解这个项目，再按需追查" emptyDescription={'可以从这些问题开始：\n这个项目整体怎么样？\n收入、成本和毛利是多少？\n交付进展或投入有哪些值得关注？'} /></Stack></Stack>
          <Stack gap="small" style={{ padding: '8px 12px', flexShrink: 0, minWidth: 0 }}>
            <NativeDOM label="项目对话提示" styles={baseStyles + styles+refinementStyles+hoverStyles}>
              {notice && <p className="pw-ai-notice" role="alert">{notice}</p>}
            </NativeDOM>
            <ProjectAIReferences value={value} canSend={chat.state.canSend} choose={choose} />
            {!running&&!chat.state.readOnly&&<Conversation.Status />}<Conversation.Composer label="询问当前项目" placeholder="问问这个项目，或接着追问…" />
          </Stack>
        </Stack></SplitLayout.Aside>
      </SplitLayout></ScrollViewport>
    </Conversation.Root></AnalystContext.Provider>
  </ProjectAIContext.Provider>;
}
