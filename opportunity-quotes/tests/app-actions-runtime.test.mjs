import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { buildFixture } from './helpers/bundle.mjs';
import { platformFixture, saveRequest, input } from './helpers/platform.mjs';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { setTimeout as delay } from 'node:timers/promises';
import { sampleCatalog } from './helpers/catalog.mjs';
globalThis.ZHIKE_API_TOKEN = 'fixture-token';
globalThis.ZHIKE_CURRENT_USER_TOKEN = 'fixture-user-token';
const memory = new Map();
globalThis.ZHIKE_APP_KV = { get: async key => memory.get(key) ?? null, set: async (key,value) => { memory.set(key,value); } };
const fixture = await buildFixture(); after(fixture.dispose);
const storageKey=fixture.bundle.manifest.serverFunctions.find(row=>row.key.endsWith('quote-storage')).key;
const comparisonKey=fixture.bundle.manifest.serverFunctions.find(row=>row.key.endsWith('quote-comparison')).key;
const originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch;for(const key of ['ZHIKE_API_TOKEN','ZHIKE_CURRENT_USER_TOKEN','ZHIKE_CURRENT_USER','ZHIKE_CALLER_CAPABILITY','ZHIKE_APP_KV'])delete globalThis[key];});
const invokeStorage=async(action,payload)=>{const result=await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:storageKey,args:[{action,...payload===undefined?{}:{payload}}]});if(result?.quoteError)throw Error(result.quoteError);return result;};
const action=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'app_action',entryKey:`action/${key}`,input});
async function setup(){
 memory.clear();const platform=platformFixture();globalThis.fetch=platform.fetch;
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'member_a',displayName:'销售 A'};
 globalThis.ZHIKE_CALLER_CAPABILITY={requireWorkspaceAdmin:async()=>{}};
 await invokeStorage('initialize');
 await invokeStorage('saveCompany',{company:{schemaVersion:1,name:'测试企业',address:'',phone:'',email:''},expectedRevision:0});
 await invokeStorage('saveCatalog',{catalog:{...sampleCatalog(),confirmed:true},expectedRevision:0});
 const first=await invokeStorage('save',saveRequest());
 const second=await invokeStorage('save',saveRequest({input:{...input(),lines:input().lines.map(line=>({...line,quantity:'3'}))},sourceId:first.version.recordId}));
 const calls=[];
 globalThis.fetch=(url,options={})=>{
  const address=String(url),headers=new Headers(options.headers);
  if(address.includes('/objects/')){
   assert.equal(headers.get('authorization'),'Bearer fixture-user-token','业务对象及附件只能使用当前用户凭据');
   calls.push({url:address,method:options.method??'GET',body:options.body});
   assert.ok((options.method??'GET')==='GET'||options.method==='POST'&&/\/(query|search)$/.test(address),'Action只允许查询POST');
   headers.set('authorization','Bearer fixture-token');
  }
  return platform.fetch(url,{...options,headers});
 };
 return{...platform,first,second,calls};
}
test('正式Compiler发布五个独立Action，Renderer默认展示且无页面Agent前提',()=>{
 const actions=fixture.bundle.manifest.actions;
 assert.deepEqual(actions.map(row=>row.key).sort(),['catalog-query','quote-compare','quote-generate','quote-read','quote-simulate']);
 assert.equal(actions.find(row=>row.key==='quote-simulate').toolRenderer.showByDefault,true);
 assert.equal(actions.find(row=>row.key==='quote-compare').toolRenderer.showByDefault,true);
});
test('正式分发走真实QuoteStore：读、目录、精确试算、比较和只读页面完整闭环，零写且身份隔离',async()=>{
 const{state,first,second,calls}=await setup();const before=JSON.stringify({records:state.records,files:state.files,history:[...memory]});
 const read=await action('quote-read',{operation:'read',recordId:first.version.recordId});assert.equal(read.basis.recordId,first.version.recordId);assert.equal(read.quote.totalCents,first.snapshot.totals.total);assert.equal(read.quote.conversationScenario,undefined);assert.equal(read.quote.months,undefined,'无月费明细时不向主模型投影内部默认计费月数');assert.equal(first.snapshot.input.months,'12');
 const catalog=await action('catalog-query',{queries:['']});assert.ok(catalog.items.length>0);assert.equal(catalog.basis.catalogRevision,read.basis.catalogRevision);
 const result=await action('quote-simulate',{recordId:first.version.recordId,basis:read.basis,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'3'}]}});assert.equal(result.saved,false);assert.equal(result.totalCents,second.snapshot.totals.total);assert.equal(result.destination,undefined);
 const fromBasis=await action('quote-simulate',{basis:read.basis,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'3'}]}});assert.equal(fromBasis.totalCents,result.totalCents);assert.equal(fromBasis.saved,false);
 await assert.rejects(()=>action('quote-simulate',{recordId:second.version.recordId,basis:read.basis,adjustments:{tax:'0'}}),/基准/);
 const compared=await action('quote-compare',{currentRecordId:second.version.recordId,baseline:'previous'});assert.equal(compared.baselineRecordId,first.version.recordId);assert.ok(compared.comparison.changes.some(row=>row.path.endsWith('.quantity')));
 const page=await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:comparisonKey,args:[{currentRecordId:second.version.recordId,baselineRecordId:first.version.recordId}]});assert.equal(page.currentRecordId,second.version.recordId);assert.equal(page.baselineRecordId,first.version.recordId);assert.equal(page.comparison.leftTotalCents,compared.comparison.leftTotalCents);
 assert.equal((await action('quote-compare',{currentRecordId:second.version.recordId,baseline:'sent'})).status,'missing-sent');
 assert.equal(JSON.stringify({records:state.records,files:state.files,history:[...memory]}),before);assert.ok(calls.some(call=>call.url.endsWith('/download')));
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'other_member',displayName:'其他成员'};
 await assert.rejects(()=>action('quote-read',{operation:'read',recordId:first.version.recordId}),/当前成员|不属于/);
});
test('快照损坏、pending、目录基准失效与缺少CurrentUserToken都拒绝，不回退机器权限',async()=>{
 const{state,first}=await setup();const read=await action('quote-read',{operation:'read',recordId:first.version.recordId});
 await assert.rejects(()=>action('quote-simulate',{recordId:first.version.recordId,basis:{...read.basis,catalogRevision:999},adjustments:{tax:'0'}}),/基准/);
 const record=state.records.find(row=>row.recordId===first.version.recordId);record.values.quote_state='pending';await assert.rejects(()=>action('quote-read',{operation:'read',recordId:first.version.recordId}),/未完成/);record.values.quote_state='ready';
 const file=state.files.find(file=>file.recordId===first.version.recordId);file.content+=' ';
 await assert.rejects(()=>action('quote-read',{operation:'read',recordId:first.version.recordId}),/大小|校验/);
 delete globalThis.ZHIKE_CURRENT_USER_TOKEN;
 const { personalPlatformApi }=await loadDomain('src/server/platform-api.ts');
 await assert.rejects(()=>personalPlatformApi.request('/objects/accounts/records/account_1'),/授权/);
 await assert.rejects(()=>personalPlatformApi.download('/objects/quotes/records/r/files/f/download'),/授权/);globalThis.ZHIKE_CURRENT_USER_TOKEN='fixture-user-token';
});

