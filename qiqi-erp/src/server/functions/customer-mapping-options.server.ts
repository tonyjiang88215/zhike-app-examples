import { listErpCustomers, readErpCustomer, readErpCustomerBusinessCounts } from '../customer-mapping.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from '../erp/external-identity.js';

const label = (item: { id: string; name: string; code: string | null; externalObjectId: string | null;
  externalObjectType: string | null; externalSystemCode: string | null }, localId?: string,
  business?: { projects: number; contracts: number }) => ({
  value: item.id,
  label: `${item.name}${item.code ? ` · ${item.code}` : ''}${localId && item.externalObjectId === localId
    && item.externalObjectType === ERP_EXTERNAL_OBJECT_TYPE.account
    && item.externalSystemCode === ERP_EXTERNAL_SYSTEM_CODE ? ' · 已与当前智客客户精确关联' : ''}`
    + `${business ? ` · 项目 ${business.projects} / 合同 ${business.contracts}` : ''}`,
});

export default async function (input: { query?: string; cursor?: string; id?: string; localId?: string }) {
  if (input.id !== undefined) {
    const item = await readErpCustomer(input.id);
    return { option: item ? label(item, input.localId) : null, items: [], nextCursor: null };
  }
  const offset = input.cursor === undefined ? 0 : Number(input.cursor);
  const page = await listErpCustomers({ query: input.query, offset, limit: 20 });
  const counts = await readErpCustomerBusinessCounts(page.items.map(item => item.id));
  return { option: null, items: page.items.map(item => label(item, input.localId, counts.get(item.id))),
    nextCursor: page.nextOffset === null ? null : String(page.nextOffset) };
}
