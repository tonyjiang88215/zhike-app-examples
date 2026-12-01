import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCustomerBusinessSubject, projectCustomerBusiness } from '../src/server/customer-business-action.ts';
const row = (recordId, displayLabel) => ({ objectSlug: 'accounts', recordId, displayLabel, values: {} });
const page = (items, nextCursor = null) => ({ items, nextCursor });
test('可信客户优先，不按另一个名称查询；公开回读校验记录身份', async () => {
  let calls = 0;
  const result = await resolveCustomerBusinessSubject({ subject: { object: 'accounts', recordId: 'a1' }, customerQuery: '其他客户' }, {
    get: async id => { assert.equal(id, 'a1'); return row(id, '当前客户'); },
    query: async () => { calls++; throw Error('不能查询名称'); },
  });
  assert.equal(result.record.recordId, 'a1'); assert.equal(calls, 0);
  await assert.rejects(resolveCustomerBusinessSubject({ subject: { object: 'accounts', recordId: 'a1' } }, {
    get: async () => row('a2', '另一客户'), query: async () => page([]),
  }), /customer_action_record_mismatch/);
});
test('只有完整精确唯一匹配可以直接取数；模糊、同名或未读完必须澄清', async () => {
  const run = (items, nextCursor) => resolveCustomerBusinessSubject({ customerQuery: '华东' }, {
    get: async () => { throw Error('未选择不能回读'); }, query: async () => page(items, nextCursor),
  });
  assert.equal((await run([row('a1', '华东')])).record.recordId, 'a1');
  for (const p of [[row('a1', '华东公司')], [row('a1', '华东'), row('a2', '华东')]]) {
    const result = await run(p); assert.equal(result.status, 'needs-selection'); assert.equal(result.record, undefined);
  }
  assert.equal((await run([row('a1', '华东')], 'next')).status, 'needs-selection');
  assert.equal((await run([])).status, 'not-found');
});
test('无对象不调用；错误对象和非法 ID 不进入读取', async () => {
  const ports = { get: async () => { throw Error('不应读取'); }, query: async () => { throw Error('不应查询'); } };
  assert.equal((await resolveCustomerBusinessSubject({}, ports)).status, 'needs-selection');
  await assert.rejects(resolveCustomerBusinessSubject({ subject: { object: 'contacts', recordId: 'a1' } }, ports), /customer_action_subject_invalid/);
});
test('摘要保持同次事实、原时点和成本缺口；不可见不得展示零金额或跳转', () => {
  const source = { recordId: 'a1', accountName: '华东', dataVisibility: 'visible', asOfDate: '2026-10-20',
    contractAmount: 1000, receivedAmount: 400, outstandingAmount: 600, overdueAmount: 200,
    invoicedAmount: 500, projectCount: 2, contractCount: 1, currencyCode: 'CNY',
    contracts: [], note: '', cacheInfo: { capturedAt: '2026-10-20T01:00:00Z', hit: true } };
  const result = projectCustomerBusiness(source, 'summary');
  assert.equal(result.status, 'ready'); assert.equal(result.capturedAt, source.cacheInfo.capturedAt);
  assert.equal(result.outstandingAmount, 600); assert.equal(result.costComplete, false);
  assert.equal(result.customer.recordId, 'a1'); assert.equal(result.level, 'summary');
  const denied = projectCustomerBusiness({ ...source, dataVisibility: 'not-visible' }, 'summary');
  assert.equal(denied.status, 'not-visible'); assert.equal(denied.contractAmount, undefined);
  assert.equal(denied.destination, undefined);
});

test('财务缺失来源不返回零；共享项目投入只作已知小计，不冒充客户利润', () => {
  const source = { recordId:'a1', accountName:'客户', dataVisibility:'visible', asOfDate:'2026-10-20',
    contractAmount:1000, receivedAmount:400, outstandingAmount:600, overdueAmount:0, invoicedAmount:500,
    projectCount:1, contractCount:1, currencyCode:'CNY', contracts:[], note:'', financialSnapshot:{
      status:'ready',recordId:'a1',currencies:[{currencyCode:'CNY',income:0,invoice:500,receipt:400,ledgerNet:null}],
      sources:{income:{status:'unavailable',code:'denied'},invoice:{status:'ready',count:1},receipt:{status:'ready',count:1}},
      sharedCount:1,unassignedIncomeCount:0,projects:[{label:'共用项目',shared:true,ownershipUnknown:false,
        currencies:[{currencyCode:'CNY',investment:100,labor:0,hours:2,laborUnpriced:true}]}],
    } };
  const result=projectCustomerBusiness(source,'financial');
  assert.equal(result.financial[0].income,undefined); assert.equal(result.financial[0].ledgerNet,undefined);
  assert.equal(result.financial[0].invoice,500); assert.equal(result.projects[0].shared,true);
  assert.equal(result.projects[0].currencies[0].knownInvestment,100);
  assert.equal(result.costComplete,false); assert.equal(result.profit,undefined);
  assert.ok(result.warnings.some(text=>text.includes('不可全额归属')));
});
