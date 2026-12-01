import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
export const portfolioMetrics = { contract: '合同金额', outstanding: '应收余额', projects: '项目数量' } as const;
export type PortfolioMetric = keyof typeof portfolioMetrics;
export type PortfolioEntry = { customer: OperatingDossier; value: number };
/** 金额单位为元；项目单位为个。未覆盖、非有限值和负值不分配地图面积。 */
export function metricValue(snapshot: ErpCustomerSnapshot | undefined, metric: PortfolioMetric): number | null {
  const value = metric === 'contract' ? snapshot?.contractGross : metric === 'outstanding' ? snapshot?.outstanding : snapshot?.projectCount;
  return value == null || !Number.isFinite(value) ? null : value;
}
export function portfolioProjection(items: OperatingDossier[], erp: Map<string, ErpCustomerSnapshot>, metric: PortfolioMetric) {
  const positive: PortfolioEntry[] = [], zero: OperatingDossier[] = [], unknown: OperatingDossier[] = [], negative: OperatingDossier[] = [];
  for (const customer of items) {
    const value = metricValue(erp.get(customer.id), metric);
    if (value === null) unknown.push(customer);
    else if (value < 0) negative.push(customer);
    else if (value === 0) zero.push(customer);
    else positive.push({ customer, value });
  }
  positive.sort((a, b) => b.value - a.value || a.customer.id.localeCompare(b.customer.id));
  const total = positive.reduce((sum, row) => sum + row.value, 0), topCount = Math.min(3, positive.length);
  return { positive, zero, unknown, negative, total, topCount,
    topShare: total ? positive.slice(0, topCount).reduce((sum, row) => sum + row.value, 0) / total : null };
}
export type PortfolioTile = PortfolioEntry & { x: number; y: number; width: number; height: number };
/** 二分分区以正值总额为固定分母；定位不重新布局，不为小客户人为放大面积。 */
export function partitionPortfolio(rows: PortfolioEntry[], x = 0, y = 0, width = 100, height = 100): PortfolioTile[] {
  if (!rows.length) return [];
  if (rows.length === 1) return [{ ...rows[0]!, x, y, width, height }];
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  let cut = 1, sum = rows[0]!.value;
  while (cut < rows.length - 1 && Math.abs(sum + rows[cut]!.value - total / 2) < Math.abs(sum - total / 2)) { sum += rows[cut]!.value; cut++; }
  const ratio = sum / total;
  return width * 1.8 > height
    ? [...partitionPortfolio(rows.slice(0, cut), x, y, width * ratio, height), ...partitionPortfolio(rows.slice(cut), x + width * ratio, y, width * (1 - ratio), height)]
    : [...partitionPortfolio(rows.slice(0, cut), x, y, width, height * ratio), ...partitionPortfolio(rows.slice(cut), x, y + height * ratio, width, height * (1 - ratio))];
}
/** 颜色只作客户身份识别；同一客户切换维度仍使用同一主题色。 */
export function customerTone(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 6;
}
