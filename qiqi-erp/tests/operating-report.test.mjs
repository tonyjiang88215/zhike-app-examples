import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {analyzeEconomics} from '../src/shared/operating-analysis.ts';
import {narrativeFixture} from './helpers/operating-report-narrative.mjs';

const entries=['drill-report-data','read-report-business','prepare-operating-report','focus-report-topic','read-report-evidence','assess-report-topic','render-report-chart','render-report-table','write-report-section','write-report-analysis','render-operating-report'];
const bundles=await Promise.all(entries.map(key=>build({entryPoints:[`src/app/agents/operating-report-analyst/${key}.tools.ts`],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'read-boundaries',setup(p){p.onResolve({filter:/^(?:@77-zhike\/app-sdk\/server|\.\/operating-report-document\.js|\.\/operating-economics-cache\.js|\.\/operating-analyst\.js|\.\/operating-project-evidence\.js|\.\/customer-operations\/erp-source\.js|\.\/zhike-open-api\.js|\.\/customer-operations\/commercial\.js)$/},a=>({path:a.path,external:true}));}}]})));
function fixture({unknown=false,unavailable=false,empty=false,truthModeUnavailable=false}={}){
 let member='m1',generation='g1',allowed=true,note='本次结算资料仍缺客户盖章件，未确认具体付款计划。',funds=800,truthText='客户仍需补充确认材料';
 const calls=[],queries=[],kv=new Map(),reports=[];let contexts=0,reportFailure=false;
 const state={status:'ready',epoch:'epoch1',capturedAt:'2026-10-18T00:00:00Z',expiresAt:'2026-10-25T00:00:00Z',currencyCode:'CNY',completed:14,total:14,items:empty?[]:Array.from({length:14},(_,i)=>({id:`p${i+1}`,code:`XM${i+1}`,name:`项目${i+1}`,accountId:i===13?null:'a1',accountName:i===13?null:'客户甲',customerId:i===13?null:'c1',income:100,cost:i===0&&unknown?null:20,grossProfit:i===0?-100:i===1&&unknown?null:200,received:0,progressRate:i===0?.8:i===1?null:i===2?1:0,plannedFinish:i===2?null:'2026-10-01'}))};
 const ports={
  './operating-report-document.js':{publishOperatingDocument:async report=>{if(reportFailure)throw new Error('report_service_unavailable');reports.push(report);return {type:'operating-report-artifact-v1',phase:'complete',reportId:report.reportId,artifactId:'01M5GNN16V8GZD40GYJM76Z8KK',title:report.headline,summary:report.summary.slice(0,300),scope:report.packet.scope,asOfDate:report.packet.asOfDate,createdAt:report.createdAt,projectCount:report.packet.projectCount,sectionCount:report.sections.length,metrics:[]};}},
  '@77-zhike/app-sdk/server':{defineTool:d=>d,getCurrentUser:()=>({workspaceMemberId:member}),getWorkspaceConnection:()=>({id:'conn1',generation}),kv:{get:async k=>kv.get(k)??null,set:async(k,v)=>{if(new TextEncoder().encode(v).length>64*1024)throw new Error('runtime_kv_value_too_large');kv.set(k,v);}}},
  './zhike-open-api.js':{OpenApiDataError:class extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}},
   queryBusinessTruth:async q=>{calls.push(q);if(truthModeUnavailable)throw new ports['./zhike-open-api.js'].OpenApiDataError(403,'execution_mode_not_supported');if(!allowed)throw new Error('forbidden');const record=q.records[0];return {items:[{record:{...record,displayLabel:record.objectSlug==='accounts'?'客户甲':'增购'},data:{availability:{status:'partial',reasons:['incomplete_coverage']},hasMoreBusinessFacts:true,hasMoreOngoingStates:false,hasMoreContactDynamics:false,asOf:new Date().toISOString(),businessFacts:[{title:'业务条件',evidenceSummary:truthText,occurredAt:'2026-10-18T00:00:00Z',evidenceRefs:[record.objectSlug==='accounts'?'a-ref':'o-ref']}],currentState:{text:'核对需求与后续确认',effectiveAt:'2026-10-18T00:00:00Z',evidenceRefs:[]},ongoingStates:[{type:'采购确认',text:'等待材料确认',anchorAt:'2026-10-18T00:00:00Z',activeSince:'2026-10-18T00:00:00Z',calculatedAt:'2026-10-19T00:00:00Z',ageDays:1,durationDays:1,evidenceRefs:[]}],contactDynamics:[{name:null,title:null,factText:'参与人提出核实事项',occurredAt:'2026-10-18T00:00:00Z',evidenceRefs:[]}]}}]};},
   queryBusinessTruthEvidence:async q=>{calls.push(q);if(!allowed)throw new Error('forbidden');return {items:q.items.map(item=>({...item,data:{hasUnavailableSources:false,hasMoreSources:false,sources:[{objectSlug:'notes',recordId:'n1',title:'较晚进展',excerpt:note,occurredAt:'2026-10-19T00:00:00Z'}]}}))};}
  },
  './customer-operations/commercial.js':{readCommercialOpportunity:async(accountId,id)=>{calls.push({accountId,id});return {id,name:'增购',amount:100,stage:'方案',businessContext:{requirement:'扩大使用范围',nextAction:'核实预算'}};}},
  './operating-economics-cache.js':{readOperatingEconomics:async()=>{if(!allowed)throw new Error('forbidden');return state;}},
  './customer-operations/erp-source.js':{readOperatingMap:async()=>({directory:{items:[{id:'a1',name:'客户甲'}]}})},
  './operating-analyst.js':{createOperatingReadContext:()=>{contexts++;return {};},analyzeOperating:async(q,s)=>{
   queries.push(q);
   if(!allowed||q.accountId&&q.accountId!=='a1')throw new Error('forbidden');
   const r=analyzeEconomics(s??state,q,'2026-10-19');
   if(q.view==='receivables')return {...r,metrics:[{key:'contract-overdueReceivables',label:'收款计划逾期',unit:'CNY',value:funds,knownSubtotal:funds,knownCount:1,missingCount:0}],rows:empty?[]:[{kind:'customer',id:'a1',accountId:'a1',name:'客户甲',value:funds,note:'快照2026-10-18 · CNY'}],totalRows:empty?0:1};
   if(q.view==='pipeline')return {...r,metrics:[{key:'open-opportunities',label:'在谈商机',unit:'条',value:empty?0:1,knownCount:1,missingCount:0}],rows:empty?[]:[{kind:'opportunity',id:'o1',accountId:'a1',accountName:'客户甲',name:'增购',value:100,expectedCloseDate:'2026-10-25',note:'阶段：方案；币种未提供'}],totalRows:empty?0:1};return r;
  },readCustomerEvidence:async q=>{calls.push(q);if(!allowed)throw new Error('forbidden');if(unavailable)throw new Error('source unavailable');return {sources:q.section==='facts'?[{id:'fact',label:'资料线索',text:'仅定位',evidenceRefs:['ref1']}]:[{id:'note:n1',objectSlug:'notes',recordId:'n1',label:'结算记录',text:note}],notes:[]};}},
  './operating-project-evidence.js':{readOperatingProjectEvidence:async q=>{calls.push(q);if(unavailable)throw new Error('source unavailable');return {sources:[{id:'finance',label:'项目利润报表',text:'报表负毛利已知，未提供互斥归集明细。'}],scopeNotes:[]};}}
 };
 const tools=Object.fromEntries(bundles.map((b,i)=>{const m={exports:{}};new Function('require','module','exports',b.outputFiles[0].text)(name=>{assert.ok(ports[name],name);return ports[name];},m,m.exports);return [entries[i],m.exports.default];}));
 return {run:(key,input)=>tools[key].execute(input),tools,calls,queries,kv,state,get report(){return reports.at(-1);},failPublish:v=>reportFailure=v,contexts:()=>contexts,member:v=>member=v,generation:v=>generation=v,revoke:()=>allowed=false,note:v=>note=v,truth:v=>truthText=v,funds:v=>funds=v};
}
const prepare=f=>f.run('prepare-operating-report',{});
async function research(f,r){
 // 沿真实工具的合法下一跳完成数值、事实及原文，避免测试仅凭一份人工草稿伪通过。
 for(let n=0;n<20;n++){
  const match=r.nextAction?.match(/(drill-report-data|read-report-business)：(\{.+\})。/);
  if(!match)return r;
  r=await f.run(match[1],JSON.parse(match[2]));
 }
 throw new Error('报告研究未收敛');
}
test('FIT-HTMLAPP-003 调查原文只供模型使用，不消耗卡片的客户端结果预算',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);
 const final=await f.run('render-operating-report',composition(r));
 const events=[...Array.from({length:30},()=>({key:'prepare-operating-report',result:r})),{key:'render-operating-report',result:final}];
 const projected=events.filter(event=>f.tools[event.key].clientResult==='output');
 assert.deepEqual(projected.map(event=>event.key),['render-operating-report']);
 assert.ok(Buffer.byteLength(JSON.stringify(projected))<4096);
 for(const key of entries.filter(key=>key!=='render-operating-report'))assert.equal(f.tools[key].clientResult,'none',key);
 assert.equal(final.type,'operating-report-artifact-v1');
});
test('FIT-OR-007 占位正文不能发布，返回具体修改位置并保留已完成调查',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=composition(r);
 draft.headline='headline';draft.summary='summary';draft.judgments[0].analysis='analysis';
 draft.sections=JSON.parse(draft.sections);draft.sections[0].title='title1';draft.sections[0].blocks=[{kind:'paragraph',text:'para1'},{kind:'paragraph',text:'para2'}];
 const result=await f.run('render-operating-report',draft);
 assert.equal(result.phase,'revision_required');assert.equal(result.reportId,r.reportId);assert.equal(result.packet,undefined);
 assert.ok(result.issues.some(i=>i.path==='headline'));assert.ok(result.issues.some(i=>i.path==='sections[0].blocks[0].text'));
 const repaired=await f.run('render-operating-report',composition(r));assert.equal(repaired.phase,'complete');assert.equal(f.report.diagnosis.findings.length,1);
});
test('FIT-OR-007 四主题复制相同通用正文不能通过交付，失权仍硬失败',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=composition(r);draft.sections=JSON.parse(draft.sections);
 for(const section of draft.sections)section.blocks=draft.sections[0].blocks;
 const result=await f.run('render-operating-report',draft);assert.equal(result.phase,'revision_required');assert.ok(result.issues.some(i=>i.code==='repeated_analysis'));
 f.revoke();await assert.rejects(f.run('render-operating-report',composition(r)),/forbidden/);
});
test('FIT-OR-007 合格长文也不能跳过数值下钻、客户商机事实与原始依据',async()=>{
 const f=fixture();let r=await focus(f,await prepare(f));r=await read(f,r);r=await assess(f,r,true);
 const pending=await f.run('render-operating-report',composition(r));assert.equal(pending.phase,'revision_required');assert.equal(pending.issues[0].code,'report_research_incomplete');
 r=await research(f,r);const done=await f.run('render-operating-report',composition(r));assert.equal(done.phase,'complete');
 assert.ok(f.report.research.some(x=>x.kind==='facts'&&x.subjectObject==='opportunities'));
 assert.ok(f.report.research.some(x=>x.kind==='evidence'&&x.subjectObject==='accounts'));
 assert.ok(f.report.research.some(x=>x.kind==='evidence'&&x.subjectObject==='opportunities'));
});
test('FIT-OR-008 逐节成稿只用扁平文本，局部修订保留其他章节，最终仅reportId发布',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=narrativeFixture(r.reportId);
 r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'summary',headline:draft.headline,summary:draft.summary,basisIds:draft.basisIds});
 for(const j of draft.judgments)r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j});
 for(const s of draft.sections)r=await f.run('write-report-section',{reportId:r.reportId,key:s.key,title:s.title,paragraph1:s.blocks[0].text,paragraph2:s.blocks[1].text,basisIds:s.basisIds});
 for(const d of draft.decisions)r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'decision',issue:d.issue,review:d.review,basisIds:d.basisIds,...d.options[0],alternativeCondition:d.options[1].condition,alternativeChoice:d.options[1].choice,alternativeEvidence:d.options[1].evidence});
 const s=draft.sections[0];r=await f.run('write-report-section',{reportId:r.reportId,key:s.key,title:s.title,paragraph1:'para1',paragraph2:s.blocks[1].text,basisIds:s.basisIds});
 const pending=await f.run('render-operating-report',{reportId:r.reportId});assert.equal(pending.phase,'revision_required');assert.ok(pending.issues.some(i=>i.code==='placeholder'));
 r=await f.run('write-report-section',{reportId:r.reportId,key:s.key,title:s.title,paragraph1:s.blocks[0].text,paragraph2:s.blocks[1].text,basisIds:s.basisIds});
 const done=await f.run('render-operating-report',{reportId:r.reportId});assert.equal(done.phase,'complete');assert.deepEqual(f.report.sections.map(s=>s.title),draft.sections.map(s=>s.title));assert.equal(f.report.decisions[0].options.length,2);assert.equal(f.report.diagnosis.findings.length,1);
});
test('FIT-OR-008 实际模型把chart放进basis时给可操作目录，修正引用不重写分析',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=narrativeFixture(r.reportId);
 const input={reportId:r.reportId,kind:'summary',headline:draft.headline,summary:draft.summary,basisIds:[...draft.basisIds,'chart:profit-pools']};
 const rejected=await f.run('write-report-analysis',input);assert.equal(rejected.accepted,false);assert.equal(rejected.reportId,r.reportId);assert.equal(rejected.summaryWritten,false);assert.equal(rejected.issues[0].path,'basisIds');assert.ok(rejected.basisIds.includes('figure:positive-pool'));assert.ok(!rejected.basisIds.includes('chart:profit-pools'));
 const corrected=await f.run('write-report-analysis',{...input,basisIds:draft.basisIds});assert.equal(corrected.accepted,true);assert.equal(corrected.summaryWritten,true);
});
test('FIT-OR-008 判断改名明确替换旧项，合并重复草稿，最终正文不保留旧错误判断',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=narrativeFixture(r.reportId),j=draft.judgments[0];
 r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'summary',headline:draft.headline,summary:draft.summary,basisIds:draft.basisIds});
 for(const label of ['旧判断','重复判断'])r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j,label});
 r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j,label:'重复判断',replaceLabel:'旧判断'});
 assert.equal(r.accepted,true);assert.equal(r.judgmentCount,1);assert.deepEqual(r.judgmentLabels,['重复判断']);
 r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j,label:'优先核实结算条件',replaceLabel:'重复判断'});
 const rejected=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j,label:'不应写入',replaceLabel:'不存在的判断'});
 assert.equal(rejected.accepted,false);assert.equal(rejected.reportId,r.reportId);assert.deepEqual(rejected.judgmentLabels,['优先核实结算条件']);
 for(const s of draft.sections)r=await f.run('write-report-section',{reportId:r.reportId,key:s.key,title:s.title,paragraph1:s.blocks[0].text,paragraph2:s.blocks[1].text,basisIds:s.basisIds});
 for(const d of draft.decisions)r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'decision',issue:d.issue,review:d.review,basisIds:d.basisIds,...d.options[0]});
 const d=draft.decisions[0],base={kind:'decision',review:d.review,basisIds:d.basisIds,...d.options[0]};
 r=await f.run('write-report-analysis',{...base,reportId:r.reportId,issue:'重复议题'});
 r=await f.run('write-report-analysis',{...base,reportId:r.reportId,issue:d.issue,replaceIssue:'重复议题'});
 assert.equal(r.decisionCount,draft.decisions.length);assert.ok(!r.decisionIssues.includes('重复议题'));
 const bad=await f.run('write-report-analysis',{...base,reportId:r.reportId,issue:'不应覆盖',replaceIssue:'不存在的议题'});
 assert.equal(bad.accepted,false);assert.deepEqual(bad.decisionIssues,r.decisionIssues);
 const done=await f.run('render-operating-report',{reportId:r.reportId});assert.equal(done.phase,'complete');assert.deepEqual(f.report.judgments.map(j=>j.label),['优先核实结算条件']);assert.equal(f.report.decisions.length,draft.decisions.length);
});
test('真实模型的无标题callout按工具可选字段合同交付',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=composition(r);
 draft.sections=JSON.parse(draft.sections);draft.sections[0].blocks.push({kind:'callout',text:'先核对结算条件，不能把原计划逾期直接解释为支付能力不足。'});
 const done=await f.run('render-operating-report',draft);
 assert.equal(done.phase,'complete');assert.equal(f.report.sections[0].blocks.at(-1).text,draft.sections[0].blocks.at(-1).text);
});
test('摘要依据允许引用完整计算目录，不因超过8项反复重写整篇报告',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=composition(r);
 draft.basisIds=r.basisIds.slice(0,12);const done=await f.run('render-operating-report',draft);
 assert.equal(f.report.basisIds.length,12);
});
test('下钻与事实工具返回本次引用目录和继续调查指引，不只在prepare提供',async()=>{
 const f=fixture();const first=await prepare(f),drilled=await f.run('drill-report-data',{reportId:first.reportId,section:'profit',cohort:'positive'});
 assert.ok(drilled.basisIds.includes(drilled.result.id));assert.ok(drilled.nextAction);
 const facts=await f.run('read-report-business',{reportId:drilled.reportId,section:'facts',objectSlug:'opportunities',recordId:'o1',purpose:'核对增购需求与后续确认',check:'context'});
 assert.ok(facts.basisIds.includes(drilled.result.id));assert.ok(facts.basisIds.includes(facts.result.id));assert.ok(facts.nextAction);
});
const focus=(f,r,id='collection:a1')=>f.run('focus-report-topic',{reportId:r.reportId,candidateId:id,question:'结算资料是否缺失，后续是否完成？',supportTest:'原文说明所缺资料',refuteTest:'后续原文确认已完成'});
const read=(f,r,section='facts',extra={})=>f.run('read-report-evidence',{reportId:r.reportId,section,check:'context',purpose:'定位并核对事项和后续完成状态',...extra});
async function investigate(f){let r=await focus(f,await research(f,await prepare(f)));assert.deepEqual(r.sources,[]);r=await read(f,r);r=await read(f,r,'evidence',{check:'support',evidenceRefs:'["ref1"]'});r=await read(f,r,'note',{check:'refute',recordId:'n1'});return r;}
const assess=(f,r,unresolved=false)=>f.run('assess-report-topic',{reportId:r.reportId,verdict:unresolved?'unresolved':'supported',claim:unresolved?'本次未取得可用原文，原因尚未证实。':'原文记载资料待补，但未确认对应款项。',quotes:JSON.stringify(unresolved?[]:[{sourceId:r.sources[0].id,quote:'仍缺客户盖章件'}]),counterQuotes:[],limit:'客户级资料不能解释具体项目利润或全部逾期金额。',nextAction:'先核对后续完成记录，再确认具体款项关联。'});
function composition(r,visuals=[]){const draft=narrativeFixture(r.reportId,visuals);return {...draft,sections:JSON.stringify(draft.sections)};}
test('FIT-OR-001 真实工具与KV闭环，完整分页计算，报告图表和表格取同一数据',async()=>{
 const f=fixture(),r=await investigate(f);await assert.rejects(f.run('render-operating-report',composition(r)),/assessment_required/);
 const reviewed=await assess(f,r),chart=await f.run('render-report-chart',{reportId:reviewed.reportId,sourceId:'profit-contribution'}),table=await f.run('render-report-table',{reportId:chart.reportId,sourceId:'profit'}),done=await f.run('render-operating-report',composition(table,[{kind:'chart',refId:chart.refId},{kind:'table',refId:table.refId}]));
 assert.equal(chart.type,'operating-report-chart-v1');assert.equal(table.type,'operating-report-table-v1');assert.equal(table.table.rows.length,14);
 assert.equal(done.type,'operating-report-artifact-v1');assert.equal(done.phase,'complete');assert.equal(f.report.packet.tables.profit.rows.length,14);
 assert.equal(f.report.packet.figures.find(f=>f.id==='figure:positive-pool').value,2600);
 assert.equal(f.report.packet.figures.find(f=>f.id==='figure:loss-pool').value,100);
 assert.equal(f.report.packet.figures.find(f=>f.id==='figure:profit-offset').value,3.85);
 assert.equal(f.report.sections.length,4);assert.equal(f.report.diagnosis.findings[0].verdict,'supported');assert.equal(f.report.diagnosis.sources.length,1);
 assert.equal(f.report.decisions[0].options[0].evidence,'付款条款、结算确认与后续到账记录');assert.equal(f.report.sections[0].blocks.filter(b=>b.kind==='paragraph').length,2);
 assert.ok(f.kv.size>4);assert.ok(f.calls.length>=4);assert.ok(f.calls.every(q=>!q.write));
});
test('完整分析报告以判断、论证与条件式决策为主，未调用的Chart/Table不可伪装成工具结果',async()=>{
 const f=fixture({unavailable:true});let r=await focus(f,await research(f,await prepare(f)));r=await read(f,r);r=await assess(f,r,true);
 assert.equal((await f.run('render-operating-report',composition(r,[{kind:'chart',refId:'chart:profit-pools'}]))).issues[0].code,'report_visual_not_rendered');
 await assert.rejects(f.run('render-report-chart',{reportId:r.reportId,sourceId:'invented'}),/visual_invalid/);
 const draft=composition(r),sections=JSON.parse(draft.sections);sections[0].blocks=[{kind:'paragraph',text:'只有一行概览。'}];assert.equal((await f.run('render-operating-report',{...draft,sections})).phase,'revision_required');
 const done=await f.run('render-operating-report',draft);assert.ok(f.report.headline);assert.equal(f.report.judgments.length,1);assert.ok(f.report.sections.every(s=>s.blocks.every(b=>!['chart','table'].includes(b.kind))));
});
test('FIT-OR-001 原文不可用仍可评估为未证实并交付，不反复扫描',async()=>{
 const f=fixture({unavailable:true});let r=await focus(f,await research(f,await prepare(f)));r=await read(f,r);r=await assess(f,r,true);const done=await f.run('render-operating-report',composition(r));assert.equal(f.report.diagnosis.findings[0].verdict,'unresolved');assert.equal(f.report.diagnosis.sources.length,0);
});
test('FIT-OR-002 成员连接隔离，批次变动、撤权、资金变更与原文变化禁止发布旧报告',async()=>{
 const f=fixture(),a=await prepare(f);f.member('m2');await assert.rejects(focus(f,a),/unavailable/);f.member('m1');f.generation('g2');await assert.rejects(focus(f,a),/unavailable/);f.generation('g1');f.state.epoch='epoch2';await assert.rejects(focus(f,a),/snapshot_changed/);
 for(const mutation of ['revoke','funds','note']){const g=fixture();let r=await investigate(g);r=await assess(g,r);if(mutation==='revoke')g.revoke();else if(mutation==='funds')g.funds(801);else g.note('已完成资料核对');await assert.rejects(g.run('render-operating-report',composition(r)),/forbidden|changed/);}
});
test('FIT-OR-002 未知不补零，单客户/项目隔离，伪造字段/来源与跳步拒绝',async()=>{
 const f=fixture({unknown:true}),r=await prepare(f);assert.equal(r.figures.find(x=>x.id==='figure:cost').value,undefined);assert.equal(r.figures.find(x=>x.id==='figure:cost').missingCount,1);
 await assert.rejects(f.run('prepare-operating-report',{fake:true}),/input_invalid/);
 assert.equal((await f.run('render-operating-report',{...composition(r),basisIds:['invented']})).issues[0].code,'report_reference_invalid');
 await assert.rejects(read(f,r,'finance'),/focus_required/);
 const customer=await f.run('prepare-operating-report',{accountId:'a1'});assert.equal(customer.projectCount,13);
 const before=f.contexts(),project=await f.run('prepare-operating-report',{projectId:'p1'});assert.equal(project.projectCount,1);assert.ok(!project.figures.some(x=>x.id.startsWith('figure:contract-')));assert.equal(f.contexts(),before,'单项目不得在后台启动全局客户/商机读取');
 const loss=await focus(f,r,'loss:p1'),finance=await read(f,loss,'finance');await assert.rejects(assess(f,finance),/financial_cause_unverified/);
});
test('FIT-OR-002 大范围报告检查点按UTF8分片保存，缺片拒绝而非返回部分数据',async()=>{
 const f=fixture(),template=f.state.items[0];f.state.items=Array.from({length:100},(_,i)=>({...template,id:'large'+i,code:'XM'+i,name:'中文项目'.repeat(18)+i}));
 const prepared=await prepare(f);assert.equal(prepared.projectCount,100);assert.ok([...f.kv.entries()].some(([k])=>k.includes('operating-report:')&&k.endsWith(':1')));
 const focused=await focus(f,prepared,'loss:large0');assert.equal(focused.phase,'focused');
 const chunk=[...f.kv.keys()].find(k=>k.includes(prepared.reportId)&&k.endsWith(':1'));f.kv.delete(chunk);await assert.rejects(focus(f,prepared,'loss:large0'),/unavailable/);
});

