import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {routeOpenApi} from './helpers/runtime-sdk.mjs';
import {ERP_ENVIRONMENT_KEY} from '../src/server/erp/environment.ts';
import {gqlListResult,v1Ok} from './helpers/graphql-mock.mjs';
const built=await build({entryPoints:['src/server/reverse.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {reverseCustomer}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const NAME='name',OWNER='owner_id';
function fixture() {
 const state={store:new Map(),creates:0,failLink:true,link:null};
 globalThis.qiqiRuntimeTest={get:async k=>state.store.get(k)??null,set:async(k,v)=>state.store.set(k,v),delete:async k=>state.store.delete(k),
  createLinkSet:async()=>({id:'customers'}),
  listLinkSets:async()=>({items:[{id:'people',ownerKind:'app',ownerRefId:'current-app',status:'active',key:'qiqi-personnel',localType:{kind:'member'},externalType:'User',externalSystemKey:'qiqi-erp',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:'tenant1'}],nextCursor:null}),
  lookupLink:async(setId,query)=>{if(setId==='people')return{setId,localId:'member1',externalId:query.externalId};if(state.link)return state.link;throw{status:404,code:'not_found'};},
  createLink:async(setId,ids)=>{if(state.failLink)throw new Error('link_unavailable');return state.link={id:'link1',setId,...ids};}};
 globalThis.fetch=async(url,init)=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(String(url).includes('/erx/api/v1/graphql'))return v1Ok(gqlListResult([{id:'erp1',name:'测试客户',ownerUserId:'erp-user'}]));
  if(init.method==='POST'){assert.match(init.headers['Idempotency-Key'],/^invocation:[a-f0-9]{64}$/);state.creates++;assert.deepEqual(JSON.parse(init.body).values,{[NAME]:'测试客户',[OWNER]:'member1'});}
  return Response.json({recordId:'local1',values:{[NAME]:'测试客户',[OWNER]:'member1'}});
 };
 return state;
}
test('反向创建成功但 Link 失败，后续恢复只补 Link，已有 Link 再通知不创建',async()=>{
 const state=fixture();await assert.rejects(reverseCustomer('erp1','tenant1','invocation-1'),/link_unavailable/);
 assert.equal(state.creates,1);state.failLink=false;
 await reverseCustomer('erp1','tenant1','invocation-1');await reverseCustomer('erp1','tenant1','invocation-1');
 assert.equal(state.creates,1);assert.equal(state.store.size,0);assert.equal(state.link.localId,'local1');
});
test('创建结果未知时不盲目重复创建',async()=>{
 const state=fixture();state.store.set('reverse-customer:tenant1:erp1',JSON.stringify({status:'creating'}));
 await assert.rejects(reverseCustomer('erp1','tenant1','invocation-1'),/outcome_unknown/);assert.equal(state.creates,0);
});

test('响应丢失后同 invocation 重试保留原参数和 Key，恢复 Link',async()=>{
 const state=fixture();state.failLink=false;
 const original=globalThis.fetch;let lost=true;let firstKey;let firstBody;
 globalThis.fetch=async(url,init)=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(init.method==='POST' && String(url).includes('/v1/objects/accounts/records')) {
   if(lost){lost=false;firstKey=init.headers['Idempotency-Key'];firstBody=init.body;await original(url,init);throw new Error('response_lost');}
   assert.equal(init.headers['Idempotency-Key'],firstKey);assert.equal(init.body,firstBody);
   return Response.json({recordId:'local1',values:{[NAME]:'测试客户',[OWNER]:'member1'}});
  }
  return original(url,init);
 };
 await assert.rejects(reverseCustomer('erp1','tenant1','invocation-1'),/response_lost/);
 await assert.rejects(reverseCustomer('erp1','tenant1','other-invocation'),/outcome_unknown/);
 await reverseCustomer('erp1','tenant1','invocation-1');
 assert.equal(state.creates,1);assert.equal(state.link.localId,'local1');
});
