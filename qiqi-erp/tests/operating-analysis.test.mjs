import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEconomics, parseOperatingQuery } from '../src/shared/operating-analysis.ts';
const item=(id,accountId,income,cost,grossProfit,extra={})=>({id,code:id,name:id,customerId:accountId,accountId,accountName:accountId,income,cost,grossProfit,received:0,progressRate:0.85,...extra});
const state={status:'ready',epoch:'e1',capturedAt:'2026-10-19T00:00:00Z',expiresAt:'2026-10-26T00:00:00Z',currencyCode:'CNY',completed:4,total:4,items:[item('p1','a1',100,20,30),item('p2','a1',10,100,-20),item('p3',null,300,50,80),item('p4','a2',0,null,null)]};
test('全局保留独立项目、抵消前亏损与报表毛利，未知总计不冒充完整值',()=>{
 const r=analyzeEconomics(state,{view:'overview'},'2026-10-19');
 assert.equal(r.projectCount,4);assert.equal(r.independentProjectCount,1);
 assert.equal(r.metrics.find(m=>m.key==='grossProfit').value,undefined);
 assert.equal(r.metrics.find(m=>m.key==='grossProfit').knownSubtotal,90);
 assert.equal(r.metrics.find(m=>m.key==='grossProfit').missingCount,1);
 assert.equal(r.metrics.find(m=>m.key==='income').value,410);
 assert.equal(r.signals.find(s=>s.kind==='loss').value,20);
 assert.deepEqual(r.signals.find(s=>s.kind==='loss').ids,['p2']);
 assert.equal(r.rows.find(p=>p.id==='p1').grossProfit,30);
});
test('汇总覆盖全部分页，客户稳定ID聚合，不把独立项目摊到客户',()=>{
 const s={...state,items:Array.from({length:26},(_,i)=>item(`p${i}`,i===25?null:'a1',1,0,i===0?-1:2))};
 const a=analyzeEconomics(s,{view:'profit',groupBy:'project'},'2026-10-19');
 const b=analyzeEconomics(s,{view:'profit',groupBy:'project',offset:12},'2026-10-19');
 assert.equal(a.totalRows,26);assert.equal(a.rows.length,12);assert.deepEqual(a.metrics,b.metrics);
 assert.equal(a.metrics.find(m=>m.key==='grossProfit').value,49);
 const c=analyzeEconomics(s,{view:'profit',groupBy:'customer'},'2026-10-19');
 assert.equal(c.totalRows,2);assert.equal(c.rows.find(x=>x.id==='a1').grossProfit,47);
 assert.equal(c.rows.find(x=>x.kind==='independent').grossProfit,2);
});
test('对象范围与排序可追问；客户净盈利仍可追查亏损项目；进度不平均',()=>{
 const r=analyzeEconomics(state,{view:'profit',accountId:'a1',metric:'grossProfit',direction:'asc'},'2026-10-19');
 assert.equal(r.projectCount,2);assert.equal(r.rows[0].id,'p2');assert.equal(r.metrics.find(m=>m.key==='grossProfit').value,10);
 assert.equal(r.signals.find(s=>s.kind==='loss').value,20);
 assert.equal(r.metrics.some(m=>m.key==='progressRate'),false);
 assert.throws(()=>analyzeEconomics(state,{view:'overview',projectId:'hidden'},'2026-10-19'),/scope/);
});
test('过期或批次变化不分析旧值；0与空数据严格区分',()=>{
 assert.throws(()=>analyzeEconomics(state,{view:'overview',snapshot:'old'},'2026-10-19'),/snapshot/);
 const empty=analyzeEconomics({...state,status:'empty',items:[]},{view:'overview'},'2026-10-19');
 assert.equal(empty.status,'empty');assert.equal(empty.metrics.length,0);
 const zero=analyzeEconomics({...state,items:[item('zero',null,0,0,0)]},{view:'profit'},'2026-10-19');
 assert.equal(zero.metrics.find(m=>m.key==='grossProfit').value,0);assert.equal(zero.signals.length,0);
});
test('交付核对只认ERP进度及项目原计划；不存在计划不猜逾期',()=>{
 const s={...state,items:[item('late','a1',1,1,-1,{plannedFinish:'2026-10-18'}),item('future',null,1,0,1,{plannedFinish:'2026-10-20'}),item('done',null,1,1,0,{plannedFinish:'2026-10-10',progressRate:1})]};
 const r=analyzeEconomics(s,{view:'delivery'},'2026-10-19');
 assert.deepEqual(r.signals.find(x=>x.kind==='late').ids,['late']);
});
test('严格输入拒绝SQL片段、多余键、冲突范围、错页，数组不作为对象',()=>{
 for(const v of [{view:'whatever'},{view:'profit',accountId:"x' or 1=1"},{view:'profit',accountId:'a1',projectId:'p1'},{view:'profit',offset:1},{view:'profit',sql:'anything'},[]])assert.throws(()=>parseOperatingQuery(v));
 assert.deepEqual(parseOperatingQuery('{"view":"profit","metric":"grossProfit"}'),{view:'profit',metric:'grossProfit'});
});
test('客户部分项目未知时仍可识别已知主要贡献，不把缺值伪装成映射丢失',()=>{
 const s={...state,items:[item('big','a1',1000,1,1000),item('unknown','a1',null,null,null),item('small','a2',5,1,5)]};
 const r=analyzeEconomics(s,{view:'profit',groupBy:'customer'},'2026-10-19');
 assert.equal(r.rows[0].id,'a1');assert.equal(r.rows[0].grossProfit,undefined);assert.equal(r.rows[0].knownValue,1000);assert.equal(r.rows[0].missingValueCount,1);
 assert.equal(r.metrics.find(m=>m.key==='grossProfit').value,undefined);assert.equal(r.metrics.find(m=>m.key==='grossProfit').knownSubtotal,1005);
});
