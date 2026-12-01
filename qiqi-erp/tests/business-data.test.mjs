import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCustomerBusinessView,
  parseReceivableContractScopeRows,
  parseProjectBusinessRows,
  parseUnlinkedContractBusinessRows,
} from '../src/server/business-data.ts';

const rawProject = ({
  id = 'project-1',
  name = '交付项目',
  customerId = 'customer-1',
  contractId = 'contract-1',
  financialOrgId = 'org-1',
  currency = { id: 'currency-cny', code: 'RMB', name: '人民币' },
} = {}) => ({
  id,
  billTypeId: 'bill-type-project',
  code: `P-${id}`,
  name,
  customerId,
  financialOrgId,
  contractViews: [{
    id: contractId,
    code: `HT-${contractId}`,
    name: '年度服务合同',
    customerId,
    projectId: id,
    endDate: '2027-12-31T00:00:00.000Z',
    originAmount: '1000.00',
    originReceiptAmount: 400,
    originInvoiceAmount: 800,
    isLeaf: true,
    currency,
  }],
  contractSettlementItems: [
    {
      id: `${contractId}-settlement-1`,
      contractId,
      projectId: id,
      settlementDate: '2026-09-01',
      originAmount: 600,
      originReceiptAmount: 100,
    },
    {
      id: `${contractId}-settlement-2`,
      contractId,
      projectId: id,
      settlementDate: '2026-10-10',
      originAmount: 400,
      originReceiptAmount: 300,
    },
  ],
});

function contractScopes(projects, overrides = {}) {
  return projects.flatMap(project => project.contractViews.map(contract => ({
    id: contract.id,
    customerId: contract.customerId,
    projectOrgId: project.financialOrgId,
    billTypeId: 'bill-type-ar-contract',
    billStatus: 'BillStatus.effective',
    ...overrides[contract.id],
  })));
}

function parseProjects(projects, allowedCustomerIds, overrides) {
  return parseProjectBusinessRows(projects, allowedCustomerIds, contractScopes(projects, overrides));
}

function customerView(projects) {
  return createCustomerBusinessView({
    recordId: 'account-1',
    accountName: '智客客户',
    erpCustomerId: 'customer-1',
    erpCustomerName: '企企客户',
    projects,
    asOfDate: '2026-09-20',
  });
}

test('企企 Project 关联视图被校验并转换为稳定经营快照', () => {
  const projects = parseProjects([rawProject()], ['customer-1']);
  assert.equal(projects.length, 1);
  assert.equal(projects[0].contracts[0].currencyCode, 'CNY');
  assert.equal(projects[0].contracts[0].amount, 1000);
  assert.equal(projects[0].contracts[0].billTypeId, 'bill-type-ar-contract');
  assert.equal(projects[0].contracts[0].projectBillTypeId, 'bill-type-project');
  assert.equal(projects[0].contracts[0].projectCode, 'P-project-1');
  assert.equal(projects[0].settlements.length, 2);
});

test('正式应收合同不再按合同层级过滤非叶子节点', () => {
  const parent = rawProject({ contractId: 'contract-parent' });
  parent.contractViews[0].isLeaf = false;
  parent.contractViews[0].originAmount = 253372.38;
  parent.contractViews[0].originReceiptAmount = 253372.38;
  parent.contractViews[0].originInvoiceAmount = 253372.38;
  const projects = parseProjects([parent], ['customer-1']);
  assert.equal(projects[0].contracts.length, 1);
  assert.equal(projects[0].contracts[0].amount, 253372.38);
  assert.equal(projects[0].contracts[0].receivedAmount, 253372.38);
});

test('项目合同追踪节点没有独立 ArContract 时不进入应收统计', () => {
  const detail = rawProject({ contractId: 'contract-detail' });
  detail.contractViews[0].parentId = 'contract-parent';
  const parsed = parseProjectBusinessRows([detail], ['customer-1'], []);
  assert.equal(parsed[0].contracts.length, 0);
  assert.equal(parsed[0].settlements.length, 0);
});

