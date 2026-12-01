import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {applyTreePatch,emptyTree} from '../../../integration-app-runtime/src/client-ui/index.js';
import {NativeDOMAdapter,NativeDOMElement} from '../../../front/apps/core/src/modules/integration/apps/extensions/components/NativeDOMAdapter';
import {PopoverAdapter} from '../../../front/apps/core/src/modules/integration/apps/extensions/components/PopoverAdapter';
import {ScrollViewportAdapter} from '../../../front/apps/core/src/modules/integration/apps/extensions/components/ScrollViewportAdapter';
import {DocumentEditorAdapter} from '../../../front/apps/core/src/modules/integration/apps/extensions/components/DocumentEditorAdapter';
import {SplitLayoutBase,SplitLayoutMain,SplitLayoutAside} from '../../../front/apps/core/src/components/ui/split-layout';
import {ConversationRoot} from '../../../front/apps/core/src/modules/integration/apps/conversation/ConversationRoot';
import {ConversationComposer} from '../../../front/apps/core/src/modules/integration/apps/conversation/ConversationComposer';
import {ConversationStatus,ConversationHistory,ConversationNewButton,ConversationStopButton} from '../../../front/apps/core/src/modules/integration/apps/conversation/ConversationControls';
import {SaviorServiceSDK} from '../../../front/packages/sdk/src/index';
import './preview-layout.css';
const actor=new URL(location.href).searchParams.get('actor')==='delivery'?'delivery':'sales';
const worker=new Worker(`./worker.js?actor=${actor}`,{type:'module'});let sequence=0;
const pending=new Map<number,{resolve(value:unknown):void;reject(error:Error):void}>();
function dispatch(callbackId:string,args:unknown[]) {return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});worker.postMessage({type:'dispatch',id,callbackId,args});});}
let currentTree=emptyTree();
const controllers=new Map<string,(value:unknown)=>Promise<unknown>>();
const previewOwner=new AbortController();
const previewView={dispatch,getSnapshot:()=>currentTree,
 registerConversationController:(bindingId:string,_nodeId:string,control:(value:unknown)=>Promise<unknown>)=>{controllers.set(bindingId,control);return()=>controllers.delete(bindingId);},
 conversation:{appId:'presales-local-preview',signal:previewOwner.signal,storagePrefix:'presales-new-local-preview',assertCurrent:()=>{},createSDK:()=>new SaviorServiceSDK({conversationTransport:{
  getConversationsPage:async()=>({items:[],limit:20,offset:0,has_more:false}),getConversationById:async()=>{throw new Error('离线预览没有历史会话');},
  prepareRun:async()=>{throw new Error('离线预览未连接模型；本次要求已保留。');},stopConversationRun:async()=>{},
 }})}};