test('正式Guest：简练Renderer零RPC，唯一精确链接重读只读比较页，卸载零任务副作用',async()=>{
 const{state,first,second}=await setup();const comparison=await action('quote-compare',{currentRecordId:second.version.recordId,baselineRecordId:first.version.recordId});
 const before=JSON.stringify({records:state.records,files:state.files,history:[...memory]});
 const trees=new Map(),errors=[],rpc=[];
 const guest=createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')trees.set(message.viewId,applyTreePatch(trees.get(message.viewId)??emptyTree(),message.patch));if(['extension_error','runtime_error'].includes(message.type))errors.push(message);},{invokeHost:async()=>null,invokeServerFunction:(entryKey,args)=>{rpc.push({entryKey,args});return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args});}});
 const nodes=id=>Object.values(trees.get(id)?.nodes??{});const text=id=>nodes(id).filter(node=>node.type==='TextValue').map(node=>node.props.text).join(' ');
 const until=async predicate=>{for(let attempt=0;attempt<100&&!predicate();attempt++)await delay(10);assert.ok(predicate(),JSON.stringify(errors));};
 try{
  guest.mount('comparison','quote-comparison',{actionKey:'quote-compare',result:comparison});await until(()=>nodes('comparison').some(node=>node.type==='ZhikeLink'));
  assert.equal(rpc.length,0);assert.ok(text('comparison').includes('报价比较'));const {formatMoney}=await loadDomain();assert.ok(text('comparison').includes(formatMoney(comparison.comparison.deltaCents,comparison.comparison.currency)));assert.ok(text('comparison').includes('含税变化'));assert.ok(text('comparison').includes(String(comparison.comparison.coverage.totalChanges)));
  const links=nodes('comparison').filter(node=>node.type==='ZhikeLink');assert.equal(links.length,1);
  assert.deepEqual(links[0].props.destination,{kind:'app-page',pageSlug:'quote-version-comparison',params:{currentRecordId:second.version.recordId,baselineRecordId:first.version.recordId}});
  guest.mount('full',links[0].props.destination.pageSlug,{params:links[0].props.destination.params});await until(()=>text('full').includes('本版：'));
  assert.deepEqual(rpc,[{entryKey:comparisonKey,args:[{currentRecordId:second.version.recordId,baselineRecordId:first.version.recordId}]}]);
  assert.equal(nodes('full').some(node=>node.type==='ConversationRoot'),false);
  const saved=await action('quote-read',{operation:'read',recordId:first.version.recordId});const simulation=await action('quote-simulate',{recordId:first.version.recordId,basis:saved.basis,adjustments:{tax:'0'}});
  guest.mount('simulation','quote-simulation',{actionKey:'quote-simulate',result:simulation});await until(()=>text('simulation').includes(formatMoney(simulation.totalCents,simulation.currency)));assert.equal(nodes('simulation').filter(node=>node.type==='ZhikeLink').length,0);assert.equal(rpc.length,1);
  guest.unmount('full');guest.unmount('comparison');guest.unmount('simulation');await delay(20);assert.equal(JSON.stringify({records:state.records,files:state.files,history:[...memory]}),before);assert.deepEqual(errors,[]);
 }finally{for(const id of ['comparison','full','simulation'])try{guest.unmount(id);}catch{}}
});

