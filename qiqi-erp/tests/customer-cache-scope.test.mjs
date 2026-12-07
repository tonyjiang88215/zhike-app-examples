import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {ZHIKE_API_ORIGIN,ZHIKE_OPEN_API_BASE} from '../src/server/platform-endpoints.ts';
import {ERP_ENVIRONMENT_KEY} from '../src/server/erp/environment.ts';
import {gqlListResult,parseGraphqlListQuery,v1Ok} from './helpers/graphql-mock.mjs';
const b=await build({entryPoints:['src/server/business-view.ts'],bundle:true,write:false,platform:'node',format:'esm',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {readCustomerBusinessCacheScope}=await import(`data:text/javascript;base64,${Buffer.from(b.outputFiles[0].text).toString('base64')}`);
const base=new URL(ZHIKE_OPEN_API_BASE).pathname;
function fixture(){
 const state={mappingReads:0,customerStarted:false,projectStarted:false,customerVisible:true,projectVisible:true,recordDenied:false};
 globalThis.qiqiRuntimeTest={get:async()=>null};
 globalThis.fetch=async(url,init={})=>{
  const u=new URL(String(url));
  if(u.pathname==='/idps/userinfo')return Response.json({tenant_id:'tenant-1',tenant_name:'测试租户',user_id:'user-1'});
  if(u.origin===ZHIKE_API_ORIGIN){
   if(u.pathname.includes('/objects/accounts/records/'))return state.recordDenied?Response.json({code:'record_not_found'},{status:404}):Response.json({objectSlug:'accounts',recordId:'account-1',displayLabel:'客户',values:{}});
   if(u.pathname===base+'/link-sets'){
    const member=u.searchParams.get('key')==='qiqi-personnel';if(member)state.mappingReads++;
    return Response.json({items:[{id:member?'person-set':'customer-set',key:member?'qiqi-personnel':'qiqi-customers',ownerKind:'app',status:'active',revision:1,localType:{kind:member?'member':'record'},externalSystemKey:'qiqi-erp',externalType:member?'User':'Customer',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:'tenant-1'}],nextCursor:null});
   }
   if(u.pathname.endsWith('/lookup')){const member=u.pathname.includes('person-set');return Response.json({id:member?'person-link':'customer-link',setId:member?'person-set':'customer-set',localId:member?'member-1':'account-1',externalId:member?'user-1':'customer-1',revision:1});}
  }
  if(u.pathname==='/erx/api/v1/graphql'){
   const q=parseGraphqlListQuery(JSON.parse(init.body));let list;
   if(q.objectType==='User')list=[{id:'user-1',code:'U1',name:'用户',isLoginUser:true,isBizUser:true,disabledTime:null,statusId:'UserStatus.incumbent',mobile:null,email:null,department:null}];
   else if(q.objectType==='Customer'){state.customerStarted=true;await new Promise(r=>{state.releaseCustomer=r;});list=state.customerVisible?[{id:'customer-1',name:'客户'}]:[];}
   else if(q.objectType==='Project'){state.projectStarted=true;list=state.projectVisible?[{id:'project-1'}]:[];}
   else throw Error('unexpected_object');
   return v1Ok(gqlListResult(list));
  }
  throw Error('unexpected_request');
 };
 return state;
}
test('缓存资格复验同次复用人员映射，客户和项目核验同时启动，跨次仍重新读映射',async()=>{
 const original=globalThis.fetch,s=fixture();
 try{
  const scope=await readCustomerBusinessCacheScope('account-1');const pending=scope.verify(['project-1']);
  const deadline=Date.now()+200;while(!s.customerStarted&&Date.now()<deadline)await new Promise(r=>setImmediate(r));
  await new Promise(r=>setImmediate(r));assert.equal(s.mappingReads,1);assert.equal(s.projectStarted,true,'项目核验不等待客户请求返回');s.releaseCustomer();await pending;
  await readCustomerBusinessCacheScope('account-1');assert.equal(s.mappingReads,2,'新客户端不能沿用旧映射');
 }finally{s.releaseCustomer?.();globalThis.fetch=original;}
});
test('并行核验的客户或项目不可见均拒绝，不返回缓存',async()=>{
 const original=globalThis.fetch;
 try{for(const key of ['customerVisible','projectVisible']){
  const s=fixture();s[key]=false;const scope=await readCustomerBusinessCacheScope('account-1');const pending=scope.verify(['project-1']);
  while(!s.customerStarted)await new Promise(r=>setImmediate(r));s.releaseCustomer();await assert.rejects(pending,/customer_cache_(not_visible|project_not_visible)/);
 }}finally{globalThis.fetch=original;}
});
