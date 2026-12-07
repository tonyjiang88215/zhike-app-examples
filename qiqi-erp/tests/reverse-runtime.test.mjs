import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {routeOpenApi} from './helpers/runtime-sdk.mjs';
import {ZHIKE_OPEN_API_BASE} from '../src/server/platform-endpoints.ts';
import {gqlListResult,parseGraphqlListQuery,v1Ok} from './helpers/graphql-mock.mjs';
const built=await build({entryPoints:['src/app/webhooks/qiqi-customer.webhook.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {handleQiqiCustomer:handler}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const context={invocationId:'test',attemptId:'test'};
const PHONE='phone';
function fixture() {
 const state={writes:0,mobile:'13800000001',calls:0,store:new Map(),linked:true};
 const subscription={tenant:'tenant1',callbackUrl:'https://test.invalid/hook',verifyToken:'test-secret'};
 state.store.set('qiqi:customer-subscription:v1',JSON.stringify(subscription));
 globalThis.qiqiRuntimeTest={get:async key=>state.store.get(key)??null,set:async(k,v)=>state.store.set(k,v),delete:async k=>state.store.delete(k),
  createLinkSet:async()=>({id:'set1'}),lookupLink:async()=>{if(!state.linked)throw{status:404,code:'not_found'};return{setId:'set1',localId:'local1',externalId:'external1'};}};
 globalThis.fetch=async(url,init)=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  state.calls++;
  if(String(url).includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(String(url).includes('/erx/api/v1/graphql'))return v1Ok(gqlListResult([{id:'external1',mobile:'13800000002'}]));
  if(init.method==='PATCH'){assert.match(init.headers['Idempotency-Key'],/^invocation:[a-f0-9]{64}$/);state.writes++;state.mobile=JSON.parse(init.body).values[PHONE];}
  return Response.json({recordId:'local1',values:{[PHONE]:state.mobile}});
 };
 const request=async(overrides={},valid=true)=>{
  const body=JSON.stringify({tenantId:'tenant1',objectName:'PublicContact',objectId:'external1',operation:'update',...overrides});
  const digest=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(subscription.callbackUrl+JSON.stringify({'Tenant-Id':'tenant1'})+body+subscription.verifyToken));
  const signature=valid?Buffer.from(digest).toString('hex'):'invalid';
  return new Request(subscription.callbackUrl,{method:'POST',headers:{'Tenant-Id':'tenant1',signature},body});
 };
 return {state,request};
}
test('ERP update 经完整 Handler 验签、回读、Link 反查、PATCH；再次通知不回写',async()=>{
 const f=fixture();assert.equal((await handler(await f.request(),context)).status,200);
 assert.equal(f.state.mobile,'13800000002');assert.equal(f.state.writes,1);
 await handler(await f.request(),context);assert.equal(f.state.writes,1);
});
test('错误签名和错租户不能触发能力调用',async()=>{
 const f=fixture();await assert.rejects(handler(await f.request({},false),context),/signature_invalid/);
 await assert.rejects(handler(await f.request({tenantId:'other'}),context),/identity_invalid/);
 assert.equal(f.state.calls,0);assert.equal(f.state.writes,0);
});
test('未映射的 PublicContact 不创建智客联系人',async()=>{
 const f=fixture();f.state.linked=false;await handler(await f.request(),context);assert.equal(f.state.writes,0);
});
test('本 App 的可信智客创建回流在 Link 尚未保存前即跳过',async()=>{
 const f=fixture();f.state.store.set('webhook:w1',JSON.stringify({secret:'zhike-secret'}));
 globalThis.fetch=async()=>{f.state.calls++;return Response.json({workspaceId:'tenant1',clientId:'own-client'});};
 const body=JSON.stringify({webhookId:'w1',events:[{eventType:'record.created',id:{workspaceId:'tenant1',objectSlug:'accounts',recordId:'new-record'},actor:{type:'integration',id:'own-client'}}]});
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('zhike-secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature='v1='+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body))).toString('hex');
 const request=new Request('https://test.invalid/runtime/webhooks/test',{method:'POST',headers:{'x-zhike-webhook-id':'w1','x-zhike-signature':signature,'idempotency-key':'test-event'},body});
 assert.equal((await handler(request,context)).status,200);assert.equal(f.state.calls,1);assert.equal(f.state.writes,0);
 assert.equal(f.state.store.has('sync:callback-url'),false,'内部 Request.url 不得写为公网订阅地址');
});

test('ERP 删除通知经完整 Handler 删除精确智客联系人，重复和客户删除不产生额外写入',async()=>{
 const f=fixture();let exists=true;let deletes=0;
 globalThis.fetch=async(url,init={})=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(String(url).includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(String(url).endsWith('/erx/api/v1/graphql'))return v1Ok(gqlListResult([]));
  assert.equal(String(url),`${ZHIKE_OPEN_API_BASE}/objects/contacts/records/local1`);
  if(init.method==='DELETE'){assert.match(init.headers['Idempotency-Key'],/^invocation:[a-f0-9]{64}$/);exists=false;deletes++;return new Response(null,{status:204});}
  return exists?Response.json({recordId:'local1',values:{}}):Response.json({code:'resource_not_found'},{status:404});
 };
 assert.equal((await handler(await f.request({operation:'delete'}),context)).status,200);
 assert.equal(exists,false);assert.equal(deletes,1);
 await handler(await f.request({operation:'delete'}),context);assert.equal(deletes,1);
 await handler(await f.request({objectName:'Customer',operation:'delete'}),context);assert.equal(deletes,1);
});
test('ERP 删除映射读取失败不删除智客数据',async()=>{
 const f=fixture();globalThis.qiqiRuntimeTest.lookupLink=async()=>{throw new Error('scope_denied');};
 await assert.rejects(handler(await f.request({operation:'delete'}),context),/scope_denied/);assert.equal(f.state.writes,0);
});

test('智客联系人删除经签名 Handler 调用 ERP delete，迟到创建不重建',async()=>{
 const f=fixture();let exists=true;let deletes=0;
 f.state.store.set('webhook:w1',JSON.stringify({secret:'zhike-secret'}));
 globalThis.fetch=async(url,init={})=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(String(url).endsWith('/self'))return Response.json({workspaceId:'tenant1',clientId:'own-client'});
  if(String(url).includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
  if(String(url).includes('/objects/contacts/records/'))return Response.json({code:'resource_not_found'},{status:404});
  const pathname=new URL(String(url)).pathname;
  if(pathname==='/erx/api/v1/objects/PublicContact/external1'){assert.equal(init.method,'DELETE');exists=false;deletes++;return v1Ok({id:'external1'});}
  assert.equal(pathname,'/erx/api/v1/graphql');
  const query=parseGraphqlListQuery(JSON.parse(init.body));
  if(query.objectType==='Contact')return v1Ok(gqlListResult([]));
  assert.equal(query.objectType,'PublicContact');
  return v1Ok(gqlListResult(exists?[{id:'external1'}]:[]));
 };
 async function send(eventType,deliveryId) {
  const body=JSON.stringify({webhookId:'w1',events:[{eventType,id:{workspaceId:'tenant1',objectSlug:'contacts',recordId:'local1'}}]});
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('zhike-secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature='v1='+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body))).toString('hex');
  return handler(new Request('https://test.invalid/hook',{method:'POST',headers:{'x-zhike-webhook-id':'w1','x-zhike-signature':signature,'idempotency-key':deliveryId},body}),context);
 }
 assert.equal((await send('record.deleted','delete1')).status,200);assert.equal(deletes,1);assert.equal(exists,false);
 await send('record.deleted','delete2');assert.equal(deletes,1);
 await send('record.created','old-create');assert.equal(deletes,1);
});