test('新版目录检索及精确选品使用当前用户读取，revision逐项重验且不写selection',async()=>{
 const{state}=await setup();const {priceValues}=await loadDomain('src/domain/catalog-records.ts');
 const selected=sampleCatalog().items[0],slug=`quote_prices_${'a'.repeat(24)}`;let revision=3;
 state.historySettings.set('quote_catalog_records_json_v1',{value:{schemaVersion:2,productsSlug:`quote_products_${'b'.repeat(24)}`,pricesSlug:slug,state:'active'},revision:9});
 const previousFetch=globalThis.fetch;const reads=[];
 globalThis.fetch=async(url,options={})=>{
  const path=String(url).split('/v1')[1];if(path?.startsWith(`/objects/${slug}/records/`)){
   assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-user-token');reads.push({path,method:options.method??'GET'});
   const record={objectSlug:slug,recordId:'price_1',revision,values:priceValues(selected,'product_1')};
   return new Response(JSON.stringify(path.endsWith('/search')?{items:[{recordId:'price_1',revision}],retrievalStatus:'lexical_only'}:path.endsWith('/query')?{items:[record],nextCursor:null}:record),{headers:{'content-type':'application/json'}});
  }return previousFetch(url,options);
 };
 const before=JSON.stringify({settings:[...state.historySettings],kv:[...memory],records:state.records,files:state.files});
 const found=await action('catalog-query',{queries:[selected.line.name]});assert.equal(found.items[0].recordId,'price_1');assert.equal(found.items[0].revision,3);assert.equal(found.items[0].itemId,selected.line.id);assert.equal(found.items[0].values,undefined);
 const result=await action('quote-simulate',{mode:selected.mode,currency:'CNY',basis:found.basis,catalogReferences:[{recordId:'price_1',revision:3}],adjustments:{tax:'0',changes:[{action:'add',catalogItemId:selected.line.id,quantity:'1'}]}});assert.equal(result.quote.lines[0].catalogRecordId,'price_1');assert.equal(result.quote.lines[0].catalogRevision,3);
 const generated=await action('quote-generate',{mode:selected.mode,currency:'CNY',basis:found.basis,catalogReferences:[{recordId:'price_1',revision:3}],adjustments:{tax:'6',changes:[{action:'add',catalogItemId:selected.line.id,quantity:'2'}]}});assert.match(generated.planId,/^plan_/);assert.equal(generated.quote.lines[0].catalogRecordId,'price_1');
 revision=4;await assert.rejects(()=>action('quote-simulate',{mode:selected.mode,currency:'CNY',basis:found.basis,catalogReferences:[{recordId:'price_1',revision:3}],adjustments:{changes:[{action:'add',catalogItemId:selected.line.id,quantity:'1'}]}}),/已变化/);
 assert.ok(reads.every(row=>row.method==='GET'||/\/(query|search)$/.test(row.path)));assert.equal(memory.size,1);memory.clear();assert.equal(JSON.stringify({settings:[...state.historySettings],kv:[...memory],records:state.records,files:state.files}),before);
});

