import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

async function loadBundledModule(entryPoint) {
  const built = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
  );
}

const { readOperatingMap } = await loadBundledModule('src/server/operating-erp-map.ts');
const { readCustomerBusinessView } = await loadBundledModule('src/server/business-view.ts');
const { readCustomerEvidence } = await loadBundledModule('src/server/operating-analyst.ts');
const { readOperatingEconomics, refreshOperatingEconomics } = await loadBundledModule(
  'src/server/operating-economics-cache.ts',
);
const { reportSectionKeys, requiredReportSections } = await loadBundledModule(
  'src/shared/operating-report.ts',
);

const qiqiEnvelope = data => Response.json({ json: JSON.stringify({ data }) });
const parseQiqiPayload = init => JSON.parse(JSON.parse(String(init?.body ?? '{}')).json);

test('纯 ERX 经营地图：优先扫描生效合同、多币种严格不混算、超限优雅降级且缓存按身份隔离', async () => {
  const originalFetch = globalThis.fetch;
  const kvStore = new Map();
  let currentTenant = 'erp-tenant-a';
  let erpListCalls = 0;

  globalThis.erxRuntimeTest = {
    get: async key => kvStore.get(key) ?? null,
    set: async (key, value) => {
      kvStore.set(key, value);
    },
    getQiqiErpAccess: async () => ({
      provider: 'qiqi_erp',
      accessToken: `tok-${currentTenant}`,
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: currentTenant,
      externalUserId: 'erp-user-1',
      apiOrigin: 'https://openapi.77hub.com',
    }),
  };

  globalThis.fetch = async (_url, init) => {
    erpListCalls += 1;
    const body = parseQiqiPayload(init);
    if (body.objectType === 'ArContract') {
      if (String(body.criteriaStr).includes('BillStatus.effective')) {
        return qiqiEnvelope({
          page: { count: 3 },
          list: [
            {
              id: 'c-cny-1',
              customerId: 'cust-1',
              code: 'HT-001',
              name: '单币种生效合同',
              originAmount: 100000,
              originReceiptAmount: 40000,
              originInvoiceAmount: 60000,
              currency: { id: 'cur-cny', code: 'CNY', name: '人民币' },
              arContractSettlementItems: [
                {
                  id: 'st-overdue',
                  settlementDate: '2024-01-15',
                  originAmount: 60000,
                  originReceiptAmount: 40000,
                },
                {
                  id: 'st-future',
                  settlementDate: '2099-12-31',
                  originAmount: 40000,
                  originReceiptAmount: 0,
                },
              ],
            },
            {
              id: 'c-multi-1',
              customerId: 'cust-2',
              code: 'HT-002',
              name: '人民币合同',
              originAmount: 50000,
              originReceiptAmount: 10000,
              originInvoiceAmount: 10000,
              currency: { id: 'cur-cny', code: 'CNY', name: '人民币' },
              arContractSettlementItems: [],
            },
            {
              id: 'c-multi-2',
              customerId: 'cust-2',
              code: 'HT-003',
              name: '美元合同',
              originAmount: 8000,
              originReceiptAmount: 0,
              originInvoiceAmount: 0,
              currency: { id: 'cur-usd', code: 'USD', name: '美元' },
              arContractSettlementItems: [],
            },
          ],
        });
      }
      // 模拟历史已结案合同远超上限（5,000 份），验证不会导致首页抛异常崩溃而是标记 truncated。
      return qiqiEnvelope({
        page: { count: 5000 },
        list: [
          {
            id: 'c-closed-1',
            customerId: 'cust-1',
            code: 'HT-CLOSED-001',
            name: '历史结案合同',
            originAmount: 20000,
            originReceiptAmount: 20000,
            originInvoiceAmount: 20000,
            currency: { id: 'cur-cny', code: 'CNY', name: '人民币' },
            arContractSettlementItems: [],
          },
        ],
      });
    }
    if (body.objectType === 'Project') {
      return qiqiEnvelope({
        page: { count: 1 },
        list: [{ id: 'proj-only', customerId: 'cust-3' }],
      });
    }
    if (body.objectType === 'Customer') {
      return qiqiEnvelope({
        list: [
          { id: 'cust-1', code: 'C001', name: '华北制造集团' },
          { id: 'cust-2', code: 'C002', name: '跨国贸易科技' },
          { id: 'cust-3', code: 'C003', name: '纯立项客户' },
        ],
      });
    }
    throw new Error(`unexpected_object:${body.objectType}`);
  };

  try {
    const map1 = await readOperatingMap({ maxContracts: 4 });
    assert.equal(map1.directory.items.length, 3);
    assert.equal(map1.erp.truncated, true, '历史结案合同超上限时应优雅降级并标注 truncated');
    assert.equal(map1.erp.totalContracts, 5003);

    const cust1 = map1.erp.items.find(i => i.accountId === 'cust-1');
    assert.ok(cust1);
    assert.equal(cust1.currencyCode, 'CNY');
    assert.equal(cust1.contractCount, 2);
    assert.equal(cust1.contractGross, 120000);
    assert.equal(cust1.received, 60000);
    assert.equal(cust1.outstanding, 60000);
    assert.equal(cust1.overdueReceivables, 20000);

    const cust2 = map1.erp.items.find(i => i.accountId === 'cust-2');
    assert.ok(cust2);
    assert.equal(cust2.contractCount, 2);
    assert.equal(cust2.currencyCode, null, '多币种客户不得强行选定单一币种');
    assert.equal(cust2.contractGross, null, '多币种客户不得跨币种相加合同金额');
    assert.equal(cust2.overdueReceivables, null);

    const callsBeforeCacheHit = erpListCalls;
    await readOperatingMap({ maxContracts: 4 });
    assert.equal(erpListCalls, callsBeforeCacheHit, '同一身份短期内命中隔离缓存');

    currentTenant = 'erp-tenant-b';
    await readOperatingMap({ maxContracts: 4 });
    assert.ok(erpListCalls > callsBeforeCacheHit, '外部企业切换后严禁复用旧租户缓存');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});

test('经营利润报表缓存严格按成员身份个人 KV 隔离，不写 App Settings 抢锁且不跨人泄漏财务金额', async () => {
  const originalFetch = globalThis.fetch;
  const fixtureBytes = readFileSync(
    resolve('../qiqi-erp/tests/fixtures/project-report-test.xlsx'),
  );
  const kvStore = new Map();
  let setSettingCalls = 0;
  let activeMember = { workspaceMemberId: 'member-ceo', externalUserId: 'erp-ceo' };

  globalThis.erxRuntimeTest = {
    get user() {
      return {
        workspaceMemberId: activeMember.workspaceMemberId,
        displayName: activeMember.workspaceMemberId,
        primaryEmailAddress: null,
        avatarUrl: null,
      };
    },
    get: async key => kvStore.get(key) ?? null,
    set: async (key, value) => {
      kvStore.set(key, value);
    },
    setSetting: async () => {
      setSettingCalls += 1;
      throw new Error('零配置模式下严禁调用 workspace 级 setSetting');
    },
    getQiqiErpAccess: async () => ({
      provider: 'qiqi_erp',
      accessToken: `tok-${activeMember.workspaceMemberId}`,
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: 'erp-tenant-1',
      externalUserId: activeMember.externalUserId,
      apiOrigin: 'https://openapi.77hub.com',
    }),
  };

  globalThis.fetch = async url => {
    const target = String(url);
    if (target === 'https://download.77hub.com/report.xlsx') {
      return new Response(fixtureBytes, {
        status: 200,
        headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      });
    }
    if (target.endsWith('/v2/reportdefinition')) {
      return Response.json({ data: JSON.stringify('https://download.77hub.com/report.xlsx') });
    }
    // Project 列表与客户查询：fixture 中包含 PJ-001
    return qiqiEnvelope({
      page: { count: 1 },
      list: [
        {
          id: 'proj-1',
          code: 'PJ-001',
          name: '核心交付项目',
          customerId: null,
          progressRate: 0.6,
          stages: [],
        },
      ],
    });
  };

  try {
    const ceoRefreshed = await refreshOperatingEconomics();
    assert.equal(setSettingCalls, 0, '普通刷新流程不得写 App Settings');
    assert.equal(ceoRefreshed.status, 'ready');
    assert.equal(ceoRefreshed.items.length, 1);

    // 切换到另一名成员（哪怕该成员也能看到 Project 头 proj-1），由于其个人尚未拉取报表，绝不能直接读出 CEO 缓存的毛利数字！
    activeMember = { workspaceMemberId: 'member-pm', externalUserId: 'erp-pm' };
    const pmRead = await readOperatingEconomics();
    assert.equal(pmRead.status, 'empty', '其他成员严禁命中他人个人令牌生成的利润报表缓存');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});

test('readCustomerBusinessView 直接按企企 Customer.id 读取客户项目与合同视图，零 CRM LinkSet 与映射字段残留', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.erxRuntimeTest = {
    getQiqiErpAccess: async () => ({
      provider: 'qiqi_erp',
      accessToken: 'tok-1',
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: 'erp-tenant-1',
      externalUserId: 'erp-user-1',
      apiOrigin: 'https://openapi.77hub.com',
    }),
  };
  globalThis.fetch = async (_url, init) => {
    const body = parseQiqiPayload(init);
    if (body.objectType === 'Customer') {
      return qiqiEnvelope({ list: [{ id: 'cust-10', code: 'C010', name: '智能装备客户' }] });
    }
    if (body.objectType === 'Project') {
      return qiqiEnvelope({ page: { count: 0 }, list: [] });
    }
    if (body.objectType === 'ArContract') {
      return qiqiEnvelope({
        page: { count: 2 },
        list: [
          {
            id: 'ar-10',
            billTypeId: 'ArContract',
            customerId: 'cust-10',
            billStatus: 'BillStatus.effective',
            code: 'AR-010',
            name: '年度运维合同',
            originAmount: 120000,
            originReceiptAmount: 30000,
            originInvoiceAmount: 50000,
            currency: { id: 'cny', code: 'CNY', name: '人民币' },
            arContractSettlementItems: [],
          },
          {
            id: 'ar-10-usd',
            billTypeId: 'ArContract',
            customerId: 'cust-10',
            billStatus: 'BillStatus.effective',
            code: 'AR-010-USD',
            name: '海外维保合同',
            originAmount: 5000,
            originReceiptAmount: 0,
            originInvoiceAmount: 0,
            currency: { id: 'usd', code: 'USD', name: '美元' },
            arContractSettlementItems: [],
          },
        ],
      });
    }
    throw new Error(`unexpected_object:${body.objectType}`);
  };

  try {
    const view = await readCustomerBusinessView('cust-10');
    assert.equal(view.source, 'qiqi');
    assert.equal(view.dataVisibility, 'visible');
    assert.equal(view.erpCustomerId, 'cust-10');
    assert.equal(view.erpCustomerName, '智能装备客户');
    assert.equal(view.currencyCode, 'CNY');
    assert.equal('mappingStatus' in view, false, '不应残留 CRM 映射状态字段');
    assert.equal('cacheInfo' in view, false, '不应残留 7 天分片缓存元数据字段');
    assert.equal(view.contractCount, 1, '多币种单客户应按主币种统计，不将 USD 合同混入 CNY 总额');
    assert.equal(view.contractAmount, 120000);
    assert.equal(view.contracts[0]?.code, 'AR-010');
    assert.match(view.note, /USD/);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});

test('经营报告固定三章（不含 CRM 章），客户实单取证支持 contracts / settlements / receipts 反证核对', async () => {
  assert.deepEqual(reportSectionKeys, ['profit', 'receivables', 'delivery']);
  assert.deepEqual(requiredReportSections({}), ['profit', 'receivables', 'delivery']);
  assert.deepEqual(requiredReportSections({ profile: 'project-portfolio' }), ['profit', 'delivery']);

  const originalFetch = globalThis.fetch;
  globalThis.erxRuntimeTest = {
    getQiqiErpAccess: async () => ({
      provider: 'qiqi_erp',
      accessToken: 'tok-99',
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: 'erp-tenant-1',
      externalUserId: 'erp-user-1',
      apiOrigin: 'https://openapi.77hub.com',
    }),
  };
  globalThis.fetch = async (_url, init) => {
    const body = parseQiqiPayload(init);
    if (body.objectType === 'Customer') {
      return qiqiEnvelope({ list: [{ id: 'cust-99', code: 'C099', name: '重点回款客户' }] });
    }
    if (body.objectType === 'ReceiptItem') {
      return qiqiEnvelope({
        list: [
          {
            id: 'rcpt-item-1',
            originRcAmount: 50000,
            rcCurrency: { id: 'cny', code: 'CNY', name: '人民币' },
            receipt: {
              id: 'rcpt-1',
              code: 'SK-2026-01',
              billStatus: 'BillStatus.effective',
              businessDate: '2026-11-28',
            },
          },
        ],
      });
    }
    throw new Error(`unexpected_object:${body.objectType}`);
  };

  try {
    const evidence = await readCustomerEvidence({ accountId: 'cust-99', section: 'receipts' });
    assert.equal(evidence.sources.length, 1);
    assert.equal(evidence.sources[0]?.objectSlug, 'Receipt');
    assert.equal(evidence.sources[0]?.recordId, 'rcpt-1');
    assert.match(evidence.sources[0]?.text ?? '', /SK-2026-01/);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});
