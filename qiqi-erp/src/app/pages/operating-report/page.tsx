import { useEffect, useState } from 'react';
import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { Button, Stack, Typography } from '@77-zhike/app-sdk/ui';
import readOperatingAction from '../../../server/functions/read-operating-action.server';
import type { OperatingAnalysis } from '../../../shared/operating-analysis.js';
import { operatingReportInput, operatingReportParams } from '../../../shared/action-navigation.js';
import { OperatingAnalysisSummary } from '../../tool-renderers/operating-analysis.js';

/** 独立只读承接：不复用会在挂载后自动启动共享刷新的经营工作台 hook。 */
export function OperatingReportPage({ params }: PageProps) {
  const [value, setValue] = useState<OperatingAnalysis | null>(null), [error, setError] = useState('');
  const [offset, setOffset] = useState<number | null>(null);
  const query = JSON.stringify(params);
  useEffect(() => { setOffset(null); }, [query]);
  useEffect(() => {
    let active = true; setValue(null); setError('');
    try {
      const input = operatingReportInput({ ...params, ...(offset === null ? {} : { offset: String(offset) }) });
      void readOperatingAction(input).then(result => { if (active) setValue(result); }, () => { if (active) setError('当前范围不可读，或原经营快照已变化。请返回对话重新读取，未自动切换到全局或其他快照。'); });
    } catch { setError('经营报表链接参数无效，未读取其他范围。'); }
    return () => { active = false; };
  }, [query, offset]);
  return <Stack gap="medium">
    {error ? <Typography.Body>{error}</Typography.Body> : value ? <>
      <OperatingAnalysisSummary value={value} />
      {value.notes.map((note, i) => <Typography.Caption key={i}>{note}</Typography.Caption>)}
      {value.rows.map(row => <Stack key={row.id} gap="small">
        <Typography.Title variant="small">{row.name}</Typography.Title>
        <Typography.Body>{(['income','cost','grossProfit','received'] as const).filter(k => row[k] !== undefined).map(k => `${({ income: '收入', cost: '成本', grossProfit: '报表毛利', received: '报表收款' })[k]} ${row[k]!.toLocaleString('zh-CN')} ${value.currencyCode}`).join(' · ') || (row.value !== undefined ? `${row.value.toLocaleString('zh-CN')}（当前指标）` : '金额未提供')}{row.note ? ` · ${row.note}` : ''}</Typography.Body>
      </Stack>)}
      <Typography.Caption>本页 {value.rows.length} 项 · 匹配 {value.totalRows} 项；指标覆盖完整范围，不随分页变化。</Typography.Caption>
      {value.nextOffset !== undefined && <Button onClick={() => { const stable = operatingReportParams(value); if (!params.snapshot && stable.snapshot) { setError('请从带快照的分析结果重新打开，避免混用批次。'); return; } setOffset(value.nextOffset!); }}>下一页</Button>}
    </> : <Typography.Body>正在核验当前权限并读取原范围经营报表…</Typography.Body>}
  </Stack>;
}
export default definePage({ name: '经营报表', Page: OperatingReportPage, variant: 'full', showInNavigation: false });
