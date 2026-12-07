import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

async function compile(entry){
  const output=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'readonly-sdk-fixture',setup(p){
    p.onResolve({filter:/@77-zhike\/app-sdk\/server$/},()=>({path:'sdk',namespace:'fixture'}));
    p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const getCurrentUser=()=>({workspaceMemberId:'ordinary-poc-member'});export const getSetting=async key=>globalThis.weeklyAnalysisSettings.get(key)||{value:null,revision:0};export const defineTool=definition=>definition;export const getQiqiErpSession=async()=>({externalTenantId:'DEMO_TENANT_0001',externalUserId:'test-user',apiOrigin:'https://ai-gateway.77hub.com',graphql:async()=>({})});export const kv={get:async()=>globalThis.weeklyAnalysisSnapshotJson??null,set:async()=>{},setIfAbsent:async()=>true,delete:async()=>{}};`}));
  }}]});
  return import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
}
const {buildWeeklyEvidence}=await compile('src/server/dashboard/analysis.ts');
const {reportEvidenceFor}=await compile('src/server/dashboard/report-evidence.ts');
const {default:tool}=await compile('src/app/agents/weekly-analyst/read-weekly-evidence.tools.ts');
const snapshot=JSON.parse(await readFile('src/server/dashboard/snapshot.json','utf8'));
globalThis.weeklyAnalysisSnapshotJson=JSON.stringify(snapshot);
const owner={role:'owner',department:'管理二部',departments:['管理二部','管理一部']};
const manager={role:'manager',department:'管理二部',departments:['管理二部']};
const query=(section,extra={})=>({scope:'管理二部',week:'current',section,...extra});
const metric=(result,label)=>result.metrics.find(x=>x.label===label)?.value;

test('报告依据保留真实日期、百分比、缺失和分页范围，演示不成为经营事实',()=>{
  const overview=reportEvidenceFor(buildWeeklyEvidence(query('overview'),owner)).map(x=>JSON.parse(x.dataset));
  const asOf=overview.find(x=>x.measures.some(m=>m.label==='在职人数'));
  assert.equal(asOf.dataAsOf,'2026-11-19T00:00:00+08:00');
  const certificateIndex=asOf.measures.findIndex(m=>m.label==='保安证持证率');
  assert.equal(asOf.totals[certificateIndex].value,'0.8047');
  const weekly=overview.find(x=>x.measures.some(m=>m.label==='已知配置缺口 / 人'));
  assert.equal(weekly.period.label,'2026-11-09 至 2026-11-15');
  const staffing=reportEvidenceFor(buildWeeklyEvidence(query('staffing'),owner)).map(x=>JSON.parse(x.dataset));
  assert(staffing.filter(x=>x.rows.length).every(x=>x.coverage==='limited'&&x.totals.every(c=>c.status==='not_applicable')));
  assert(staffing.some(x=>x.rows.some(r=>r.cells.some(c=>c.value===null&&c.status==='no_data'))));
  const certificatePages=[0,20,40].map(offset=>buildWeeklyEvidence(query('certificates',{offset}),owner));
  assert.equal(certificatePages.flatMap(reportEvidenceFor).flatMap(x=>JSON.parse(x.dataset).rows).length,47);
  assert.deepEqual(reportEvidenceFor(buildWeeklyEvidence(query('demonstrations'),owner)),[]);
  assert.deepEqual(reportEvidenceFor(buildWeeklyEvidence(query('certificates',{scope:'管理一部'}),owner)),[]);
});

test('分析工具保留当前 PoC 成员访问方式，未知范围和伪造授权参数拒绝',async()=>{
  globalThis.weeklyAnalysisSettings=new Map();
  assert.equal((await tool.execute(query('overview'))).scope,'管理二部');
  assert.throws(()=>buildWeeklyEvidence(query('overview',{scope:'全公司'}),manager),/不能读取/);
  assert.throws(()=>buildWeeklyEvidence(query('overview',{scope:'管理一部'}),manager),/不能读取/);
  assert.throws(()=>buildWeeklyEvidence(query('overview',{scope:'伪造部门'}),owner),/不能读取/);
  await assert.rejects(tool.execute({...query('overview'),workspaceId:'other'}),/范围无效/);
  assert.throws(()=>buildWeeklyEvidence(query('overview',{offset:-1}),owner),/范围无效/);
});

test('持证全量与缺失状态和看板一致，分页不丢项目且汇总不随页改变',()=>{
  const pages=[0,20,40].map(offset=>buildWeeklyEvidence(query('certificates',{offset}),owner));
  assert.deepEqual(pages.map(x=>x.rows.length),[20,20,7]);
  assert.deepEqual(pages.map(x=>x.nextOffset),[20,40,-1]);
  assert.equal(new Set(pages.flatMap(x=>x.rows.map(r=>r[0]))).size,47);
  assert.deepEqual(pages.map(x=>x.metrics),[pages[0].metrics,pages[0].metrics,pages[0].metrics]);
  assert.equal(metric(pages[0],'持证率不足 100% / 项'),'20');
  assert.equal(metric(pages[0],'持证率未记录 / 项'),'7');
  const absent=buildWeeklyEvidence(query('certificates',{scope:'管理一部'}),owner);
  assert.equal(absent.dataKind,'unavailable');assert.deepEqual(absent.metrics,[]);
});

test('同项目连续两周打卡可比较，未记录的前周不会变成零',()=>{
  const result=buildWeeklyEvidence(query('attendance',{project:'示例物流园区-062'}),owner);
  assert.equal(result.totalRows,1);assert.deepEqual(result.rows[0].slice(2),['650','566','646','559','87']);
  const data=structuredClone(snapshot),project=data.departments[1].projects[0];project.prior=null;
  const missing=buildWeeklyEvidence(query('attendance',{project:project.name}),owner,[],data);
  assert.equal(missing.rows[0][2],'未记录');assert.equal(metric(missing,'上周打卡差额 / 人次（已记录）'),'未记录');
});

test('督导下钻返回同项目原检查项，不能把演示整改当作真实跟进',async()=>{
  globalThis.weeklyAnalysisSettings=new Map();
  const result=await tool.execute(query('inspections',{project:'示例创新基地-053'}));
  assert.deepEqual(result.rows.map(r=>r[2]).sort(),['2026-11-03','2026-11-13']);
  assert.equal(metric(result,'两周同项目同检查项均扣分'),'1');
  assert.equal((await tool.execute(query('followups',{project:'示例创新基地-053'}))).totalRows,0);
  const demo=await tool.execute(query('demonstrations',{project:'示例创新基地-053'}));
  assert.equal(demo.dataKind,'demo');assert.equal(demo.totalRows,1);
});

test('人工跟进从当前安装读取，按部门和项目过滤，只读不保存',async()=>{
  const record={id:'f1',department:'管理二部',project:'示例创新基地-053',title:'现场复查',owner:'经理',due:'2026-11-30',status:'待复查',baseline:'检查记录',actions:[{date:'2026-11-22T00:00:00Z',text:'补充了现场核对记录',actor:'member-a',status:'待复查'}]};
  globalThis.weeklyAnalysisSettings=new Map([['weekly-followups-v4:管理二部',{value:{records:[record],requests:['f1']},revision:1}]]);
  const before=JSON.stringify([...globalThis.weeklyAnalysisSettings]);
  const result=await tool.execute(query('followups',{project:'示例创新基地-053'}));
  assert.equal(result.dataKind,'recorded');assert.equal(result.totalRows,1);assert.match(result.rows[0][7],/现场核对记录/);
  assert.equal((await tool.execute(query('followups',{scope:'管理一部'}))).totalRows,0);
  assert.equal(JSON.stringify([...globalThis.weeklyAnalysisSettings]),before);
});

test('资金98条完整分页、金额与原始数据一致，空白已收不被补零',()=>{
  const result=buildWeeklyEvidence(query('finance'),owner);
  assert.equal(result.totalRows,98);assert.equal(metric(result,'未收余额'),'502.94 万元');
  const all=[0,20,40,60,80].flatMap(offset=>buildWeeklyEvidence(query('finance',{offset}),owner).rows);
  assert.equal(all.length,98);assert(all.some(row=>row[6]==='未记录'));
  assert.equal(buildWeeklyEvidence(query('finance',{week:'prior'}),owner).period,'2026-11-19 未收款报表');
  const modified=structuredClone(snapshot);modified.verified.finance.records[0].outstandingAmountFen+=1000000;
  assert.equal(metric(buildWeeklyEvidence(query('finance'),owner,[],modified),'未收余额'),'503.94 万元');
});

test('部门概况与可见卡片同源，公司快照不混算；督导次数不冒充检查项数',()=>{
  const department=buildWeeklyEvidence(query('overview'),owner),company=buildWeeklyEvidence(query('overview',{scope:'全公司'}),owner);
  assert.equal(metric(department,'在职人数'),'770');assert.equal(metric(department,'保安证持证率'),'80.47%');assert.equal(metric(department,'不参与持证率人数'),'2');assert.match(department.period,/11-19/);
  assert.equal(metric(company,'在职人数'),'2685');assert.match(company.period,/11-22/);
  assert.equal(buildWeeklyEvidence(query('overview',{project:'示例创新基地-053'}),owner).dataKind,'unavailable');
  const inspection=buildWeeklyEvidence(query('inspections'),owner);
  assert.equal(metric(inspection,'原报表本周检查次数'),'12');assert.equal(metric(inspection,'原报表本周覆盖项目'),'11');
  assert.equal(metric(inspection,'原报表本周扣分绝对值'),'32');
  const prior=buildWeeklyEvidence(query('inspections',{week:'prior'}),owner);
  assert(prior.rows.every(row=>row[2]<='2026-11-08'));assert.equal(metric(prior,'原报表本周扣分绝对值'),undefined);
  assert.equal(buildWeeklyEvidence(query('alerts'),owner).dataKind,'unavailable');
  assert.equal(buildWeeklyEvidence(query('daily'),owner).dataKind,'unavailable');
  assert.equal(buildWeeklyEvidence(query('acknowledgments',{project:'示例金融中心-255'}),owner).rows[0][2],'3');
});

test('需核对配置清单与全部长保项目分别返回，缺口人数不会冒充项目数',()=>{
  const overview=buildWeeklyEvidence(query('overview'),owner),staffing=buildWeeklyEvidence(query('staffing'),owner);
  assert.equal(metric(overview,'长保项目总数 / 项（11/16–22）'),'47');
  assert.equal(metric(overview,'周配置需核对项目 / 项（非全部项目）'),'14');
  assert.equal(metric(overview,'已知配置缺口 / 人'),'24');
  assert.equal(staffing.totalRows,14);
  assert.equal(metric(staffing,'有实配人数 / 项'),'11');
  assert.equal(metric(staffing,'实配未记录 / 项'),'3');
  const modified=structuredClone(snapshot);modified.review.projectManagement.long.find(x=>x[0]==='管理二部')[1]=48;
  const next=buildWeeklyEvidence(query('overview'),owner,[],modified);
  assert.equal(metric(next,'长保项目总数 / 项（11/16–22）'),'48');
  assert.equal(metric(next,'周配置需核对项目 / 项（非全部项目）'),'14');
  assert.equal(metric(next,'已知配置缺口 / 人'),'24');
});

test('全部数据类别有界且保留来源、日期与数据性质，超长跟进显式节选',()=>{
  for(const section of tool.inputSchema.properties.section.enum){
    const result=buildWeeklyEvidence(query(section),owner);
    assert(result.source&&result.period&&result.dataKind);assert(result.rows.length<=20);
    assert(Buffer.byteLength(JSON.stringify(result))<192*1024);
    for(const scope of ['管理二部','全公司'])for(const week of ['current','prior']){
      const report=reportEvidenceFor(buildWeeklyEvidence(query(section,{scope,week}),owner));
      assert(report.length<=12);assert(report.every(x=>x.dataset.length<=8192));
    }
  }
  const result=buildWeeklyEvidence(query('followups'),owner,[{id:'f',department:'管理二部',project:'示例创新基地-053',title:'复查',owner:'经理',due:'2026-11-30',status:'待复查',baseline:'依据',actions:[{date:'2026-11-22',text:'长记录'.repeat(2000),actor:'a',status:'待复查'}]}]);
  assert(result.rows[0][7].endsWith('（节选，完整内容见跟进记录）'));
  assert(result.rows[0][7].length<2000);
});
