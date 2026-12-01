import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {routeOpenApi} from './helpers/runtime-sdk.mjs';
const built=await build({entryPoints:['src/server/contact-delete.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {syncContactDelete}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
function fixture(wrongRelation=false,deleteFails=false) {
 let exists=true,relations=[{id:'relation1',publicContactId:wrongRelation?'other':'erp1',objectType:'Customer',objectId:'customer1'}];
 const writes=[];
 globalThis.qiqiRuntimeTest={createLinkSet:async()=>({id:'set1'}),lookupLink:async()=>({setId:'set1',localId:'local1',externalId:'erp1'})};
 globalThis.fetch=async(url,init={})=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(String(url).includes('/objects/contacts/records/'))return Response.json({code:'resource_not_found'},{status:404});
  const payload=JSON.parse(JSON.parse(init.body).json);
  if(String(url).endsWith('/list'))return Response.json({json:JSON.stringify({data:{list:payload.objectType==='Contact'?relations:exists?[{id:'erp1'}]:[]}})});
  writes.push(payload);
  if(payload.objectType==='Customer') {
   assert.ok(String(url).endsWith('/update'));assert.deepEqual(payload.data,{id:'customer1',contacts:[{id:'relation1',editFlag:'delete'}]});relations=[];
  }else {
   assert.equal(payload.objectType,'PublicContact');assert.equal(relations.length,0);
   if(deleteFails)return Response.json({json:JSON.stringify({type:'error',code:'0002',message:'引用限制'})});
   exists=false;
  }
  return Response.json({json:JSON.stringify({success:true})});
 };
 return {writes};
}
test('先解除精确 Contact 关系，再删主档；绝不删除客户',async()=>{
 const f=fixture();await syncContactDelete('local1','local','invocation1','tenant1');assert.equal(f.writes.length,2);
});
test('错误关系拒绝执行任何解除和删除',async()=>{
 const f=fixture(true);await assert.rejects(syncContactDelete('local1','local','invocation1','tenant1'),/relations_invalid/);assert.equal(f.writes.length,0);
});
test('ERP HTTP 200 内 type:error 仍是删除失败',async()=>{
 fixture(false,true);await assert.rejects(syncContactDelete('local1','local','invocation1','tenant1'),/qiqi_business_failed/);
});