test('FIT-OR-004 数值下钻跨越预览页，完整计算、对象隔离与未知口径',async()=>{
 const f=fixture(),r=await prepare(f);
 const loss=await f.run('drill-report-data',{reportId:r.reportId,section:'profit',cohort:'loss',accountId:'a1'});
 assert.equal(loss.summary.totalRows,1);assert.equal(loss.summary.knownSubtotal,-100);assert.equal(loss.rows[0].id,'p1');assert.equal(loss.summary.absoluteContributionShare,3.7);
 const all=await f.run('drill-report-data',{reportId:loss.reportId,section:'profit',offset:12});assert.equal(all.rows.length,2);assert.equal(all.summary.totalRows,14);assert.equal(all.summary.knownSubtotal,2500);
 await assert.rejects(f.run('drill-report-data',{reportId:all.reportId,section:'profit',offset:100}),/offset_invalid/);
 const opp=await f.run('drill-report-data',{reportId:all.reportId,section:'pipeline'});assert.equal(opp.summary.knownSubtotal,undefined);assert.equal(opp.rows[0].id,'o1');
 await assert.rejects(f.run('drill-report-data',{reportId:opp.reportId,section:'profit',accountId:'outside'}),/scope_invalid/);
 await assert.rejects(f.run('drill-report-data',{reportId:opp.reportId,section:'pipeline',cohort:'loss'}),/cohort_invalid/);
 const g=fixture({unknown:true}),a=await prepare(g),b=await g.run('drill-report-data',{reportId:a.reportId,section:'profit',cohort:'unknown'});assert.equal(b.summary.knownSubtotal,undefined);assert.equal(b.summary.missingCount,1);assert.equal(b.rows[0].id,'p2');
});
test('FIT-OR-004 客户和商机业务事实、原字段、依据及较晚反证进入同一报告，发布前重查',async()=>{
 const f=fixture();let r=await prepare(f);
 r=await f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'accounts',recordId:'a1',purpose:'核对客户的结算前提',check:'context'});const accountRef=r.result.id;
 assert.ok(r.result.items.some(i=>i.kind==='business-fact'&&i.text==='客户仍需补充确认材料'));assert.ok(r.result.items.some(i=>i.kind==='ongoing-state'&&i.text.includes('持续1天')));assert.ok(r.result.notes.some(n=>n.includes('未覆盖全部')));
 r=await f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'opportunities',recordId:'o1',purpose:'核对实际增购条件',check:'context'});const opportunityRef=r.result.id;
 await assert.rejects(f.run('read-report-business',{reportId:r.reportId,section:'evidence',objectSlug:'opportunities',recordId:'o1',purpose:'尝试串用客户引用',check:'refute',evidenceRefs:'["a-ref"]'}),/outside_subject/);
 r=await f.run('read-report-business',{reportId:r.reportId,section:'evidence',objectSlug:'opportunities',recordId:'o1',purpose:'核对较晚原文是否说明材料已补齐',check:'refute',evidenceRefs:'["o-ref"]'});assert.equal(r.result.items[0].date,'2026-10-19T00:00:00Z');
 r=await f.run('read-report-business',{reportId:r.reportId,section:'opportunity',objectSlug:'opportunities',recordId:'o1',purpose:'区分录入需求与实际确认',check:'context'});assert.ok(r.result.items[0].text.includes('扩大使用范围'));
 r=await focus(f,await research(f,r));r=await read(f,r);r=await read(f,r,'evidence',{check:'support',evidenceRefs:['ref1']});r=await read(f,r,'note',{check:'refute',recordId:'n1'});r=await assess(f,r);
 const draft=composition(r);draft.judgments[0].basisIds.push(accountRef,opportunityRef);const done=await f.run('render-operating-report',draft);assert.ok(f.report.research.length>=4);assert.ok(f.report.judgments[0].basisIds.includes(opportunityRef));
 f.truth('已经补齐并确认');await assert.rejects(f.run('render-operating-report',draft),/business_data_changed/);
});
test('FIT-OR-007 完整调查不等于重复回传：来源保留索引，选用表保留全部行',async()=>{
 const f=fixture();let r=await prepare(f);
 for(const section of ['profit','receivables','delivery','pipeline'])r=await f.run('drill-report-data',{reportId:r.reportId,section});
 r=await focus(f,await research(f,r));r=await read(f,r);r=await read(f,r,'evidence',{check:'support',evidenceRefs:['ref1']});r=await read(f,r,'note',{check:'refute',recordId:'n1'});r=await assess(f,r);
 r=await f.run('render-report-table',{reportId:r.reportId,sourceId:'profit'});
 const done=await f.run('render-operating-report',composition(r,[{kind:'table',refId:r.refId}]));
 assert.equal(done.phase,'complete');assert.ok(new TextEncoder().encode(JSON.stringify(done)).length<56*1024);
 assert.equal(f.report.packet.tables.profit.rows.length,14);assert.equal(f.report.packet.tables.delivery.rows.length,14);assert.equal(done.packet,undefined);assert.equal(done.research,undefined);assert.equal(done.sections,undefined);
 assert.ok(f.report.research.some(s=>s.kind==='data'&&s.items.length));
 assert.equal(f.report.packet.figures.find(f=>f.id==='figure:profit-offset').value,3.85);
});
test('FIT-OR-004 下钻主体、单项目商机和凭空依据均拒绝，不扩大读取范围',async()=>{
 const f=fixture(),r=await prepare(f);
 await assert.rejects(f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'opportunities',recordId:'outside',purpose:'核对',check:'context'}),/scope_invalid/);
 await assert.rejects(f.run('read-report-business',{reportId:r.reportId,section:'evidence',objectSlug:'accounts',recordId:'a1',purpose:'核对',check:'support',evidenceRefs:['invented']}),/outside_subject/);
 const p=await f.run('prepare-operating-report',{projectId:'p1'});await assert.rejects(f.run('read-report-business',{reportId:p.reportId,section:'facts',objectSlug:'opportunities',recordId:'o1',purpose:'核对',check:'context'}),/scope_invalid/);
 assert.equal(f.calls.length,0);
});