test('客户范围在报价查询前由真实CRM商机关联确定，禁止跨范围读取',async()=>{
 const{state,first}=await setup(),requests=[],previousFetch=globalThis.fetch;
 globalThis.fetch=async(url,options={})=>{
  const path=String(url).split('/v1')[1],body=options.body?JSON.parse(options.body):null;
  if(path==='/objects/opportunities/records/query'){
   assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-user-token');assert.deepEqual(body.filter,{$and:[{field:'account_id',operator:'eq',value:'account_1'}]});requests.push('crm-scope');return new Response(JSON.stringify({items:[state.opportunity],nextCursor:null}));
  }
  if(path?.endsWith('/records/query')&&body?.filter?.$and.some(row=>row.operator==='in')){
   requests.push('quote-query');const filters=body.filter.$and;assert.deepEqual(filters.find(row=>row.operator==='in').value,['opp_1']);return new Response(JSON.stringify({items:state.records.filter(record=>filters.every(row=>row.operator==='in'?row.value.includes(record.values[row.field]):record.values[row.field]===row.value)),nextCursor:null}));
  }return previousFetch(url,options);
 };
 const list=await action('quote-read',{operation:'list',subject:{object:'accounts',recordId:'account_1'}});assert.deepEqual(requests,['crm-scope','quote-query']);assert.equal(list.items.length,2);
 const quote=await action('quote-read',{operation:'read',recordId:first.version.recordId,subject:{object:'accounts',recordId:'account_1'}});assert.equal(quote.quote.customer.recordId,'account_1');
 await assert.rejects(()=>action('quote-read',{operation:'read',recordId:first.version.recordId,subject:{object:'opportunities',recordId:'other'}}),/范围/);
});

test('已发登记真实读取、同日歧义澄清，精确只读深链在撤销后拒绝重放',async()=>{
 const{state,first,second}=await setup();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`member_a:${first.version.recordId}`));const key='quote_sent_'+[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,40);
 const sent={id:'sent_1',recordId:first.version.recordId,recipient:'张经理',channel:'微信',occurredOn:'2026-10-12',period:'day',status:'active',source:'user_confirmed',confirmedAt:'2026-10-12T01:00:00.000Z',confirmedBy:'member_a',versionLabel:first.version.title};
 const setting={value:{schemaVersion:1,records:[sent]},revision:1};state.historySettings.set(key,setting);
 const compared=await action('quote-compare',{currentRecordId:second.version.recordId,baseline:'sent'});assert.equal(compared.sentId,'sent_1');assert.equal(compared.baselineRecordId,first.version.recordId);assert.equal(compared.comparison.source.recipient,'张经理');assert.equal(compared.comparison.source.confirmedBy,undefined);
 const params={currentRecordId:second.version.recordId,baselineRecordId:first.version.recordId,sentId:compared.sentId};
 assert.equal((await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:comparisonKey,args:[params]})).status,'ready');
 setting.value.records.push({...sent,id:'sent_2',recordId:second.version.recordId});
 const ambiguous=await action('quote-compare',{currentRecordId:second.version.recordId,baseline:'sent'});assert.equal(ambiguous.status,'ambiguous-sent');assert.equal(ambiguous.candidates.length,2);
 sent.status='void';sent.voidedAt='2026-10-13T00:00:00.000Z';sent.voidedBy='member_a';
 await assert.rejects(()=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:comparisonKey,args:[params]}),/撤销|变化/);
});

test('跨币种只读页实际Guest只并列两种原币金额，不把null差额渲染为0',async()=>{
 const platform=await setup(),personalFetch=globalThis.fetch;globalThis.fetch=platform.fetch;
 const usd=await invokeStorage('save',saveRequest({input:{...input(),currency:'USD'}}));globalThis.fetch=personalFetch;
 const trees=new Map(),errors=[];
 const guest=createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')trees.set(message.viewId,applyTreePatch(trees.get(message.viewId)??emptyTree(),message.patch));if(['extension_error','runtime_error'].includes(message.type))errors.push(message);},{invokeHost:async()=>null,invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args})});
 try{
  guest.mount('cross-currency','quote-version-comparison',{params:{currentRecordId:usd.version.recordId,baselineRecordId:platform.first.version.recordId}});
  const nodes=()=>Object.values(trees.get('cross-currency')?.nodes??{});
  for(let attempt=0;attempt<100&&!nodes().some(node=>node.type==='MetricReadout');attempt++)await delay(10);
  const metrics=nodes().filter(node=>node.type==='MetricReadout');assert.equal(metrics.length,2);assert.ok(metrics.some(node=>String(node.props.value).startsWith('$')));assert.ok(metrics.some(node=>String(node.props.value).startsWith('¥')));assert.equal(metrics.some(node=>node.props.label==='金额变化'),false);
  const raw=await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:comparisonKey,args:[{currentRecordId:usd.version.recordId,baselineRecordId:platform.first.version.recordId}]});assert.equal(raw.comparison.deltaCents,null);assert.ok(raw.comparison.reasons.length>0);assert.deepEqual(errors,[]);
 }finally{guest.unmount('cross-currency');}
});

