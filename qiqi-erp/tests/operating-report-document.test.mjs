import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {narrativeFixture} from './helpers/operating-report-narrative.mjs';
const bundle=await build({entryPoints:['src/server/operating-report-document.ts'],bundle:true,write:false,format:'cjs',platform:'node',external:['./zhike-open-api.js']});
const calls=[],module={exports:{}};let fail=false;
new Function('require','module','exports',bundle.outputFiles[0].text)(()=>({createHtmlReportDocument:async input=>{calls.push(input);if(fail)throw new Error('storage_unavailable');return {artifactId:'01M5GNN16V8GZD40GYJM76Z8KK',title:input.title,summary:input.summary,created:true};}}),module,module.exports);
const {compileOperatingDocument,publishOperatingDocument}=module.exports;
function report(){
 const title={profit:'盈利结构',receivables:'回款条件',delivery:'交付投入',pipeline:'后续合作'};
 const figures=[{id:'figure:positive-pool',key:'positive-pool',label:'已知正毛利池',value:17082747.07,unit:'CNY',knownCount:23,missingCount:18,formula:'完整获权项目已知正毛利之和'}, {id:'figure:loss-pool',key:'loss-pool',label:'已知亏损拖累',value:13764141.94,unit:'CNY',knownCount:23,missingCount:18,formula:'已知负毛利绝对值之和'},{id:'figure:profit-offset',key:'profit-offset',label:'抵消率',value:80.57,unit:'%',knownCount:23,missingCount:18,formula:'亏损拖累除以正毛利池'}];
 const narrative=narrativeFixture('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',[{kind:'chart',refId:'chart:profit-pools'},{kind:'table',refId:'table:profit'}]);
 narrative.basisIds=['figure:positive-pool','figure:loss-pool','figure:profit-offset','table:profit'];
 return {...narrative,type:'operating-report-v1',phase:'complete',reportId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',createdAt:'2026-10-22T03:00:00Z',packet:{scope:'全局经营',asOfDate:'2026-10-22',capturedAt:'2026-10-19T07:52:22Z',projectCount:41,figures,charts:[{id:'profit-pools',section:'profit',title:'正负贡献',caption:'23项已知，18项缺失',unit:'CNY',labels:['正毛利','亏损拖累'],values:[17082747.07,-13764141.94]}],tables:Object.fromEntries(Object.entries(title).map(([key,title])=>[key,{id:`table:${key}`,title,unit:'CNY',notes:['未知不补零'],metrics:[],available:true,rows:[{id:'p1',kind:'project',name:'北京合生',accountName:'实际客户',grossProfit:14660400,income:100,cost:50},{id:'p2',kind:'project',name:'缺项项目'}]}])),notes:['合同资金与项目报表不相加；数据缺项不能视为0。']},diagnosis:{findings:[],sources:[],candidates:[],checks:[]},research:[]};
}
test('完整长文、程序指标、正负图和未知明细进入独立语义文档，消息只含小卡片',async()=>{
 const value=report(),document=compileOperatingDocument(value);
 assert.equal(document.requestKey,value.reportId);assert.ok(document.sections.some(s=>s.title==='决策建议'));
 const blocks=document.sections.flatMap(s=>s.blocks),chart=blocks.find(b=>b.type==='dataset'&&b.dataIntent==='compare'),table=blocks.find(b=>b.type==='dataset'&&b.dataIntent==='table'&&b.title==='盈利结构');
 assert.deepEqual(chart.series[0].values,[1708.274707,-1376.414194]);assert.equal(table.rows[1][4],null);assert.ok(JSON.stringify(document).includes(value.sections[0].blocks[0].text));
 assert.ok(chart.description.includes(chart.series[0].unit));
 const card=await publishOperatingDocument(value);assert.equal(card.artifactId.length,26);assert.equal(card.metrics[2].value,'80.57');assert.equal(card.metrics[0].coverage,'23项已知 · 18项缺失');
 assert.equal(card.sections,undefined);assert.equal(card.research,undefined);assert.equal(card.packet,undefined);assert.ok(JSON.stringify(card).length<4000);
});
test('无法落盘不返回卡片，同一报告重试沿用稳定操作身份',async()=>{
 const value=report();fail=true;await assert.rejects(publishOperatingDocument(value),/storage_unavailable/);fail=false;
 const card=await publishOperatingDocument(value);assert.equal(card.phase,'complete');assert.equal(calls.at(-1).requestKey,calls.at(-2).requestKey);
 const formatted=await publishOperatingDocument(value,`layout-v2-${value.reportId}`);assert.equal(formatted.reportId,value.reportId);assert.equal(calls.at(-1).requestKey,`layout-v2-${value.reportId}`);
});

test('长表只列主要正负贡献与缺数示例，明确选择口径，不挤占正文',()=>{
 const value=report();value.packet.tables.profit.rows=Array.from({length:41},(_,i)=>({id:`p${i}`,kind:'project',name:`项目${i}`,grossProfit:i<18?undefined:i===20?-500000:10000*i}));
 const document=compileOperatingDocument(value),table=document.sections.flatMap(s=>s.blocks).find(b=>b.type==='dataset'&&b.title==='盈利结构');
 assert.equal(table.rows.length,9);assert.ok(table.rows.some(r=>r[4]===-50));assert.ok(table.rows.some(r=>r[4]===null));assert.ok(table.description.includes('9/41'));assert.ok(table.description.includes('18项毛利缺失'));
});
test('未证实的调查草稿不冒充事实或控制流程发布，原始证据仍保留',()=>{
 const value=report();value.diagnosis.findings=[{candidateId:'c1',name:'关键客户',question:'具体款项的结算条件是否已完成？',verdict:'unresolved',claim:'这是未通过核实的旧解释',supportTest:'调查假设',refuteTest:'反证假设',limit:'内部草稿边界',nextAction:'现在转向下一步写作',quotes:[{sourceId:'n1',quote:'10月14日计划核对资料。'}],counterQuotes:[]}];
 value.diagnosis.sources=[{id:'n1',label:'客户沟通原文'}];
 const document=compileOperatingDocument(value),blocks=document.sections.filter(s=>s.role==='sources').flatMap(s=>s.blocks),body=blocks.find(b=>b.title==='核查记录 · 关键客户').body;
 assert.ok(body.includes(value.diagnosis.findings[0].question));assert.ok(body.includes(value.diagnosis.findings[0].quotes[0].quote));assert.ok(body.includes('> 10月14日计划核对资料。'));assert.ok(body.includes('**评估结果**'));
 for(const key of ['claim','supportTest','refuteTest','limit','nextAction'])assert.ok(!body.includes(value.diagnosis.findings[0][key]));
});

test('决策条件、处理选择与复核证据采用可扫描列表，正文格式原样交给受控编译器',()=>{
 const value=report();value.sections[0].blocks[0].text='**只看已知范围**。\n\n- 正贡献集中\n- 缺项不补零';
 const doc=compileOperatingDocument(value),blocks=doc.sections.flatMap(s=>s.blocks);
 assert.ok(blocks.some(b=>b.body===value.sections[0].blocks[0].text));
 assert.ok(blocks.some(b=>b.body?.includes('- **适用条件**：')&&b.body.includes('- **复核证据**：')));
});

test('封面及迷你摘要不泄露格式标记；正文强调与原文引用仍然保留',()=>{
 const value=report();value.headline='**经营优先级**';value.summary='本期**正负毛利抵消**需要优先评审。'+('分析范围与业务条件仍需结合原文判断。'.repeat(20));
 value.sections[0].basisIds.push('research:source');value.research=[{id:'research:source',kind:'evidence',title:'客户沟通原文',notes:[],items:[{kind:'original:notes',title:'采购范围',text:'参与人：@[刘佳](contact:member1)\n\n集团尚未批准统采。'}]}];
 const doc=compileOperatingDocument(value),blocks=doc.sections.flatMap(s=>s.blocks);
 assert.equal(doc.title,'经营优先级');assert.ok(doc.summary.length<=180);assert.ok(!doc.summary.includes('**'));assert.ok(blocks.some(b=>b.title==='本次经营判断'&&b.body.replace(/^[-*] /gm,'').replace(/\s/g,'')===value.summary.replace(/\s/g,'')));
 const body=blocks.find(b=>b.title==='客户沟通原文').body;assert.ok(body.includes('> 参与人：刘佳\n> 集团尚未批准统采。'));assert.ok(!body.includes('contact:member1'));
});

test('FIT-OR-009 各范围封面和迷你卡使用同一组专属指标，全局报告不变',async()=>{
 const value=report();value.packet.figures.push(...[
  ['grossProfit','项目报表毛利',10000,'CNY'],['received','项目报表收款',20000,'CNY'],['project-progress','ERP项目进度',85,'%'],['past-plan-count','超过原计划未完成',4,'个'],['contract-outstanding','客户合同待回款',30000,'CNY'],['open-opportunities','在谈商机',2,'条']
 ].map(([key,label,v,unit])=>({key,label,value:v,unit,id:`figure:${key}`,knownCount:1,missingCount:0,formula:'同范围程序计算'})));
 for(const [scope,keys] of [[{accountId:'a1'},['项目报表毛利','客户合同待回款','在谈商机']],[{projectId:'p1'},['项目报表毛利','ERP项目进度','项目报表收款']],[{profile:'project-portfolio'},['项目报表毛利','项目报表收款','超过原计划未完成']]]){
  const scoped={...value,packet:{...value.packet,...scope}};
  const doc=compileOperatingDocument(scoped),card=await publishOperatingDocument(scoped);
  assert.deepEqual(doc.sections[0].blocks.find(b=>b.type==='metrics').items.map(m=>m.label),keys);
  assert.deepEqual(card.metrics.map(m=>m.label),keys);
 }
});

test('全局、单客户、项目组合与单项目共用阅读结构，保留数值、判断边界及来源',()=>{
 const text='已知正毛利1708万元、亏损1376万元，主要贡献与拖累集中在少数项目。对主要正贡献项目，需要结合已读取的里程碑与业务原文核对后续交付及结算条件。当前数值不能解释亏损原因，也不能直接证明具体客户付款条件。管理选择应随实际证据改变，不能凭项目背景宣布已完成执行，也不能删掉已知缺口和相反证据。';
 const unformat=v=>v.replace(/\*\*/g,'').replace(/^[-*] /gm,'').replace(/\s/g,'');
 for(const scope of [{},{accountId:'a1'},{profile:'project-portfolio'},{projectId:'p1'}]){
  const value=report();Object.assign(value.packet,scope);value.summary=text;value.judgments[0].analysis=text;
  value.sections[0].blocks[0].text=text;
  const doc=compileOperatingDocument(value),all=doc.sections.flatMap(s=>s.blocks);
  for(const body of [doc.sections[0].blocks[0],all.find(b=>b.title===value.judgments[0].label),doc.sections[1].blocks[0]]){
   assert.equal(unformat(body.body),unformat(text));
   assert.ok(body.body.split('\n').some(line=>line.startsWith('- ')));
   assert.ok(body.sourceRefs.length>0);
  }
  assert.ok(!doc.summary.includes('**'));assert.ok(!doc.summary.includes('\n- '));
 }
});
