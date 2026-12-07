import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { assertAgentSchema } from '../node_modules/@77-zhike/app-sdk/src/toolchain/agents/manifest.js';

async function compile(entry){
  const compiled=await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'current-member-fixture',setup(p){
    p.onResolve({filter:/@77-zhike\/app-sdk\/server$/},()=>({path:'sdk',namespace:'fixture'}));
    p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const defineTool=d=>d;export const getCurrentUser=()=>({workspaceMemberId:'poc-member'});export const getQiqiErpSession=async()=>({externalTenantId:'DEMO_TENANT_0001',externalUserId:'test-user',apiOrigin:'https://ai-gateway.77hub.com',graphql:async()=>({})});export const kv={get:async()=>globalThis.weeklyBriefSnapshotJson??null,set:async()=>{},setIfAbsent:async()=>true,delete:async()=>{}};`}));
  }}]});
  return import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
}
const {buildWeeklyBrief}=await compile('src/server/dashboard/brief.ts');
const {default:tool}=await compile('src/app/agents/weekly-analyst/create-weekly-brief.tools.ts');
const {isWeeklyBrief}=await compile('src/shared/brief.ts');
const snapshot=JSON.parse(await readFile('src/server/dashboard/snapshot.json','utf8'));
globalThis.weeklyBriefSnapshotJson=JSON.stringify(snapshot);
const access={role:'owner',department:'管理二部',departments:['管理二部','管理一部','管理三部']};
const input={scope:'管理二部',week:'current',topics:['staffing','certificates','age']};

test('简报使用完整分页计算事实，缺失值与单位保留，返回可展示的有界结果',async()=>{
  const report=await tool.execute(input);assert(isWeeklyBrief(report));
  assertAgentSchema(tool.inputSchema);assertAgentSchema(tool.outputSchema);
  const [staff,cert,age]=report.sections;
  assert.equal(staff.totalRows,14);assert.equal(staff.metrics[1].value,'24 人');assert.equal(staff.metrics[2].value,'3 项');
  assert.equal(cert.totalRows,47);assert.deepEqual(cert.bars.map(x=>x.value),[20,20,7]);
  assert.equal(age.totalRows,15);assert.equal(age.metrics[0].value,'31 人');
  assert(staff.rows.every(row=>row.length===5));assert.equal(staff.rows[0][3],'4');
  assert(Buffer.byteLength(JSON.stringify(report))<48000);
});

test('源数字变化带动事实和图表，不使用模型传入的数值',()=>{
  const changed=structuredClone(snapshot);
  const row=changed.review.configExceptions.find(r=>r[0]==='管理二部'&&r[3]!=null);row[2]+=2;
  const report=buildWeeklyBrief(input,access,changed);
  assert.equal(report.sections[0].metrics[1].value,'26 人');
  assert.throws(()=>buildWeeklyBrief({...input,headcount:999},access));
});

test('经理不能借报告扩大范围，假项目和无依据的追问被拒绝',async()=>{
  const manager={role:'manager',department:'管理二部',departments:['管理二部']};
  assert.throws(()=>buildWeeklyBrief({...input,scope:'全公司'},manager),/不能读取/);
  assert.throws(()=>buildWeeklyBrief({...input,scope:'管理一部'},manager),/不能读取/);
  await assert.rejects(tool.execute({...input,questions:[{topic:'staffing',project:'伪造项目'}]}),/不在/);
  await assert.rejects(tool.execute({...input,questions:[{topic:'finance',project:''}]}));
  await assert.rejects(tool.execute({...input,questions:[{topic:'staffing',project:'',question:'原因已经确定'}]}),/自由结论/);
  const selected=await tool.execute({...input,questions:[{topic:'staffing',project:'示例金融中心-063'},{topic:'certificates',project:'示例智慧园区-040'},{topic:'age',project:'示例创新基地-253'}]});
  assert(isWeeklyBrief(selected));assert.equal(selected.questions.length,3);
  assert.deepEqual(selected.questions.map(q=>q.project),['示例金融中心-063','示例智慧园区-040','示例创新基地-253']);
  assert.equal((await tool.execute({...input,project:'不存在的项目'})).sections[0].totalRows,0);
});

test('每个范围保持真实日期和明细含义，未采集不生成假项目',()=>{
  for(const scope of ['全公司',...access.departments])for(const week of ['current','prior']){
    const report=buildWeeklyBrief({...input,scope,week},access);
    assert(isWeeklyBrief(report));
  }
  const report=buildWeeklyBrief({...input,scope:'管理一部'},access);
  assert.equal(report.sections[1].status,'unavailable');assert.equal(report.sections[1].totalRows,0);
  const project=buildWeeklyBrief({...input,project:'示例创新基地-053'},access);
  assert(project.sections.every(s=>s.rows.every(row=>row[0]==='示例创新基地-053')));
});