test('生成方案→报价单→准确App预览→显式保存：当前草稿与成员隔离',async()=>{
 const {state,first,fetch:pageFetch}=await setup();
 await invokeStorage('draftPut',{input:input(),sourceId:'',opportunityId:'',conversationScenario:'quote:working'});
 const working=memory.get('quote_draft_v1:member_a'),before=JSON.stringify({records:state.records,files:state.files});
 const read=await action('quote-read',{operation:'read',recordId:first.version.recordId});
 const generated=await action('quote-generate',{basis:read.basis,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'3'}]}});
 assert.equal(generated.saved,false);assert.match(generated.planId,/^plan_[a-f0-9]{32}$/);
 const documentKey=fixture.bundle.manifest.serverFunctions.find(row=>row.key.endsWith('quote-document')).key;
 const planKey=fixture.bundle.manifest.serverFunctions.find(row=>row.key.endsWith('quote-plan')).key;
 const readDocument=args=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:documentKey,args:[args]});
 assert.equal((await readDocument({planId:generated.planId})).document.total,generated.totalCents);
 const plan=await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:planKey,args:[{planId:generated.planId}]});assert.equal(plan.input.lines[0].quantity,'3');
 const trees=new Map(),errors=[],rpc=[];
 const guest=createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')trees.set(message.viewId,applyTreePatch(trees.get(message.viewId)??emptyTree(),message.patch));if(['extension_error','runtime_error'].includes(message.type))errors.push(message);},{invokeHost:async()=>null,invokeServerFunction:(entryKey,args)=>{rpc.push({entryKey,args});return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args});}});
 const nodes=id=>Object.values(trees.get(id)?.nodes??{});const text=id=>nodes(id).filter(node=>node.type==='TextValue').map(node=>node.props.text).join(' ');
 const until=async predicate=>{for(let attempt=0;attempt<100&&!predicate();attempt++)await delay(10);assert.ok(predicate(),JSON.stringify(errors));};
 try{
  guest.mount('plan-document','quote-document',{actionKey:'quote-generate',result:generated});await until(()=>nodes('plan-document').some(node=>node.type==='ZhikeLink'));
  assert.equal(rpc.length,0);assert.ok(text('plan-document').includes('未保存方案'));
  const link=nodes('plan-document').find(node=>node.type==='ZhikeLink');assert.deepEqual(link.props.destination,{kind:'app-page',pageSlug:'quote-document-view',params:{planId:generated.planId}});
  guest.mount('plan-preview','quote-document-view',{params:link.props.destination.params});await until(()=>nodes('plan-preview').some(node=>node.type==='ZhikeLink'));
  assert.equal(rpc.length,1);assert.deepEqual(nodes('plan-preview').find(node=>node.type==='ZhikeLink').props.destination,{kind:'app-page',pageSlug:'quote-editor',params:{planId:generated.planId}});
  assert.equal(memory.get('quote_draft_v1:member_a'),working);assert.equal(JSON.stringify({records:state.records,files:state.files}),before);
  const actionFetch=globalThis.fetch;let saved;
  try{globalThis.fetch=pageFetch;saved=await invokeStorage('save',saveRequest({input:plan.input,sourceId:plan.sourceId}));}finally{globalThis.fetch=actionFetch;}
  const savedRead=await action('quote-read',{operation:'read',recordId:saved.version.recordId});assert.equal(savedRead.quote.totalCents,generated.totalCents);
  guest.mount('saved-document','quote-document',{actionKey:'quote-read',result:savedRead});await until(()=>nodes('saved-document').some(node=>node.type==='ZhikeLink'));
  assert.ok(text('saved-document').includes('已保存版本'));assert.deepEqual(nodes('saved-document').find(node=>node.type==='ZhikeLink').props.destination.params,{recordId:saved.version.recordId});assert.deepEqual(errors,[]);
 }finally{for(const id of ['plan-document','plan-preview','saved-document'])try{guest.unmount(id);}catch{}}
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'other_member',displayName:'其他成员'};await assert.rejects(()=>readDocument({planId:generated.planId}),/失效/);
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'member_a',displayName:'销售 A'};await assert.rejects(()=>readDocument({planId:generated.planId,recordId:first.version.recordId}),/明确/);
 const source=state.records.find(row=>row.recordId===first.version.recordId);source.values.quote_state='pending';await assert.rejects(()=>readDocument({planId:generated.planId}),/未完成/);source.values.quote_state='ready';
 const key=`quote_draft_v1:member_a:${generated.planId}`,expired=JSON.parse(memory.get(key));expired.updatedAt='2000-01-01T00:00:00Z';memory.set(key,JSON.stringify(expired));await assert.rejects(()=>readDocument({planId:generated.planId}),/失效/);
});

