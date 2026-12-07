import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { ZHIKE_API_ORIGIN, ZHIKE_OPEN_API_BASE } from '../src/server/platform-endpoints.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { gqlListResult, parseGraphqlListQuery, v1Ok } from './helpers/graphql-mock.mjs';

const OPEN_API_PATH = new URL(ZHIKE_OPEN_API_BASE).pathname;

const built = await build({
  entryPoints: ['src/server/functions/read-customer-business.server.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const { default: readCustomerBusiness } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
let invocation = 0;
async function freshFunction() {
  const module = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}#invocation-${++invocation}`);
  return module.default;
}
const erpEnvelope = (list, count = list.length) => v1Ok(gqlListResult(list, count));

function fixture({ customerVisible = true, customerLinkMissing = false,
  customerRequestFails = false, includePayableContract = false,
  onRecordRead = async () => {}, onBusinessRead = async () => {}, recordDenied = false, ...pages } = {}) {
  const state = { erpQueries: [], identityReads: 0, activeBusinessQueries: 0,
    maxConcurrentBusinessQueries: 0, cache: new Map() };
  globalThis.qiqiRuntimeTest = {
    get: async key => state.cache.get(key) ?? null,
    set: async (key, value) => { state.cache.set(key, value); },
    delete: async key => { state.cache.delete(key); },
  };
  globalThis.fetch = async (url, init = {}) => {
    const target = new URL(String(url));
    if (target.pathname === '/idps/userinfo') {
      state.identityReads += 1;
      return Response.json({ tenant_id: 'tenant-1', tenant_name: '企企测试租户', user_id: 'user-1' });
    }
    if (target.origin === ZHIKE_API_ORIGIN) {
      if (target.pathname === `${OPEN_API_PATH}/link-sets`) {
        if (target.searchParams.get('key') === 'qiqi-personnel') return Response.json({ items: [{
          id: 'personnel-set', key: 'qiqi-personnel', localType: { kind: 'member' },
          externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'tenant-1',
          externalType: 'User', ownerKind: 'app', ownerRefId: 'app-1', ownerClientId: 'client-1',
          status: 'active', revision: 1, createdAt: '2026-09-20', updatedAt: '2026-09-20',
        }], nextCursor: null });
        return Response.json({ items: [{
          id: 'set-1', key: 'qiqi-customers', localType: { kind: 'record', objectSlug: 'accounts' },
          externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'tenant-1',
          externalType: 'Customer', ownerKind: 'app', ownerRefId: 'app-1', ownerClientId: 'client-1',
          status: 'active', revision: 1, createdAt: '2026-09-20', updatedAt: '2026-09-20',
        }], nextCursor: null });
      }
      if (target.pathname === `${OPEN_API_PATH}/link-sets/personnel-set/lookup`) {
        return Response.json({ id: 'personnel-link', setId: 'personnel-set', localId: 'member-1',
          externalId: 'user-1', revision: 1, createdAt: '2026-09-20', updatedAt: '2026-09-20' });
      }
      if (target.pathname === `${OPEN_API_PATH}/link-sets/set-1/lookup`) {
        if (customerLinkMissing) {
          return Response.json({ code: 'link_not_found' }, { status: 404 });
        }
        return Response.json({
          id: 'link-1', setId: 'set-1', localId: 'account-1', externalId: 'customer-1', revision: 1,
          createdAt: '2026-09-20', updatedAt: '2026-09-20',
        });
      }
      if (target.pathname === `${OPEN_API_PATH}/objects/accounts/records/account-1`) {
        await onRecordRead();
        if (recordDenied) return Response.json({ code: 'record_not_found' }, { status: 404 });
        return Response.json({ objectSlug: 'accounts', recordId: 'account-1', displayLabel: '智客客户', values: {} });
      }
    }
    if (target.pathname === '/erx/api/v1/graphql') {
      const query = parseGraphqlListQuery(JSON.parse(init.body));
      state.erpQueries.push(query);
      if (query.objectType === 'User') return erpEnvelope([{ id: 'user-1', code: 'U001', name: '企企用户',
        statusId: 'UserStatus.incumbent', isBizUser: true, isLoginUser: true, disabledTime: null,
        mobile: null, email: null, department: null }]);
      if (query.objectType === 'Customer') {
        if (customerRequestFails) throw new Error('network_unavailable');
        return erpEnvelope(customerVisible ? [{ id: 'customer-1', name: '企企客户' }] : []);
      }
      if (pages[query.objectType]) {
        const page = pages[query.objectType](query.firstResult);
        return erpEnvelope(page.list, page.count);
      }
      if (query.objectType === 'Project') {
        await onBusinessRead();
        state.activeBusinessQueries += 1;
        state.maxConcurrentBusinessQueries = Math.max(state.maxConcurrentBusinessQueries, state.activeBusinessQueries);
        await new Promise(resolve => setTimeout(resolve, 10));
        state.activeBusinessQueries -= 1;
        return erpEnvelope([{
          id: 'project-1', billTypeId: 'bill-type-project', code: 'P-001', name: '交付项目',
          customerId: 'customer-1', financialOrgId: 'org-1',
          contractViews: [{
            id: 'contract-1', code: 'HT-001', name: '服务合同', customerId: 'customer-1',
            projectId: 'project-1', endDate: '2099-12-31', originAmount: 1000,
            originReceiptAmount: 400, originInvoiceAmount: 800, isLeaf: true,
            currency: { id: 'currency-1', code: 'RMB', name: '人民币' },
          }, ...(includePayableContract ? [{
            id: 'payable-1', code: 'CM0220260005', vendorId: 'vendor-1', projectId: 'project-1',
            originAmount: 138000, originReceiptAmount: 0, originInvoiceAmount: 27600,
            originPaymentAmount: 14799, currency: { code: 'RMB', name: '人民币' },
          }] : [])],
          contractSettlementItems: [{
            id: 'settlement-1', contractId: 'contract-1', projectId: 'project-1',
            settlementDate: '2099-01-01', originAmount: 1000, originReceiptAmount: 400,
          }],
        }]);
      }
      if (query.objectType === 'ArContract') {
        state.activeBusinessQueries += 1;
        state.maxConcurrentBusinessQueries = Math.max(state.maxConcurrentBusinessQueries, state.activeBusinessQueries);
        await new Promise(resolve => setTimeout(resolve, 10));
        state.activeBusinessQueries -= 1;
        return erpEnvelope([{
          id: 'contract-1', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
          projectOrgId: 'org-1', billStatus: 'BillStatus.effective', projectId: 'project-1',
          code: 'HT-001', name: '服务合同', endDate: '2099-12-31', originAmount: 1000,
          originReceiptAmount: 400, originInvoiceAmount: 800,
          currency: { id: 'currency-1', code: 'RMB', name: '人民币' },
        }]);
      }
    }
    throw new Error(`unhandled_test_request:${target}`);
  };
  return state;
}

test('Record Server Function 通过 OAuth REST 查询真实 Project 经营字段', async () => {
  const state = fixture();
  const [value, invoiceValue, paymentValue] = await Promise.all([
    readCustomerBusiness({ object: 'accounts', recordId: 'account-1' }),
    readCustomerBusiness({ object: 'accounts', recordId: 'account-1' }),
    readCustomerBusiness({ object: 'accounts', recordId: 'account-1' }),
  ]);
  assert.equal(value.source, 'qiqi');
  assert.equal(value.accountName, '智客客户');
  assert.equal(value.erpCustomerName, '企企客户');
  assert.equal(value.contractAmount, 1000);
  assert.equal(value.receivedAmount, 400);
  assert.equal(value.invoicedAmount, 800);
  assert.equal(value.outstandingAmount, 600);
  assert.equal(value.contracts[0].billTypeId, 'bill-type-ar-contract');
  assert.equal(value.contracts[0].projectId, 'project-1');
  assert.equal(value.contracts[0].projectBillTypeId, 'bill-type-project');
  assert.equal(value.contracts[0].projectCode, 'P-001');
  assert.equal(invoiceValue, value);
  assert.equal(paymentValue, value);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'Customer').length, 1);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'Project').length, 1);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'ArContract').length, 1);
  // 本次 Connection 快照只读取一次身份，仍按人员映射校验当前用户。
  assert.equal(state.identityReads, 2);
  assert.equal(state.maxConcurrentBusinessQueries, 2);
  const projectQuery = state.erpQueries.find(query => query.objectType === 'Project');
  assert.ok(projectQuery);
  assert.equal(projectQuery.criteriaStr, 'customerId in (:customerIds)');
  assert.deepEqual(projectQuery.variables.customerIds, ['customer-1']);
  assert.equal(projectQuery.maxResult, 100);
  const contractField = projectQuery.fields.find(field => field.fieldName === 'contractViews');
  const settlementField = projectQuery.fields.find(field => field.fieldName === 'contractSettlementItems');
  assert.ok(contractField.fields.includes('originAmount'));
  assert.ok(contractField.fields.includes('originReceiptAmount'));
  assert.ok(contractField.fields.includes('originInvoiceAmount'));
  assert.ok(!contractField.fields.includes('isLeaf'));
  assert.ok(!contractField.fields.includes('settleObjectType'));
  assert.ok(settlementField.fields.includes('settlementDate'));
  assert.ok(projectQuery.fields.includes('financialOrgId'));
  assert.ok(projectQuery.fields.includes('billTypeId'));
  const receivableQuery = state.erpQueries.find(query => query.objectType === 'ArContract');
  assert.ok(receivableQuery);
  assert.equal(receivableQuery.criteriaStr, 'customerId in (:customerIds)');
  assert.deepEqual(receivableQuery.variables.customerIds, ['customer-1']);
  assert.ok(receivableQuery.fields.includes('projectId'));
  assert.deepEqual(receivableQuery.fields.find(field => field.fieldName === 'project').fields,
    ['id', 'code', 'name', 'billTypeId']);
  assert.ok(receivableQuery.fields.includes('originAmount'));
  assert.ok(receivableQuery.fields.includes('originReceiptAmount'));
  assert.ok(receivableQuery.fields.includes('originInvoiceAmount'));
  const receivableSettlementField = receivableQuery.fields
    .find(field => field.fieldName === 'arContractSettlementItems');
  assert.ok(receivableSettlementField.fields.includes('settlementDate'));
  assert.ok(receivableSettlementField.fields.includes('originAmount'));
  assert.ok(receivableSettlementField.fields.includes('originReceiptAmount'));
  const receivableCurrencyField = receivableQuery.fields.find(field => field.fieldName === 'currency');
  assert.deepEqual(receivableCurrencyField.fields, ['id', 'code', 'name']);
  assert.ok(!JSON.stringify(value).includes('preview'));
  const loginQuery = state.erpQueries.find(query => query.objectType === 'User');
  assert.deepEqual(loginQuery.fields, ['id', 'code', 'name', 'disabledTime']);
});