for (const sameCustomer of [true, false]) {
  test(`项目应付合同${sameCustomer ? '与应收合同共用客户身份' : '省略客户字段'}时不污染应收金额和计划`, () => {
    const project = rawProject();
    const scopes = contractScopes([project]);
    project.contractViews.push({
      id: 'payable-contract', code: 'CM0220260005', name: '采购合同',
      ...(sameCustomer ? { customerId: 'customer-1' } : {}),
      vendorId: 'vendor-1', projectId: project.id,
      originAmount: 138000, originReceiptAmount: 0, originInvoiceAmount: 27600,
      originPaymentAmount: 14799,
      currency: { code: 'RMB', name: '人民币' },
    });
    project.contractSettlementItems.push({
      id: 'payable-plan', contractId: 'payable-contract', projectId: project.id,
      settlementDate: '2026-01-01', originAmount: 138000, originReceiptAmount: 0,
    });
    const view = customerView(parseProjectBusinessRows([project], ['customer-1'], scopes));
    assert.equal(view.contractCount, 1);
    assert.equal(view.contractAmount, 1000);
    assert.equal(view.invoicedAmount, 800);
    assert.equal(view.receivedAmount, 400);
    assert.equal(view.outstandingAmount, 600);
    assert.equal(view.overdueAmount, 500);
    assert.equal(view.contracts[0].id, 'contract-1');
    assert.equal(view.contracts[0].dueDate, '2026-09-01');
  });
}

test('应收主合同与追踪拆分节点同时返回时只统计正式合同一次', () => {
  const project = rawProject();
  const scopes = contractScopes([project]);
  project.contractViews.push({ ...project.contractViews[0], id: 'contract-detail', parentId: 'contract-1' });
  const view = customerView(parseProjectBusinessRows([project], ['customer-1'], scopes));
  assert.equal(view.contractCount, 1);
  assert.equal(view.contractAmount, 1000);
});

test('企企已关闭合同仍属于客户历史经营全貌', () => {
  const closed = rawProject({ contractId: 'contract-closed' });
  const parsed = parseProjects([closed], ['customer-1'], {
    'contract-closed': { billStatus: 'BillStatus.closed' },
  });
  assert.equal(parsed[0].contracts.length, 1);
  assert.equal(parsed[0].contracts[0].amount, 1000);
});

test('跨项目财务组织或未生效合同及其收款计划不进入客户全貌', () => {
  const crossOrg = rawProject({ contractId: 'contract-cross-org' });
  const draft = rawProject({ id: 'project-2', contractId: 'contract-draft' });
  draft.contractSettlementItems[0].settlementDate = '2026-09-01';
  const projects = [crossOrg, draft];
  const parsed = parseProjects(projects, ['customer-1'], {
    'contract-cross-org': { projectOrgId: 'org-2' },
    'contract-draft': { billStatus: 'BillStatus.draft' },
  });
  const view = customerView(parsed);
  assert.equal(view.contractCount, 0);
  assert.equal(view.contractAmount, 0);
  assert.equal(view.nextCollectionDate, '—');
  assert.equal(view.overdueAmount, 0);
});

test('单组织租户省略项目组织字段时仍按合同状态生成经营快照', () => {
  const project = rawProject({ contractId: 'contract-single-org' });
  delete project.financialOrgId;
  const scopes = parseReceivableContractScopeRows([{
    id: 'contract-single-org',
    customerId: 'customer-1',
    billTypeId: 'bill-type-ar-contract',
    billStatus: 'BillStatus.effective',
  }], ['customer-1']);
  const parsed = parseProjectBusinessRows([project], ['customer-1'], scopes);
  assert.equal(parsed[0].contracts.length, 1);
  assert.equal(parsed[0].contracts[0].amount, 1000);
});

