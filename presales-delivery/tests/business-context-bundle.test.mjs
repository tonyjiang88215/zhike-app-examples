import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {httpPlatform} from './helpers/http-platform.mjs';
import {businessContextFixture} from './helpers/business-context.mjs';
import {guestRuntime} from './helpers/guest.mjs';

const fixtureData=businessContextFixture(),host=httpPlatform(),original=globalThis.fetch;
host.globals();
globalThis.fetch=async(input,options={})=>{
  const url=new URL(input),path=url.pathname.replace(/^\/v1/,'')+url.search;
  const isSource=path.startsWith('/objects/')&&!path.includes('/files')&&!path.endsWith('/search')||path.startsWith('/notes/')||path.startsWith('/activities/');
  if(url.origin==='https://api-clm.77hub.com'&&isSource){
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-member');
    try{return Response.json(await fixtureData.request(path,options.method,typeof options.body==='string'?JSON.parse(options.body):options.body));}
    catch(error){if(error.status)return Response.json({code:'fixture_denied'},{status:error.status});throw error;}
  }
  return host.fetch(input,options);
};
const bundle=await buildFixture();
after(async()=>{globalThis.fetch=original;await bundle.dispose();});
const invoke=request=>bundle.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[request]});

test('FIT-PD-SRC-001：真实Server Bundle以当前成员读取资料，无App快照／文件／设置写入',async()=>{
  const before=structuredClone({setting:host.db.setting,files:[...host.db.files]});
  const result=await invoke({action:'context',payload:{opportunityId:'opp-1'}});
  assert.equal(result.notes.data.items[0].recordId,'note-1');assert.equal(result.account.data.recordId,'account-1');
  assert.equal((await invoke({action:'context-source',payload:{opportunityId:'opp-1',kind:'notes',recordId:'note-1'}})).content,fixtureData.data.notes['note-1'].content);
  assert((await invoke({action:'context',payload:{opportunityId:'opp-1',member:'other'}})).error);
  fixtureData.overrides.set('/objects/opportunities/records/opp-1',403);
  assert((await invoke({action:'context',payload:{opportunityId:'opp-1'}})).error);fixtureData.overrides.clear();
  assert.deepEqual({setting:host.db.setting,files:[...host.db.files]},before);fixtureData.assertReadOnly();
});

test('FIT-PD-SRC-001：真实Client Worker→资料→原文→分页→刷新，根撤权后清除内容',async()=>{
  const runtime=await guestRuntime();let tree=runtime.emptyTree();
  const guest=runtime.createGuestRuntime(bundle.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{
    currentUser:{workspaceMemberId:'sales',displayName:'销售顾问',primaryEmailAddress:null,avatarUrl:null},
    invokeServerFunction:(entryKey,args)=>bundle.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),
  });
  const descend=node=>!node||node.props.hidden?[]:[node,...node.children.flatMap(id=>descend(tree.nodes[id]))];
  const visible=()=>tree.roots.flatMap(id=>descend(tree.nodes[id]));
  const label=id=>{const n=tree.nodes[id];return !n?'':n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
  const wait=async p=>{const deadline=Date.now()+7000;while(!p()){if(Date.now()>deadline)assert.fail('资料交互未达到预期状态');await new Promise(r=>setTimeout(r,10));}};
  const click=async name=>{await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)===name&&!n.props.disabled));const node=visible().find(n=>n.type==='button'&&label(n.id)===name);await guest.dispatch('sources',node.props.onClick.callbackId,[],name);};
  fixtureData.data.pages.notes.nextCursor='signed:page/2';
  guest.mount('sources','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});
  try{
    await wait(()=>visible().some(n=>n.type==='TextValue'&&n.props.text==='需求沟通'));
    await click('需求沟通纪要');await wait(()=>visible().some(n=>n.type==='pre'&&label(n.id)===fixtureData.data.notes['note-1'].content));
    const raw=visible().find(n=>n.props['aria-label']==='业务资料原文');assert(raw);await click('关闭原文');
    await wait(()=>!visible().some(n=>n.props['aria-label']==='业务资料原文'));
    fixtureData.data.pages.notes.nextCursor=null;await click('读取下一页');
    await wait(()=>fixtureData.calls.filter(c=>c.path==='/objects/notes/records/query').at(-1).body.cursor==='signed:page/2');
    fixtureData.data.notes['note-1'].content='客户后来补充：本期不迁移历史凭证。';
    await click('刷新业务资料');await click('需求沟通纪要');await wait(()=>visible().some(n=>n.type==='pre'&&label(n.id)===fixtureData.data.notes['note-1'].content));
    fixtureData.overrides.set('/objects/opportunities/records/opp-1',403);await click('刷新业务资料');
    await wait(()=>visible().some(n=>n.props.role==='alert'));
    assert(!visible().some(n=>n.type==='pre'));assert(!visible().some(n=>n.type==='TextValue'&&n.props.text==='需求沟通纪要'));
    fixtureData.overrides.clear();await click('刷新业务资料');await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)==='需求沟通纪要'));
    let release,started;const waiting=new Promise(resolve=>{started=resolve;});
    fixtureData.overrides.set('/notes/note-1',async()=>{started();return new Promise(resolve=>{release=()=>resolve(fixtureData.data.notes['note-1']);});});
    await click('需求沟通纪要');await waiting;await click('返回工作列表');
    await wait(()=>!visible().some(n=>n.props['aria-label']==='当前商机业务资料'));
    release();await new Promise(resolve=>setTimeout(resolve,30));
    assert(!visible().some(n=>n.props['aria-label']==='业务资料原文'));
    assert.equal(host.db.files.size,0);assert.equal(host.db.setting.revision,0);fixtureData.assertReadOnly();
  }finally{guest.unmount('sources');fixtureData.overrides.clear();}
});

test('FIT-PD-SRC-001：已有业务稿读取后保持版本、正文附件、确认状态与设置不变',async()=>{
  const saved=await invoke({action:'save',payload:{opportunityId:'opp-1',basis:0,operationId:'context-baseline',command:{type:'practice'}}});
  assert.equal(saved.version,1);const before=structuredClone({setting:host.db.setting,extra:[...host.db.extraSettings],files:[...host.db.files]});
  const context=await invoke({action:'context',payload:{opportunityId:'opp-1'}});assert.equal(context.opportunity.revision,1);
  await invoke({action:'context-source',payload:{opportunityId:'opp-1',kind:'notes',recordId:'note-1'}});
  assert.deepEqual(await invoke({action:'load',payload:'opp-1'}),saved);
  assert.deepEqual({setting:host.db.setting,extra:[...host.db.extraSettings],files:[...host.db.files]},before);
});