test('FIT-OR-005 参数或步骤错误给出合法下一跳，当前重点读过再评估，不丢调查状态',async()=>{
 const f=fixture(),p=await prepare(f),r=await focus(f,p);
 const bad=await read(f,r,'finance');assert.equal(bad.reportId,r.reportId);assert.equal(bad.phase,'focused');const match=bad.nextAction.match(/read-report-evidence：(\{[^}]+\})/);assert.ok(match);const next=JSON.parse(match[1]);assert.equal(next.section,'facts');assert.equal(next.recordId,undefined);
 const premature=await f.run('assess-report-topic',{reportId:r.reportId,verdict:'unresolved',claim:'原因未知',quotes:[],counterQuotes:[],limit:'尚未读取',nextAction:'先定位'});assert.equal(premature.phase,'focused');assert.equal(premature.reportId,r.reportId);
 const readResult=await f.run('read-report-evidence',next);assert.equal(readResult.phase,'investigating');assert.equal((await assess(f,readResult,true)).phase,'reviewed');
});
test('FIT-OR-005 正式接口不支持当前用户模式时明确交付不可读边界，不升级身份并可发布报告',async()=>{
 const f=fixture({truthModeUnavailable:true});let r=await prepare(f);r=await f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'accounts',recordId:'a1',purpose:'核对结算条件',check:'context'});const reference=r.result.id;assert.deepEqual(r.result.items,[]);assert.equal(r.result.availability,'unavailable');assert.equal(r.result.failureCode,'execution_mode_not_supported');
 r=await focus(f,await research(f,r));r=await read(f,r);r=await assess(f,r,true);const draft=composition(r);draft.judgments[0].basisIds.push(reference);const done=await f.run('render-operating-report',draft);assert.equal(f.report.research[0].items.length,0);assert.equal(f.report.research[0].availability,'unavailable');assert.equal(f.report.research[0].failureCode,'execution_mode_not_supported');assert.ok(f.calls.filter(c=>c.records).every(c=>c.records[0].objectSlug==='accounts'));
});

 test('FIT-HTMLAPP-003 落盘失败不返回完成，沿用检查点重试；成功消息只含小卡片',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const draft=composition(r);f.failPublish(true);
 await assert.rejects(f.run('render-operating-report',draft),/report_service_unavailable/);
 f.failPublish(false);const result=await f.run('render-operating-report',draft);
 assert.equal(result.type,'operating-report-artifact-v1');assert.equal(result.artifactId.length,26);
 assert.equal(result.packet,undefined);assert.equal(result.diagnosis,undefined);assert.equal(result.sections,undefined);
 assert.ok(JSON.stringify(result).length<4000);assert.ok(f.report.sections.length===4);
 });

