import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {ERP_API_ORIGIN} from '../src/server/erp/environment.ts';
const built=await build({entryPoints:['src/server/subscriptions.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {runtimeCallbackUrl,setupSubscriptions,deliveryHeaders,webhookDefIdentity,readSyncStatus,disableSubscriptions}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

// WebHookDef 已从 baseapp 迁到 OpenAPI 标准对象接口，因此断言的是 /v2/* + objectType，而不再是 baseapp 路径。
const envelope = value => Response.json({json: JSON.stringify(value)});
const listEnvelope = rows => envelope({data: {list: rows, page: {count: rows.length}}, errors: []});
// 企企要求 externalSystemCode/Type/Id 三个必填，且对 (type, id) 有唯一约束。
// externalObjectId = 工作区 ID + 用途，因此同一工作区下可以并存多个不同用途的 webhook。
const identity = {externalSystemCode: 'zhike-qiqi-customer-sync', externalObjectType: 'ZhikeWebhook', externalObjectId: 'ws1-customer-sync'};
const selfBody = extra => Response.json({scopes: ['records.read', 'records.create', 'records.update', 'records.delete',
 'webhooks.read', 'webhooks.create', 'webhooks.delete'], workspaceId: 'ws1', ...extra});

for(const duplicateReported of [false,true]) test(`追加删除订阅并重复配置，空响应与已写入恢复 ${duplicateReported}`,async()=>{
 const state={tenant:'tenant1',callbackUrl:'https://test-integration-clm.77hub.com/runtime/webhooks/test',verifyToken:'secret',subscriptionId:'s1'};
 const store=new Map([['qiqi:customer-subscription:v1',JSON.stringify(state)],['sync:callback-url',state.callbackUrl],['webhook:w1','secret']]);
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 const calls=[];
 globalThis.fetch=async(url,init={})=>{
  const target=String(url);
  if(target.includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(target.endsWith('/self'))return selfBody();
  if(target.endsWith('/webhooks'))return Response.json({items:[{id:'w1',targetUrl:state.callbackUrl,subscriptions:[['record.created','accounts'],['record.updated','accounts'],['record.created','contacts'],['record.updated','contacts'],['record.deleted','contacts']].map(([eventType,objectSlug])=>({eventType,filter:{field:'id.objectSlug',operator:'equals',value:objectSlug}}))}]});
  calls.push({target,path:new URL(target).pathname,payload:JSON.parse(JSON.parse(init.body).json)});
  assert.equal(new URL(target).origin,ERP_API_ORIGIN);
  if(new URL(target).pathname==='/v2/list')return listEnvelope([{id:'s1',callbackUrl:state.callbackUrl,verifyToken:state.verifyToken,...identity}]);
  // 子表唯一约束：已存在同一事件（成功回包丢失后重试）时 ERP 以此回包
  if(duplicateReported)return envelope({errors:[{code:'0104',message:'数据唯一约束冲突: $str.index$WebHookDefEvent.XAK1'}]});
  return envelope({success:true});
 };
 await setupSubscriptions();await setupSubscriptions();
 const updates=calls.filter(call=>call.path==='/v2/update');
 assert.equal(updates.length,1);
 assert.deepEqual(updates[0].payload,{objectType:'WebHookDef',data:{id:'s1',webHookDefEvents:[{eventDefId:'BHL4G361P930103',editFlag:'add'}]}});
 assert.equal(JSON.parse(store.get('qiqi:customer-subscription:v1')).deleteSubscribed,true);
});

test('平台隐藏回调密钥路径时用同 Installation 的 duplicate_webhook 安全恢复已有订阅',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const state={tenant:'tenant1',callbackUrl,verifyToken:'secret',subscriptionId:'s1',deleteSubscribed:true};
 const definitions=[['record.created','accounts'],['record.updated','accounts'],['record.created','contacts'],
  ['record.updated','contacts'],['record.deleted','contacts']];
 const ids=['01M37EMPB7QC4FCYQMH2X58MN4','01M37EMPF6VVPJ5G4R83CBAG69','01M37EMPM4P03H8NZNEQK7GP8E',
  '01M37EMPRS4TT3GK0SZWBETMTB','01M37EMPW4W2039850FNJZP31Z'];
 const items=definitions.map(([eventType,objectSlug],index)=>({id:ids[index],targetUrl:'https://test-integration-clm.77hub.com/…',
  subscriptions:[{eventType,filter:{field:'id.objectSlug',operator:'equals',value:objectSlug}}]}));
 const store=new Map([['qiqi:customer-subscription:v1',JSON.stringify(state)],['sync:callback-url',callbackUrl],
  ...ids.map(id=>[`webhook:${id}`,JSON.stringify({webhookId:id,secret:`secret-${id}`})])]);
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 const duplicateIds=[];
 globalThis.fetch=async(url,init={})=>{
  const target=String(url);const path=new URL(target).pathname;
  if(target.includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(target.endsWith('/self'))return selfBody();
  if(target.endsWith('/webhooks')&&init.method==='POST'){
   const body=JSON.parse(init.body);const subscription=body.subscriptions[0];
   const index=definitions.findIndex(([eventType,objectSlug])=>eventType===subscription.eventType
    && objectSlug===subscription.filter.value);
   duplicateIds.push(ids[index]);
   return Response.json({code:'duplicate_webhook',requestId:'req-test',details:{existingWebhookId:ids[index]}},{status:409});
  }
  if(target.endsWith('/webhooks'))return Response.json({items});
  if(path==='/v2/list')return listEnvelope([{id:'s1',callbackUrl,verifyToken:state.verifyToken,...identity}]);
  return envelope({success:true});
 };
 assert.deepEqual(await setupSubscriptions(),{ready:true,message:'智客和企企的同步订阅已配置'});
 assert.deepEqual(duplicateIds,ids);
});

test('订阅不存在时用 /v2/add 创建，字段沿用原 WebHookDef 模型',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const store=new Map([['sync:callback-url',callbackUrl],['webhook:w1','secret']]);
 let created=null;
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 globalThis.fetch=async(url,init={})=>{
  const target=String(url);const path=new URL(target).pathname;
  if(target.includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(target.endsWith('/self'))return selfBody();
  if(target.endsWith('/webhooks')){
   if(init.method==='POST')return Response.json({webhook:{id:'new-1'},secret:'new-secret'},{status:201});
   return Response.json({items:[{id:'w1',targetUrl:callbackUrl,subscriptions:[{eventType:'record.created',filter:{field:'id.objectSlug',operator:'equals',value:'accounts'}}]}]});
  }
  const payload=JSON.parse(JSON.parse(init.body).json);
  if(path==='/v2/list'){
   // 首次查不到，创建后再查询能查到
   return listEnvelope(created?[{id:'s9',...created.data}]:[]);
  }
  if(path==='/v2/add'){created=payload;return envelope({id:'s9'});}
  return envelope({success:true});
 };
 await setupSubscriptions();
 assert.equal(created.objectType,'WebHookDef');
 assert.deepEqual(Object.keys(created.data).sort(),
  ['callbackUrl','etcdKey','externalObjectId','externalObjectType','externalSystemCode','headers','jsfName','verifyToken','webHookDefEvents'].sort());
 assert.deepEqual(created.data.headers,{'Tenant-Id':'tenant1'});
 // 企企要求这三个必填；externalObjectId 取工作区 ID（对同一安装恒定，且不跨工作区撞唯一约束）。
 assert.deepEqual({externalSystemCode:created.data.externalSystemCode,externalObjectType:created.data.externalObjectType,
  externalObjectId:created.data.externalObjectId},identity);
 assert.deepEqual(created.data.webHookDefEvents,[{eventDefId:'BHL4G361P930101'},{eventDefId:'BHL4G361P930102'}]);
 assert.equal(JSON.parse(store.get('qiqi:customer-subscription:v1')).subscriptionId,'s9');
});

test('外部身份按"工作区 + 用途"组合，同一工作区可并存多个 webhook',()=>{
 // 不用全局常量（跨工作区会撞）；也不用裸工作区 ID（同工作区第二个 webhook 会撞）。
 assert.deepEqual(webhookDefIdentity('01KR5AZGNF4SMQJ4YFTTYAC5EP','customer-sync'),
  {externalSystemCode:'zhike-qiqi-customer-sync',externalObjectType:'ZhikeWebhook',
   externalObjectId:'01KR5AZGNF4SMQJ4YFTTYAC5EP-customer-sync'});
 assert.notEqual(webhookDefIdentity('WS1','customer-sync').externalObjectId,
  webhookDefIdentity('WS1','another-purpose').externalObjectId);
 assert.notEqual(webhookDefIdentity('WS1','customer-sync').externalObjectId,
  webhookDefIdentity('WS2','customer-sync').externalObjectId);
 for(const bad of ['','has space','a/b','x'.repeat(49)]) {
  assert.throws(()=>webhookDefIdentity(bad,'customer-sync'),/webhook_workspace_id_invalid/);
 }
 for(const bad of ['Customer-Sync','1bad','','has space','x'.repeat(32)]) {
  assert.throws(()=>webhookDefIdentity('WS1',bad),/webhook_purpose_invalid/);
 }
});

test('同回调地址但外部身份不符的遗留订阅被拒绝，不产生重复推送',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const store=new Map([['sync:callback-url',callbackUrl],['webhook:w1','secret']]);
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 globalThis.fetch=async(url,init={})=>{
  const target=String(url);const path=new URL(target).pathname;
  if(target.includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(target.endsWith('/self'))return selfBody();
  if(target.endsWith('/webhooks'))return Response.json({items:[{id:'w1',targetUrl:callbackUrl,subscriptions:[
   ['record.created','accounts'],['record.updated','accounts'],['record.created','contacts'],['record.updated','contacts'],['record.deleted','contacts']
  ].map(([eventType,objectSlug])=>({eventType,filter:{field:'id.objectSlug',operator:'equals',value:objectSlug}}))}]});
  const payload=JSON.parse(JSON.parse(init.body).json);
  if(path!=='/v2/list')throw new Error('不应发生写入：'+path);
  // 按身份查为空；按回调地址查到一条没有外部身份的遗留订阅
  return payload.criteriaStr.includes('externalObjectId')?listEnvelope([])
   :listEnvelope([{id:'legacy',callbackUrl,verifyToken:'other'}]);
 };
 await assert.rejects(setupSubscriptions(),/erp_subscription_identity_conflict/);
});

test('推送头与入站校验必须同名同值：Tenant-Id 漏写会让所有推送被拒',async()=>{
 // 入站侧（erp-webhook.ts）要求 Tenant-Id 头等于当前租户，并把它算进 SHA-1 签名。
 // 因此 WebHookDef.headers 是必需字段：漏写时订阅能建成功，但推送全部失败于投递时刻。
 assert.deepEqual(deliveryHeaders('tenant1'),{'Tenant-Id':'tenant1'});
 const inbound=readFileSync('src/server/erp-webhook.ts','utf8');
 assert.ok(inbound.includes("request.headers.get('Tenant-Id')"),'erp-webhook 必须按 Tenant-Id 校验租户');
 // 正则容忍空白/换行，只钉住"头名 + 值参与签名"这个事实（签名实现已抽成 inboundSignature，见 erp-webhook-selftest.test.mjs）。
 assert.match(inbound,/JSON\.stringify\(\{\s*'Tenant-Id':\s*tenant\s*\}\)/,'erp-webhook 必须把 Tenant-Id 算进签名');
});

test('只撤销本 App 的单一旧 Slug path 订阅并登记新订阅',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const state={tenant:'tenant1',callbackUrl,verifyToken:'secret',subscriptionId:'s1',deleteSubscribed:true};
 const store=new Map([['qiqi:customer-subscription:v1',JSON.stringify(state)],['sync:callback-url',callbackUrl],['webhook:legacy','secret']]);
 const deleted=[];const created=[];
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 globalThis.fetch=async(url,init={})=>{
  const value=String(url);const path=new URL(value).pathname;
  if(value.includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(value.endsWith('/self'))return selfBody();
  if(path==='/v2/list')return listEnvelope([{id:'s1',callbackUrl,verifyToken:state.verifyToken,...identity}]);
  if(value.endsWith('/webhooks')&&!init.method)return Response.json({items:[{id:'legacy',targetUrl:callbackUrl,subscriptions:[{eventType:'record.created',filter:{field:'id.objectId',operator:'equals',value:'accounts'}}]}]});
  if(value.endsWith('/webhooks/legacy')&&init.method==='DELETE'){deleted.push('legacy');return new Response(null,{status:204});}
  if(value.endsWith('/webhooks')&&init.method==='POST'){
   const body=JSON.parse(init.body);created.push(body.subscriptions[0]);
   return Response.json({webhook:{id:`new-${created.length}`},secret:'new-secret'},{status:201});
  }
  return envelope({success:true});
 };
 await setupSubscriptions();
 assert.deepEqual(deleted,['legacy']);
 assert.equal(created.length,5);
 assert.equal(created.every(item=>item.filter.field==='id.objectSlug'),true);
 assert.equal(store.has('webhook:legacy'),false);
});

test('撤销订阅走 /v2/delete 并在回查为空后才清理本地状态',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const store=new Map([['qiqi:customer-subscription:v1',JSON.stringify({tenant:'tenant1',callbackUrl,verifyToken:'secret',subscriptionId:'s1'})]]);
 const deleted=[];let remaining=true;
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 globalThis.fetch=async(url,init={})=>{
  const target=String(url);const path=new URL(target).pathname;
  if(path==='/v2/list')return listEnvelope(remaining?[{id:'s1',callbackUrl,verifyToken:'secret'}]:[]);
  const payload=JSON.parse(JSON.parse(init.body).json);
  assert.equal(payload.objectType,'WebHookDef');
  assert.equal(path,'/v2/delete');
  deleted.push(payload.objectId);remaining=false;
  return envelope({success:true});
 };
 const {removeErpSubscription}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 await removeErpSubscription();
 assert.deepEqual(deleted,['s1']);
 assert.equal(store.has('qiqi:customer-subscription:v1'),false);
});

test('撤销订阅时企企记录已被删除，按幂等成功继续清理本地状态',async()=>{
 const callbackUrl='https://test-integration-clm.77hub.com/runtime/webhooks/test';
 const store=new Map([['qiqi:customer-subscription:v1',JSON.stringify({tenant:'tenant1',callbackUrl,verifyToken:'secret',subscriptionId:'s1'})]]);
 globalThis.qiqiRuntimeTest={get:async key=>store.get(key),set:async(k,v)=>store.set(k,v),delete:async key=>store.delete(key)};
 globalThis.fetch=async(url,init={})=>{
  const path=new URL(String(url)).pathname;
  if(path==='/v2/list')return listEnvelope([{id:'s1',callbackUrl,verifyToken:'secret'}]);
  assert.equal(path,'/v2/delete');
  const payload=JSON.parse(JSON.parse(init.body).json);
  assert.equal(payload.objectId,'s1');
  return envelope({errors:[{code:'0100',message:'对象不存在或已被删除',description:'entity WebHookDef not found: batchDelete'}]});
 };
 const {removeErpSubscription}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 await removeErpSubscription();
 assert.equal(store.has('qiqi:customer-subscription:v1'),false);
});

test('默认只接受平台 HTTPS Runtime Handler 地址',()=>{
 assert.equal(runtimeCallbackUrl('https://test-integration-clm.77hub.com/runtime/webhooks/abc_123'),
  'https://test-integration-clm.77hub.com/runtime/webhooks/abc_123');
 for(const value of ['http://test-integration-clm.77hub.com/runtime/webhooks/x',
  'https://test-integration-clm.77hub.com/runtime/webhooks/x?token=secret',
  'https://test-integration-clm.77hub.com/other/x',' not-a-url ']) {
  assert.throws(()=>runtimeCallbackUrl(value),/webhook_handler_url_invalid/);
 }
});

test('App 只接受宿主已校验的 HTTPS 或 loopback Handler 地址形状',()=>{
 assert.equal(runtimeCallbackUrl('http://127.0.0.1:8003/runtime/webhooks/abc_123'),
  'http://127.0.0.1:8003/runtime/webhooks/abc_123');
 assert.equal(runtimeCallbackUrl('http://localhost:8003/runtime/webhooks/abc_123'),
  'http://localhost:8003/runtime/webhooks/abc_123');
 for(const value of ['http://release-db.example/runtime/webhooks/x',
  'http://127.0.0.2:8003/runtime/webhooks/x',
  'http://127.0.0.1:8003/runtime/webhooks/x?token=secret']) {
  assert.throws(()=>runtimeCallbackUrl(value),/webhook_handler_url_invalid/);
 }
});
