import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {guestRuntime} from './helpers/guest.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();
const materials=[
 {preparationId:'prepared-company',attachmentId:'uploaded-company',fileName:'产品能力.md',role:'company',text:'# 产品能力\n\n我方产品支持员工填报、经理审核。不承诺自动汇总或财务接口。'},
 {preparationId:'prepared-customer',attachmentId:'uploaded-customer',fileName:'需求纪要.md',role:'customer',text:'# 沟通纪要\n\n讨论6个项目约24人试点，范围未确认。经理审核后运营核对完整性；培训日期双方确认。'},
 {preparationId:'prepared-standard',attachmentId:'uploaded-standard',fileName:'完整标准.md',role:'standard',text:'# 完整标准\n\n## 摘要\n\n说明目标。\n\n## 总体方案\n\n说明流程。\n\n## 范围与推进\n\n保留条件与未决项。'},
].map(value=>({...value,sha256:'a'.repeat(64),revisionId:'parsed-v1',status:'ready',description:'本轮模拟资料',purposeHint:'auto',summary:'整理摘要，不作为事实正文',question:null,
 analysis:{role:value.role,summary:'整理摘要',question:null,blocks:[{ordinal:1,role:value.role,meaning:value.role==='company'?'capability':value.role==='standard'?'reference':'discussion',summary:'保留原文条件'}]},
 segments:[{ordinal:1,location:{lineStart:1,lineEnd:10},text:value.text}]}));
const history=new Map(),corrections=[];let denied=false;
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input);
 if(url.pathname==='/v1/input-material-preparations'){
  if(options.method==='POST'){const body=JSON.parse(options.body);corrections.push(body);const old=materials.find(item=>item.attachmentId===body.attachmentId),role=body.purposeHint;const next={...structuredClone(old),preparationId:`corrected-${corrections.length}`,purposeHint:role,analysis:{...old.analysis,role,blocks:old.analysis.blocks.map(block=>({...block,role}))}};materials.unshift(next);return Response.json(next);}
  for(const item of materials)history.set(item.preparationId,structuredClone(item));return Response.json({items:materials.map(({segments,...material})=>({...material,segments:null}))});}
 if(url.pathname.startsWith('/v1/input-material-preparations/')){
  if(denied)return Response.json({code:'resource_not_found'},{status:404});
  const key=url.pathname.split('/').at(-1),value=materials.find(m=>m.preparationId===key)??history.get(key);
  return value?Response.json(value):Response.json({},{status:404});
 }
 return mock.fetch(input,options);
};
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
test('整理结果到当前商机来源，完整标准不拆散；重开重验且私有正文不复制进CRM附件',async()=>{
 await invoke('start-presales',{opportunityId:'opp-1'});
 const synced=await invoke('sync-presales-materials','opp-1');assert(!synced.error,synced.error);
 assert.equal(synced.materials.length,3);
 const sources=synced.state.sources.filter(s=>s.materialReference);assert.equal(sources.length,3);
 for(const material of materials)assert.equal(sources.find(s=>s.materialReference.preparationId===material.preparationId).text,material.text);
 const standard=sources.find(s=>s.kind==='method');assert(standard.text.includes('## 摘要')&&standard.text.includes('## 范围与推进'));
 assert(!sources.some(s=>s.text.includes('整理摘要')),'模型摘要不得替代原文');
 const reopened=await invoke('load','opp-1');assert(!reopened.error,reopened.error);
 assert.deepEqual(reopened.sources,synced.state.sources);
 assert.equal((await invoke('sync-presales-materials','opp-1')).state.version,reopened.version,'轮询不重复追加来源');
 assert([...mock.db.files.values()].every(file=>!file.raw.includes('不承诺自动汇总')),'私有上传正文仅留获权资料服务和成员KV');
 denied=true;const inaccessible=await invoke('load','opp-1');assert(inaccessible.error);assert(!JSON.stringify(inaccessible).includes('不承诺自动汇总'));
 denied=false;mock.db.member='delivery';mock.globals();assert((await invoke('load','opp-1')).error,'其他成员不能借商机快照读取私有上传资料');
 mock.db.member='sales';mock.globals();assert.equal((await invoke('load','opp-1')).version,reopened.version);
});

