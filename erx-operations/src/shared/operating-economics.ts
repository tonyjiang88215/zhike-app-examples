/** 金额为所选报表本位币的元；缺少报表行或字段时为null，不补零。 */
export type OperatingProjectEconomics = {
  id: string; code: string; name: string; customerId: string | null;
  /** ERP项目进度率，0至1；与阶段完成比例独立。 */
  progressRate: number | null;
  /** 计划日期不代表已完成；仅用于近期交付排序和下一计划节点。 */
  plannedFinish?: string | null; nextStage?: { name:string; plannedFinish:string|null } | null;
  income: number | null; cost: number | null; grossProfit: number | null; received: number | null;
  /** 每次读取依据当前客户权限和映射重新投影，不写入ERP或财务缓存。 */
  accountId?: string | null; accountName?: string | null;
};
export type OperatingEconomics = {
  status: 'not-configured' | 'empty' | 'refreshing' | 'ready';
  failureReason?: 'report_not_found' | 'report_access_denied' | 'report_failed';
  epoch: string | null; capturedAt: string | null; expiresAt: string | null;
  currencyCode: string; completed: number; total: number;
  items: OperatingProjectEconomics[];
};