test('从真实目录生成新方案，无页面或Agent；读取和生成共用报价单Renderer',async()=>{
 const {state}=await setup(),before=JSON.stringify({records:state.records,files:state.files});
 const catalog=await action('catalog-query',{queries:['']});const item=catalog.items.find(item=>item.mode==='project'&&item.kind==='once');assert.ok(item.itemId);
 const generated=await action('quote-generate',{mode:item.mode,currency:item.currency,basis:catalog.basis,adjustments:{title:'全新报价方案',tax:'0',delivery:'双方确认后远程交付',changes:[{action:'add',catalogItemId:item.itemId,quantity:'2'}]}});
 assert.equal(generated.status,'ready','有效候选生成成功，商务缺项不应表示生成失败');assert.ok(generated.questions.length>0);assert.equal(generated.quote.lines.length,1);assert.equal(generated.quote.lines[0].catalogItemId,item.itemId);assert.equal(generated.saved,false);assert.equal(JSON.stringify({records:state.records,files:state.files}),before);
 for(const key of ['quote-read','quote-generate'])assert.equal(fixture.bundle.manifest.actions.find(item=>item.key===key).toolRenderer.key,'quote-document');
});


test('主对话方案拒绝空税率后可用同一目录基准重试，月费时长只计一次且不写正式记录',async()=>{
 const {state}=await setup();
 const before=JSON.stringify({records:state.records,files:state.files});
 const found=await action('catalog-query',{queries:['']});
 const monthly=found.items.find(item=>item.kind==='monthly');assert.ok(monthly);
 const request={mode:'project',currency:'CNY',basis:found.basis,adjustments:{tax:'',months:'3',changes:[{action:'add',catalogItemId:monthly.itemId,quantity:'1'}]}};
 await assert.rejects(()=>action('quote-generate',request),/税率/);assert.equal(memory.size,0);
 const generated=await action('quote-generate',{...request,adjustments:{...request.adjustments,tax:'0'}});
 assert.equal(generated.saved,false);assert.equal(generated.quote.lines[0].quantity,'1');assert.equal(generated.quote.months,'3');
 const {createDraftSnapshot}=await loadDomain();
 const documentKey=fixture.bundle.manifest.serverFunctions.find(row=>row.key.endsWith('quote-plan')).key;
 const plan=await fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:documentKey,args:[{planId:generated.planId}]});
 assert.equal(createDraftSnapshot({...plan.input,months:'1'}).totals.total,generated.quote.monthlyCents);
 assert.equal(BigInt(generated.totalCents),BigInt(generated.quote.monthlyCents)*3n);
 assert.equal(JSON.stringify({records:state.records,files:state.files}),before);
});