test('已匹配正式应收合同的追踪节点省略客户时仍可读取', () => {
  const project = rawProject({ contractId: 'contract-split-node' });
  const scopes = contractScopes([project]);
  delete project.contractViews[0].customerId;
  const parsed = parseProjectBusinessRows([project], ['customer-1'], scopes);
  assert.equal(parsed[0].contracts.length, 1);
  assert.equal(parsed[0].contracts[0].customerId, 'customer-1');
});

test('项目合同追踪节点显式返回其他客户时仍不进入统计', () => {
  const project = rawProject({ contractId: 'contract-cross-customer' });
  project.contractViews[0].customerId = 'customer-2';
  const parsed = parseProjectBusinessRows([project], ['customer-1'], []);
  assert.equal(parsed[0].contracts.length, 0);
});

test('合同与项目只有一侧缺少组织字段时拒绝放宽范围', () => {
  const project = rawProject({ contractId: 'contract-incomplete-org' });
  const scopes = parseReceivableContractScopeRows([{
    id: 'contract-incomplete-org',
    customerId: 'customer-1',
    billTypeId: 'bill-type-ar-contract',
    billStatus: 'BillStatus.effective',
  }], ['customer-1']);
  assert.throws(() => parseProjectBusinessRows([project], ['customer-1'], scopes),
    /qiqi_business_organization_scope_invalid/);
});

test('正式应收合同范围拒绝映射客户之外的数据', () => {
  assert.throws(() => parseReceivableContractScopeRows([{
    id: 'contract-2', customerId: 'customer-2', projectOrgId: 'org-1', billStatus: 'BillStatus.effective',
  }], ['customer-1']), /qiqi_business_customer_scope_invalid/);
});

test('无项目合同保持每份合同一行，同时保留汇总金额口径', () => {
  const rows = [
    {
      id: 'contract-unlinked-1', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
      billStatus: 'BillStatus.effective', code: 'HT-001', name: '合同一', endDate: '2027-12-31',
      originAmount: 1000, originReceiptAmount: 400, originInvoiceAmount: 800,
      currency: { id: 'currency-cny', code: 'RMB', name: '人民币' },
    },
    {
      id: 'contract-unlinked-2', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
      billStatus: 'BillStatus.closed', code: 'HT-002', name: '合同二', endDate: '2028-12-31',
      originAmount: 500, originReceiptAmount: 500, originInvoiceAmount: 500,
      currency: { id: 'currency-cny', code: 'RMB', name: '人民币' },
    },
  ];
  const groups = parseUnlinkedContractBusinessRows(rows, ['customer-1'], new Set());
  const view = customerView(groups);
  assert.equal(view.projectCount, 0);
  assert.equal(view.contractCount, 2);
  assert.equal(view.contracts.length, 2);
  assert.ok(view.contracts.every(contract => contract.kind === 'contract'));
  assert.ok(view.contracts.every(contract => contract.projectId === null));
  assert.ok(view.contracts.every(contract => contract.projectCode === null));
  assert.deepEqual(view.contracts.map(contract => ({
    id: contract.id,
    code: contract.code,
    billTypeId: contract.billTypeId,
  })).sort((left, right) => left.code.localeCompare(right.code)), [
    { id: 'contract-unlinked-1', code: 'HT-001', billTypeId: 'bill-type-ar-contract' },
    { id: 'contract-unlinked-2', code: 'HT-002', billTypeId: 'bill-type-ar-contract' },
  ]);
  assert.equal(view.contractAmount, 1500);
  assert.equal(view.invoicedAmount, 1300);
  assert.equal(view.receivedAmount, 900);
  assert.equal(view.outstandingAmount, 600);
});

