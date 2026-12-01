import assert from 'node:assert/strict';
import {guestRuntime} from './guest.mjs';
export async function workbenchGuest(fixture,params={opportunityId:'opp-1'},options={}){
 const runtime=await guestRuntime();let tree=runtime.emptyTree(),seq=0;const commands=[];
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),invokeHost:async(operation,input)=>{commands.push({operation,input});return null;},...options});
 const walk=n=>!n||n.props.hidden||n.props.style?.display==='none'?[]:[n,...n.children.flatMap(id=>walk(tree.nodes[id]))];
 const visible=()=>tree.roots.flatMap(id=>walk(tree.nodes[id])),label=id=>{const n=tree.nodes[id];return !n?'':n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
 const find=type=>visible().find(n=>n.type===type),button=name=>visible().find(n=>n.type==='button'&&(label(n.id)===name||n.props['aria-label']===name));
 const wait=async f=>{const end=Date.now()+6000;while(!f()){assert(Date.now()<end,'状态未出现：'+visible().filter(n=>n.props.role==='alert').map(n=>label(n.id)).join('；'));await new Promise(r=>setTimeout(r,10));}};
 const dispatch=(n,key,args=[])=>{assert(n?.props[key],`缺少回调 ${key}`);return guest.dispatch('workspace',n.props[key].callbackId,args,`workspace-${++seq}`);};
 const click=async name=>{if(['旧方案与 PDF','返回产物工作区','取回待审阅成果','导入最新保存版'].includes(name)){const menu=find('Popover');if(menu&&!menu.props.open)await dispatch(menu,'onOpenChange',[true]);}await wait(()=>button(name)&&!button(name).props.disabled);await dispatch(button(name),'onClick');};
 const field=async(name,value)=>{const control=walk(visible().find(n=>n.type==='label'&&label(n.id)===name)).find(n=>n.props.onChange);await dispatch(control,'onChange',[{target:{value}}]);};
 const event=(key,result,identity={conversationId:'test-chat',turnId:'test-turn',executionId:'test-run'})=>dispatch(find('ConversationRoot'),'onToolCall',[{...identity,eventId:`event-${++seq}`,toolCallId:`call-${seq}`,tool:{kind:'app',key,name:key},phase:'succeeded',result}]);
 const mount=()=>guest.mount('workspace','workbench',{params});mount();
 return {find,button,visible,label,wait,dispatch,click,field,event,commands,remount:()=>{guest.unmount('workspace');tree=runtime.emptyTree();mount();},dispose:()=>guest.unmount('workspace')};
}