test('逐项准确目录引用批量重读后生成，兼容旧入参且拒绝过期、冲突、停用和跨成员',async()=>{
 const {state}=await setup(),{priceValues}=await loadDomain('src/domain/catalog-records.ts');
 const selected=sampleCatalog().items.filter(item=>item.mode==='project').slice(0,3),slug=`quote_prices_${'c'.repeat(24)}`;
 state.historySettings.set('quote_catalog_records_json_v1',{value:{schemaVersion:2,productsSlug:`quote_products_${'d'.repeat(24)}`,pricesSlug:slug,state:'active'},revision:17});
 const records=selected.map((item,index)=>({objectSlug:slug,recordId:`actual_price_${index}`,revision:4,values:priceValues(item,`actual_product_${index}`)}));
 const previousFetch=globalThis.fetch;let reads=0;
 globalThis.fetch=async(url,options={})=>{
  const path=String(url).split('/v1')[1];
  if(path===`/objects/${slug}/records/search`)return new Response(JSON.stringify({items:records.map(row=>({recordId:row.recordId,revision:row.revision})),retrievalStatus:'ready'}));
  if(path===`/objects/${slug}/records/query`){
   assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-user-token');
   if(globalThis.ZHIKE_CURRENT_USER.workspaceMemberId!=='member_a')return new Response('{}',{status:403});
   reads++;const body=JSON.parse(options.body),ids=body.filter.$and.find(row=>row.field==='id').value;
   return new Response(JSON.stringify({items:records.filter(row=>ids.includes(row.recordId)).reverse(),nextCursor:null}));
  }return previousFetch(url,options);
 };
 const before=JSON.stringify({records:state.records,files:state.files});
 const found=await action('catalog-query',{queries:[selected[1].line.name]});
 assert.deepEqual(found.items.map(item=>item.recordId),[records[1].recordId]);
 const semantic=await action('catalog-query',{queries:['用户描述的未知需求']});assert.equal(semantic.items.length,3);
 reads=0;
 const request={mode:'project',currency:'CNY',basis:{catalogRevision:17},adjustments:{tax:'0',changes:records.map(row=>({action:'add',catalogRecordId:row.recordId,catalogRevision:4,quantity:'2'}))}};
 const originalRequest=structuredClone(request);
 const generated=await action('quote-generate',request);assert.deepEqual(request,originalRequest);assert.equal(reads,1);assert.equal(generated.saved,false);assert.equal(generated.quote.lines.length,3);
 assert.deepEqual(generated.quote.lines.map(line=>line.catalogRecordId),records.map(row=>row.recordId));assert.deepEqual(generated.quote.lines.map(line=>line.catalogItemId),selected.map(item=>item.line.id));
 const legacy=await action('quote-simulate',{...request,catalogReferences:records.map(row=>({recordId:row.recordId,revision:4})),adjustments:{tax:'0',changes:selected.map(item=>({action:'add',catalogItemId:item.line.id,quantity:'2'}))}});assert.equal(legacy.totalCents,generated.totalCents);
 const defaults=await action('quote-simulate',{...request,adjustments:{tax:'0',changes:records.map(row=>({action:'add',catalogRecordId:row.recordId,catalogRevision:4}))}});assert.deepEqual(defaults.quote.lines.map(line=>line.quantity),selected.map(item=>item.line.quantity));
 const mixed=structuredClone(request);mixed.adjustments.changes[0].catalogItemId=selected[1].line.id;await assert.rejects(()=>action('quote-simulate',mixed),/引用.*一致|引用.*冲突/);
 await assert.rejects(()=>action('quote-simulate',{...request,catalogReferences:[{recordId:records[0].recordId,revision:3}]}),/引用.*冲突|版本.*冲突/);
 const unknown=structuredClone(request);unknown.adjustments.changes[0].catalogRecordId='invisible_price';await assert.rejects(()=>action('quote-simulate',unknown),/不可访问/);
 records[0].revision=5;await assert.rejects(()=>action('quote-simulate',request),/已变化/);records[0].revision=4;
 records[0].values.enabled=false;await assert.rejects(()=>action('quote-simulate',request),/停用/);records[0].values.enabled=true;
 await assert.rejects(()=>action('quote-simulate',{...request,currency:'USD'}),/币种/);
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'other_member',displayName:'其他成员'};await assert.rejects(()=>action('quote-simulate',request),/平台请求/);globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'member_a',displayName:'销售 A'};
 assert.equal(JSON.stringify({records:state.records,files:state.files}),before);assert.equal(memory.size,1);
});

test('重复生成复用同一成员方案，仍逐次校验来源；真实修订另建方案，缺周期不能默算12个月',async()=>{
 const {first,state}=await setup();
 const read=await action('quote-read',{operation:'read',recordId:first.version.recordId});
 const request={basis:read.basis,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'3'}]}};
 const generated=await action('quote-generate',request),repeated=await action('quote-generate',request);
 assert.equal(generated.reused,false);assert.equal(repeated.reused,true);assert.equal(generated.planId,repeated.planId);
 assert.equal([...memory.keys()].filter(key=>key.includes(':plan_')).length,1);
 let tree=emptyTree();const errors=[];
 const guest=createGuestRuntime(fixture.modules.client.createClientApp,message=>{if(message.type==='ui_patch')tree=applyTreePatch(tree,message.patch);if(['runtime_error','extension_error'].includes(message.type))errors.push(message);},{invokeHost:async()=>null,invokeServerFunction:async()=>{throw Error('重复方案摘要不应额外取数');}});
 try{guest.mount('reused','quote-document',{actionKey:'quote-generate',result:repeated});for(let i=0;i<100&&!Object.values(tree.nodes).some(node=>node.type==='ZhikeLink');i++)await delay(10);const nodes=Object.values(tree.nodes);assert.equal(nodes.filter(node=>node.type==='Card').length,0);assert.equal(nodes.find(node=>node.type==='ZhikeLink').props.destination.params.planId,generated.planId);assert.deepEqual(errors,[]);}finally{guest.unmount('reused');}

 const changed=await action('quote-generate',{...request,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'4'}]}});
 assert.notEqual(changed.planId,generated.planId);assert.notEqual(changed.totalCents,generated.totalCents);
 const source=state.records.find(row=>row.recordId===first.version.recordId);source.values.quote_state='pending';
 await assert.rejects(()=>action('quote-generate',request),/未完成/);source.values.quote_state='ready';
 const catalog=await action('catalog-query',{queries:['']});const monthly=catalog.items.find(item=>item.kind==='monthly');
 await assert.rejects(()=>action('quote-generate',{mode:'project',currency:'CNY',basis:catalog.basis,adjustments:{tax:'0',changes:[{action:'add',catalogItemId:monthly.itemId,quantity:'3'}]}}),/月数|周期/);
});


