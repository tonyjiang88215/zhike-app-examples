import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {analyzeEconomics} from '../src/shared/operating-analysis.ts';
const bundle=await build({entryPoints:['src/app/agents/operating-analyst/investigate-operating.tools.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'ports',setup(p){p.onResolve({filter:/^(?:@77-zhike\/app-sdk\/server|\.\/operating-economics-cache\.js|\.\/operating-analyst\.js|\.\/operating-project-evidence\.js|\.\/customer-operations\/erp-source\.js)$/},a=>({path:a.path,external:true}));}}]});
const projectBundle=await build({entryPoints:['src/app/agents/project-assistant/investigate-operating.tools.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'ports',setup(p){p.onResolve({filter:/^(?:@77-zhike\/app-sdk\/server|\.\/operating-economics-cache\.js|\.\/operating-analyst\.js|\.\/operating-project-evidence\.js|\.\/customer-operations\/erp-source\.js)$/},a=>({path:a.path,external:true}));}}]});
function fixture(projectTool=false){let member='m1',generation='g1',fundsAllowed=true,allowed=true,changed=false,note='双方约定10月14日核对资料，仍缺客户盖章件。',state={status:'ready',epoch:'e',capturedAt:'2026-10-18T00:00:00Z',expiresAt:'2026-10-25T00:00:00Z',currencyCode:'CNY',items:[{id:'p1',code:'1',name:'亏损项目',accountId:'a1',customerId:'c1',income:100,cost:20,grossProfit:-100,received:0,progressRate:.8,plannedFinish:'2026-10-01'},{id:'p2',code:'2',name:'独立项目',accountId:null,customerId:null,grossProfit:200,income:null,cost:null,received:null,progressRate:null,plannedFinish:null}]};const kv=new Map(),calls=[];
 const dependencies={
 '@77-zhike/app-sdk/server':{defineTool:definition=>definition,getCurrentUser:()=>({workspaceMemberId:member}),getWorkspaceConnection:()=>({id:'conn',generation}),kv:{get:async k=>kv.get(k)??null,set:async(k,v)=>kv.set(k,v)}},
 './customer-operations/erp-source.js':{readOperatingMap:async()=>({directory:{items:[{id:'a1',name:'客户甲'},{id:'other',name:'另一客户'}]}})},
 './operating-economics-cache.js':{readOperatingEconomics:async()=>{if(!allowed)throw new Error('forbidden');return changed?{...state,epoch:'new'}:state;}},
 './operating-analyst.js':{createOperatingReadContext:()=>({}),analyzeOperating:async(q,s)=>{if(!allowed)throw new Error('forbidden');let r=analyzeEconomics(s??state,q,'2026-10-19');if(q.accountId==='other')throw new Error('forbidden');if(q.view==='receivables')return {...r,metrics:[{key:'contract-overdueReceivables',label:'计划逾期',value:800,unit:'CNY',knownCount:1,missingCount:0}],rows:fundsAllowed?[{kind:'customer',id:'a1',name:'客户甲',value:800,accountId:'a1'}]:[],totalRows:1};return r;},readCustomerEvidence:async q=>{calls.push(q);if(!allowed)throw new Error('forbidden');return {type:'operating-evidence-v1',accountId:'a1',accountName:'客户甲',sources:q.section==='facts'?[{id:'f1',label:'资料线索',text:'核对线索',evidenceRefs:['ref1']}]:q.section==='evidence'?[{id:'notes:n1',objectSlug:'notes',recordId:'n1',label:'结算资料',text:note}]:[{id:'note:n1',objectSlug:'notes',recordId:'n1',label:'结算资料',text:note}],notes:[]};}},
 './operating-project-evidence.js':{readOperatingProjectEvidence:async q=>{calls.push(q);if(!allowed)throw new Error('forbidden');return {projectId:q.projectId,projectName:'亏损项目',sources:[{id:'finance',label:'利润报表',text:'报表毛利-100，尚无互斥会计归集明细。'}],scopeNotes:[]};}}
 };const m={exports:{}};new Function('require','module','exports',(projectTool?projectBundle:bundle).outputFiles[0].text)(name=>{assert.ok(dependencies[name],name);return dependencies[name];},m,m.exports);
 return {run:m.exports.default.execute,definition:m.exports.default,calls,member:v=>member=v,generation:v=>generation=v,revoke:()=>allowed=false,revokeFunds:()=>fundsAllowed=false,change:()=>changed=true,note:v=>note=v};
}
const focus=(r,id)=>({action:'focus',receipt:r.receipt,candidateId:id,question:'资料是否仍待补，是否已完成？',supportTest:'有待补原文',refuteTest:'有后续完成原文'});
async function readOriginal(f){const a=await f.run({action:'scan',lens:'receivables'}),b=await f.run(focus(a,'collection:a1')),c=await f.run({action:'read',receipt:b.receipt,section:'facts',check:'context',purpose:'定位结算记录'});const d=await f.run({action:'read',receipt:c.receipt,section:'evidence',check:'support',purpose:'核对资料及完成状态',evidenceRefs:['ref1']});return f.run({action:'read',receipt:d.receipt,section:'note',check:'refute',purpose:'检查是否有完成或相反的记录',recordId:'n1'});}
const assess=(r,verdict='supported')=>({action:'assess',receipt:r.receipt,verdict,claim:'原文记载资料仍待补，未证明核对已经完成。',quotes:[{sourceId:r.sources[0].id,quote:'仍缺客户盖章件'}],counterQuotes:[],limit:'只证明客户级资料事项，未核实具体款项关联。',nextAction:'核对客户盖章件及后续完成记录。'});
test('FIT-OA-004 真实入口先扫描→选问题→查原文→评估→完成，不写ERP且不能提前结束',async()=>{
 const f=fixture(),a=await f.run({action:'scan'});assert.equal(a.projectCount,2);assert.ok(a.candidates.some(c=>c.objectId==='p2'));
 await assert.rejects(f.run({action:'finish',receipt:a.receipt}),/assessment_required/);
 const r=await readOriginal(f);await assert.rejects(f.run({action:'finish',receipt:r.receipt}),/assessment_required/);
 const reviewed=await f.run(assess(r)),done=await f.run({action:'finish',receipt:reviewed.receipt});assert.equal(done.phase,'complete');assert.equal(done.findings[0].fact.includes('0.08万元'),true);assert.equal(done.findings[0].quotes[0].quote,'仍缺客户盖章件');assert.ok(f.calls.every(c=>!('write'in c)));
});
test('FIT-OA-004 跳步、任意对象/原文ID、伪造引文与财务原因已证实均拒绝',async()=>{
 const f=fixture(),a=await f.run({action:'scan'});await assert.rejects(f.run({...focus(a,'loss:other')}),/candidate_invalid/);
 await assert.rejects(f.run({action:'read',receipt:a.receipt,section:'finance',check:'context',purpose:'查亏损'}),/focus_required/);
 const b=await f.run(focus(a,'loss:p1'));await assert.rejects(f.run({action:'read',receipt:b.receipt,section:'note',recordId:'another',check:'context',purpose:'查无关笔记'}),/source_not_observed/);
 const c=await f.run({action:'read',receipt:b.receipt,section:'finance',check:'context',purpose:'核对归集口径'});await assert.rejects(f.run({...assess(c),quotes:[{sourceId:c.sources[0].id,quote:'尚无互斥会计归集明细。'}]}),/financial_cause_unverified/);
 const r=await readOriginal(f);await assert.rejects(f.run({...assess(r),quotes:[{sourceId:r.sources[0].id,quote:'已完成'}]}),/quote_not_observed/);
});
test('FIT-OA-004 检查点按成员/连接隔离，旧批次及失权拒绝',async()=>{
 const f=fixture(),a=await f.run({action:'scan'});f.member('m2');await assert.rejects(f.run(focus(a,'loss:p1')),/receipt_unavailable/);f.member('m1');f.generation('g2');await assert.rejects(f.run(focus(a,'loss:p1')),/receipt_unavailable/);f.generation('g1');f.change();await assert.rejects(f.run(focus(a,'loss:p1')),/snapshot_changed/);
 const g=fixture(),r=await readOriginal(g);g.revoke();await assert.rejects(g.run(assess(r)),/forbidden/);
});
test('FIT-OA-004 最终重新读取引用，来源改变不交付旧原文',async()=>{
 const f=fixture(),r=await readOriginal(f),reviewed=await f.run(assess(r));f.note('后续已完成核对。');await assert.rejects(f.run({action:'finish',receipt:reviewed.receipt}),/source_changed/);
});
test('FIT-OA-004 未证实原因可以结束；不可变分支互不覆盖',async()=>{
 const f=fixture(),a=await f.run({action:'scan'}),b=await f.run(focus(a,'loss:p1')),other=await f.run(focus(a,'delivery:p1'));assert.notEqual(b.receipt,other.receipt);
 const r=await f.run({action:'read',receipt:b.receipt,section:'finance',check:'context',purpose:'检查可比会计明细'}),v=await f.run({...assess(r,'unresolved'),quotes:[],claim:'亏损原因尚未证实。'}),done=await f.run({action:'finish',receipt:v.receipt});assert.equal(done.findings[0].verdict,'unresolved');assert.equal(done.findings[0].candidateId,'loss:p1');
 await assert.rejects(f.run({action:'finish',receipt:other.receipt}),/assessment_required/);
});

test('FIT-OA-004 已知名字必须唯一获权解析，客户无风险项目也能核对其业务；支持结论需要反证读取',async()=>{
 const f=fixture(),a=await f.run({action:'scan',objectName:'客户甲',lens:'profit'});assert.ok(a.candidates.some(c=>c.id==='business:a1'));
 await assert.rejects(f.run({action:'scan',objectName:'不存在的名字'}),/name_not_unique/);
 const b=await f.run(focus(a,'business:a1')),c=await f.run({action:'read',receipt:b.receipt,section:'facts',check:'context',purpose:'定位来源'}),d=await f.run({action:'read',receipt:c.receipt,section:'evidence',check:'support',purpose:'核对原文',evidenceRefs:['ref1']});
 await assert.rejects(f.run(assess(d)),/countercheck_required/);
});
test('FIT-OA-004 财务报表可引用数值事实，不能证明原因；到达明细边界必须转评估',async()=>{
 const f=fixture(),a=await f.run({action:'scan',lens:'profit'}),b=await f.run(focus(a,'loss:p1')),r=await f.run({action:'read',receipt:b.receipt,section:'finance',check:'context',purpose:'核对报表及会计明细边界'});assert.equal(r.candidates.length,1);assert.equal(r.metrics.length,0);
 await assert.rejects(f.run({action:'read',receipt:r.receipt,section:'execution',check:'refute',purpose:'继续无效追查'}),/finance_boundary_reached/);
 const v=await f.run({...assess(r,'unresolved'),claim:'报表负毛利已知，业务原因尚未证实。',quotes:[{sourceId:r.sources[0].id,quote:'报表毛利-100'}]});const done=await f.run({action:'finish',receipt:v.receipt});assert.equal(done.findings[0].verdict,'unresolved');assert.equal(done.sources[0].origin,'finance');
});
test('FIT-OA-004 项目可读但客户资金撤权后，最终不能交付旧计划逾期金额',async()=>{
 const f=fixture(),r=await readOriginal(f),reviewed=await f.run(assess(r));f.revokeFunds();await assert.rejects(f.run({action:'finish',receipt:reviewed.receipt}),/collection_source_changed/);
});
test('FIT-OA-004 客户背景不能标为项目问题已证实，未确认关联时必须保留未证实',async()=>{
 const f=fixture(),a=await f.run({action:'scan',lens:'delivery',projectId:'p1'}),b=await f.run(focus(a,'delivery:p1')),c=await f.run({action:'read',receipt:b.receipt,section:'facts',check:'context',purpose:'定位客户背景'}),d=await f.run({action:'read',receipt:c.receipt,section:'evidence',check:'support',purpose:'核对背景资料',evidenceRefs:['ref1']}),r=await f.run({action:'read',receipt:d.receipt,section:'note',check:'refute',purpose:'检查是否明确关联当前项目',recordId:'n1'});await assert.rejects(f.run(assess(r)),/project_link_unverified/);const reviewed=await f.run(assess(r,'unresolved'));assert.equal((await f.run({action:'finish',receipt:reviewed.receipt})).findings[0].verdict,'unresolved');
});
test('FIT-OA-004 来源定位给出可直接执行的下一跳，引用与记录编号不混用',async()=>{
 const f=fixture(),a=await f.run({action:'scan',lens:'receivables'}),b=await f.run(focus(a,'collection:a1')),c=await f.run({action:'read',receipt:b.receipt,section:'facts',check:'context',purpose:'定位结算资料'});
 const next=JSON.parse(c.nextAction.slice(c.nextAction.indexOf('{'),c.nextAction.lastIndexOf('}')+1));assert.equal(next.section,'evidence');assert.deepEqual(next.evidenceRefs,['ref1']);assert.equal(next.recordId,undefined);assert.equal(next.receipt,c.receipt);
 const d=await f.run(next),original=JSON.parse(d.nextAction.slice(d.nextAction.indexOf('{'),d.nextAction.lastIndexOf('}')+1));assert.equal(original.section,'note');assert.equal(original.recordId,'n1');assert.equal(original.receipt,d.receipt);assert.equal((await f.run(original)).sources[0].original,true);
});

test('FIT-PW-004 同一项目工具读取报表数值，跨项目检查点及全局范围拒绝',async()=>{
 const f=fixture(true);await assert.rejects(f.run({action:'scan'}),/project_scope/);await assert.rejects(f.run({action:'scan',projectId:'p1',accountId:'a1'}),/project_scope/);
 const a=await f.run({action:'scan',projectId:'p1',lens:'profit'});assert.equal(a.projectId,'p1');assert.equal(a.projectCount,1);assert.equal(a.metrics.find(m=>m.key==='grossProfit').value,-100);
 const b=await f.run({...focus(a,'loss:p1'),projectId:'p1'}),r=await f.run({action:'read',projectId:'p1',receipt:b.receipt,section:'finance',check:'context',purpose:'核对项目报表口径'});assert.equal(r.projectId,'p1');
 await assert.rejects(f.run({action:'assess',projectId:'p2',...assess(r,'unresolved'),quotes:[]}),/project_scope/);
 const reviewed=await f.run({...assess(r,'unresolved'),projectId:'p1',quotes:[]});assert.equal((await f.run({action:'finish',projectId:'p1',receipt:reviewed.receipt})).phase,'complete');
});

test('FIT-OA-005 首轮概览只读缓存与获权汇总，数值观察由程序计算，不自动查原文',async()=>{
 const f=fixture(),r=await f.run({action:'scan',lens:'overview'});assert.ok(r.observations.length);assert.equal(f.calls.length,0);
 const item=r.observations.find(o=>o.id==='profit-offset');assert.ok(item.fact.includes('50%'));
 const brief=await f.run({action:'summarize',receipt:r.receipt,summary:'已知盈利被部分亏损抵消，建议优先核对亏损项目。',observationIds:[item.id]});
 assert.equal(brief.phase,'brief');assert.equal(brief.observations.length,1);assert.equal(brief.findings.length,0);assert.equal(f.calls.length,0);
 await assert.rejects(f.run({action:'focus',receipt:brief.receipt,candidateId:'loss:p1',question:'核对原因',supportTest:'支持',refuteTest:'反证'}),/already_complete/);
});
test('FIT-OA-005 概览不得引用伪造观察、旧快照或跳过深查评估',async()=>{
 const f=fixture(),r=await f.run({action:'scan',lens:'profit'});
 await assert.rejects(f.run({action:'summarize',receipt:r.receipt,summary:'概览',observationIds:['made-up']}),/observation/);
 const focused=await f.run(focus(r,'loss:p1'));await assert.rejects(f.run({action:'summarize',receipt:focused.receipt,summary:'概览',observationIds:[]}),/brief_before_investigation/);
 f.change();await assert.rejects(f.run({action:'summarize',receipt:r.receipt,summary:'概览',observationIds:[]}),/snapshot_changed/);
});
test('FIT-OA-005 单项目概览与单客户概览保持选择范围',async()=>{
 const p=fixture(true),r=await p.run({action:'scan',projectId:'p1',lens:'overview'});assert.ok(r.observations.every(o=>!o.projectId||o.projectId==='p1'));
 const done=await p.run({action:'summarize',projectId:'p1',receipt:r.receipt,summary:'这个项目报表毛利为负，原计划已过仍未完成。',observationIds:r.observations.slice(0,2).map(o=>o.id)});assert.equal(done.projectId,'p1');assert.equal(done.phase,'brief');assert.equal(p.calls.length,0);
 const f=fixture(),customer=await f.run({action:'scan',accountId:'a1',lens:'overview'});assert.equal(customer.accountId,'a1');assert.equal(customer.projectCount,1);assert.ok(customer.observations.every(o=>o.projectId!=='p2'));
});

test('FIT-OA-005 概览交付前资金撤权不可沿用旧客户逾期观察',async()=>{
 const f=fixture(),r=await f.run({action:'scan',lens:'overview'});assert.ok(r.observations.some(o=>o.id==='collection-concentration'));f.revokeFunds();await assert.rejects(f.run({action:'summarize',receipt:r.receipt,summary:'回款概览',observationIds:'["collection-concentration"]'}),/collection_source_changed/);
});
