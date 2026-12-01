import { formatQuoteDelta } from '../../quote-action-format.js';
import { useEffect, useState } from 'react';
import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { Grid, MetricReadout, Stack, Typography } from '@77-zhike/app-sdk/ui';
import quoteComparison from '../../../server/functions/quote-comparison.server';
import { formatMoney } from '../../../domain/quote.js';
import type { VersionComparison } from '../../../domain/quote-history.js';
type Result = { status: string; baselineCurrency?: 'CNY' | 'USD'; comparison?: Omit<VersionComparison, 'deltaCents'> & { deltaCents?: string | null } };
function ComparisonPage({ params }: PageProps) {
  const [result, setResult] = useState<Result | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let active = true; setResult(null); setError('');
    quoteComparison({ currentRecordId: params.currentRecordId ?? '', baselineRecordId: params.baselineRecordId ?? '', ...(params.sentId ? { sentId: params.sentId } : {}) })
      .then(value => { if (active) setResult(value as unknown as Result); }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : '比较读取失败，请重新打开。'); });
    return () => { active = false; };
  }, [params.currentRecordId, params.baselineRecordId, params.sentId]);
  if (error) return <Typography.Body>{error}</Typography.Body>;
  if (!result) return <Typography.Caption>正在读取两份准确版本…</Typography.Caption>;
  if (result.status !== 'ready' || !result.comparison) return <Typography.Body>比较依据已变化，请返回对话重新确认。</Typography.Body>;
  const report = result.comparison;
  return <Stack gap="medium">
    <Typography.Title>报价版本比较</Typography.Title>
    <Typography.Caption>{report.right.label} → {report.left.label}</Typography.Caption>
    <Grid maxColumns={3} minColumnWidth="small" gap="small">
      <MetricReadout label="基准金额" value={formatMoney(report.rightTotalCents, result.baselineCurrency ?? report.currency)} />
      <MetricReadout label="本版金额" value={formatMoney(report.leftTotalCents, report.currency)} />
      {report.deltaCents != null && <MetricReadout label="金额变化" value={formatQuoteDelta(report.deltaCents, report.currency)} />}
    </Grid>
    {report.deltaCents == null && <Typography.Caption>口径不同，仅并列核对：{report.reasons.join('、')}</Typography.Caption>}
    {report.source && <Typography.Caption>已发依据：{report.source.recipient} · {report.source.channel} · {report.source.occurredOn} · 手工登记</Typography.Caption>}
    {report.changes.map(change => <Stack key={change.id} gap="small"><Typography.Title variant="small">{change.label}</Typography.Title><Typography.Body>基准：{change.before}</Typography.Body><Typography.Body>本版：{change.after}</Typography.Body></Stack>)}
    {!report.changes.length && <Typography.Caption>本次结构化内容未发现差异。</Typography.Caption>}
    <Typography.Caption>只读比较，不切换工作报价，不保存或登记发送。</Typography.Caption>
  </Stack>;
}
export default definePage({ name: '报价版本比较', variant: 'full', showInNavigation: false, Page: ComparisonPage });
