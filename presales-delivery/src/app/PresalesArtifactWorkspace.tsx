import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArtifactWorkspace,NativeDOM,Popover,Stack,type ArtifactWorkingChange} from '@77-zhike/app-sdk/ui';
import type {Workspace} from '../server/artifact-workspace.js';
import type {DeliveryController} from './useDelivery.js';
import type {DocumentAIController} from './useDocumentAI.js';
import {call,message} from './api.js';
import {Action} from './controls.js';
import styles from './workspace.css?inline';
import layoutStyles from './artifact-workspace.css?inline';
import {WorkspacePdfStatus} from './WorkspacePdfStatus.js';

/** 售前只组合业务会话与旧稿入口；多页签、文件编辑和资源IO复用公共组件。 */
export function PresalesArtifactWorkspace({c,ai,conversation,legacy,onContext,onFileContext}:{c:DeliveryController;ai:DocumentAIController;conversation:ReactNode;legacy:ReactNode;onContext:(event:import('@77-zhike/app-sdk/ui').ArtifactConversationContext)=>Promise<void>;onFileContext:(target:import('@77-zhike/app-sdk/ui').ArtifactFileTarget)=>Promise<void>}){
 const [workspace,setWorkspace]=useState<Workspace|null>(null),[old,setOld]=useState(false),[menu,setMenu]=useState(false),[error,setError]=useState('');
 const [proposal,setProposal]=useState<{initialDraft:ArtifactWorkingChange}|null>(null);
 const [editing,setEditing]=useState<import('@77-zhike/app-sdk/ui').ArtifactFileTarget|null>(null);
 const [targets,setTargets]=useState<Record<string,import('@77-zhike/app-sdk/ui').ArtifactFileTarget>>({});
 const [pdf,setPdf]=useState<import('@77-zhike/app-sdk/ui').ArtifactFileTarget|null>(null),[openFile,setOpenFile]=useState('');
 const active=useRef(true),epoch=useRef(-1),saved=c.data!.artifacts.filter(doc=>doc.kind==='initial').at(-1);
 useEffect(()=>{active.current=true;void call<Workspace>('artifact-workspace-open',c.targetId).then(value=>{if(active.current)setWorkspace(value);}).catch(cause=>{if(active.current)setError(message(cause));});return()=>{active.current=false;};},[c.targetId]);
 async function review(){
  if(!workspace||!c.candidate)return;
  try{const result=await call<{workspace:Workspace;initialDraft:ArtifactWorkingChange}>('artifact-workspace-stage',{opportunityId:c.targetId,workspaceId:workspace.workspaceId,candidate:c.candidate});if(active.current){setWorkspace(result.workspace);setProposal(result);setOld(false);}}
  catch(cause){if(active.current)setError(message(cause));}
 }
 useEffect(()=>{if(workspace&&c.candidate&&c.candidateEpoch>0&&epoch.current!==c.candidateEpoch){epoch.current=c.candidateEpoch;void review();}},[workspace?.workspaceId,c.candidateEpoch]);
 return <Stack gap="none" style={{height:'100%',minHeight:0}}>
  <Stack direction="row" align="center" gap="extraSmall" style={{padding:8,minHeight:40}}>
   <p title={c.data!.name} style={{margin:0,minWidth:0,maxWidth:'65ch',whiteSpace:'nowrap',overflow:'hidden',fontSize:13,fontWeight:550}}>{c.data!.name}</p>
   <Popover open={menu} onOpenChange={setMenu} label="工作区更多操作" icon="ellipsis"><NativeDOM label="工作区更多操作菜单" styles={layoutStyles}><div className="workspace-menu">
    <Action retire aria-label={old?'返回产物工作区':'旧方案与 PDF'} onClick={()=>{setMenu(false);setOld(!old);}}>{old?'返回产物工作区':'旧方案与 PDF'}</Action>
    {workspace&&!proposal&&<Action aria-label="取回待审阅成果" disabled={c.busy||!workspace.canWrite} onClick={async()=>{setError('');const received=await c.pickup();setMenu(false);if(received===false)setError('当前没有待审阅的新稿。');}}>取回待审阅成果</Action>}
    {saved&&workspace&&<Action aria-label="导入最新保存版" disabled={c.busy||!workspace.canWrite} onClick={async()=>{await c.run(async()=>{const value=await call<Workspace>('artifact-workspace-import',{opportunityId:c.targetId,workspaceId:workspace.workspaceId,artifactId:saved.id});setWorkspace(value);setOld(false);});setMenu(false);}}>导入最新保存版</Action>}
   </div></NativeDOM></Popover>
  </Stack>
  {(error||c.fault)&&<NativeDOM label="工作区提示" styles={layoutStyles}><p role="alert" className="workspace-notice">{error||c.fault}</p></NativeDOM>}
  <Stack gap="none" style={{display:old?'flex':'none',height:'100%',minHeight:0}}>{old?legacy:null}</Stack>
  {pdf&&<NativeDOM label="产物PDF状态" styles={styles}><WorkspacePdfStatus opportunityId={c.targetId} target={pdf} onReady={(value,fileId)=>{setWorkspace(value);setOpenFile(fileId);setPdf(null);}}/></NativeDOM>}
  <Stack gap="none" style={{display:old?'none':'flex',height:'100%',minHeight:0}}>{workspace?<ArtifactWorkspace workspaceId={workspace.workspaceId} label="售前产物" revision={workspace.revision} openFileId={openFile||undefined} onExport={async target=>{await call('artifact-pdf-create',{opportunityId:c.targetId,target});setPdf(target);}} initialDraft={proposal?.initialDraft} aiRequest={(editing&&ai.requests[editing.fileId]?{target:editing,request:ai.requests[editing.fileId]!}:undefined)} aiResponse={(editing&&ai.responses[editing.fileId]?{target:editing,response:ai.responses[editing.fileId]!}:undefined)}
    annotations={Object.values(targets).flatMap(target=>ai.annotations(target.fileId).map(annotation=>({target,annotation})))}
    onRemoveAnnotation={event=>ai.removeAnnotation({documentId:event.target.fileId,requestId:event.requestId})}
    onAddFileToConversation={onFileContext}
    onAddToConversation={async event=>{setEditing(event.target);setTargets(current=>({...current,[event.target.fileId]:event.target}));await onContext(event);}} onSaved={event=>{setWorkspace(current=>current?{...current,revision:event.revision}:current);}}
    onChange={event=>{ai.observe(event.target.fileId,event.value);if(proposal&&event.target.fileId===proposal.initialDraft.target.fileId){setProposal(null);c.setCandidate(null);}}}>{conversation}</ArtifactWorkspace>:<><NativeDOM label="打开产物目录" styles={styles}><p role="status">{error?'产物目录未打开，请刷新重试。':'正在打开产物目录…'}</p></NativeDOM></>}</Stack>
 </Stack>;
}