worker.addEventListener('message',({data})=>{
  if(data.type==='conversation'){void Promise.resolve().then(()=>{const control=controllers.get(data.input.bindingId);if(!control)throw new Error('会话尚未就绪');return control(data.input);}).then(value=>worker.postMessage({type:'host-result',id:data.id,value}),error=>worker.postMessage({type:'host-result',id:data.id,error:error.message}));}
  if(data.type==='result'||data.type==='failure'){const item=pending.get(data.id);pending.delete(data.id);if(data.type==='failure')item?.reject(new Error(data.message));else item?.resolve(data.value);}
  if(data.type==='external'&&typeof data.url==='string')window.open(data.url,'_blank','noopener,noreferrer');
  if(data.type==='pdf'){
    try{
      if(!/^[A-Za-z0-9_-]{1,80}$/.test(data.input.documentRef))throw new Error('文档引用无效');
      const href=`/pdf/${data.input.documentRef}?actor=${actor}${data.input.action==='download'?'&download=1':''}`;
      if(data.input.action==='download'){const anchor=document.createElement('a');anchor.href=href;anchor.download='';anchor.click();worker.postMessage({type:'pdf-result',id:data.id,value:{status:'started'}});}
      else{const opened=window.open('about:blank','_blank');if(!opened)throw new Error('预览页未能打开');opened.opener=null;opened.location.replace(href);worker.postMessage({type:'pdf-result',id:data.id,value:{status:'opened'}});}
    }catch{worker.postMessage({type:'pdf-result',id:data.id,error:'本地PDF操作未完成'});}
  }
});
function Preview() {
  const [tree,setTree]=useState(emptyTree),[fault,setFault]=useState('');
  useEffect(()=>{
    const receive=({data}:MessageEvent)=>{if(data.type==='ui_patch')setTree(previous=>{currentTree=applyTreePatch(previous,data.patch);return currentTree;});if(data.type==='failure')setFault(data.message==='runtime_callback_expired'?'页面控件已更新，请重试刚才操作。':data.message);};
    worker.addEventListener('message',receive);worker.addEventListener('error',event=>setFault(event.message));worker.postMessage({type:'mount'});
    return()=>worker.removeEventListener('message',receive);
  },[]);
  function render(id:string):React.ReactNode {
    const node=tree.nodes[id];if(node.type==='TextValue')return node.props.text;
    if(node.type==='SplitLayout')return <SplitLayoutBase key={id} resizable={node.props.resizable===true} fillHeight={node.props.fillHeight===true} asideHidden={node.props.asideHidden===true} mainHidden={node.props.mainHidden===true}>{node.children.map(render)}</SplitLayoutBase>;
    if(node.type==='SplitLayoutMain')return <SplitLayoutMain key={id}>{node.children.map(render)}</SplitLayoutMain>;
    if(node.type==='SplitLayoutAside')return <SplitLayoutAside key={id}>{node.children.map(render)}</SplitLayoutAside>;
    if(node.type==='Stack')return <div key={id} style={{display:'flex',flexDirection:node.props.direction==='row'?'row':'column',flexWrap:node.props.wrap?'wrap':undefined,gap:12,minWidth:0,...(node.props.style as React.CSSProperties)}}>{node.children.map(render)}</div>;
    if(node.type==='ConversationRoot')return <ConversationRoot key={id} node={node} view={previewView as never}>{node.children.map(render)}</ConversationRoot>;
    if(node.type==='ConversationMessages')return <div key={id} className="preview-chat"><h2>{node.props.emptyTitle}</h2><p>{node.props.emptyDescription}</p><p>本地预览没有模型服务。工作会话与执行状态请在测试 App 中验证。</p></div>;
    if(node.type==='ConversationComposer')return <ConversationComposer key={id} node={node} view={previewView as never}/>;
    const controlComponents={ConversationStatus,ConversationHistory,ConversationNewButton,ConversationStopButton};
    if(node.type in controlComponents){const Component=controlComponents[node.type as keyof typeof controlComponents];return <Component key={id} node={node} view={previewView as never}/>;}
    if(node.type.startsWith('Conversation'))return null;
    const props={node,view:previewView,children:node.children.map(render)};
    if(node.type==='ScrollViewport')return <ScrollViewportAdapter key={id} {...props}/>;
    if(node.type==='Popover')return <PopoverAdapter key={id} {...props as never}/>;
    if(node.type==='DocumentEditor')return <DocumentEditorAdapter key={id} {...props}/>;
    if(node.type==='NativeDOM')return <NativeDOMAdapter key={id} {...props}/>;
    return <NativeDOMElement key={id} {...props}/>;
  }
  return <><aside className="preview-bar"><div><strong>本地交互预览</strong><span>真实 App Bundle · 模拟宿主、成员和文件服务 · 未连接模型或 CRM</span></div><label>演练成员<select value={actor} onChange={e=>location.assign(`/?actor=${e.target.value}`)}><option value="sales">销售顾问（模拟）</option><option value="delivery">实施顾问（模拟）</option></select></label></aside>{fault&&<p role="alert">{fault} <button onClick={()=>setFault('')}>收起提示</button></p>}{tree.roots.length?tree.roots.map(render):<p>正在载入顾问工作台…</p>}</>;
}
createRoot(document.getElementById('preview')!).render(<Preview/>);