test('真实Guest定时刷新由页面effect持有owner，任务完成后自动采用而非卡在等待状态',async()=>{
 await invoke('start-presales',{opportunityId:'opp-2'});
 for(const material of materials)material.status='queued';
 const runtime=await guestRuntime();let tree=runtime.emptyTree();const reads=[];
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')tree=runtime.applyTreePatch(tree,message.patch);},{
  currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},
  invokeServerFunction:(entryKey,args,owner)=>{
   assert.equal(owner?.kind,'view','后台刷新必须保留当前页面owner');reads.push(args[0]?.action);
   return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args});
  },invokeHost:async()=>null,
 });
 const text=()=>Object.values(tree.nodes).filter(node=>node.type==='TextValue').map(node=>node.props.text).join(' ');
 const wait=async condition=>{const end=Date.now()+6000;while(!condition()){assert(Date.now()<end,`资料状态未自动恢复：${text().slice(-500)}`);await new Promise(resolve=>setTimeout(resolve,15));}};
 guest.mount('materials','workbench',{params:{opportunityId:'opp-2'}});
 try{
  await wait(()=>text().includes('等待整理'));
  for(const material of materials)material.status='ready';
  await wait(()=>Object.values(tree.nodes).some(node=>node.type==='ConversationComposer'&&node.props.deferSubmission===false));
  assert(reads.filter(action=>action==='sync-presales-materials').length>=2);
  const state=await invoke('load','opp-2');assert.equal(state.sources.filter(source=>source.materialReference).length,3);
 }finally{guest.unmount('materials');}
});

test('失败或歧义资料可暂不引用，重开保持选择且不删除原件或旧方案',async()=>{
 const pending={...materials[0],preparationId:'prepared-unknown',attachmentId:'uploaded-unknown',status:'needs_clarification',analysis:{...materials[0].analysis,role:'unknown',blocks:[{ordinal:1,role:'unknown',meaning:'unknown',summary:'归属不明'}]}};
 materials.unshift(pending);
 const before=await invoke('load','opp-2');
 const result=await invoke('exclude-presales-material',{opportunityId:'opp-2',preparationId:pending.preparationId,excluded:true});
 assert(!result.error,result.error);assert.equal(result.materials.find(m=>m.preparationId===pending.preparationId).excluded,true);
 const reopened=await invoke('sync-presales-materials','opp-2');
 assert.equal(reopened.materials.find(m=>m.preparationId===pending.preparationId).excluded,true);
 assert.equal(reopened.state.artifacts.length,before.artifacts.length);
 assert(!reopened.state.sources.some(s=>s.materialReference?.preparationId===pending.preparationId));
 assert.equal(materials.find(m=>m.preparationId===pending.preparationId).status,'needs_clarification');
 materials.shift();
});

test('自动整理标准不会切换当前采用标准，顾问在标准入口明确采用后持久生效',async()=>{
 const state=await invoke('load','opp-1'),oldStandard=state.sources.filter(source=>source.kind==='method').at(-1);
 const another={...materials.find(m=>m.role==='standard'),preparationId:'prepared-standard-new',attachmentId:'uploaded-standard-new',fileName:'另一个标准.md'};
 materials.unshift(another);
 const synced=await invoke('sync-presales-materials','opp-1');assert(!synced.error,synced.error);
 assert.equal(synced.state.sources.filter(source=>source.kind==='method').at(-1).id,oldStandard.id);
 const selected=synced.state.sources.find(source=>source.materialReference?.preparationId===another.preparationId);
 const adopted=await invoke('select-presales-standard',{opportunityId:'opp-1',sourceId:selected.id});assert(!adopted.error,adopted.error);
 assert.equal((await invoke('load','opp-1')).sources.filter(source=>source.kind==='method').at(-1).id,selected.id);
 assert.deepEqual(adopted.artifacts,state.artifacts);
 materials.shift();
});

