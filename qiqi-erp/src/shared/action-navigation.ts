import type { OperatingAnalysis } from './operating-analysis.js';
import type { JsonValue } from '@77-zhike/app-sdk';

/** 链接只携带现有报表查询和快照引用，不携带结果、凭据或任意 URL。 */
export function operatingReportParams(result: OperatingAnalysis): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(result.query)) if (value !== undefined) params[key] = String(value);
  if (result.snapshot) params.snapshot = result.snapshot;
  return params;
}
export function operatingReportInput(params: Record<string, string>) {
  const allowed = ['view','accountId','projectId','groupBy','metric','direction','onlyLoss','independentOnly','offset','snapshot'];
  if (Object.keys(params).some(k => !allowed.includes(k))) throw new Error('operating_analysis_input_invalid');
  if (!['overview','profit','delivery','receivables','pipeline'].includes(params.view ?? '')) throw new Error('operating_analysis_input_invalid');
  const { accountId, ...input } = params;
  const result: Record<string, JsonValue> = { ...input };
  for (const key of ['onlyLoss','independentOnly']) if (params[key] !== undefined) {
    if (!['true','false'].includes(params[key]!)) throw new Error('operating_analysis_input_invalid');
    result[key] = params[key] === 'true';
  }
  if (params.offset !== undefined) {
    if (!/^\d+$/.test(params.offset)) throw new Error('operating_analysis_offset_invalid');
    result.offset = Number(params.offset);
  }
  if (accountId !== undefined) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(accountId)) throw new Error('operating_analysis_scope_invalid');
    result.subject = { object: 'accounts', recordId: accountId };
  }
  return result;
}