test('Server Function 在客户项目为空时仍读取并缓存客户名下带项目引用的应收合同', async () => {
  const state = fixture({
    Project: () => ({ list: [], count: 0 }),
    ArContract: () => ({ list: [{
      id: 'contract-huaneng', customerId: 'customer-1', projectId: 'project-without-customer',
      billStatus: 'BillStatus.effective', code: '多种收入确认002', name: '崇实主合同',
      originAmount: 600000, originReceiptAmount: 90000, originInvoiceAmount: 40000,
      currency: { name: '人民币' },
    }], count: 1 }),
  });
  const read = await freshFunction();
  const value = await read({ object: 'accounts', recordId: 'account-1', forceRefresh: true });
  assert.equal(value.contractCount, 1);
  assert.equal(value.contractAmount, 600000);
  assert.equal(value.invoicedAmount, 40000);
  assert.equal(value.receivedAmount, 90000);
  assert.equal(value.outstandingAmount, 510000);
  assert.equal(value.contracts[0].projectId, 'project-without-customer');
  assert.ok(state.erpQueries.filter(q => ['Project', 'ArContract'].includes(q.objectType))
    .every(q => q.criteriaStr === 'customerId in (:customerIds)' && q.variables.customerIds?.[0] === 'customer-1'));
  assert.equal(value.cacheInfo.stored,true);
  const cached = await read({ object: 'accounts', recordId: 'account-1' });
  assert.deepEqual({...cached,cacheInfo:undefined},{...value,cacheInfo:undefined});
  assert.equal(cached.cacheInfo.hit,false,'项目引用不再可见时重新核验应收合同，不返回旧快照');
  assert.equal(state.erpQueries.filter(q => q.objectType === 'ArContract').length, 2);
});

