import { ERP_WEB_ORIGIN } from '../server/erp/environment.js';

export function qiqiRecordDetailUrl(input: {
  objectType: 'ArContract' | 'Project' | 'Reimburse' | 'Receipt' | 'Timesheet';
  objectId: string;
  billTypeId?: string | null;
  code?: string;
  clusterId: string;
}) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.clusterId) || input.clusterId.length > 100) {
    throw new TypeError('qiqi_cluster_identity_invalid');
  }
  const url = new URL(`/${input.clusterId}/app`, ERP_WEB_ORIGIN);
  url.searchParams.set('lang', 'zh-CN');
  url.searchParams.set('objectType', input.objectType);
  url.searchParams.set('objectId', input.objectId);
  if (input.billTypeId) url.searchParams.set('billTypeId', input.billTypeId);
  if (input.code) url.searchParams.set('code', input.code);
  url.hash = '#/';
  return url.toString();
}

export function qiqiContractDetailUrl(input: {
  objectId: string; billTypeId: string | null; code?: string; clusterId: string;
}) {
  return qiqiRecordDetailUrl({ objectType: 'ArContract', ...input });
}

export function qiqiProjectDetailUrl(input: {
  objectId: string; billTypeId: string | null; code?: string; clusterId: string;
}) {
  return qiqiRecordDetailUrl({ objectType: 'Project', ...input });
}

export function qiqiReimbursementDetailUrl(input: {
  objectId: string; billTypeId: string | null; code?: string; clusterId: string;
}) {
  return qiqiRecordDetailUrl({ objectType: 'Reimburse', ...input });
}
