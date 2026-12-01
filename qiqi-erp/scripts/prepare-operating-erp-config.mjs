/** 从目标环境导入回执生成引用配置；不读取或复制金额，迁移时重新生成。 */
import { readFile, writeFile } from 'node:fs/promises';
const [inputPath, outputPath, sourceId, workspaceId] = process.argv.slice(2);
if (!inputPath || !outputPath || !/^[A-Z0-9]{26}$/.test(sourceId ?? '') || !workspaceId) {
  throw new Error('用法：node scripts/prepare-operating-erp-config.mjs <context.json> <config.json> <sourceId> <workspaceId>');
}
const context = JSON.parse(await readFile(inputPath, 'utf8'));
if (context.workspaceId !== workspaceId) throw new Error('工作空间回执不匹配');
const labels = {
  customerCode: '客户编码', customerName: '客户名称', snapshotDate: '采集日期', scope: '统计范围',
  contractGross: '合同含税金额元', contractNet: '合同无税金额元', received: '收款本币金额元', outstanding: '客户应收余额元',
  overdueReceivables: 'ERP逾期应收款元', payable: '应付金额元', labor: '工时金额元', expenses: '费用金额元', allocatedExpenses: '费用分摊金额元',
  projectCount: '项目数', activeProjects: '进行中项目数', closedProjects: '已结项项目数', overdueProjects: 'ERP逾期项目数',
  contractStatus: '合同状态原文', contractExpiresAt: '最近合同到期日', coverage: '明细覆盖状态', profitBoundary: '利润判断边界',
};
const fields = Object.fromEntries(Object.entries(labels).map(([key, label]) => {
  const slug = context.externalSource?.fields?.[label];
  if (typeof slug !== 'string' || !/^field_[a-f0-9]{32}$/.test(slug)) throw new Error(`缺少公开字段回执：${label}`);
  return [key, slug];
}));
const customerCodes = {}, codes = new Set();
for (const customer of Object.values(context.customers ?? {})) {
  if (!/^[A-Z0-9]{26}$/.test(customer.accountId ?? '') || !/^[A-Za-z0-9_-]{1,100}$/.test(customer.erpCustomerCode ?? '')
    || customerCodes[customer.accountId] || codes.has(customer.erpCustomerCode)) throw new Error('客户关联回执无效或重复');
  customerCodes[customer.accountId] = customer.erpCustomerCode; codes.add(customer.erpCustomerCode);
}
if (!codes.size || codes.size > 100) throw new Error('客户关联数量超出范围');
const config = { version: 1, sourceId, fields, customerCodes };
await writeFile(outputPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
console.log(`已生成 ${codes.size} 个客户、${Object.keys(fields).length} 个字段的引用配置。保存到 App 前仍需按当前授权核对。`);
