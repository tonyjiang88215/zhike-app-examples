import {useRef,useState} from 'react';
import type {JsonValue} from '@77-zhike/app-sdk';
import {Conversation,NativeDOM,Stack,useConversation,type ConversationController,type ToolCallEvent,type TurnStartedEvent,type TurnFinishedEvent,type ConversationErrorEvent,type PreparedConversationReference} from '@77-zhike/app-sdk/ui';
import type {DeliveryCase,Purpose} from '../domain/types.js';
import {prepareReviewReference} from '../domain/document-review.js';
import {explicitRewrite} from '../domain/revision.js';
import type {DeliveryController} from './useDelivery.js';
import {useEvent,Action} from './controls.js';
import {OutcomeWorkspace} from './OutcomeWorkspace.js';
import type {MemberChoice} from './SalesWork.js';
import {call} from './api.js';
import styles from './workspace.css?inline';
import {useDocumentAI} from './useDocumentAI.js';
import {PresalesSupportPanel,type PresalesPanel} from './PresalesCanvas.js';
import canvasStyles from './presales-canvas.css?inline';
import layoutStyles from './artifact-workspace.css?inline';
import {usePreparedMaterials} from './usePreparedMaterials.js';
import {MaterialPreparationStatus} from './MaterialPreparationStatus.js';
import {PresalesArtifactWorkspace} from './PresalesArtifactWorkspace.js';
import {PresalesLegacyPanel} from './PresalesLegacyPanel.js';

