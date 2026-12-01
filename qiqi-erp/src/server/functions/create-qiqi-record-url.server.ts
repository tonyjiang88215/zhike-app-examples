import { getQiqiLoginCodeForCurrentUser } from '../erp-api.js';
import { qiqiRecordDetailUrl } from '../../app/qiqi-record-link.js';

const ID = /^[A-Za-z0-9_-]{1,100}$/;

export default async function createQiqiRecordUrl(input: {
  objectType: 'ArContract' | 'Project' | 'Reimburse' | 'Receipt' | 'Timesheet';
  objectId: string;
  billTypeId: string | null;
}) {
  if (!['ArContract', 'Project', 'Reimburse', 'Receipt', 'Timesheet'].includes(input.objectType)) {
    throw new TypeError('qiqi_record_object_unsupported');
  }
  if (!ID.test(input.objectId) || (input.billTypeId !== null && !ID.test(input.billTypeId))) {
    throw new TypeError('qiqi_record_identity_invalid');
  }
  const { code, clusterId } = await getQiqiLoginCodeForCurrentUser();
  const detail = { objectId: input.objectId, billTypeId: input.billTypeId, code, clusterId };
  return {
    url: qiqiRecordDetailUrl({objectType:input.objectType,...detail}),
  };
}
