import test from 'node:test';import assert from 'node:assert/strict';
import {operatingBriefObservations} from '../src/shared/operating-brief.ts';
import {analyzeEconomics} from '../src/shared/operating-analysis.ts';
const project=(id,profit,extra={})=>({id,code:id,name:id,customerId:'c1',accountId:'a1',accountName:'客户甲',grossProfit:profit,income:1000,cost:3,received:null,progressRate:null,...extra});
const data=items=>({status:'ready',epoch:'one',capturedAt:'2026-10-19T00:00:00Z',currencyCode:'CNY',items});
const run=(d,q={view:'overview'})=>operatingBriefObservations(d,analyzeEconomics(d,q,'2026-10-19'),null,q.view,[]);
test('已知正负毛利抵消和客户内亏损由报表计算，不以收入减成本替代；独立项目进入全局',()=>{
 const d=data([project('profit',100),project('loss',-20),project('independent',-30,{accountId:null}),project('unknown',null)]),r=run(d);
 assert.ok(r.find(o=>o.id==='profit-offset').fact.includes('50%'));assert.ok(r.find(o=>o.id==='hidden-loss').fact.includes('0.01万元'));assert.equal(r.find(o=>o.id==='hidden-loss').accountId,'a1');
 const customer=run(d,{view:'overview',accountId:'a1'});assert.ok(customer.find(o=>o.id==='profit-offset').fact.includes('20%'));
});
test('原计划已过和已完成分开；交付收款交叉仅为线索，未知不当零',()=>{
 const d=data([project('main',100,{progressRate:.9,plannedFinish:'2026-10-01',received:0}),project('done',20,{progressRate:1,plannedFinish:'2026-10-01',received:null}),project('unknown',null,{progressRate:null,plannedFinish:'2026-10-01'})]),r=run(d);
 assert.equal(r.find(o=>o.id==='delivery-exposure').projectId,'main');assert.ok(r.find(o=>o.id==='delivery-exposure').fact.startsWith('1个项目'));assert.ok(r.find(o=>o.id==='delivery-cash').fact.startsWith('1个项目'));assert.ok(r.find(o=>o.id==='delivery-cash').basis.includes('不能称逾期'));
});
test('没有已知正毛利不生成抵消比例；全空缓存不冒称健康或零亏损',()=>{
 assert.ok(!run(data([project('loss',-10),project('unknown',null)])).some(o=>o.id==='profit-offset'));assert.deepEqual(run(data([])),[]);
});
