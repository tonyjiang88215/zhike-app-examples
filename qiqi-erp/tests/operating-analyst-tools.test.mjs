import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const ports=['operating-economics-cache','erp-source','workbench','truth','commercial','zhike-open-api','read'];
const bundle=await build({entryPoints:['src/server/operating-analyst.ts'],bundle:true,write:false,format:'cjs',platform:'neutral',plugins:[{name:'authorized-data-ports',setup(p){p.onResolve({filter:/\.js$/},a=>{const name=a.path.split('/').at(-1).slice(0,-3);return ports.includes(name)?{path:name,external:true}:undefined;});}}]});
function fixture(){
 let visible=['a1','a2'];const calls=[];
 const items=[{id:'p1',code:'XM1',name:'盈利项目',customerId:'c1',accountId:'a1',accountName:'客户甲',income:100,cost:10,grossProfit:50,received:0,progressRate:0.9},{id:'p2',code:'XM2',name:'亏损项目',customerId:'c1',accountId:'a1',accountName:'客户甲',income:20,cost:90,grossProfit:-30,received:0,progressRate:0.5},{id:'p3',code:'XM3',name:'独立项目',customerId:null,accountId:null,income:200,cost:0,grossProfit:120,received:0,progressRate:0}];
 const account=id=>({recordId:id,objectSlug:'accounts',displayLabel:id==='a1'?'客户甲':'客户乙'});
 const truth={status:'ready',facts:[{title:'验收条款待确认',evidenceSummary:'客户要求先确认分项验收范围',occurredAt:'2026-10-18',evidenceRefs:['ref1']}],currentState:null,ongoingStates:[],contactDynamics:[],asOf:'2026-10-19',hasMoreFacts:false};
 const deps={
 '@77-zhike/app-sdk/server':{defineTool:v=>v},
 'operating-economics-cache':{readOperatingEconomics:async()=>{calls.push('cache');return {status:'ready',epoch:'e',capturedAt:'2026-10-18T00:00:00Z',expiresAt:'2026-10-25T00:00:00Z',currencyCode:'CNY',completed:3,total:3,items:items.filter(p=>!p.accountId||visible.includes(p.accountId))};}},
 'erp-source':{readOperatingMap:async()=>{calls.push('map');return {directory:{items:visible.map(id=>({id,name:account(id).displayLabel}))},erp:{status:'ready',items:visible.map(id=>({accountId:id,currencyCode:'CNY',contractGross:100,received:0,outstanding:100,overdueReceivables:id==='a1'?80:0,snapshotDate:'2026-10-18'}))}};}},
 'workbench':{readOperatingSummary:async()=>{calls.push('summary');return {items:visible.map(id=>({id,name:account(id).displayLabel,opportunityStatus:'ready',truth,opportunities:[{id:'o'+id,name:'商机'+id,lifecycle:'open',amount:100,stage:'方案',closeDate:'2026-10-25'}]}))};}},
 'truth':{readTruthBatch:async ids=>Object.fromEntries(ids.map(id=>[id,truth])),readTruthEvidence:async(id,refs)=>{calls.push(['evidence',id,refs]);assert.deepEqual(refs,['ref1']);return {sources:[{objectSlug:'notes',recordId:'n1',title:'范围会议',excerpt:'客户明确要求先确认验收范围，之后安排验收。'}],incomplete:false};}},
 'commercial':{readCommercial:async()=>({byCustomer:new Map(),opportunityStatus:'ready'})},
 'zhike-open-api':{getRecord:async(object,id)=>{calls.push(['get',object,id]);if(!visible.includes(id))throw new Error('forbidden');return account(id);}},
 'read':{readEvent:async(kind,id,accountId)=>{calls.push(['original',kind,id,accountId]);if(id!=='n1'||accountId!=='a1')throw new Error('operating_event_customer_mismatch');return {title:'范围会议',body:'客户明确要求先确认验收范围，之后安排验收。'};}},
 };
 const m={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(name=>{assert.ok(deps[name],name);return deps[name];},m,m.exports);const tools=[{execute:m.exports.analyzeOperating},{execute:m.exports.readCustomerEvidence}];
 return {tools,calls,items,prepare:m.exports.createOperatingReadContext,hide:id=>{visible=visible.filter(x=>x!==id);}};
}
test('FIT-OA-001 来源适配入口：全局发现亏损→客户贡献→业务事实→依据→原文',async()=>{
 const f=fixture(),[analysis,evidence]=f.tools;
 const global=await analysis.execute({view:'overview'});
 assert.equal(global.projectCount,3);assert.equal(global.metrics.find(m=>m.key==='grossProfit').value,140);
 assert.equal(global.signals.find(s=>s.kind==='loss').value,30);
 assert.equal(global.metrics.find(m=>m.key==='contract-overdueReceivables').value,80);
 assert.equal(global.metrics.find(m=>m.key==='open-opportunities').value,2);
 assert.equal(global.metrics.some(m=>m.key==='pipeline-amount'),false);
 const customer=await analysis.execute({view:'profit',accountId:'a1'});assert.equal(customer.projectCount,2);assert.equal(customer.metrics.find(m=>m.key==='grossProfit').value,20);
 const facts=await evidence.execute({accountId:'a1',section:'facts'});assert.deepEqual(facts.sources[0].evidenceRefs,['ref1']);
 const refs=await evidence.execute({accountId:'a1',section:'evidence',evidenceRefs:JSON.stringify(facts.sources[0].evidenceRefs)});assert.equal(refs.sources[0].recordId,'n1');
 const original=await evidence.execute({accountId:'a1',section:'note',recordId:'n1'});assert.ok(original.sources[0].text.includes('之后安排验收'));
 assert.ok(!f.calls.some(c=>typeof c==='string'&&/refresh|report|write/.test(c)));
 await assert.rejects(evidence.execute({accountId:'a2',section:'note',recordId:'n1'}),/mismatch/);
});
test('FIT-OA-002 失权不回旧数据，旧批次比较被拒绝；未知客户与非法输入不能绕过权限',async()=>{
 const f=fixture(),[analysis,evidence]=f.tools,old=await analysis.execute({view:'profit'});
 f.hide('a1');const next=await analysis.execute({view:'profit'});assert.deepEqual(next.rows.map(r=>r.id),['p3']);
 await assert.rejects(analysis.execute({view:'profit',snapshot:old.snapshot}),/snapshot_changed/);
 await assert.rejects(analysis.execute({view:'profit',accountId:'a1'}),/scope_unavailable/);
 await assert.rejects(evidence.execute({accountId:'a1',section:'facts'}),/forbidden/);
 await assert.rejects(evidence.execute({accountId:'a2',section:'note',recordId:'n1',write:true}),/invalid/);
});
test('客户无项目仍能读取合同回款和商机；缓存未提供历史不能伪造趋势',async()=>{
 const f=fixture();const r=await f.tools[0].execute({view:'receivables',accountId:'a2'});assert.equal(r.projectCount,0);assert.equal(r.rows[0].name,'客户乙');assert.equal(r.metrics.find(m=>m.key==='contract-outstanding').value,100);
 await assert.rejects(f.tools[0].execute({view:'trend'}),/invalid/);
});

test('客户部分已知贡献保留计算口径，完整值仍不伪造',async()=>{
 const f=fixture();f.items[1].grossProfit=null;const r=await f.tools[0].execute({view:'profit',groupBy:'customer'});const row=r.rows.find(x=>x.id==='a1');assert.equal(row.grossProfit,undefined);assert.equal(row.knownValue,50);assert.equal(row.missingValueCount,1);
 assert.equal(row.knownValue+120,r.metrics.find(m=>m.key==='grossProfit').knownSubtotal);
});

test('同一次全局扫描的概览、回款和商机分页复用来源读取，不重复扫描客户目录与事实',async()=>{
 const f=fixture(),reads=f.prepare();await f.tools[0].execute({view:'overview'},undefined,reads);await f.tools[0].execute({view:'receivables'},undefined,reads);await f.tools[0].execute({view:'pipeline'},undefined,reads);assert.equal(f.calls.filter(c=>c==='map').length,1);assert.equal(f.calls.filter(c=>c==='summary').length,1);
});
test('项目超过一页时，资金及商机的尾页不能继承项目分页游标',async()=>{
 const f=fixture();for(let i=4;i<=15;i++)f.items.push({...f.items[0],id:'p'+i,code:'XM'+i,name:'项目'+i});
 for(const view of ['receivables','pipeline']){const r=await f.tools[0].execute({view});assert.equal(r.rows.length,2);assert.equal(r.totalRows,2);assert.equal(r.nextOffset,undefined,view+'不得继承项目的nextOffset=12');}
});