test('报价读取保留UTC原值，并提供明确北京时间展示值',async()=>{
 const {quoteActionOutput}=await loadDomain('src/server/quote-action-output.ts');
 const savedAt='2026-10-21T12:09:43.475Z';
 const result=quoteActionOutput({status:'ready',version:{savedAt},items:[{savedAt}]});
 assert.equal(result.version.savedAt,savedAt);assert.equal(result.version.savedAtDisplay,'2026/10/21 20:09（北京时间）');assert.equal(result.items[0].savedAtDisplay,result.version.savedAtDisplay);
});


test('不可比金额显式返回false，不能以缺省差额冒充可比，真实条款差异仍保留',async()=>{
 const {quoteActionOutput}=await loadDomain('src/server/quote-action-output.ts');
 const changes=[{id:'scope',path:'months',label:'计费周期',before:'无月费',after:'3个月'}];
 const result=quoteActionOutput({comparison:{deltaCents:null,leftTotalCents:'1960000',rightTotalCents:'2380000',reasons:['合同周期口径不同'],changes}});
 assert.equal(result.comparison.amountComparable,false);assert.equal(result.comparison.deltaCents,undefined);assert.equal(result.comparison.changes.length,1);
 assert.equal(quoteActionOutput({comparison:{deltaCents:'-420000',changes:[]}}).comparison.amountComparable,true);
});


test('月费数量与周期分开投影，全期行净额由准确整数金额计算',async()=>{
 const {quoteFacts}=await loadDomain('src/server/quote-action-output.ts');
 const facts=quoteFacts({input:{title:'周期核验',currency:'CNY',months:'3',lines:[{id:'monthly',included:true,kind:'monthly',quantity:'1'},{id:'once',included:true,kind:'once',quantity:'2'}],payments:[]},totals:{total:'1960000',base:'1960000',tax:'0',once:'1420000',monthly:'180000',discount:'0',lines:[{id:'monthly',net:'180000'},{id:'once',net:'1420000'}],payments:[]}});
 assert.equal(facts.lines[0].quantity,'1');assert.equal(facts.lines[0].billingPeriodMonths,'3');assert.equal(facts.lines[0].netCents,'180000');assert.equal(facts.lines[0].fullTermNetCents,'540000');
 assert.equal(facts.lines[1].billingPeriodMonths,undefined);assert.equal(facts.lines[1].fullTermNetCents,'1420000');
});

test('公开Action新增项省略数量沿用已授权目录默认值，周期不变且明确多份服务仍保留',async()=>{
 await setup();const catalog=await action('catalog-query',{queries:['']});const monthly=catalog.items.find(item=>item.kind==='monthly');
 const request={mode:monthly.mode,currency:monthly.currency,basis:catalog.basis,adjustments:{months:'3',tax:'0',changes:[{action:'add',catalogItemId:monthly.itemId}]}};
 const omitted=await action('quote-generate',request);
 const line=omitted.quote.lines.find(item=>item.kind==='monthly');assert.equal(line.quantity,monthly.quantity);assert.equal(line.billingPeriodMonths,'3');assert.equal(line.fullTermNetCents,String(BigInt(line.netCents)*3n));
 const explicit=await action('quote-generate',{...request,adjustments:{...request.adjustments,changes:[{...request.adjustments.changes[0],quantity:'3'}]}});assert.equal(explicit.quote.lines[0].quantity,'3');assert.equal(BigInt(explicit.quote.lines[0].fullTermNetCents),BigInt(line.fullTermNetCents)*3n/BigInt(monthly.quantity));
});
