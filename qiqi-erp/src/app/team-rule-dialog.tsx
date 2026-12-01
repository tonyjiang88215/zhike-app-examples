import React, { useMemo, useState } from 'react';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import { Banner, Button, Card, LoadingState, Stack, Table, TableBody, TableCell, TableHeader, TableRow, TextBlock } from '@77-zhike/app-sdk/ui';
import previewTeamRules from '../server/functions/preview-team-rule-mappings.server';
import confirmTeamRule from '../server/functions/confirm-team-rule-mapping.server';
import readMappings from '../server/functions/read-mappings.server';
import { mappingFeedback } from './mapping-feedback.js';

type Preview = Awaited<ReturnType<typeof previewTeamRules>>;
type PreviewRow = Preview['rows'][number];
type Filter = PreviewRow['status'];
type Outcome = { localId: string; localLabel: string; status: 'success' | 'skipped' | 'failed' | 'unknown'; message: string };
const PAGE_SIZE = 6;
const MAX_SELECTION = 50;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'ready', label: '可建立' }, { value: 'review', label: '需核对' },
  { value: 'mapped', label: '已映射' }, { value: 'missing', label: '未找到' },
];

export function TeamRuleDialog({ hideDialog, onRefresh }: DialogProps & { onRefresh: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [filter, setFilter] = useState<Filter>('ready');
  const [pageIndex, setPageIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [verificationError, setVerificationError] = useState('');

  async function loadPreview() {
    if (loading || working) return;
    setLoading(true); setError(''); setPreview(null); setSelected([]); setOutcomes(null);
    setFilter('ready'); setPageIndex(0);
    try { setPreview(await previewTeamRules()); }
    catch (reason) { setError(mappingFeedback(reason, 'team').message); }
    finally { setLoading(false); }
  }

  function backToRule() {
    setPreview(null); setOutcomes(null); setSelected([]); setError(''); setVerificationError('');
  }

  const rows = useMemo(() => preview?.rows.filter(row => row.status === filter) ?? [], [preview, filter]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const visible = rows.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  const selectedSet = new Set(selected);
  const readyVisible = visible.filter(row => row.status === 'ready');

  async function applySelected() {
    if (!preview || !selected.length || working) return;
    setWorking(true); setError(''); setVerificationError(''); setProgress(0);
    const results: Outcome[] = [];
    try {
      const current = await previewTeamRules();
      if (current.context.environmentKey !== preview.context.environmentKey
        || current.context.externalTenantId !== preview.context.externalTenantId) throw new Error('mapping_connection_changed');
      for (const localId of selected) {
        const original = preview.rows.find(row => row.localId === localId);
        const latest = current.rows.find(row => row.localId === localId);
        if (!original || !latest || original.status !== 'ready' || latest.status !== 'ready'
          || !latest.externalId || latest.externalId !== original.externalId) {
          results.push({ localId, localLabel: original?.localLabel ?? localId,
            status: 'skipped', message: '候选已变化，未建立' });
          setProgress(results.length);
          continue;
        }
        try {
          await confirmTeamRule({ target: current.context, localId, externalId: latest.externalId });
          results.push({ localId, localLabel: latest.localLabel, status: 'unknown', message: '已提交，等待回读确认' });
        } catch (reason) {
          const feedback = mappingFeedback(reason, 'team');
          results.push({ localId, localLabel: latest.localLabel,
            status: feedback.outcomeUnknown ? 'unknown' : 'failed', message: feedback.message });
          if (feedback.outcomeUnknown) {
            setProgress(results.length);
            break;
          }
        }
        setProgress(results.length);
      }
      try {
        const actual = await readMappings({ kind: 'team' });
        if (actual.context.environmentKey !== preview.context.environmentKey
          || actual.context.externalTenantId !== preview.context.externalTenantId) throw new Error('mapping_connection_changed');
        const expected = new Map(preview.rows.filter(row => selectedSet.has(row.localId))
          .map(row => [row.localId, row.externalId]));
        setOutcomes(results.map(row => {
          const exists = actual.items.some(item => item.localId === row.localId
            && item.binding?.externalId === expected.get(row.localId));
          if (!exists) return row;
          return row.status === 'unknown'
            ? { ...row, status: 'success', message: '已回读确认映射' }
            : { ...row, status: 'skipped', message: '已有相同映射，未重复建立' };
        }));
        onRefresh();
      } catch (reason) {
        setOutcomes(results);
        setVerificationError(`映射已尝试写入，但回读失败：${mappingFeedback(reason, 'team').message}`);
        onRefresh();
      }
    } catch (reason) {
      setError(mappingFeedback(reason, 'team').message);
    } finally { setWorking(false); }
  }

  if (!preview) return <Stack gap="medium">
    <TextBlock>匹配规则</TextBlock>
    <Card title="部门名称完全一致" description="仅匹配双方启用且名称唯一的部门；忽略名称首尾空格。" variant="subtle">
      <TextBlock>固定规则</TextBlock>
    </Card>
    {error ? <Banner tone="error">{error}</Banner> : null}
    {loading ? <LoadingState label="正在读取两端部门并生成预览…" /> : null}
    <Stack direction="row" gap="small"><Button variant="outline" onClick={hideDialog}>取消</Button>
      <Button disabled={loading} onClick={() => void loadPreview()}>{error ? '重新生成预览' : '生成预览'}</Button></Stack>
  </Stack>;

  if (outcomes) {
    const success = outcomes.filter(row => row.status === 'success').length;
    const failed = outcomes.filter(row => row.status === 'failed').length;
    const skipped = outcomes.filter(row => row.status === 'skipped').length;
    const unknown = outcomes.filter(row => row.status === 'unknown').length;
    return <Stack gap="medium">
      <TextBlock>{`执行结果：已确认 ${success} · 失败 ${failed} · 跳过 ${skipped} · 待核对 ${unknown}`}</TextBlock>
      {verificationError ? <Banner tone="warning">{verificationError}</Banner> : null}
      <Table label="部门映射执行结果"><TableHeader><TableRow>
        <TableCell>智客团队</TableCell><TableCell>结果</TableCell>
      </TableRow></TableHeader><TableBody>{outcomes.map(row => <TableRow key={row.localId}>
        <TableCell>{row.localLabel}</TableCell><TableCell>{row.message}</TableCell>
      </TableRow>)}</TableBody></Table>
      <Stack direction="row" gap="small"><Button variant="outline" onClick={backToRule}>重新预览</Button>
        <Button onClick={hideDialog}>返回部门映射</Button></Stack>
    </Stack>;
  }

  return <Stack gap="medium">
    <Stack direction="row" gap="small" wrap><TextBlock>规则：部门名称完全一致</TextBlock>
      <Button variant="ghost" onClick={backToRule}>重新预览</Button></Stack>
    <Stack direction="row" gap="small" wrap>{FILTERS.map(item => <Button key={item.value}
      variant={filter === item.value ? 'secondary' : 'ghost'} onClick={() => { setFilter(item.value); setPageIndex(0); }}>
      {`${item.label} ${preview.summary[item.value]}`}</Button>)}</Stack>
    {error ? <Banner tone="error">{error}</Banner> : null}
    <Table label="部门名称匹配预览"><TableHeader><TableRow>
      <TableCell>智客团队</TableCell><TableCell>企企 ERP 部门</TableCell><TableCell>{filter === 'ready' ? '选择' : '结果'}</TableCell>
    </TableRow></TableHeader><TableBody>{visible.map(row => <TableRow key={row.localId}>
      <TableCell>{row.localLabel}</TableCell><TableCell>{row.externalLabel}</TableCell>
      <TableCell>{row.status === 'ready' ? <Button
        variant={selectedSet.has(row.localId) ? 'secondary' : 'outline'}
        disabled={working || (!selectedSet.has(row.localId) && selected.length >= MAX_SELECTION)}
        onClick={() => setSelected(current => current.includes(row.localId)
          ? current.filter(id => id !== row.localId) : [...current, row.localId])}>
        {selectedSet.has(row.localId) ? '已选' : '选择'}</Button> : row.reason}</TableCell>
    </TableRow>)}</TableBody></Table>
    {!visible.length ? <TextBlock>{filter === 'ready' ? '没有符合名称规则的可建立映射。' : '此分类暂无部门。'}</TextBlock> : null}
    {filter === 'ready' ? <Stack direction="row" gap="small" wrap>
      <Button variant="outline" disabled={working || !preview.summary.ready || selected.length >= MAX_SELECTION}
        onClick={() => setSelected(preview.rows.filter(row => row.status === 'ready')
          .slice(0, MAX_SELECTION).map(row => row.localId))}>
        {`选择可建立 ${Math.min(preview.summary.ready, MAX_SELECTION)} 条`}</Button>
      <Button variant="ghost" disabled={working || !readyVisible.length || selected.length >= MAX_SELECTION}
        onClick={() => setSelected(current => [...new Set([...current, ...readyVisible.map(row => row.localId)])]
          .slice(0, MAX_SELECTION))}>选择本页</Button>
      <Button variant="ghost" disabled={working || !selected.length} onClick={() => setSelected([])}>清除选择</Button>
    </Stack> : null}
    <Stack direction="row" gap="small" wrap>
      <TextBlock>{`第 ${pageIndex + 1} / ${pageCount} 页`}</TextBlock>
      <Button variant="outline" disabled={working || pageIndex === 0}
        onClick={() => setPageIndex(value => value - 1)}>上一页</Button>
      <Button variant="outline" disabled={working || pageIndex + 1 >= pageCount}
        onClick={() => setPageIndex(value => value + 1)}>下一页</Button>
    </Stack>
    {working ? <TextBlock>{`正在建立并核对：${progress} / ${selected.length}`}</TextBlock> : null}
    <Stack direction="row" gap="small"><Button variant="outline" disabled={working} onClick={hideDialog}>取消</Button>
      <Button disabled={working || !selected.length} onClick={() => void applySelected()}>{`建立所选 ${selected.length} 条映射`}</Button></Stack>
  </Stack>;
}
