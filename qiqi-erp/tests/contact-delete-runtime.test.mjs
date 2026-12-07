import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {routeOpenApi} from './helpers/runtime-sdk.mjs';
import {gqlListResult,parseGraphqlListQuery,v1Error,v1Ok} from './helpers/graphql-mock.mjs';
const built=await build({entryPoints:['src/server/contact-delete.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {syncContactDelete}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
function fixture(wrongRelation=false,deleteFails=false) {
 let exists=true,relations=[{id:'relation1',publicContactId:wrongRelation?'other':'erp1',objectType:'Customer',objectId:'customer1'}];
 const writes=[];
 globalThis.qiqiRuntimeTest={createLinkSet:async()=>({id:'set1'}),lookupLink:async()=>({setId:'set1',localId:'local1',externalId:'erp1'})};
 globalThis.fetch=async(url,init={})=>{
  const platform=await routeOpenApi(url,init);if(platform)return platform;
  if(String(url).includes('/objects/contacts/records/'))return Response.json({code:'resource_not_found'},{status:404});
  const pathname=new URL(String(url)).pathname;
  if(pathname==='/erx/api/v1/graphql'){
   const query=parseGraphqlListQuery(JSON.parse(init.body));
   return v1Ok(gqlListResult(query.objectType==='Contact'?relations:exists?[{id:'erp1'}]:[]));
  }
  const payload=init.body?JSON.parse(init.body):null;
  writes.push({pathname,method:init.method,payload});
  if(pathname==='/erx/api/v1/objects/Customer/customer1') {
   assert.equal(init.method,'PATCH');assert.deepEqual(payload.data,{contacts:[{id:'relation1',editFlag:'delete'}]});relations=[];
  }else {
   assert.equal(pathname,'/erx/api/v1/objects/PublicContact/erp1');assert.equal(init.method,'DELETE');assert.equal(relations.length,0);
   if(deleteFails)return v1Error('VALIDATION_ERROR','0002','引用限制',422);
   exists=false;
  }
  return v1Ok({id:'erp1'});
 };
 return {writes};
}
test('先解除精确 Contact 关系，再删主档；绝不删除客户',async()=>{
 const f=fixture();await syncContactDelete('local1','local','invocation1','tenant1');assert.equal(f.writes.length,2);
});
test('错误关系拒绝执行任何解除和删除',async()=>{
 const f=fixture(true);await assert.rejects(syncContactDelete('local1','local','invocation1','tenant1'),/relations_invalid/);assert.equal(f.writes.length,0);
});
test('ERP 业务拒绝返回明确删除失败',async()=>{
 fixture(false,true);await assert.rejects(syncContactDelete('local1','local','invocation1','tenant1'),/qiqi_validation_failed/);
});
