import React, { useEffect, useState } from 'react';
import { defineFrontendExtension, type RecordComponentProps } from '@77-zhike/app-sdk/client';
import { Banner, Button, Card, EmptyState, Grid, LoadingState, Stack, StatusBadge, Table, TableBody,
  TableCell, TableHeader, TableHeaderCell, TableRow, TextBlock, Typography } from '@77-zhike/app-sdk/ui';
import { QiqiProjectLink } from '../../preproject-ui.js';
import { QiqiRecordLink } from '../../qiqi-record-link-ui.js';
import { expenseMoney, useProjectCost } from '../../project-cost-ui.js';
const PAGE_SIZE = 50;

function MetricCard({ title, values, hint }: { title: string; values: string[]; hint: string }) {
  return <Card variant="subtle"><Stack gap="small">
    <Typography.Caption>{title}</Typography.Caption>
    {values.map((value, index) => <Typography.Title key={index} variant="medium" level={3}>{value}</Typography.Title>)}
    <Typography.Caption>{hint}</Typography.Caption>
  </Stack></Card>;
}

function ProjectCostTab({ object, recordId }: RecordComponentProps) {
  const { value, error, busy, load } = useProjectCost({ object, recordId });
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [value]);
  const header = <Stack direction="row" gap="small" align="center" justify="between">
    <Stack direction="row" gap="small" align="center" wrap>
      <Typography.Title variant="large" level={2}>项目成本</Typography.Title>
      {value?.project ? <QiqiProjectLink project={value.project} /> : null}
    </Stack>
    <Button variant="ghost" icon="refresh-cw" iconOnly label="刷新项目成本" pending={busy} onClick={() => load(true)} />
  </Stack>;
  if (busy) return <Stack gap="large">{header}<LoadingState label="正在读取项目报销明细…" /></Stack>;
  if (error) return <Stack gap="large">{header}<Banner tone="warning">{error}</Banner></Stack>;
  if (!value?.project) return <Stack gap="large">{header}<EmptyState title="尚无关联项目"
    description="当前商机还没有精确关联的企企预立项；不能用同名或同客户项目代替。" /></Stack>;
  const amountValues = (kind: 'effectiveAmount' | 'pendingAmount') => value.totals.length
    ? value.totals.map(total => `${value.totals.length > 1 ? `${total.currencyCode} ` : ''}${expenseMoney(total[kind], total.currencyCode)}`)
    : ['0'];
  const currency = value.totals.length === 1 ? value.totals[0]?.currencyCode : null;
  const currencyHint = currency ? `${currency} · ` : '';
  return <Stack gap="large">
    {header}
    <Grid maxColumns={4} minColumnWidth="small">
      <MetricCard title="已生效成本" values={amountValues('effectiveAmount')} hint={`${currencyHint}已生效报销`} />
      <MetricCard title="待生效报销" values={amountValues('pendingAmount')} hint={`${currencyHint}尚未计入已生效成本`} />
      <MetricCard title="报销单数" values={[String(value.documentCount)]} hint="当前个人可见" />
      <MetricCard title="费用明细数" values={[String(value.details.length)]}
        hint={value.excludedCount ? `${value.excludedCount} 条未计入合计` : '均关联当前项目'} />
    </Grid>
    <Typography.Caption>{value.scope}</Typography.Caption>
    {!value.details.length ? <EmptyState title="暂无可见报销明细" description="当前个人身份可见范围内，未查询到关联项目的报销费用。" />
      : <Stack gap="medium">
        <Table label="项目报销费用明细"><TableHeader>
          <TableHeaderCell>报销单编号</TableHeaderCell><TableHeaderCell>单据日期</TableHeaderCell>
          <TableHeaderCell>费用分类</TableHeaderCell><TableHeaderCell>原币含税金额</TableHeaderCell>
          <TableHeaderCell>状态</TableHeaderCell><TableHeaderCell>说明</TableHeaderCell>
        </TableHeader><TableBody>{value.details.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(detail => <TableRow key={detail.id}>
          <TableCell><QiqiRecordLink objectType="Reimburse" objectId={detail.documentId}
            billTypeId={detail.billTypeId} label={detail.documentCode} /></TableCell><TableCell>{detail.businessDate}</TableCell>
          <TableCell>{detail.categoryName}</TableCell><TableCell>{expenseMoney(detail.amount, detail.currencyCode)}</TableCell>
          <TableCell><StatusBadge color={detail.bucket === 'effective' ? 'green' : detail.bucket === 'pending' ? 'yellow' : 'grey'}>
            {`${detail.statusLabel}${detail.bucket === 'excluded' ? ' · 不计入' : ''}`}</StatusBadge></TableCell>
          <TableCell>{detail.description || '—'}</TableCell>
        </TableRow>)}</TableBody></Table>
        {value.details.length > PAGE_SIZE ? <Stack direction="row" gap="small" align="center">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage(current => current - 1)}>上一页</Button>
          <TextBlock>{`${page + 1} / ${Math.ceil(value.details.length / PAGE_SIZE)}`}</TextBlock>
          <Button variant="outline" disabled={(page + 1) * PAGE_SIZE >= value.details.length} onClick={() => setPage(current => current + 1)}>下一页</Button>
        </Stack> : null}
      </Stack>}
  </Stack>;
}

export default defineFrontendExtension({ key: 'qiqi-opportunity-project-cost', type: 'record-tab',
  label: '项目成本', objects: ['opportunities'], Tab: ProjectCostTab });
