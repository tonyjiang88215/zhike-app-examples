import { defineToolRenderer, Destinations, type ToolRendererProps } from '@77-zhike/app-sdk/client';
import { Grid, MetricReadout, Stack, Typography, ZhikeLink } from '@77-zhike/app-sdk/ui';
import type { ProjectAnalysis } from '../../shared/project-analysis.js';

function ProjectAnalysisRenderer({ result }: ToolRendererProps<{ status: string; analysis?: ProjectAnalysis }>) {
  const value = result.analysis;
  if (result.status !== 'ready' || !value) return <Typography.Caption>{result.status === 'not-found' ? '没有找到可见项目。' : '请先确认要分析的项目。'}</Typography.Caption>;
  const titles = { progress: '近期进展', delays: '原计划逾期', effort: '累计工时' };
  return <Stack gap="small">
    <Typography.Title variant="small">{`${value.projectName} · ${titles[value.view]}`}</Typography.Title>
    <Typography.Caption>企企 ERP · {value.stageName} · {value.period === 'all' ? '全部记录期间' : `最近${value.period === '7d' ? '7' : '30'}天记录`}</Typography.Caption>
    <Grid maxColumns={3} minColumnWidth="small" gap="small">{value.metrics.slice(0, 3).map((m, i) => <MetricReadout key={i} label={m.label} value={m.value == null ? '未提供' : `${m.value.toLocaleString('zh-CN')} ${m.unit}`} />)}</Grid>
    {value.rows.slice(0, 2).map((row, i) => <Typography.Body key={i}>{row.name}{row.overdueDays != null ? ` · 逾期 ${row.overdueDays} 天` : ''}</Typography.Body>)}
    <Typography.Caption>{value.scopeSummary}</Typography.Caption>
    <Typography.Caption>观察日 {value.asOfDate} · 读取 {value.readAt}{Object.values(value.coverage).some(s => s === 'unavailable') ? ' · 部分来源不可读，不能按零判断' : ''}</Typography.Caption>
    <ZhikeLink destination={Destinations.appPage('project-workbench', { params: { projectId: value.projectId, stage: value.stage, reviewPeriod: value.period, tab: value.view === 'effort' ? 'tasks' : 'overview', readOnly: '1' } })}>在企企中查看项目</ZhikeLink>
  </Stack>;
}
export default defineToolRenderer({ key: 'project-analysis', Renderer: ProjectAnalysisRenderer });