test('本地客户资格先核验，完整ERP结果才写入缓存', async () => {
  let recordChecked=false;
  const state=fixture({onRecordRead:async()=>{recordChecked=true;},onBusinessRead:async()=>{assert.equal(recordChecked,true);}});
  const value=await readCustomerBusiness({object:'accounts',recordId:'account-1',forceRefresh:true});
  assert.equal(value.accountName,'智客客户');assert.equal(value.contractAmount,1000);assert.equal(value.cacheInfo.stored,true);
});

test('本地客户无访问权限时不返回或缓存 ERP 汇总', async () => {
  const state = fixture({ recordDenied: true });
  await assert.rejects(readCustomerBusiness({ object: 'accounts', recordId: 'account-1', forceRefresh: true }),
    error => error.status === 404);
  assert.equal(state.cache.size, 0);
});

test('Server Function 的客户汇总和缓存均排除项目中的应付合同', async () => {
  const state = fixture({ includePayableContract: true });
  const value = await readCustomerBusiness({ object: 'accounts', recordId: 'account-1' });
  assert.equal(value.contractCount, 1);
  assert.equal(value.contractAmount, 1000);
  assert.equal(value.invoicedAmount, 800);
  assert.equal(value.receivedAmount, 400);
  assert.equal(value.outstandingAmount, 600);
  assert.deepEqual(value.contracts.map(contract => contract.id), ['contract-1']);
  const cached = await readCustomerBusiness({ object: 'accounts', recordId: 'account-1' });
  assert.deepEqual({...cached,cacheInfo:undefined},{...value,cacheInfo:undefined});
  assert.equal(state.erpQueries.filter(query => query.objectType === 'Project' && query.fields.length > 1).length, 1);
});