test('无项目合同使用应收合同收款计划，并保持企企日期的原日历日', () => {
  const groups = parseUnlinkedContractBusinessRows([{
    id: 'contract-unlinked-plan', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
    billStatus: 'BillStatus.effective', code: '516752', name: '应收标准合同',
    endDate: '2021-12-30T00:00:00+08:00', originAmount: 3100,
    originReceiptAmount: 0, originInvoiceAmount: 0,
    currency: { id: 'currency-cny', code: 'RMB', name: '人民币' },
    arContractSettlementItems: [{
      id: 'settlement-unlinked-plan', settlementDate: '2021-12-14T16:00:00.000Z',
      originAmount: 3100, originReceiptAmount: 0,
    }],
  }], ['customer-1'], new Set());
  assert.equal(groups[0].contracts[0].endDate, '2021-12-30');
  const view = customerView(groups);
  assert.equal(view.contracts[0].dueDate, '2021-12-15');
  assert.equal(view.contracts[0].overdueAmount, 3100);
  assert.equal(view.contracts[0].status, '已逾期');
});

test('无收款计划时不再用合同结束日期冒充计划日期', () => {
  const groups = parseUnlinkedContractBusinessRows([{
    id: 'contract-unlinked-no-plan', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
    billStatus: 'BillStatus.effective', code: 'HT-NO-PLAN', name: '没有收款计划的合同',
    endDate: '2021-12-30T00:00:00+08:00', originAmount: 1000,
    originReceiptAmount: 0, originInvoiceAmount: 0,
    currency: { id: 'currency-cny', code: 'RMB', name: '人民币' },
    arContractSettlementItems: [],
  }], ['customer-1'], new Set());
  const view = customerView(groups);
  assert.equal(view.contracts[0].dueDate, '—');
  assert.equal(view.contracts[0].status, '履约中');
});

test('已通过项目返回的合同不再进入无项目汇总', () => {
  const rows = [{
    id: 'contract-linked', billTypeId: 'bill-type-ar-contract', customerId: 'customer-1',
    billStatus: 'BillStatus.effective', code: 'HT-003', name: '已关联项目合同',
    originAmount: 1000, originReceiptAmount: 0, originInvoiceAmount: 0,
    currency: { id: 'currency-cny', code: 'RMB', name: '人民币' },
  }];
  const groups = parseUnlinkedContractBusinessRows(rows, ['customer-1'], new Set(['contract-linked']));
  assert.deepEqual(groups, []);
});

test('项目未出现在客户项目查询中时，按应收合同客户归属计入金额并保留项目引用', () => {
  const groups = parseUnlinkedContractBusinessRows([{
    id: 'contract-huaneng', customerId: 'customer-1', projectId: 'project-without-customer',
    billStatus: 'BillStatus.effective', code: '多种收入确认002', name: '崇实主合同',
    originAmount: 600000, originReceiptAmount: 90000, originInvoiceAmount: 40000,
    currency: { name: '人民币' },
    arContractSettlementItems: [{
      id: 'plan-huaneng', settlementDate: '2026-05-09',
      originAmount: 600000, originReceiptAmount: 90000,
    }],
  }], ['customer-1'], new Set());
  const view = customerView(groups);
  assert.equal(view.contractCount, 1);
  assert.equal(view.contractAmount, 600000);
  assert.equal(view.invoicedAmount, 40000);
  assert.equal(view.receivedAmount, 90000);
  assert.equal(view.outstandingAmount, 510000);
  assert.equal(view.overdueAmount, 510000);
  assert.equal(view.projectCount, 0);
  assert.equal(view.contracts[0].projectId, 'project-without-customer');
  assert.equal(view.contracts[0].projectBillTypeId, null);
  assert.equal(view.contracts[0].projectName, '');
});

