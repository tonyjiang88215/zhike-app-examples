import type { PreprojectConfig } from './erp/preproject-config.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const PROJECT_DRAFT_STATUS = 'BillStatus.draft';

function validDay(value: string) {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export type PreprojectDraftInput = {
  opportunityId: string;
  name: string;
  customerId: string;
  ownerUserId: string;
  planStartDate: string;
  planEndDate: string;
};
export type ProjectRow = {
  id: string;
  code: string;
  name: string;
  customerId: string;
  ownerUserId: string;
  billTypeId: string;
  businessTypeId: string;
  billStatus: string;
  externalSystemCode: string;
  externalObjectType: string;
  externalObjectId: string;
};

export function projectDraftData(input: PreprojectDraftInput, config: PreprojectConfig, now: Date = new Date()) {
  for (const value of [input.opportunityId, input.customerId, input.ownerUserId]) {
    if (!ID.test(value)) throw new Error('preproject_identity_invalid');
  }
  const name = input.name.trim();
  if (!name || name.length > 256) throw new Error('preproject_name_invalid');
  if (!validDay(input.planStartDate) || !validDay(input.planEndDate)
    || input.planStartDate > input.planEndDate) throw new Error('preproject_dates_invalid');
  const code = `ZK-${input.opportunityId}`;
  if (code.length > 64) throw new Error('preproject_code_too_long');
  return {
    code,
    name,
    businessDate: now.toISOString(),
    billTypeId: config.billTypeId,
    businessTypeId: config.businessTypeId,
    billStatus: PROJECT_DRAFT_STATUS,
    categoryId: config.categoryId,
    projectProperties: config.projectProperties,
    customerId: input.customerId,
    ownerDeptId: config.ownerDeptId,
    ownerUserId: input.ownerUserId,
    // 企企 Timestamp 写入接受业务日历日；带时区的午夜字符串会被 Project 校验拒绝。
    planStartDate: input.planStartDate,
    planEndDate: input.planEndDate,
    ...(config.webEditTemplateId ? { webEditTemplateId: config.webEditTemplateId } : {}),
    externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
    externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.preproject,
    externalObjectId: input.opportunityId,
  };
}

export function validatePreprojectRow(value: unknown, input: Pick<PreprojectDraftInput, 'opportunityId' | 'customerId'>
  & Partial<Pick<PreprojectDraftInput, 'ownerUserId'>>,
  config: PreprojectConfig, requireDraft = true, requirePreprojectType = true): ProjectRow {
  const row = value && typeof value === 'object' && !Array.isArray(value) ? value as Partial<ProjectRow> : {};
  if (!row.id || !ID.test(row.id) || !row.code || !row.name || row.customerId !== input.customerId
    || (input.ownerUserId !== undefined && row.ownerUserId !== input.ownerUserId)
    || (requirePreprojectType && (row.billTypeId !== config.billTypeId || row.businessTypeId !== config.businessTypeId))
    || typeof row.billTypeId !== 'string' || typeof row.businessTypeId !== 'string'
    || (requireDraft && row.billStatus !== PROJECT_DRAFT_STATUS) || typeof row.billStatus !== 'string'
    || row.externalSystemCode !== ERP_EXTERNAL_SYSTEM_CODE
    || row.externalObjectType !== ERP_EXTERNAL_OBJECT_TYPE.preproject || row.externalObjectId !== input.opportunityId) {
    throw new Error('preproject_readback_mismatch');
  }
  return row as ProjectRow;
}

export function projectDocumentKind(row: Pick<ProjectRow, 'billTypeId' | 'businessTypeId'>,
  config: Pick<PreprojectConfig, 'billTypeId' | 'businessTypeId'>): 'preproject' | 'other-project' {
  return row.billTypeId === config.billTypeId && row.businessTypeId === config.businessTypeId
    ? 'preproject' : 'other-project';
}
