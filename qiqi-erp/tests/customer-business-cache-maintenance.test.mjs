import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/server/functions/manage-customer-business-cache.server.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'ports',setup(p){
 const names=[[/@77-zhike\/app-sdk\/server$/,'sdk'],[/customer-business-cache\.js$/,'cache'],[/erp-context\.js$/,'context'],[/customer-mapping\.js$/,'mapping'],[/zhike-open-api\.js$/,'api'],[/read-customer-financial-detail\.server\.js$/,'read']];
 for(const [filter,path] of names)p.onResolve({filter},()=>({path,namespace:'ports'}));
 const contents={sdk:`export const requireWorkspaceAdmin=async()=>{if(!globalThis.cm.admin)throw Error('admin_required');};export const getSetting=async()=>({value:structuredClone(globalThis.cm.value),revision:globalThis.cm.revision});export const setSetting=async(_key,value,options)=>{if(options.expectedRevision!==globalThis.cm.revision)throw Error('revision_changed');globalThis.cm.value=structuredClone(value);return{value:structuredClone(value),revision:++globalThis.cm.revision};};`,cache:`export const CUSTOMER_CACHE_TTL=604800;export const customerCacheSettingKey=async()=>'cache-key';`,context:`export const connectionContext=async()=>({externalTenantId:'tenant-a'});`,mapping:`export const findCustomerSet=async()=>({id:'set-a'});`,api:`export class OpenApiDataError extends Error {constructor(status){super('service_unavailable');this.status=status;}} export const listLinks=async()=>({items:[{localId:'account-a'},{localId:'account-b'}],nextCursor:null});export const getRecord=async(_object,id)=>{if(globalThis.cm.crmUnavailable)throw new OpenApiDataError(503);return{recordId:id,displayLabel:id};};`,read:`export default async()=>{globalThis.cm.reads++;if(globalThis.cm.fail)throw Error('erp_unavailable');return{status:'ready',cacheInfo:{stored:!globalThis.cm.notStored}};};`};
 p.onLoad({filter:/.*/,namespace:'ports'},a=>({contents:contents[a.path]}));
}}]});const {default:manage}=await import(`data:text/javascript;base64,${Buffer.from(b.outputFiles[0].text).toString('base64')}`);
test('管理员刷新固定当前成员客户范围，逐位KV写入才登记，完整后才能标为完成',async()=>{
 globalThis.cm={admin:true,value:null,revision:0,reads:0};cm.crmUnavailable=true;await assert.rejects(manage({action:'status'}),/service_unavailable/);assert.equal(cm.revision,0);cm.crmUnavailable=false;const status=await manage({action:'status'});assert.equal(status.customers.length,2);
 const start=await manage({action:'begin',expectedRevision:status.revision});assert.equal(start.ttlDays,7);
 await assert.rejects(manage({action:'finish',epoch:start.epoch,expectedRevision:start.revision}),/incomplete/);
 await assert.rejects(manage({action:'warm',epoch:start.epoch,recordId:'outside'}),/changed/);assert.equal(cm.reads,0);
 cm.notStored=true;await assert.rejects(manage({action:'warm',epoch:start.epoch,recordId:'account-a'}),/not_stored/);assert.equal(cm.value.completedIds.length,0);cm.notStored=false;
 await assert.rejects(manage({action:'warm',epoch:start.epoch,recordId:'account-a'}),/refresh_wait/);assert.equal(cm.reads,1);cm.value.lastWarmStartedAt=new Date(Date.now()-61000).toISOString();
 await manage({action:'warm',epoch:start.epoch,recordId:'account-a'});cm.value.lastWarmStartedAt=new Date(Date.now()-61000).toISOString();const last=await manage({action:'warm',epoch:start.epoch,recordId:'account-b'});
 const done=await manage({action:'finish',epoch:start.epoch,expectedRevision:last.revision});assert.ok(done.finishedAt);assert.equal(done.completedCount,2);
 const restart=await manage({action:'begin',expectedRevision:done.revision});await assert.rejects(manage({action:'warm',epoch:start.epoch,recordId:'account-a'}),/changed/);assert.notEqual(restart.epoch,start.epoch);assert.equal(restart.nextAllowedAt,last.nextAllowedAt);await assert.rejects(manage({action:'warm',epoch:restart.epoch,recordId:'account-a'}),/refresh_wait/);assert.equal(cm.reads,3);
 cm.admin=false;await assert.rejects(manage({action:'begin',expectedRevision:cm.revision}),/admin_required/);
});
