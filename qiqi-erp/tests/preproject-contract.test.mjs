import assert from 'node:assert/strict';
import test from 'node:test';
import { projectDocumentKind, projectDraftData, validatePreprojectRow,
  PROJECT_DRAFT_STATUS } from '../src/server/preproject-contract.ts';

const config = { billTypeId: 'bill-pre', businessTypeId: 'business-pre', categoryId: 'category-1',
  projectProperties: 'ProjectProperties.other', ownerDeptId: 'dept-1', webEditTemplateId: null };
const input = { opportunityId: 'opportunity-1', name: ' 某客户预立项 ', customerId: 'customer-1',
  ownerUserId: 'user-1', planStartDate: '2026-09-22', planEndDate: '2026-12-31' };

test('预立项只生成标准 Project 草稿字段，不携带审批或租户自定义字段', () => {
  const draft = projectDraftData(input, config, new Date('2026-09-22T00:00:00Z'));
  assert.equal(draft.billStatus, PROJECT_DRAFT_STATUS);
  assert.equal(draft.billTypeId, config.billTypeId);
  assert.equal(draft.businessTypeId, config.businessTypeId);
  assert.equal(draft.customerId, input.customerId);
  assert.equal(draft.ownerUserId, input.ownerUserId);
  assert.equal(draft.name, '某客户预立项');
  assert.equal(draft.planStartDate, '2026-09-22');
  assert.equal(draft.planEndDate, '2026-12-31');
  assert.equal(draft.externalObjectId, input.opportunityId);
  assert.equal(draft.code, 'ZK-opportunity-1');
  assert.equal(Object.hasOwn(draft, 'submit'), false);
  assert.equal(Object.hasOwn(draft, 'customFields'), false);
});

test('草稿回读必须同时匹配客户、两类单据标识、状态和外部身份', () => {
  const draft = projectDraftData(input, config);
  const row = { ...draft, id: 'project-1' };
  assert.equal(validatePreprojectRow(row, input, config).id, 'project-1');
  for (const changes of [{ billStatus: 'BillStatus.submitted' }, { billTypeId: 'formal-bill' },
    { businessTypeId: 'formal-business' }, { customerId: 'customer-2' },
    { ownerUserId: 'user-2' }, { externalObjectId: 'opportunity-2' }]) {
    assert.throws(() => validatePreprojectRow({ ...row, ...changes }, input, config), /preproject_readback_mismatch/);
  }
});

test('已有项目按单据类型和业务类型共同分类，不把正式项目当预立项', () => {
  assert.equal(projectDocumentKind({ billTypeId: config.billTypeId, businessTypeId: config.businessTypeId }, config), 'preproject');
  assert.equal(projectDocumentKind({ billTypeId: config.billTypeId, businessTypeId: 'formal' }, config), 'other-project');
  assert.equal(projectDocumentKind({ billTypeId: 'formal', businessTypeId: config.businessTypeId }, config), 'other-project');
  const converted = { ...projectDraftData(input, config), id: 'project-1', billTypeId: 'formal' };
  assert.equal(projectDocumentKind(validatePreprojectRow(converted, input, config, false, false), config), 'other-project');
  assert.throws(() => validatePreprojectRow(converted, input, config), /preproject_readback_mismatch/);
});

test('缺日期、逆序日期和不合法身份在调用企企前拒绝', () => {
  assert.throws(() => projectDraftData({ ...input, planStartDate: '' }, config), /preproject_dates_invalid/);
  assert.throws(() => projectDraftData({ ...input, planStartDate: '2026-02-30' }, config), /preproject_dates_invalid/);
  assert.throws(() => projectDraftData({ ...input, planEndDate: '2026-01-01' }, config), /preproject_dates_invalid/);
  assert.throws(() => projectDraftData({ ...input, opportunityId: "1' or 1=1" }, config), /preproject_identity_invalid/);
});