test('项目资料升级后不复用旧版缺少项目名称与编码的缓存', async () => {
  const state = fixture();
  state.cache.set('business-snapshot-v2:connection-1:generation-1:member-1:account-1', JSON.stringify({
    source: 'qiqi', recordId: 'account-1', contractAmount: 139000, receivedAmount: 400,
    contracts: [{ id: 'payable-1' }],
  }));
  const value = await readCustomerBusiness({ object: 'accounts', recordId: 'account-1' });
  assert.equal(value.contractAmount, 1000);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'ArContract').length, 1);
});

test('已映射客户对当前企企人员不可见时返回个人范围内的零值视图', async () => {
  const state = fixture({ customerVisible: false });
  const value = await readCustomerBusiness({
    object: 'accounts', recordId: 'account-1', forceRefresh: true,
  });

  assert.equal(value.dataVisibility, 'not-visible');
  assert.equal(value.mappingStatus, 'mapped');
  assert.equal(value.projectCount, 0);
  assert.equal(value.contractCount, 0);
  assert.equal(value.contractAmount, 0);
  assert.equal(value.invoicedAmount, 0);
  assert.equal(value.receivedAmount, 0);
  assert.equal(value.outstandingAmount, 0);
  assert.deepEqual(value.contracts, []);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'Customer').length, 1);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'Project').length, 0);
  assert.equal(state.erpQueries.filter(query => query.objectType === 'ArContract').length, 0);
});

test('本地客户没有企企映射时仍返回可处理的配置错误', async () => {
  fixture({ customerLinkMissing: true });
  await assert.rejects(
    readCustomerBusiness({ object: 'accounts', recordId: 'account-1', forceRefresh: true }),
    /customer_mapping_missing/,
  );
});

test('企企客户查询失败时不伪装成零值数据', async () => {
  fixture({ customerRequestFails: true });
  await assert.rejects(
    readCustomerBusiness({ object: 'accounts', recordId: 'account-1', forceRefresh: true }),
    /network_unavailable|qiqi_transport_error/,
  );
});
for (const objectType of ['Project', 'ArContract']) {
  const row = index => objectType === 'Project'
    ? { id: `project-${index}`, name: `项目${index}`, customerId: 'customer-1', financialOrgId: 'org-1', contractViews: [], contractSettlementItems: [] }
    : { id: `contract-${index}`, billTypeId: 'bill-type-ar-contract', customerId: 'customer-1', projectOrgId: 'org-1', billStatus: 'BillStatus.effective' };
  const errorKind = objectType === 'Project' ? 'project' : 'contract';

  test(`${objectType} 短页仍遍历完整声明范围，不把部分经营数据当总额`, async () => {
    const state = fixture({ [objectType]: offset => ({ list: offset === 0 ? [row(1)] : [row(2), row(3)], count: 3 }) });
    const read = await freshFunction();
    const value = await read({ object: 'accounts', recordId: 'account-1' });
    assert.deepEqual(state.erpQueries.filter(query => query.objectType === objectType).map(query => query.firstResult), [0, 1]);
    if (objectType === 'Project') assert.equal(value.projectCount, 3);
    else assert.equal(value.contractAmount, 1000);
  });

  test(`${objectType} 中途空页或总数变化拒绝返回部分经营快照`, async () => {
    for (const next of [{ list: [], count: 2 }, { list: [row(2)], count: 3 }]) {
      fixture({ [objectType]: offset => offset === 0 ? { list: [row(1)], count: 2 } : next });
      const read = await freshFunction();
      await assert.rejects(read({ object: 'accounts', recordId: 'account-1' }), new RegExp(`qiqi_business_${errorKind}_page_invalid`));
    }
  });

  test(`${objectType} 声明超过既有限额立即拒绝，不扫描后返回部分结果`, async () => {
    const state = fixture({ [objectType]: () => ({ list: [row(1)], count: objectType === 'Project' ? 501 : 5001 }) });
    const read = await freshFunction();
    await assert.rejects(read({ object: 'accounts', recordId: 'account-1' }), new RegExp(`qiqi_business_${errorKind}_limit_exceeded`));
    assert.equal(state.erpQueries.filter(query => query.objectType === objectType).length, 1);
  });
}