test('应收合同关联项目只有编码时保留真实编码，不以占位文案冒充名称', () => {
  const row = { id: 'contract-label', customerId: 'customer-1', projectId: 'project-reference',
    project: { id: 'project-reference', code: 'XM000009', name: ' ', billTypeId: 'project-bill' },
    billStatus: 'BillStatus.effective', originAmount: 600000, originReceiptAmount: 90000,
    originInvoiceAmount: 40000, currency: { name: '人民币' } };
  const view = customerView(parseUnlinkedContractBusinessRows([row], ['customer-1'], new Set()));
  assert.equal(view.contracts[0].projectCode, 'XM000009');
  assert.equal(view.contracts[0].projectName, '');
  assert.equal(view.contracts[0].projectBillTypeId, 'project-bill');
  assert.equal(view.contractAmount, 600000);
  assert.equal(view.projectCount, 0);
  const named = customerView(parseUnlinkedContractBusinessRows([{ ...row,
    project: { ...row.project, name: '真实关联项目' } }], ['customer-1'], new Set()));
  assert.equal(named.contracts[0].projectName, '真实关联项目');
  assert.throws(() => parseUnlinkedContractBusinessRows([{ ...row,
    project: { ...row.project, id: 'another-project' } }], ['customer-1'], new Set()), /qiqi_business_contract_page_invalid/);
});

test('有项目引用的兜底合同仍拒绝跨客户数据和未生效合同，并按合同ID去重', () => {
  const row = {
    id: 'contract-fallback', customerId: 'customer-1', projectId: 'project-unread',
    billStatus: 'BillStatus.effective', originAmount: 600000,
    currency: { name: '人民币' },
  };
  assert.throws(() => parseUnlinkedContractBusinessRows([{ ...row, customerId: 'customer-2' }],
    ['customer-1'], new Set()), /qiqi_business_customer_scope_invalid/);
  assert.deepEqual(parseUnlinkedContractBusinessRows([{ ...row, billStatus: 'BillStatus.draft' }],
    ['customer-1'], new Set()), []);
  assert.deepEqual(parseUnlinkedContractBusinessRows([row], ['customer-1'], new Set([row.id])), []);
  assert.equal(customerView(parseUnlinkedContractBusinessRows([row, row], ['customer-1'], new Set())).contractCount, 1);
});

test('客户经营视图使用企企合同、开票和收款真值并按计划识别逾期', () => {
  const view = customerView(parseProjects([rawProject()], ['customer-1']));
  assert.equal(view.source, 'qiqi');
  assert.equal(view.projectCount, 1);
  assert.equal(view.contractCount, 1);
  assert.equal(view.contractAmount, 1000);
  assert.equal(view.invoicedAmount, 800);
  assert.equal(view.receivedAmount, 400);
  assert.equal(view.outstandingAmount, 600);
  assert.equal(view.overdueAmount, 500);
  assert.equal(view.nextCollectionDate, '2026-10-10');
  assert.equal(view.risk, 'overdue');
  assert.equal(view.contracts[0].status, '已逾期');
  assert.equal(view.contracts[0].billTypeId, 'bill-type-ar-contract');
  assert.equal(view.contracts[0].projectId, 'project-1');
  assert.equal(view.contracts[0].projectBillTypeId, 'bill-type-project');
  assert.equal(view.contracts[0].projectCode, 'P-project-1');
  assert.equal(view.contracts[0].dueDate, '2026-09-01');
});

test('已结清合同不再产生待收与逾期金额', () => {
  const raw = rawProject();
  raw.contractViews[0].originReceiptAmount = 1000;
  raw.contractSettlementItems[0].originReceiptAmount = 600;
  raw.contractSettlementItems[1].originReceiptAmount = 400;
  const view = customerView(parseProjects([raw], ['customer-1']));
  assert.equal(view.outstandingAmount, 0);
  assert.equal(view.overdueAmount, 0);
  assert.equal(view.risk, 'healthy');
  assert.equal(view.contracts[0].status, '已结清');
});

test('企企返回映射范围外客户时拒绝展示', () => {
  const project = rawProject({ customerId: 'customer-2' });
  assert.throws(() => parseProjects([project], ['customer-1']),
    /qiqi_business_customer_scope_invalid/);
});
