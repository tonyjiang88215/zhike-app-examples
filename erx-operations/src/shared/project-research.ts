/** 完整读取后的项目累计汇总，与sources当前明细页和sourceIds定位范围分开。 */
export type ProjectResearchSummary = {
  source: string;
  scope: 'project';
  status: 'ready' | 'unavailable';
  /** 成功读取的完整来源行数；不可读时不提供。 */
  recordCount?: number;
  /** 工时父单据去重数量，不把明细行数当单据数。 */
  documentCount?: number;
  /** 已知工时小计；只在unknownCount为0时提供完整hours。单位小时。 */
  knownHours?: number; hours?: number; unknownCount?: number;
  /** 日期晚于观察日的登记行数；登记合计不能因此都称为已发生投入。 */
  futureCount?: number;
  /** 仅同一财务来源按币种合计；预算版本不提供合计，空来源不假设币种。 */
  amounts?: { currency: string; value: number }[];
};
