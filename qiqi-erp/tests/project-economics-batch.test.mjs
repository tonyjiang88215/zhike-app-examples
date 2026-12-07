import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {compileQiqiErpSelection, queryQiqiErpList} from './helpers/runtime-sdk.mjs';

const require=createRequire(new URL('../package.json',import.meta.url));
const {build}=require('esbuild');
const compiled=await build({entryPoints:[new URL('../src/server/functions/verify-project-economics.server.ts',import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'neutral',external:['@77-zhike/app-sdk/server'],plugins:[{name:'erp-fixture',setup(p){p.onResolve({filter:/\/erp-api\.js$/},()=>({path:'erp-fixture',external:true}));}}]});
const bytes=await readFile(new URL('./fixtures/project-report-test.xlsx',import.meta.url));
const source=[{id:'p1',code:'XM000012',customerId:'c1',progressRate:0.85},{id:'p2',code:'XM999',progressRate:0.35}];
function fixture({visible=source,admin=true,exportBytes=bytes}={}){
 const calls=[];let clients=0;
 const request = {
  async graphql(body) {
   calls.push({ path: '/erx/api/v1/graphql', payload: body });
   return { rows: visible, total: { count: visible.length } };
  },
  async queryReport(id, opts) {
   calls.push({ path: '/erx/api/v1/reports/' + encodeURIComponent(id) + '/query', payload: { id, ...opts } });
   return { downloadUrl: 'https://report.example.test/export.xlsx' };
  },
 };
 const modules={'@77-zhike/app-sdk/server':{compileQiqiErpSelection,queryQiqiErpList,requireWorkspaceAdmin:async()=>{if(!admin)throw new Error('forbidden');}},'erp-fixture':{createCurrentUserErp:async()=>{clients++;return request;}}};
 const downloads=[];const m={exports:{}};
 new Function('require','module','exports','fetch',compiled.outputFiles[0].text)(name=>{assert.ok(modules[name],name);return modules[name];},m,m.exports,async(url,options)=>{downloads.push({url,options});return new Response(exportBytes);});
 return {run:m.exports.default,calls,downloads,clients:()=>clients};
}
test('管理员批量入口只查询一次报表，逐项目结果与单项目相同，进度和客户归属保持原值',async()=>{
 const batch=fixture(),result=await batch.run({projectIds:['XM000012','p2'],reportDefinitionId:'r1'});
 assert.equal(batch.clients(),1);assert.equal(batch.calls.filter(c=>c.path==='/erx/api/v1/graphql').length,1);
 const reports=batch.calls.filter(c=>c.path.startsWith('/erx/api/v1/reports/'));assert.equal(reports.length,1);
 assert.deepEqual(reports[0].payload.criteria[0],{name:'project',operator:'in',value:['Project:p1','Project:p2']});
 assert.equal(batch.downloads.length,1);assert.equal(batch.downloads[0].options.headers,undefined);assert.equal(batch.downloads[0].options.redirect,'manual');
 assert.deepEqual(result.projects,source);assert.equal(result.projects[1].customerId,undefined);
 for(const row of source){
  const single=fixture({visible:[row]}),value=await single.run({projectId:row.id,reportDefinitionId:'r1'});
  assert.deepEqual(value.project,row);
  assert.deepEqual(result.report.projects.find(p=>p.projectCode===row.code).metrics,value.report.metrics);
 }
 assert.equal(result.report.projects[1].metrics['毛利'],undefined);
});
test('任何项目不可读、身份不明或重复别名时，在报表请求前拒绝整个批次',async()=>{
 for(const ids of [['p1','missing'],['p1','XM000012'],[],Array.from({length:21},(_,i)=>`p${i}`),["p1' or 1=1"]]){
  const f=fixture();await assert.rejects(f.run({projectIds:ids,reportDefinitionId:'r1'}));
  assert.equal(f.calls.filter(c=>c.path.startsWith('/erx/api/v1/reports/')).length,0);assert.equal(f.downloads.length,0);
 }
 const denied=fixture({admin:false});await assert.rejects(denied.run({projectIds:['p1'],reportDefinitionId:'r1'}),/forbidden/);
 assert.equal(denied.clients(),0);assert.equal(denied.calls.length,0);
});
test('导出缺少任一目标项目时失败，不返回部分成功或补零',async()=>{
 const f=fixture({visible:[source[0],{id:'p3',code:'NOT_IN_REPORT'}]});
 const value=await f.run({projectIds:['p1','p3'],reportDefinitionId:'r1'});
 assert.equal(value.report.error,'project_report_project_missing_or_ambiguous');assert.equal(value.report.metrics,undefined);
});

test('真实ID查询可返回中文业务编码，按该编码精确读取成本和负毛利',async()=>{
 const exportBytes=await readFile(new URL('./fixtures/project-report-unicode.xlsx',import.meta.url));
 const f=fixture({visible:[{id:'unicode',code:'里程碑演示001',progressRate:0.5}],exportBytes});
 const result=await f.run({projectId:'unicode',reportDefinitionId:'r1'});
 assert.equal(result.project.code,'里程碑演示001');assert.equal(result.report.metrics['主营业务成本'],125.5);assert.equal(result.report.metrics['毛利'],-26.7);
 assert.deepEqual(f.calls.find(c=>c.path.startsWith('/erx/api/v1/reports/')).payload.criteria[0],{name:'project',operator:'eq',value:'Project:unicode'});
});