const actionBuilt = await build({ entryPoints: ['src/app/actions/customer-business.tools.ts'], bundle: true,
  write: false, format: 'esm', platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') } });
async function freshAction() {
  return (await import(`data:text/javascript;base64,${Buffer.from(actionBuilt.outputFiles[0].text).toString('base64')}#action-${++invocation}`)).default;
}

test('独立客户 Action 共用获权 Link/ERP Reader，CRM 业务读用个人凭据，摘要没有单据和内部关联 ID', async () => {
  const state=fixture(), fetchSource=globalThis.fetch, calls=[];
  globalThis.fetch=async(url,init={})=>{calls.push([new URL(String(url)).pathname,init.method??'GET',new Headers(init.headers).get('authorization')]);return fetchSource(url,init);};
  const action=await freshAction();
  const value=await action.execute({subject:{object:'accounts',recordId:'account-1'}});
  assert.equal(value.status,'ready'); assert.equal(value.level,'summary'); assert.equal(value.customer.name,'智客客户');
  assert.equal(value.contractAmount,1000); assert.equal(value.outstandingAmount,600); assert.equal(value.costComplete,false);
  assert.ok(state.erpQueries.some(q=>q.objectType==='Customer'&&q.criteriaStr==='id in (:ids)'&&q.variables.ids?.[0]==='customer-1'));
  assert.ok(calls.filter(([path])=>path.includes('/objects/')).every(([, ,auth])=>auth==='Bearer test-current-user-token'));
  assert.ok(calls.filter(([path])=>path.includes('/link-sets')).every(([, ,auth])=>auth==='Bearer test-zhike-token'));
  assert.equal(calls.some(([path,method])=>path.startsWith('/v1/')&&!['GET'].includes(method)),false);
  assert.equal(value.erpCustomerId,undefined);assert.equal(value.contracts,undefined);
});

test('独立客户 Action 缺 Link 或不可见时不回退同名 ERP，不返回金额', async () => {
  const missing=fixture({customerLinkMissing:true}), action=await freshAction();
  await assert.rejects(action.execute({subject:{object:'accounts',recordId:'account-1'}}),/customer_mapping_missing/);
  assert.equal(missing.erpQueries.some(q=>q.objectType==='Customer'),false);
  const denied=fixture({customerVisible:false}), other=await freshAction();
  const value=await other.execute({subject:{object:'accounts',recordId:'account-1'}});
  assert.equal(value.status,'not-visible');assert.equal(value.contractAmount,undefined);
  assert.equal(denied.erpQueries.some(q=>['Project','ArContract'].includes(q.objectType)),false);
});

test('独立客户 Action 名称歧义不查询 ERP，用户选择后按引用回读', async () => {
  const state=fixture(), source=globalThis.fetch;
  globalThis.fetch=async(url,init={})=>{
    if(String(url).endsWith('/objects/accounts/records/query')) {
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-current-user-token');
      return Response.json({items:[{objectSlug:'accounts',recordId:'account-1',displayLabel:'智客客户',values:{}},
        {objectSlug:'accounts',recordId:'account-2',displayLabel:'智客客户',values:{}}],nextCursor:null});
    } return source(url,init);
  };
  const action=await freshAction(), candidates=await action.execute({customerQuery:'智客客户'});
  assert.equal(candidates.status,'needs-selection');assert.equal(state.erpQueries.length,0);
  const value=await action.execute({customerReference:candidates.candidates[0].reference});
  assert.equal(value.status,'ready');assert.equal(value.customer.recordId,'account-1');
});