test('业务原附件自动受理保持record_file关系；未解析可暂不引用，输出版本不递归整理',async()=>{
 const files=[{fileId:'business-file',objectSlug:'opportunities',recordId:'opp-1',name:'客户背景.md'}],requests=[];
 const previous=globalThis.fetch;let parsed=false;
 globalThis.fetch=async(input,options={})=>{const url=new URL(input);if(url.pathname==='/v1/objects/opportunities/records/opp-1/files')return Response.json({items:files,nextCursor:null});
  if(url.pathname==='/v1/input-material-preparations'&&options.method==='POST'){const body=JSON.parse(options.body);requests.push(body);if(!parsed)return Response.json({code:'material_not_parsed'},{status:409});return Response.json({...materials[0],preparationId:'auto-business',attachmentId:'business-file',source:body.source});}return previous(input,options);};
 try{
  let result=await invoke('sync-presales-materials','opp-1');assert(!result.error,result.error);assert.equal(result.intake.length,1);assert.equal(requests[0].source.kind,'record_file');assert.equal(requests[0].source.recordId,'opp-1');
  result=await invoke('skip-presales-file',{opportunityId:'opp-1',key:result.intake[0].key});assert(!result.error,result.error);assert.equal(result.intake.length,0);
  assert.equal((await invoke('sync-presales-materials','opp-1')).intake.length,0,'重开保持本次暂不引用');
  assert(!requests.some(row=>row.attachmentId.startsWith('file-')),'内部版本不能作为输入递归受理');
 }finally{globalThis.fetch=previous;}
});

test('不能把相邻商机的对象附件挂到当前商机资料任务',async()=>{
 const result=await invoke('prepare-presales-material',{opportunityId:'opp-1',fileId:'business-file',description:'伪造归属',source:{kind:'record_file',objectSlug:'opportunities',recordId:'opp-2'}});
 assert.match(result.error,/不属于当前商机/);
});

test('已就绪资料可从原资料面板更正用途，重新整理保留历史和方案正文',async()=>{
 const before=await invoke('load','opp-2'),runtime=await guestRuntime();let tree=runtime.emptyTree();
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')tree=runtime.applyTreePatch(tree,message.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),invokeHost:async()=>null});
 const label=id=>{const node=tree.nodes[id];return node.type==='TextValue'?node.props.text:node.children.map(label).join('');};
 const find=name=>Object.values(tree.nodes).find(node=>node.type==='button'&&(node.props['aria-label']===name||label(node.id)===name));
 const wait=async condition=>{const end=Date.now()+6000;while(!condition()){assert(Date.now()<end,'未呈现资料用途纠正入口');await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=async name=>{await wait(()=>find(name)&&!find(name).props.disabled);return guest.dispatch('correct-purpose',find(name).props.onClick.callbackId,[],`correct-${name}`);};
 guest.mount('correct-purpose','workbench',{params:{opportunityId:'opp-2'}});
 try{
  await click('本次资料');await wait(()=>find('产品资料'));await click('产品资料');await wait(()=>corrections.length===1);
  assert.equal(corrections[0].purposeHint,'company');assert.equal(corrections[0].retryOf,undefined);assert.equal(corrections[0].contextKey,'presales:opp-2');
  await wait(()=>Object.values(tree.nodes).some(node=>node.type==='ConversationComposer'&&node.props.deferSubmission===false));
  const latest=await invoke('load','opp-2');assert.deepEqual(latest.artifacts,before.artifacts);assert(latest.sources.some(source=>source.materialReference?.preparationId==='corrected-1'));assert(before.sources.every(source=>latest.sources.some(next=>next.id===source.id)));
 }finally{guest.unmount('correct-purpose');}
});
