import { defineToolRenderer, Destinations, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Grid, MetricReadout, Stack, Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';
import type { OperatingAnalysis } from '../../shared/operating-analysis.js';
import { operatingReportParams } from '../../shared/action-navigation.js';

export function OperatingAnalysisSummary({ value, link = false }: { value: OperatingAnalysis; link?: boolean }) {
  const titles = { overview: '经营概况', profit: '项目利润', delivery: '交付关注', receivables: '合同待收款' };
  return (
    <Stack gap="small">
      <Typography.Title variant="small">{`${value.scope} · ${titles[value.view]}`}</Typography.Title>
      <Typography.Caption>企企 ERP · 当前成员可见范围</Typography.Caption>
      {value.status !== 'ready' && <Typography.Body>项目经营快照尚未就绪，不能据此判断金额为零。其他已读来源单独列示，本次未启动刷新。</Typography.Body>}
      {value.metrics.length > 0 && (
        <>
          <Grid maxColumns={3} minColumnWidth="small" gap="small">
            {value.metrics.slice(0, 3).map(m => (
              <MetricReadout
                key={m.key}
                label={m.label}
                value={
                  m.value !== undefined
                    ? `${m.value.toLocaleString('zh-CN')} ${m.unit}`
                    : m.knownSubtotal !== undefined
                      ? `已知 ${m.knownSubtotal.toLocaleString('zh-CN')} ${m.unit} · 缺${m.missingCount}项`
                      : '未提供'
                }
              />
            ))}
          </Grid>
          {value.signals.slice(0, 2).map((s, i) => <Typography.Body key={i}>{s.label} · {s.value.toLocaleString('zh-CN')} {s.unit}</Typography.Body>)}
        </>
      )}
      {link && value.notes.length > 0 && <Typography.Caption>{value.notes.at(-1)}</Typography.Caption>}
      <Typography.Caption>项目快照 {value.capturedAt ?? '未提供'} · 读取 {value.readAt} · 项目报表币种 {value.currencyCode}，其他金额按指标单位</Typography.Caption>
      {link && <ZhikeLink destination={Destinations.appPage('operating-report', { params: operatingReportParams(value) })}>查看经营分析明细</ZhikeLink>}
    </Stack>
  );
}

export default defineToolRenderer({
  key: 'operating-analysis',
  Renderer: ({ result }: ToolRendererProps<OperatingAnalysis>) => <OperatingAnalysisSummary value={result} link />,
});
