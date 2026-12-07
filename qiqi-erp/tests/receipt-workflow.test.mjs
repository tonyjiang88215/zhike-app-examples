import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { ZHIKE_API_ORIGIN, ZHIKE_OPEN_API_BASE } from '../src/server/platform-endpoints.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { gqlListResult, parseGraphqlListQuery, v1Error, v1Ok } from './helpers/graphql-mock.mjs';

const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
  export { default as activate } from './src/app/blocks/receipt-effective/activate.ts';
  export { default as receive } from './src/app/blocks/receipt-effective/trigger.ts';
  export { default as deactivate } from './src/app/blocks/receipt-effective/deactivate.ts';
  export { default as execute } from './src/app/blocks/contract-receipt-status/execute.ts';
  export { cleanupReceiptWorkflows } from './src/server/receipt-workflow-subscription.ts';
` }, bundle: true, write: false, format: 'esm', platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') } });
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const envelope = list => v1Ok(gqlListResult(list));
const activation = { config: { receiptId: 'receipt-1' }, activationId: 'activation-1',
  triggerCallbackUrl: 'https://workflow.example.test/callback?proof=fixture' };
const config = { accountId: 'account-1', receiptId: 'receipt-1', contractId: 'contract-1', externalTenantId: 'tenant-1' };

function fixture(options = {}) {
  const unit = { id: 'currency-1', code: 'RMB', name: '人民币' };
  const state = { cache: new Map(), defs: [], queries: [], writes: [], identityReads: 0,
    receipt: { id: 'receipt-1', code: 'SK-001', billStatus: 'BillStatus.effective', settleObjectType: 'Customer', settleObjectId: 'customer-1',
      contractId: 'contract-1', originAmount: 400, currency: unit,
      receiptItems: [{ id: 'item-1', contractId: 'contract-1', originAmount: 400 }], ...(options.receipt ?? {}) },
    contract: { id: 'contract-1', code: 'HT-001', name: '测试合同', billStatus: 'BillStatus.effective',
      customerId: 'customer-1', currency: unit, originAmount: 1000, originReceiptAmount: 400, ...(options.contract ?? {}) } };
  globalThis.qiqiRuntimeTest = { machineExecution: true,
    get: async key => state.cache.get(key) ?? null, set: async (key, value) => state.cache.set(key, value),
    delete: async key => state.cache.delete(key) };
  globalThis.fetch = async (url, init = {}) => {
    const target = new URL(String(url));
    if (target.pathname === '/idps/userinfo') {
      state.identityReads++;
      return Response.json({ tenant_id: options.identityTenant ?? 'tenant-1', tenant_name: '测试租户', user_id: 'user-1' });
    }
    if (target.origin === ZHIKE_API_ORIGIN) {
      const basePath = new URL(ZHIKE_OPEN_API_BASE).pathname;
      if (target.pathname.startsWith(basePath + '/')) target.pathname = '/v1' + target.pathname.slice(basePath.length);
      else if (target.pathname === basePath) target.pathname = '/v1';
      if (target.pathname === '/v1/members/member-1') return Response.json({ id: 'member-1',
        status: options.suspendedMember ? 'suspended' : 'active', displayName: '测试成员' });
      if (target.pathname === '/v1/objects/accounts/records/account-1') {
        return Response.json({ recordId: 'account-1', displayLabel: '测试客户', values: { owner_id: options.noOwner ? null : 'member-1' } });
      }
      if (target.pathname === '/v1/link-sets') {
        const personnel = target.searchParams.get('key') === 'qiqi-personnel';
        return Response.json({ items: options.noCustomerSet && !personnel ? [] : [{
          id: personnel ? 'personnel-set' : 'customer-set', key: personnel ? 'qiqi-personnel' : 'qiqi-customers',
          name: personnel ? '企企人员映射' : '企企客户映射',
          localType: personnel ? { kind: 'member' } : { kind: 'record', objectSlug: 'accounts' },
          externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'tenant-1',
          externalType: personnel ? 'User' : 'Customer', ownerKind: 'app', status: 'active', revision: 1,
        }], nextCursor: null });
      }
      if (target.pathname.endsWith('/lookup')) {
        const personnel = target.pathname.includes('personnel-set');
        if (personnel && options.noPersonnel || !personnel && options.noCustomerLink) {
          return Response.json({ code: 'link_not_found' }, { status: 404 });
        }
        return Response.json({ id: personnel ? 'personnel-link' : 'customer-link', setId: personnel ? 'personnel-set' : 'customer-set',
          localId: personnel ? 'member-1' : 'account-1', externalId: personnel ? 'user-1' : 'customer-1', revision: 1 });
      }
    }
    if (target.pathname === '/erx/api/v1/graphql') {
      const query = parseGraphqlListQuery(JSON.parse(init.body)); state.queries.push(query);
      if (query.objectType === 'WebHookDef') {
        if (query.fields.some(field => typeof field === 'object')) {
          return v1Error('VALIDATION_ERROR', null, 'Invalid Syntax', 422);
        }
        return envelope(state.defs.filter(item => {
          const id = query.variables.id ?? query.variables.rowId;
          const event = query.variables.eventDefId;
          if (id && item.id !== id || event && !item.webHookDefEvents.some(row => row.eventDefId === event)) return false;
          for (const name of ['externalSystemCode', 'externalObjectType', 'externalObjectId']) {
            const wanted = query.variables[name];
            if (wanted && item[name] !== wanted) return false;
          }
          return true;
        }).map(item => Object.fromEntries(query.fields.filter(field => field in item).map(field => [field, item[field]]))));
      }
      if (query.objectType === 'User') return envelope([{ id: 'user-1', code: 'U001', name: '测试成员',
        statusId: 'UserStatus.incumbent', isBizUser: true, isLoginUser: true,
        disabledTime: options.disabledUser ? '2026-09-01' : null }]);
      if (query.objectType === 'Receipt') return envelope(options.noReceipt ? [] : [state.receipt]);
      if (query.objectType === 'ArContract') return envelope(options.noContract ? [] : [state.contract]);
    }
    if (target.pathname === '/erx/api/v1/objects/WebHookDef' && init.method === 'POST') {
      const payload = JSON.parse(init.body);
      state.writes.push({ objectType: 'WebHookDef', ...payload });
      assert.equal(payload.saveAsDraft, false);
      state.defs.push({ id: 'subscription-1', ...payload.data });
      if (options.lostCreateResponse) throw new Error('network_reply_lost');
      return v1Ok({ id: 'subscription-1' });
    }
    if (target.pathname.startsWith('/erx/api/v1/objects/WebHookDef/') && init.method === 'DELETE') {
      const objectId = decodeURIComponent(target.pathname.split('/').at(-1));
      state.writes.push({ objectType: 'WebHookDef', objectId });
      if (options.deleteFails) throw new Error('network_failure');
      state.defs = state.defs.filter(item => item.id !== objectId);
      return v1Ok({ id: objectId });
    }
    throw new Error('unhandled_workflow_test_request');
  };
  return state;
}
function signed(state, changes = {}) {
  const definition = state.defs[0];
  const body = JSON.stringify({ tenantId: 'tenant-1', objectName: 'Receipt', objectId: 'receipt-1',
    operation: 'update', billStatus: 'BillStatus.effective', ...changes });
  // 独立使用官方协议计算，避免自签自验掩盖签名合同错误。
  const configured = Object.fromEntries(Object.entries(definition.headers).sort());
  const signature = createHash('sha1').update(definition.callbackUrl + JSON.stringify(configured) + body + definition.verifyToken).digest('hex');
  return { config: activation.config, body, headers: { signature, 'tenant-id': definition.headers['Tenant-Id'],
    'x-zhike-activation-id': definition.headers['X-Zhike-Activation-Id'] } };
}

test('生命周期重试找回同一 ERP 订阅；旧客户同步订阅不被删除', async () => {
  const state = fixture({ lostCreateResponse: true });
  assert.deepEqual(await api.activate(activation), { subscriptionRef: 'subscription-1' });
  assert.deepEqual(await api.activate(activation), { subscriptionRef: 'subscription-1' });
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].objectType, 'WebHookDef');
  assert.equal(state.writes[0].data.externalObjectType, 'ZhikeReceiptWorkflow');
  await api.deactivate({ activationId: activation.activationId, subscriptionRef: 'subscription-1' });
  assert.equal(state.writes[1].objectId, 'subscription-1');
  assert.equal(state.cache.size, 0);
  await api.deactivate({ activationId: activation.activationId, subscriptionRef: 'subscription-1' });
  assert.equal(state.writes.length, 2);
});
test('官方多头签名通过，重复事件键一致，过滤非目标及非生效事件', async () => {
  const state = fixture(); await api.activate(activation);
  const first = await api.receive(signed(state));
  assert.deepEqual(first, { type: 'outcome', id: 'effective', eventKey: 'tenant-1:Receipt:receipt-1:first-effective',
    data: { receiptId: 'receipt-1', externalTenantId: 'tenant-1' } });
  assert.deepEqual(await api.receive(signed(state)), first);
  for (const event of [{ objectId: 'receipt-2' }, { objectName: 'Customer' }, { operation: 'delete' },
    { billStatus: 'BillStatus.draft' }]) assert.deepEqual(await api.receive(signed(state, event)), { type: 'no-op' });
});
test('坏签名、缺激活头、错租户头均不进入业务', async () => {
  const state = fixture(); await api.activate(activation);
  for (const headers of [{ signature: 'bad' }, { 'x-zhike-activation-id': '' }, { 'tenant-id': 'other' }]) {
    const request = signed(state); Object.assign(request.headers, headers);
    assert.deepEqual(await api.receive(request), { type: 'error', code: 'invalid_signature', retryable: false });
  }
  await assert.rejects(api.receive(signed(state, { tenantId: 'other' })), /receipt_event_tenant_mismatch/);
});
test('错误 HTTPS 入口在 ERP 写入前拒绝；清理失败保留撤销状态', async () => {
  const state = fixture({ deleteFails: true });
  await assert.rejects(api.activate({ ...activation, triggerCallbackUrl: 'http://localhost/callback' }), /https_required/);
  assert.equal(state.writes.length, 0);
  await api.activate(activation); const request = signed(state);
  await assert.rejects(api.deactivate({ activationId: activation.activationId, subscriptionRef: 'subscription-1' }));
  assert.equal(state.cache.size, 1);
  assert.deepEqual(await api.receive(request), { type: 'error', code: 'invalid_signature', retryable: false });
});
test('回读配置不一致和错误 subscriptionRef 不修改别人的订阅', async () => {
  const state = fixture(); await api.activate(activation);
  await assert.rejects(api.deactivate({ activationId: activation.activationId, subscriptionRef: 'someone-else' }), /scope_mismatch/);
  state.defs[0].encryptKey = 'unsupported-encryption';
  await assert.rejects(api.activate(activation), /scope_mismatch/);
  assert.equal(state.writes.length, 1);
});
test('真实 ERP 不支持事件子表投影时逐项读回；缺少更新事件拒绝激活及删除', async () => {
  const state = fixture(); await api.activate(activation);
  assert.ok(state.queries.some(query => query.criteriaStr.includes('webHookDefEvents.eventDefId = :eventDefId') && query.variables.eventDefId === 'BHL4G361P930102'));
  state.defs[0].webHookDefEvents = [{ eventDefId: 'BHL4G361P930101' }];
  await assert.rejects(api.activate(activation), /scope_mismatch/);
  await assert.rejects(api.deactivate({ activationId: activation.activationId, subscriptionRef: 'subscription-1' }), /scope_mismatch/);
  assert.equal(state.writes.length, 1);
  assert.equal(state.defs.length, 1);
});
test('卸载按 Installation KV 精确清理工作流订阅', async () => {
  const state = fixture(); await api.activate(activation);
  state.defs.push({ ...state.defs[0], id: 'foreign-subscription', externalObjectId: 'foreign-activation' });
  await api.cleanupReceiptWorkflows();
  assert.equal(state.defs.length, 1); assert.equal(state.defs[0].id, 'foreign-subscription');
  assert.equal(state.cache.size, 0);
  assert.equal(state.writes[1].objectId, 'subscription-1');
});

test('机器 Step 用可信负责人读取实时部分/完整回款，无前台 currentUser 或业务写入', async () => {
  const state = fixture();
  const first = await api.execute({ config });
  assert.equal(first.outcome, 'outstanding'); assert.equal(first.data.outstandingAmount, 600);
  assert.equal(first.data.ownerMemberId, 'member-1');
  state.contract.originReceiptAmount = 1000;
  const second = await api.execute({ config });
  assert.equal(second.outcome, 'settled'); assert.equal(second.data.outstandingAmount, 0);
  assert.equal(state.writes.length, 0);
  assert.equal(state.queries.filter(q => q.objectType === 'ArContract').length, 2, '无经营数据缓存');
  assert.ok(state.queries.filter(q => q.objectType === 'Receipt').every(q => q.criteriaStr === 'id = :receiptId' && q.variables.receiptId === 'receipt-1'));
});
test('缺客户/负责人映射返回无财务数据；缺人员或禁用身份失败关闭', async () => {
  for (const options of [{ noOwner: true }, { noCustomerSet: true }, { noCustomerLink: true }]) {
    const state = fixture(options); assert.deepEqual(await api.execute({ config }), { outcome: 'unmapped', data: null });
    assert.equal(state.queries.length, 0);
  }
  for (const options of [{ noPersonnel: true }, { disabledUser: true }, { suspendedMember: true }]) {
    const state = fixture(options); await assert.rejects(api.execute({ config }));
    assert.equal(state.queries.filter(q => ['Receipt', 'ArContract'].includes(q.objectType)).length, 0);
  }
});
test('跨租户、空查询、错客户、错合同及非法金额均不能输出 settled', async () => {
  const cases = [ [{ identityTenant: 'other' }, 'tenant_mismatch'],
    [{ noReceipt: true }, 'receipt_unavailable'], [{ noContract: true }, 'contract_unavailable'],
    [{ receipt: { settleObjectId: 'other' } }, 'customer_mismatch'],
    [{ contract: { customerId: 'other' } }, 'customer_mismatch'],
    [{ receipt: { contractId: 'other' } }, 'contract_mismatch'],
    [{ receipt: { receiptItems: [{ contractId: 'other', originAmount: 400 }] } }, 'contract_mismatch'],
    [{ contract: { originAmount: null } }, 'amount_invalid'], [{ contract: { originReceiptAmount: -1 } }, 'amount_invalid'],
    [{ contract: { originReceiptAmount: '1000' } }, 'amount_invalid'], [{ contract: { originAmount: 0.001 } }, 'amount_invalid'],
    [{ receipt: { originAmount: 0 } }, 'amount_invalid'],
    [{ contract: { originReceiptAmount: 100 } }, 'balance_not_updated'],
    [{ receipt: { currency: { id: 'other', code: 'USD' } } }, 'currency_mismatch'] ];
  for (const [options, code] of cases) { const state = fixture(options);
    await assert.rejects(api.execute({ config }), new RegExp(`receipt_workflow_${code}`));
    assert.equal(state.writes.length, 0);
  }
});
test('迟到事件对应当前撤回单据时终止财务分支', async () => {
  const state = fixture({ receipt: { billStatus: 'BillStatus.recalled' } });
  assert.deepEqual(await api.execute({ config }), { outcome: 'not_applicable', data: null });
  assert.equal(state.queries.filter(q => q.objectType === 'ArContract').length, 0);
});
