import type { ErpCustomerSnapshot } from '../server/customer-operations/erp-source.js';
export const erpMoney = (value: number | null | undefined) => value == null ? '待核实' : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 }).format(value);
export function erpChips(e: ErpCustomerSnapshot) {
  return [
    { label: e.contractStatus?.includes('到期未续约') ? '合同已到期' : (e.contractGross ?? 0) > 0 ? '有签约记录' : '合作待核实', color: !e.contractStatus?.includes('到期未续约') && (e.contractGross ?? 0) > 0 ? 'blue' : 'grey' },
    { label: (e.overdueReceivables ?? 0) > 0 ? '回款待核实' : (e.overdueProjects ?? 0) > 0 ? '交付待核实' : (e.activeProjects ?? 0) > 0 ? '有进行中项目' : '业务待核实', color: (e.overdueReceivables ?? 0) > 0 || (e.overdueProjects ?? 0) > 0 ? 'amber' : 'grey' },
  ] as const;
}
export function erpPriority(e: ErpCustomerSnapshot, role: string) {
  if (role === 'cs' && (e.overdueProjects ?? 0) > 0) return '核对逾期项目与交付承诺';
  if ((e.overdueReceivables ?? 0) > 0) return '核对逾期线索与应收余额';
  if ((e.overdueProjects ?? 0) > 0) return '核对逾期项目与交付承诺';
  if (e.contractStatus?.includes('到期未续约')) return '确认继续合作的范围与条件';
  return e.contractGross === 0 ? '核对历史合作与合同覆盖' : '复盘客户目标与持续合作';
}
export function erpInQueue(e: ErpCustomerSnapshot, queue: string, days = 30) {
  if (queue === 'all') return true;
  const coordinate = (e.overdueReceivables ?? 0) > 0 || (e.overdueProjects ?? 0) > 0;
  if (queue === 'coordinate') return coordinate;
  const due = e.contractExpiresAt && e.snapshotDate ? (Date.parse(e.contractExpiresAt) - Date.parse(e.snapshotDate)) / 86400000 : null;
  return queue === 'week' && (coordinate || (due !== null && Number.isFinite(due) && due <= days));
}
export const erpFact = (e: ErpCustomerSnapshot) => `客户合同含税 ${erpMoney(e.contractGross)}；已收本币 ${erpMoney(e.received)}；应收余额 ${erpMoney(e.outstanding)}。`;
export function erpNext(e: ErpCustomerSnapshot, role: string) {
  if (role === 'cs' && (e.overdueProjects ?? 0) > 0) return '与交付负责人确认阻塞、承诺与完成日期';
  if ((e.overdueReceivables ?? 0) > 0) return '财务核对应收组成、核销与收款计划';
  if ((e.overdueProjects ?? 0) > 0) return '与交付负责人确认阻塞、承诺与完成日期';
  return e.contractGross === 0 ? '核实历史合同与当前合作范围' : '与客户确认业务目标和下一次经营复盘';
}
