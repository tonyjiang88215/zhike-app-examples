import test from 'node:test';import assert from 'node:assert/strict';
import {parseDiagnosisInput,diagnosisCandidates,validateDiagnosisQuotes} from '../src/shared/operating-diagnosis.ts';
import {analyzeEconomics} from '../src/shared/operating-analysis.ts';
const state={status:'ready',epoch:'e',capturedAt:'2026-10-18T00:00:00Z',expiresAt:'2026-10-25T00:00:00Z',currencyCode:'CNY',items:[{id:'p1',code:'1',name:'亏损项目',customerId:'c1',accountId:'a1',grossProfit:-100,income:100,cost:20,received:0,progressRate:.9,plannedFinish:'2026-10-01'},{id:'p2',code:'2',name:'独立项目',accountId:null,customerId:null,grossProfit:200,progressRate:null,plannedFinish:null}]};
test('候选按完整范围真实负毛利与计划节点产生，独立项目保留；不由收入减成本替代',()=>{
 const base=analyzeEconomics(state,{view:'overview'},'2026-10-19'),r=diagnosisCandidates(state,base,null,'overview');
 assert.deepEqual(r.map(c=>c.id),['loss:p1','contribution:p2','delivery:p1']);assert.match(r[0].fact,/-0.01万元/);assert.equal(r[1].accountId,undefined);
 const scoped=analyzeEconomics(state,{view:'overview',accountId:'a1'},'2026-10-19');assert.ok(diagnosisCandidates(state,scoped,null,'profit').every(c=>c.kind==='project'?c.objectId==='p1':c.objectId==='a1'));
});
test('未扫描、无支持反证问题及动作的多余字段均拒绝；数组兼容JSON字符串',()=>{
 assert.throws(()=>parseDiagnosisInput({action:'finish'}),/scan_required/);assert.throws(()=>parseDiagnosisInput({action:'scan',write:true}),/invalid/);
 assert.throws(()=>parseDiagnosisInput({action:'focus',receipt:'r',candidateId:'loss:p1',question:'为什么',supportTest:'有证据',refuteTest:'有证据'}),/required/);
 const v=parseDiagnosisInput({action:'assess',receipt:'r',verdict:'unresolved',claim:'尚未证实',limit:'缺明细',nextAction:'核对归集项',quotes:'[]'});assert.deepEqual(v.quotes,[]);
});
test('结论引文必须确实读过且逐字出现，事实摘要不能冒充原文',()=>{
 const s=[{id:'s1',readId:'r1',origin:'note',anchorId:'a1',original:true,label:'笔记',text:'双方约定10月14日核对资料。'}];
 validateDiagnosisQuotes([{sourceId:'s1',quote:'约定10月14日核对资料'}],s);
 assert.throws(()=>validateDiagnosisQuotes([{sourceId:'s1',quote:'10月14日已完成'}],s),/not_observed/);
 assert.throws(()=>validateDiagnosisQuotes([{sourceId:'other',quote:'资料'}],s),/not_observed/);
 assert.throws(()=>validateDiagnosisQuotes([{sourceId:'s1',quote:'资料'}],[{...s[0],original:false}]),/not_observed/);
});
test('合同币种独立于项目报表；商机节点只提示核对，不作为成交承诺',()=>{
 const base=analyzeEconomics(state,{view:'overview'},'2026-10-19'),funds={...base,metrics:[{key:'contract-overdueReceivables',unit:'USD'}],rows:[{id:'a1',name:'客户甲',value:100,kind:'customer'}]},pipeline=[{kind:'opportunity',id:'o1',accountId:'a1',accountName:'客户甲',name:'采购事项',expectedCloseDate:'2026-10-20'},{kind:'opportunity',id:'o2',accountId:'a1',name:'远期事项',expectedCloseDate:'2027-01-01'}];
 const rows=diagnosisCandidates(state,base,funds,'overview',pipeline);assert.match(rows.find(c=>c.theme==='collection').fact,/USD/);assert.ok(!rows.find(c=>c.theme==='collection').fact.includes('CNY'));assert.ok(rows.some(c=>c.id==='pipeline:o1'));assert.ok(!rows.some(c=>c.id==='pipeline:o2'));assert.match(rows.find(c=>c.id==='pipeline:o1').fact,/不是客户承诺/);
});
