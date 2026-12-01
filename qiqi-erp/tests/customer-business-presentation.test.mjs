import assert from 'node:assert/strict';
import test from 'node:test';
import { fundsComparison, contractForecast, customerOperatingScope, receiptTimeline } from '../src/app/customer-business-presentation.ts';

test('资金图使用同一尺度，保留真实比例和小额开票', () => {
  const result = fundsComparison({ contractAmount: 2033940, invoicedAmount: 3000,
    receivedAmount: 344900, outstandingAmount: 1689040, overdueAmount: 881840 });
  assert.equal(result.maximum, 2033940);
  assert.equal(result.zero, 0);
  assert.ok(Math.abs(result.rows[0].share - 3000 / 2033940 * 100) < 1e-9);
  assert.equal(result.rows[0].width, result.rows[0].share);
  assert.ok(Math.abs(result.rows[2].width - 1689040 / 2033940 * 100) < 1e-9);
  assert.equal(result.rows[2].overdueWidth, 881840 / 2033940 * 100);
});

test('超额开票与退款不截断数值，图形仍落在共同尺度内', () => {
  const result = fundsComparison({ contractAmount: 100, invoicedAmount: 150,
    receivedAmount: -20, outstandingAmount: 120, overdueAmount: 30 });
  assert.equal(result.minimum, -20);
  assert.equal(result.maximum, 150);
  assert.equal(result.rows[0].share, 150);
  assert.equal(result.rows[1].share, -20);
  assert.equal(result.rows[1].start, 0);
  assert.equal(result.rows[1].width, result.zero);
  for (const row of result.rows) assert.ok(row.start + row.width <= 100.000001);
});

test('零合同分母不产生虚假百分比，非有限金额不生成图形', () => {
  const result = fundsComparison({ contractAmount: 0, invoicedAmount: 10,
    receivedAmount: 0, outstandingAmount: 0, overdueAmount: 0 });
  assert.equal(result.rows[0].share, null);
  assert.equal(result.maximum, 10);
  const empty = fundsComparison({ contractAmount: 0, invoicedAmount: 0,
    receivedAmount: 0, outstandingAmount: 0, overdueAmount: 0 });
  assert.ok(empty.rows.every(row => row.width === 0));
  assert.throws(() => fundsComparison({ contractAmount: NaN, invoicedAmount: 0,
    receivedAmount: 0, outstandingAmount: 0, overdueAmount: 0 }), /business_amount_invalid/);
});


test('预计收入逐合同以真实无税标的累计，混合税率的回款分段不按全客户平均税率倒算',()=>{
 const contracts=[{id:'a',contractAmount:106,receivedAmount:53,outstandingAmount:53},{id:'b',contractAmount:113,receivedAmount:113,outstandingAmount:0}];
 const amounts=[{contractId:'a',projectId:'p',currencyCode:'CNY',grossAmount:106,netAmount:100},{contractId:'b',projectId:'p',currencyCode:'CNY',grossAmount:113,netAmount:100}];
 assert.deepEqual(contractForecast(amounts,contracts,'CNY','p'),{netAmount:200,paymentRatio:.75});
 assert.equal(contractForecast(amounts,contracts,'USD','p').netAmount,null);
 assert.equal(contractForecast(amounts,contracts,'CNY','other').netAmount,null);
 assert.equal(contractForecast(amounts.slice(0,1),contracts,'CNY','p').netAmount,null);
 assert.equal(contractForecast([{...amounts[0],grossAmount:105},amounts[1]],contracts,'CNY','p').netAmount,null);
 assert.equal(contractForecast(null,contracts,'CNY','p').netAmount,null);
 assert.equal(contractForecast(amounts,[{...contracts[0],receivedAmount:120,outstandingAmount:-14},contracts[1]],'CNY','p').paymentRatio,null);
});