test('仅重排既有完整分析快照：不混入新正文，保留原日期，实时发布仍检查资料变更',async()=>{
 const f=fixture();let r=await investigate(f);r=await assess(f,r);const narrative=composition(r);
 for(const section of JSON.parse(narrative.sections)){
  const paras=section.blocks.filter(b=>b.kind==='paragraph');r=await f.run('write-report-section',{reportId:r.reportId,key:section.key,title:section.title,paragraph1:paras[0].text,paragraph2:paras[1].text,basisIds:section.basisIds});
 }
 for(const j of narrative.judgments)r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'judgment',...j});
 for(const d of narrative.decisions){const o=d.options[0];r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'decision',issue:d.issue,review:d.review,basisIds:d.basisIds,condition:o.condition,choice:o.choice,evidence:o.evidence});}
 r=await f.run('write-report-analysis',{reportId:r.reportId,kind:'summary',headline:narrative.headline,summary:narrative.summary,basisIds:narrative.basisIds});
 f.truth('后续业务条件已经变化');
 await assert.rejects(f.run('render-operating-report',{reportId:r.reportId}),/business_data_changed/);
 await assert.rejects(f.run('render-operating-report',{reportId:r.reportId,delivery:'reformat',headline:'混入新的判断'}),/reformat_input_invalid/);
 const done=await f.run('render-operating-report',{reportId:r.reportId,delivery:'reformat'});
 assert.equal(done.phase,'complete');assert.equal(f.report.sections.length,4);assert.equal(f.report.summary,narrative.summary);assert.ok(f.report.packet.notes[0].includes('原读取时间'));
 f.generation('撤销后重新连接');await assert.rejects(f.run('render-operating-report',{reportId:r.reportId,delivery:'reformat'}),/unavailable/);
});

