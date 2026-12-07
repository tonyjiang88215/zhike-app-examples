import { readOperatingMap } from './operating-erp-map.js';

/** 纯 ERX 经营地图 Action 读取器：直接复用当前成员的企企 ERP 客户与应收合同快照。 */
export async function readActionOperatingMap(customerId: string | undefined) {
  const map = await readOperatingMap(customerId ? { accountId: customerId } : {});
  const basis = [
    map.directory.items.map(c => c.id),
    map.erp.items.map(item => [
      item.accountId,
      item.currencyCode,
      item.snapshotDate,
      item.contractGross,
      item.received,
      item.outstanding,
      item.overdueReceivables,
    ]),
  ];
  return {
    map,
    basis,
    notes: ['客户应收合同资金取当前登录成员在企企 ERP 可见范围，与项目利润报表保持独立口径。'],
    async verify() {
      if (customerId) {
        const rechecked = await readOperatingMap({ accountId: customerId, forceRefresh: true });
        if (!rechecked.directory.items.some(c => c.id === customerId)) {
          throw new Error('operating_action_customer_not_visible');
        }
      }
    },
  };
}