const operatingFixture=()=>{
 const contracts=[{id:'c1',projectId:'p1',contractAmount:600000,receivedAmount:90000,outstandingAmount:510000,invoicedAmount:40000,overdueAmount:510000},{id:'c2',projectId:'p2',contractAmount:800000,receivedAmount:240000,outstandingAmount:560000,invoicedAmount:0,overdueAmount:0}];
 const b={currencyCode:'CNY',asOfDate:'2026-10-13',contracts,contractAmount:1400000,receivedAmount:330000,outstandingAmount:1070000,invoicedAmount:40000,overdueAmount:510000};
 const money=(income,investment,hours,labor)=>[{currencyCode:'CNY',income,investment,hours,labor}];
 const d={projects:[{id:'p1',label:'一期',currencies:money(147827.59,89900,104,40000)},{id:'p2',label:'二期',currencies:money(0,56000,80,56000)}],currencies:[{currencyCode:'CNY',income:147827.59}],sources:Object.fromEntries(['income','projectIncome','labor','reimburse','payable','corporate','allocation','allocationOut','receipt'].map(k=>[k,{status:'ready'}])),contractAmounts:[{contractId:'c1',projectId:'p1',currencyCode:'CNY',grossAmount:600000,netAmount:546560.13},{contractId:'c2',projectId:'p2',currencyCode:'CNY',grossAmount:800000,netAmount:754716.98}],unassignedIncomeCount:0,
 forward:{asOfDate:'2026-10-13',sources:{plans:{status:'ready'}},labor:{projects:[{projectId:'p1',remainingCost:null,remainingHours:null,rows:[]},{projectId:'p2',remainingCost:472000,remainingHours:704,rows:[{personId:'u',personLabel:'工程师',remainingHours:704,remainingCost:472000}]}]},actualLabor:[{id:'t',projectId:'p2',personId:'u',personLabel:'工程师',currencyCode:'CNY',hours:80,cost:56000}],executionTasks:[...Array.from({length:4},(_,i)=>({id:'t'+i,projectId:'p2',done:i===0}))],events:[{kind:'receipt',projectId:'p2',contractId:'c2',amount:240000,plannedFinish:'2026-10-23'},{kind:'receipt',projectId:'p1',contractId:'c1',amount:510000,plannedFinish:'2026-05-01'}]},receiptItems:[{id:'r',contractId:'c2',projectId:'p2',currencyCode:'CNY',amount:240000}]};return {b,d};
};
test('共享范围投影逐合同无税收入，二期四页资金/人力/任务保持同一ID范围，历史成本不回算',()=>{
 const {b,d}=operatingFixture(),p=customerOperatingScope(d,b,'p2');
 assert.equal(p.business.receivedAmount,240000);assert.equal(p.business.contractAmount,800000);assert.equal(p.confirmed,0);assert.equal(p.futureIncome,754716.98);assert.equal(p.balance,226716.98);
 assert.equal(p.actualHours,80);assert.equal(p.remainingHours,704);assert.equal(p.remaining,472000);assert.equal(p.taskRate,25);assert.equal(p.hourRate,80/784*100);assert.equal(p.people[0].actualCost,56000);assert.equal(p.people[0].remainingCost,472000);assert.equal(p.receipts.length,1);assert.equal(p.events.length,1);
 const total=customerOperatingScope(d,b,null);assert.equal(total.business,b);assert.equal(total.missing.length,1);assert.equal(total.remaining,472000);assert.equal(total.balance,683377.11);
 assert.equal(d.projects[1].currencies[0].income,0);
});
test('未知、共享、跨币标的和确认超合同阻断预计结余，仍保留已知工时而不把缺工价作0',()=>{
 for(const change of ['shared','currency','overIncome','missing']){const {b,d}=operatingFixture();if(change==='shared')d.projects[1].shared=true;else if(change==='currency')d.contractAmounts[1].currencyCode='USD';else if(change==='overIncome')d.projects[1].currencies[0].income=900000;else d.forward.labor.projects[1].remainingCost=null;
 const p=customerOperatingScope(d,b,'p2');assert.equal(p.balance,null);assert.equal(p.remainingHours,704);if(change==='missing')assert.equal(p.remaining,null);}
 const {b,d}=operatingFixture();d.forward.sources.plans={status:'unavailable'};assert.equal(customerOperatingScope(d,b,'p2').plansReady,false);
});


test('CO-VIS-010 收款时间线保留逾期原日期，同日分金额精确聚合，今天不标逾期，未知来源不作零',()=>{
 const {b,d}=operatingFixture();
 d.forward.events.push({kind:'receipt',contractId:'c2',projectId:'p2',amount:.1,plannedFinish:'2026-10-23'},{kind:'receipt',contractId:'c2',projectId:'p2',amount:.2,plannedFinish:'2026-10-23'},{kind:'receipt',contractId:'c2',projectId:'p2',amount:100,plannedFinish:'2026-10-13'});
 const all=receiptTimeline(customerOperatingScope(d,b,null));
 assert.deepEqual(all.nodes,[{date:'2026-05-01',amount:510000,status:'overdue'},{date:'2026-10-13',amount:100,status:'due'},{date:'2026-10-23',amount:240000.3,status:'future'}]);
 const phase2=receiptTimeline(customerOperatingScope(d,b,'p2'));assert.equal(phase2.nodes.some(n=>n.status==='overdue'),false);assert.equal(phase2.futureAmount,240100.3);assert.equal(phase2.undated,319899.7);
 d.forward.sources.plans.status='unavailable';assert.equal(receiptTimeline(customerOperatingScope(d,b,'p2')),null);
});
test('CO-VIS-010 缺项目资源计划的历史人员不显示零剩余；不影响已核定二期合计和历史成本',()=>{
 const {b,d}=operatingFixture();d.forward.actualLabor.push({id:'old',projectId:'p1',personId:'old',personLabel:'历史人员',currencyCode:'CNY',hours:32,cost:28800});
 const scope=customerOperatingScope(d,b,null),old=scope.people.find(p=>p.id==='old');assert.equal(old.actualCost,28800);assert.equal(old.remainingHours,null);assert.equal(old.remainingCost,null);assert.equal(scope.remaining,472000);assert.equal(scope.remainingHours,704);
 const p2=customerOperatingScope(d,b,'p2');assert.equal(p2.people.length,1);assert.equal(p2.people[0].remainingCost,472000);
});
