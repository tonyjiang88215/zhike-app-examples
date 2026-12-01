import { formatQuoteDelta } from '../quote-action-format.js';
import { comparisonVersion } from '../quote-comparison-presentation.js';
import { defineToolRenderer, Destinations, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Typography } from '@77-zhike/app-sdk/ui';
import type { VersionComparison } from '../../domain/quote-history.js';
import { QuoteMiniCard } from '../components/QuoteMiniCard.js';

type Result = {
  status: string; baselineCurrency?: 'CNY' | 'USD';
  comparison?: Omit<VersionComparison, 'deltaCents'> & { deltaCents?: string | null; coverage?: { totalChanges: number; returnedChanges: number; complete: boolean } };
  currentRecordId?: string; baselineRecordId?: string; sentId?: string;
};
function Comparison({ result }: ToolRendererProps<Result>) {
  if (result.status !== 'ready' || !result.comparison || !result.currentRecordId || !result.baselineRecordId) return <Typography.Caption>{result.status === 'ambiguous-sent' ? '有多份可能的已发基准，请先确认。' : result.status === 'missing-sent' ? '没有有效的已发登记，不能将最近保存当作已发。' : '没有可比较的前版，请明确两份已保存版本。'}</Typography.Caption>;
  const report = result.comparison, current = comparisonVersion(report.left);
  return <QuoteMiniCard title={`报价比较 · ${current.name}`} status="只读 · 已保存版本"
    summary={`${report.deltaCents != null ? `含税变化 ${formatQuoteDelta(report.deltaCents, report.currency)}` : '金额口径不同，不计算差额'} · ${report.coverage?.totalChanges ?? report.changes.length}项差异`}
    destination={Destinations.appPage('quote-version-comparison', { params: { currentRecordId: result.currentRecordId, baselineRecordId: result.baselineRecordId, ...(result.sentId ? { sentId: result.sentId } : {}) } })}
    actionLabel="查看版本比较" />;
}
export default defineToolRenderer({ key: 'quote-comparison', Renderer: Comparison });