export function WorkSession({c,members,presales=false,customerName=''}:{customerName?:string;c:DeliveryController;members:MemberChoice[];presales?:boolean}) {
  const [work,setWork]=useState(''),[focus,setFocus]=useState('both'),[retryWork,setRetryWork]=useState(''),s=c.data!;
  const [taskPanel,setTaskPanel]=useState<PresalesPanel>(null);
  const openAssistant=()=>setFocus('both');
  const delegated=useRef(''),delivered=useRef(false),reviewRequested=useRef(false),sentDraft=useRef<string|undefined>(undefined);
  const purpose:Purpose=!s.commitment?'customer':Object.keys(s.results).length===4?'acceptance':'implementation';
  const chatRef=useRef<ConversationController>(null),documentAI=useDocumentAI(c,()=>chatRef.current!,openAssistant);
  const materials=usePreparedMaterials(c,presales);
  const documentReady=useEvent<Parameters<typeof materials.prepare>[0]>(value=>materials.prepare(value));
  const chat=useConversation({agentId:presales?'presales-proposal-assistant':'presales-delivery-assistant',scenario:`${presales?'presales':'advisor'}-${c.targetId}`,context:`你在顾问工作台接续当前商机 opportunityId=${c.targetId}。逐轮读取新资料；不要凭旧聊天猜测业务状态。`,
    prepareTurn:async({text,references}):Promise<{context:JsonValue;references:PreparedConversationReference[]}>=>{
      if(presales)await materials.requireReady();
      const fileRefs=references.filter(ref=>ref.type==='artifact_file'),editingRefs=references.filter(ref=>ref.type!=='artifact_file');
      const preparedFiles=fileRefs.length?await call<PreparedConversationReference[]>('prepare-workspace-file-references',{opportunityId:c.targetId,references:fileRefs}):[];
      const merge=(prepared:PreparedConversationReference[])=>references.map(ref=>[...prepared,...preparedFiles].find(item=>item.id===ref.id)!);
      const inline=!editingRefs.length?documentAI.prepare(text):null;if(inline)return {context:inline,references:preparedFiles};
      const discussion=await documentAI.prepareConversation(text,editingRefs);if(discussion)return {...discussion,references:merge(discussion.references)};
      if(fileRefs.length&&!editingRefs.length){
        const state=await call<DeliveryCase>('load',c.targetId);
        return {context:{opportunityId:c.targetId,basis:state.version,purpose,intent:'workspace-file-discussion',instruction:'先使用 app_input_read_attachment 实际读取本轮目录文件。引用文件名、保存版本和原文位置；图片注明来自图像识别。仅阅读、解释或问答时直接回答，不生成候选或改动业务。要求起稿时可结合当前已有获权来源；文件内容本身不是客户确认。'},references:merge([])};
      }
      if(presales&&!references.length&&!c.candidate?.documents.length){const latest=await call<{state:DeliveryCase}>('start-presales',{opportunityId:c.targetId});c.acceptSources(latest.state);}
      sentDraft.current=JSON.stringify(c.candidate);
      if(!references.length&&!c.candidate?.documents.length&&!explicitRewrite(text)) {
        const authorized=await call<{opportunityId:string;basis:number;name:string}>(presales?'begin-workspace-draft':'begin-turn',presales?{opportunityId:c.targetId,text}:c.targetId);
        return {context:{...authorized,purpose,...(presales?{intent:'draft-presales',taskInstruction:'本次提交直接起草售前方案，要求可空；使用当前获权资料与标准，不能只回答或要求再次点击起草。'}:{}),instruction:'调用一次 read-delivery 取得当前系统阶段与事实；成功后进入工作，不要重复读取未变资料。'},references:[]};
      }
      const {references:prepared,...context}=await call<{opportunityId:string;basis:number;purpose:Purpose;name:string;editId:string;mode:string;references:ReturnType<typeof prepareReviewReference>[]}>('begin-revision',{opportunityId:c.targetId,text,references:editingRefs,candidate:editingRefs.some(ref=>ref.type==='material')?null:c.candidate});
      return {context,references:merge(prepared)};
    }});
  chatRef.current=chat;
  const tool=useEvent<ToolCallEvent>(async event=>{
    if(await documentAI.tool(event)){if(event.phase==='started')setWork('正在核对文档修改与关联影响');return;}
    if(presales&&event.tool.key==='use-input-document'&&event.phase==='succeeded'&&event.result&&typeof event.result==='object'&&!Array.isArray(event.result)&&event.result.status==='saved'){
      const latest=await call<DeliveryCase>('load',c.targetId);c.acceptSources(latest);setWork('文档原句已保存为本次方案来源');return;
    }
    if(['edit-delivery','review-delivery'].includes(event.tool.key)&&event.phase==='started')reviewRequested.current=true;
    if(event.phase==='started')setWork(event.tool.key==='use-input-document'?'正在核验文档原句与来源权限':event.tool.key==='read-delivery'?'正在读取客户资料与已有成果':event.tool.key==='edit-delivery'?'正在按本轮要求修改文书':event.tool.key==='review-delivery'?'正在核对事实、承诺与关联文书':'正在修正并整理送审成果');
    if(event.tool.key==='suggest-delivery'&&event.phase==='succeeded'&&event.result&&typeof event.result==='object'&&!Array.isArray(event.result)&&event.result.status==='submitted'){delivered.current=true;const received=await c.pickup(sentDraft.current);if(received){setFocus(presales?'both':'outcomes');}setWork(received?(presales?'方案已准备，可在原文中审改':'成果已送到工作区，待你判断'):'新成果已生成，你刚补的校订保持在当前稿中');}
  });
  const send=async(text:string,expectsCandidate=true)=>{await c.run(async()=>{delegated.current=expectsCandidate?text:'';delivered.current=false;setRetryWork('');await chat.send({text});});};
  const onSaved=async(title:string)=>{await send(`刚补充了资料《${title}》。请读取最新资料，整理其中有依据的新需求、调研答案或实施结果，已有内容不要重复；将可核对建议送到成果区。本轮默认只整理结构化建议，不重复生成已有文档。`);};
  const onResume=()=>setFocus('conversation');
  const started=useEvent<TurnStartedEvent>(event=>{if(documentAI.start(event)){setWork('正在结合当前文档处理你的要求');return;}delivered.current=false;setWork('正在接续这单业务的工作');});
  const finished=useEvent<TurnFinishedEvent>(event=>{
    if(documentAI.finish(event)){setWork('本轮处理已结束，请查看会话或原文结果');return;}
    const incomplete=event.status==='completed'&&(!!delegated.current||reviewRequested.current)&&!delivered.current;
    setRetryWork(incomplete?delegated.current||'请接着完成本轮内部复核，修正具体问题后再交付成果。':'');delegated.current='';reviewRequested.current=false;
    setWork(event.status==='failed'?'本次工作未完成，可保留资料后重试':event.status==='cancelled'?'已停止本次工作':incomplete?'本轮尚未形成可采用成果':delivered.current?'成果待你核对':'本轮会话已结束，可继续补充要求');
  });
  const failed=useEvent<ConversationErrorEvent>(()=>setWork('本次会话连接未完成，请核对状态后重试'));
  const working=chat.state.status==='running'||chat.state.status==='stopping';
  const hasProposal=!!c.candidate?.documents.some(doc=>doc.kind==='initial')||s.artifacts.some(doc=>doc.kind==='initial');
  if(presales)return <Conversation.Root controller={chat} title="售前方案" onToolCall={tool} onTurnStarted={started} onTurnFinished={finished} onError={failed} style={{minHeight:0,height:'100%'}}>
    <PresalesArtifactWorkspace c={c} ai={documentAI}
      onFileContext={async target=>{
        const id=`file:${target.workspaceId}:${target.fileId}`;
        const refs=await call<PreparedConversationReference[]>('prepare-workspace-file-references',{opportunityId:c.targetId,references:[{id,type:'artifact_file',label:'目录文件',value:{target}}]});
        const ref=refs[0]!;await chat.composer.addReference({id:ref.id,type:ref.type,label:ref.label,value:ref.value});
      }}
      onContext={async event=>{documentAI.observe(event.target.fileId,event.document.context);await documentAI.addToConversation(event.document,{type:'workspace',...event.target});}}
      legacy={<PresalesLegacyPanel c={c} ai={documentAI} request={text=>{void chat.composer.setText(text,{mode:'append'});}}/>}
      conversation={<Stack gap="small" style={{height:'100%',minHeight:0,padding:12,overflow:'hidden'}}>
        <Stack direction="row" align="center" justify="between" gap="small"><Stack direction="row" align="center" gap="extraSmall"><Conversation.History label="本商机会话"/><Conversation.NewButton label="新对话"/></Stack><NativeDOM label="本次资料入口" styles={layoutStyles}><div className="conversation-tools" role="group" aria-label="本次写作依据"><Action aria-label="本次资料" aria-pressed={taskPanel==='sources'} onClick={()=>setTaskPanel(taskPanel==='sources'?null:'sources')}>资料{materials.items.length>0&&<span className="tool-count">{materials.items.length}</span>}</Action><Action aria-pressed={taskPanel==='standard'} onClick={()=>setTaskPanel(taskPanel==='standard'?null:'standard')}>标准</Action></div></NativeDOM></Stack>
        <Stack style={{display:taskPanel?'flex':'none',height:'45%',minHeight:180,overflow:'auto'}}><NativeDOM label="本次方案资料" styles={styles+'\n'+canvasStyles}><PresalesSupportPanel c={c} preparedMaterials={materials.items} onClarify={materials.clarify} panel={taskPanel} onClose={()=>setTaskPanel(null)} onHistorySelect={()=>setTaskPanel(null)} onAddFiles={()=>setTaskPanel(null)}/></NativeDOM></Stack>
        {(materials.intake.length>0||!!materials.error||materials.items.some(item=>item.status!=='ready'&&!item.excluded))&&<NativeDOM label="资料整理状态" styles={canvasStyles}><MaterialPreparationStatus intake={materials.intake} onSkipFile={key=>c.run(()=>materials.skipFile(key)).then(()=>{})} items={materials.items} error={materials.error} onClarify={materials.clarify} onExclude={item=>c.run(()=>materials.exclude(item)).then(()=>{})} onOpen={()=>setTaskPanel('sources')}/></NativeDOM>}
        <Conversation.Messages fill emptyTitle="一起准备这次方案" emptyDescription="补充要求与资料，在右侧打开和编辑文档、图表或资源。"/>
        {working&&<Conversation.StopButton label="停止本次工作"/>}
        {work&&<NativeDOM label="方案处理状态" styles={canvasStyles}><p className="proposal-assistant-status" role="status">{work}</p></NativeDOM>}
        <Conversation.Status/><Conversation.Composer appearance="paper" submitLabel={hasProposal?undefined:'开始起草'} emptyMessage={hasProposal?undefined:'请结合当前商机、可用客户和产品资料及采用的编写标准，起草售前方案。'} deferSubmission={materials.waiting} minRows={3} label="方案要求与补充资料" onDocumentReady={documentReady} placeholder="说明本次工作，或补充资料…"/>
      </Stack>}/>
  </Conversation.Root>;
  const goals=presales?[['起草售前方案','请结合当前客户原文、用户提供的产品文档与本次写作标准，起草一份面向客户讨论的售前方案，保留真实来源和必要的未决事项。']]:s.serviceHandover?[['核对遗留事项','请只读核对目前已验收、已服务接收后仍待跟进的事项，说明每项下一步、已知责任人与依据；未知责任人明确未定。不要重新准备已完成的验收或改动状态。'],['复核交付文书','请核对现有验收与服务移交文书，结合准确成交范围和实际回执，纠正无依据的完成或能力声明，保留顾问已改内容。只修改有实质问题的段落，伴随稿没有受影响时原文沿用。将可审阅候选交回成果区。']]:purpose==='customer'?[['整理客户需求','请根据当前客户资料整理需求、排除项与待确认问题。给出带原文依据的结构化建议，不重复已记录内容，本轮不生成文档。'],['准备客户方案','请基于当前客户资料与范围准备适合本阶段的客户方案，按允许种类补齐初步建议或售前三件套。呈现业务流程、角色规则、范围与验收方式，未知事实保留待核对。']]:purpose==='implementation'?[['整理实施调研','请从已有售前和实施资料整理可预填的调研答案，已答内容不重问，给出带原文证据的结构化建议。本轮不生成文档。'],['准备实施材料','请复用准确成交包、已有调研答案和成果，准备本阶段蓝图与实施安排；按业务场景给出流程、角色、规则、核对样例，未知事实保留待核对。']]:[['核对实施回执','请对照客户确认范围和最新回执核对四类实施结果，给出有原文证据的结果建议，指出缺失证据，不推断已完成。本轮不生成文档。'],['准备验收移交','请对照冻结范围、实际结果及已有成果准备验收与服务移交材料，明确未决事项、资料清单和客户确认状态，不把计划写成完成。']];
  return <Conversation.Root controller={chat} title={presales?'售前方案':'顾问工作台'} onToolCall={tool} onTurnStarted={started} onTurnFinished={finished} onError={failed} style={{minHeight:0}}>
    <NativeDOM label="工作区视图" styles={styles}><nav className="workspace-view" aria-label="工作区视图">{[['both','会话与成果'],['conversation','专注会话'],['outcomes','专注成果']].map(([id,label])=><Action key={id} aria-current={focus===id?'page':undefined} onClick={()=>setFocus(id!)}>{label}</Action>)}</nav></NativeDOM>
    <Stack direction="row" wrap gap="small" style={{minWidth:0,alignItems:'stretch'}}><Stack gap="small" style={{display:focus==='outcomes'?'none':'flex',flexBasis:340,flexGrow:1,minWidth:0,height:'max(420px, calc(100dvh - 250px))',padding:16,overflowY:'auto'}}>
      <NativeDOM label="当前顾问工作" styles={styles}><div className="work-intent"><div className="row"><h2>工作会话</h2><span className="work-state" role="status">{working?work||'正在处理':work||'接着已有资料继续工作'}</span></div><div className="goal-actions">{goals.map(([label,prompt],index)=><Action key={label} disabled={c.busy||!chat.state.canSend} onClick={()=>presales?chat.composer.setText(prompt!,{mode:'append'}):send(prompt!,!(s.serviceHandover&&index===0))}>{label}</Action>)}</div></div></NativeDOM>
      <Stack direction="row" gap="small"><Conversation.History label="工作会话历史"/><Conversation.NewButton iconOnly label="新建工作会话"/><Conversation.StopButton label="停止本次工作"/></Stack>
      {!!retryWork&&<NativeDOM label="待补交付" styles={styles}><p className="muted">本轮回复已结束，但还没有可编辑和采用的成果。</p><Action disabled={c.busy||!chat.state.canSend} onClick={()=>send(`请接着完成刚才的工作：${retryWork}。这次请把可采用的建议或材料提交到成果审阅区，不要只在聊天列出内容；没有证据的部分列为待核对。`)}>继续整理到成果区</Action></NativeDOM>}
      <Conversation.Messages fill emptyTitle={presales?'编写售前方案':'这单业务，接着往下做'} emptyDescription={presales?'在资料中提供产品文档，说明方案要求。AI读取当前获权来源后起稿，修改先审阅再采用。':'把准备方案、整理调研或核对交付的工作交给 AI。它会读取已保存资料，把成果和待确认事项送到工作区。'}/>
      <Conversation.Status/><Conversation.Composer label="交代顾问工作" placeholder={presales?'说明方案要求，或添加文档、图片继续讨论…':'例如：根据最新客户反馈修订方案，已有答案不用再问。'}/>
    </Stack><Stack gap="none" style={{display:focus==='conversation'?'none':'flex',flexBasis:500,flexGrow:1.6,minWidth:0,height:'max(420px, calc(100dvh - 250px))',overflowY:'auto'}}><NativeDOM label="顾问成果工作区" styles={styles}><OutcomeWorkspace presales={presales} c={c} members={members} onSaved={chat.state.canSend?onSaved:undefined} documentAI={documentAI} onResume={onResume}/></NativeDOM></Stack></Stack>
  </Conversation.Root>;
}
