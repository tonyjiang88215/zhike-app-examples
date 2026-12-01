import React, { useMemo, useState } from 'react';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import { Banner, Button, Card, LoadingState, Stack, Table, TableBody, TableCell, TableHeader, TableRow, TextBlock } from '@77-zhike/app-sdk/ui';
import previewMemberRules from '../server/functions/preview-member-rule-mappings.server';
import confirmMemberRule from '../server/functions/confirm-member-rule-mapping.server';
import readMappings from '../server/functions/read-mappings.server';
import { mappingFeedback } from './mapping-feedback.js';

type Preview = Awaited<ReturnType<typeof previewMemberRules>>;
type PreviewRow = Preview['rows'][number];
type Filter = PreviewRow['status'];
type MatchRule = 'name' | 'mobile' | 'email';
type Outcome = { localId: string; localLabel: string; status: 'success' | 'skipped' | 'failed' | 'unknown'; message: string };
const PAGE_SIZE = 6;
const MAX_SELECTION = 50;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'ready', label: '可建立' }, { value: 'review', label: '需核对' },
  { value: 'mapped', label: '已映射' },
  { value: 'missing', label: '未找到' },
];

export function MemberRuleDialog({ hideDialog, onRefresh }: DialogProps & { onRefresh: () => void }) {
  const [selectedRules, setSelectedRules] = useState<MatchRule[]>([]);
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
    if (!selectedRules.length || loading || working) return;
    setLoading(true); setError(''); setPreview(null); setSelected([]); setOutcomes(null);
    setFilter('ready'); setPageIndex(0);
    try { setPreview(await previewMemberRules({ rules: selectedRules })); }
    catch (reason) { setError(mappingFeedback(reason, 'member').message); }
    finally { setLoading(false); }
  }

  function backToRules() {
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
      // 用户看到的预览可能过期；进入逐条写入前先整体重读一次。
      const current = await previewMemberRules({ rules: preview.rules });
      if (current.context.environmentKey !== preview.context.environmentKey
        || current.context.externalTenantId !== preview.context.externalTenantId) {
        throw new Error('mapping_connection_changed');
      }
      for (const localId of selected) {
        const original = preview.rows.find(row => row.localId === localId);
        const latest = current.rows.find(row => row.localId === localId);
        if (!original || !latest || original.status !== 'ready' || latest.status !== 'ready'
          || !latest.externalId || latest.externalId !== original.externalId) {
          results.push({ localId, localLabel: original?.localLabel ?? localId, status: 'skipped', message: '候选已变化，未建立' });
          setProgress(results.length);
          continue;
        }
        try {
          await confirmMemberRule({ target: current.context, localId, externalId: latest.externalId, rules: current.rules });
          results.push({ localId, localLabel: latest.localLabel, status: 'unknown', message: '已提交，等待回读确认' });
        } catch (reason) {
          const feedback = mappingFeedback(reason, 'member');
          results.push({ localId, localLabel: latest.localLabel, status: feedback.outcomeUnknown ? 'unknown' : 'failed',
            message: feedback.message });
          if (feedback.outcomeUnknown) {
            setProgress(results.length);
            break; // 结果不确定时不继续写后续行，也不自动重试。
          }
        }
        setProgress(results.length);
      }
      try {
        const actual = await readMappings({ kind: 'member' });
        if (actual.context.environmentKey !== preview.context.environmentKey
          || actual.context.externalTenantId !== preview.context.externalTenantId) throw new Error('mapping_connection_changed');
        const expected = new Map(preview.rows.filter(row => selectedSet.has(row.localId)).map(row => [row.localId, row.externalId]));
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
        setVerificationError(`映射已尝试写入，但回读失败：${mappingFeedback(reason, 'member').message}`);
        onRefresh();
      }
    } catch (reason) {
      setError(mappingFeedback(reason, 'member').message);
    } finally { setWorking(false); }
  }

  if (!preview) return <Stack gap="medium">
    <TextBlock>选择匹配规则（可多选）</TextBlock>
    <Card title="姓名完全一致" description="仅匹配双方在职且姓名唯一的人员；忽略姓名首尾空格。" variant="subtle">
      <Button variant={selectedRules.includes('name') ? 'secondary' : 'outline'} disabled={loading}
        onClick={() => setSelectedRules(current => current.includes('name')
          ? current.filter(item => item !== 'name') : [...current, 'name'])}>
        {selectedRules.includes('name') ? '✓ 已加入' : '加入规则'}</Button>
    </Card>
    <Card title="手机号完全一致" description="统一 +86、空格和短横线后进行精确匹配。" variant="subtle">
      <Button variant={selectedRules.includes('mobile') ? 'secondary' : 'outline'} disabled={loading}
        onClick={() => setSelectedRules(current => current.includes('mobile')
          ? current.filter(item => item !== 'mobile') : [...current, 'mobile'])}>
        {selectedRules.includes('mobile') ? '✓ 已加入' : '加入规则'}</Button>
    </Card>
    <Card title="邮箱完全一致" description="忽略首尾空格和大小写后进行精确匹配。" variant="subtle">
      <Button variant={selectedRules.includes('email') ? 'secondary' : 'outline'} disabled={loading}
        onClick={() => setSelectedRules(current => current.includes('email')
          ? current.filter(item => item !== 'email') : [...current, 'email'])}>
        {selectedRules.includes('email') ? '✓ 已加入' : '加入规则'}</Button>
    </Card>
    {error ? <Banner tone="error">{error}</Banner> : null}
    {loading ? <LoadingState label="正在读取两端人员并生成预览…" /> : null}
    <Stack direction="row" gap="small"><Button variant="outline" onClick={hideDialog}>取消</Button>
      <Button disabled={!selectedRules.length || loading} onClick={() => void loadPreview()}>{error ? '重新生成预览' : '生成预览'}</Button></Stack>
  </Stack>;

  if (outcomes) {
    const success = outcomes.filter(row => row.status === 'success').length;
    const failed = outcomes.filter(row => row.status === 'failed').length;
    const skipped = outcomes.filter(row => row.status === 'skipped').length;
    const unknown = outcomes.filter(row => row.status === 'unknown').length;
    return <Stack gap="medium">
      <TextBlock>{`执行结果：已确认 ${success} · 失败 ${failed} · 跳过 ${skipped} · 待核对 ${unknown}`}</TextBlock>
      {verificationError ? <Banner tone="warning">{verificationError}</Banner> : null}
      <Table label="人员映射执行结果"><TableHeader><TableRow>
        <TableCell>智客人员</TableCell><TableCell>结果</TableCell>
      </TableRow></TableHeader><TableBody>{outcomes.map(row => <TableRow key={row.localId}>
        <TableCell>{row.localLabel}</TableCell><TableCell>{row.message}</TableCell>
      </TableRow>)}</TableBody></Table>
      <Stack direction="row" gap="small"><Button variant="outline" onClick={backToRules}>更换规则或重新预览</Button>
        <Button onClick={hideDialog}>返回人员映射</Button></Stack>
    </Stack>;
  }

  return <Stack gap="medium">
    <Stack direction="row" gap="small" wrap><TextBlock>{`规则：${preview.rules.map(rule => ({ name: '姓名', mobile: '手机号', email: '邮箱' })[rule]).join('、')}完全一致`}</TextBlock>
      <Button variant="ghost" onClick={backToRules}>更换规则</Button></Stack>
    <Stack direction="row" gap="small" wrap>{FILTERS.map(item => <Button key={item.value}
      variant={filter === item.value ? 'secondary' : 'ghost'} onClick={() => { setFilter(item.value); setPageIndex(0); }}>
      {`${item.label} ${preview.summary[item.value]}`}</Button>)}</Stack>
    {error ? <Banner tone="error">{error}</Banner> : null}
    <Table label="人员规则匹配预览"><TableHeader><TableRow>
      <TableCell>智客人员</TableCell><TableCell>企企 ERP 人员</TableCell><TableCell>{filter === 'ready' ? '选择' : '结果'}</TableCell>
    </TableRow></TableHeader><TableBody>{visible.map(row => <TableRow key={row.localId}>
      <TableCell>{row.localLabel}</TableCell><TableCell>{row.externalLabel}</TableCell>
      <TableCell>{row.status === 'ready' ? <Button
        variant={selectedSet.has(row.localId) ? 'secondary' : 'outline'}
        disabled={working || (!selectedSet.has(row.localId) && selected.length >= MAX_SELECTION)}
        onClick={() => setSelected(current => current.includes(row.localId)
          ? current.filter(id => id !== row.localId) : [...current, row.localId])}>
        {selectedSet.has(row.localId) ? '已选' : '选择'}</Button> : row.reason}</TableCell>
    </TableRow>)}</TableBody></Table>
    {!visible.length ? <TextBlock>{filter === 'ready' ? '没有符合当前规则的可建立映射。' : '此分类暂无人员。'}</TextBlock> : null}
    {filter === 'ready' ? <Stack direction="row" gap="small" wrap>
      <Button variant="outline" disabled={working || !preview.summary.ready || selected.length >= MAX_SELECTION}
        onClick={() => setSelected(preview.rows.filter(row => row.status === 'ready').slice(0, MAX_SELECTION).map(row => row.localId))}>
        {`选择可建立 ${Math.min(preview.summary.ready, MAX_SELECTION)} 条`}</Button>
      <Button variant="ghost" disabled={working || !readyVisible.length || selected.length >= MAX_SELECTION}
        onClick={() => setSelected(current => [...new Set([...current, ...readyVisible.map(row => row.localId)])].slice(0, MAX_SELECTION))}>
        选择本页</Button>
      <Button variant="ghost" disabled={working || !selected.length} onClick={() => setSelected([])}>清除选择</Button>
    </Stack> : null}
    <Stack direction="row" gap="small" wrap>
      <TextBlock>{`第 ${pageIndex + 1} / ${pageCount} 页`}</TextBlock>
      <Button variant="outline" disabled={working || pageIndex === 0} onClick={() => setPageIndex(value => value - 1)}>上一页</Button>
      <Button variant="outline" disabled={working || pageIndex + 1 >= pageCount} onClick={() => setPageIndex(value => value + 1)}>下一页</Button>
    </Stack>
    {working ? <TextBlock>{`正在建立并核对：${progress} / ${selected.length}`}</TextBlock> : null}
    <Stack direction="row" gap="small"><Button variant="outline" disabled={working} onClick={hideDialog}>取消</Button>
      <Button disabled={working || !selected.length} onClick={() => void applySelected()}>{`建立所选 ${selected.length} 条映射`}</Button></Stack>
  </Stack>;
}