test('FIT-OR-009 项目组合独立范围仅交付项目两章，图表与发布复核保持同一profile',async()=>{
 const f=fixture();let r=await f.run('prepare-operating-report',{profile:'project-portfolio'});
 assert.equal(r.scope,'项目组合');assert.equal(r.projectCount,14);
 assert.equal(r.tables.find(t=>t.id==='table:pipeline').available,false);
 assert.ok(r.figures.some(f=>f.key==='past-plan-count'&&f.value===12));
 assert.ok(r.candidates.every(c=>c.kind==='project'));assert.ok(r.candidates.some(c=>c.theme==='delivery'));
 r=await research(f,r);assert.ok(!f.calls.some(q=>q.records?.[0]?.objectSlug==='opportunities'));
 r=await focus(f,r,'contribution:p2');r=await read(f,r,'execution');r=await assess(f,r,true);
 const chart=await f.run('render-report-chart',{reportId:r.reportId,sourceId:'delivery-distribution'});
 const draft=composition(chart);draft.sections=JSON.parse(draft.sections).filter(s=>['profit','delivery'].includes(s.key));
 const done=await f.run('render-operating-report',draft);assert.equal(done.phase,'complete');
 assert.equal(f.report.packet.profile,'project-portfolio');assert.ok(f.queries.every(q=>['profit','delivery'].includes(q.view)));assert.deepEqual(f.report.sections.map(s=>s.key),['profit','delivery']);
 assert.ok(f.calls.some(q=>q.projectId==='p2'&&q.section==='execution'));
 const bad=await f.run('write-report-section',{reportId:r.reportId,key:'pipeline',title:'项目不能携带全局商机',paragraph1:'不允许的章节',paragraph2:'不允许的章节',basisIds:['table:pipeline']});assert.equal(bad.accepted,false);
 await assert.rejects(f.run('prepare-operating-report',{profile:'project-portfolio',accountId:'a1'}),/profile_invalid/);
});
test('FIT-OR-010 单客户即使无ERP项目仍显式调查本客户事实，拒绝其他主体',async()=>{
 const f=fixture({empty:true});let r=await f.run('prepare-operating-report',{accountId:'a1'});
 assert.equal(r.projectCount,0);r=await research(f,r);
 assert.ok(f.calls.some(q=>q.records?.[0]?.objectSlug==='accounts'&&q.records[0].recordId==='a1'));
 await assert.rejects(f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'accounts',recordId:'a2',purpose:'不在范围',check:'context'}),/scope_invalid/);
});
test('FIT-OR-011 单项目指标与调查仅限当前项目，完整两章可交付',async()=>{
 const f=fixture();let r=await f.run('prepare-operating-report',{projectId:'p1'});
 assert.equal(r.projectCount,1);assert.equal(r.figures.find(f=>f.key==='project-progress').value,80);
 assert.equal(r.tables.find(t=>t.id==='table:receivables').available,false);
 r=await research(f,r);r=await focus(f,r,'delivery:p1');r=await read(f,r,'execution');r=await read(f,r,'changes');r=await read(f,r,'timesheets');r=await assess(f,r,true);
 const draft=composition(r);draft.sections=JSON.parse(draft.sections).filter(s=>['profit','delivery'].includes(s.key));
 const done=await f.run('render-operating-report',draft);assert.equal(done.phase,'complete');assert.equal(f.report.packet.projectId,'p1');
 assert.ok(f.report.research.every(x=>x.kind==='data'));assert.ok(f.calls.filter(q=>q.projectId).every(q=>q.projectId==='p1'));
});

test('FIT-OR-011 单项目主动读取客户背景后，仍须回查同主体原始依据再发布',async()=>{
 const f=fixture();let r=await f.run('prepare-operating-report',{projectId:'p1'});r=await research(f,r);
 r=await f.run('read-report-business',{reportId:r.reportId,section:'facts',objectSlug:'accounts',recordId:'a1',purpose:'仅了解客户背景，不归因项目结算',check:'context'});
 assert.match(r.nextAction,/read-report-business/);assert.match(r.nextAction,/section.*evidence/);
 r=await research(f,r);assert.ok(f.calls.some(q=>q.items?.some(i=>i.record?.recordId==='a1')));
});
