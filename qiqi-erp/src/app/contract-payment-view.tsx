import React, { useState } from 'react';
import { Forms, useForm } from '@77-zhike/app-sdk/forms';
import {
  Banner, Button, EmptyState, Grid, Stack, StatusBadge, Table, TableBody,
  TableCell, TableHeader, TableHeaderCell, TableRow, Typography,
} from '@77-zhike/app-sdk/ui';
import type { ContractBusinessView, CustomerBusinessView } from '../server/business-data.js';

const CONTRACT_PAGE_SIZE = 20;
type Filter = 'all' | 'overdue' | 'collecting';
export type ContractRecordLink = {
  objectType: 'ArContract' | 'Project' | 'Receipt' | 'Timesheet';
  objectId: string;
  billTypeId: string | null;
  label: string;
};
type Props = {
  value: CustomerBusinessView;
  busy: boolean;
  onReload: () => Promise<void>;
  recordLink: (input: ContractRecordLink) => React.JSX.Element;
  navigationError: string;
  /** 宿主提供共享读取标题与刷新操作时，避免重复显示。 */
  showHeader?: boolean;
  showSummary?: boolean;
};

const money = (value: number, currency: string) => new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency, maximumFractionDigits: 0,
}).format(value);
const ratio = (value: number, total: number) => total > 0 ? Math.round(value / total * 10000) / 100 : 0;
const statusColor = (status: ContractBusinessView['status']) => status === '已逾期'
  ? 'red' as const : status === '回款中' ? 'blue' as const : 'green' as const;

function Metric({ title, amount, hint, currency, warning = false }: {
  title: string; amount: number; hint: string; currency: string; warning?: boolean;
}) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
    <span style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>{title}</span>
    <strong style={{ fontSize: 24, lineHeight: 1.25, overflowWrap: 'anywhere',
      color: warning ? 'var(--option-red)' : 'var(--foreground)' }}>{money(amount, currency)}</strong>
    <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{hint}</span>
  </div>;
}

function Amount({ amount, currency, warning = false }: {
  amount: number; currency: string; warning?: boolean;
}) {
  return <div style={{ minWidth: 96, textAlign: 'right', fontWeight: 600,
    color: warning ? 'var(--option-red)' : 'var(--foreground)' }}>{money(amount, currency)}</div>;
}

function ContractTable({ value, keyword, filter, recordLink }: {
  value: CustomerBusinessView; keyword: string; filter: Filter; recordLink: Props['recordLink'];
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const query = keyword.trim().toLocaleLowerCase();
  const matches = value.contracts.filter(contract => {
    const statusMatches = filter === 'all' || (filter === 'overdue'
      ? contract.status === '已逾期' : contract.status === '回款中');
    return statusMatches && (!query || [contract.code, contract.name, contract.projectCode, contract.projectName]
      .some(text => text?.toLocaleLowerCase().includes(query)));
  });
  const pageCount = Math.max(1, Math.ceil(matches.length / CONTRACT_PAGE_SIZE));
  const page = Math.min(pageIndex, pageCount - 1);
  const start = page * CONTRACT_PAGE_SIZE;
  const visible = matches.slice(start, start + CONTRACT_PAGE_SIZE);
  return <Stack gap="small">
    <Typography.Caption>{matches.length > visible.length
      ? `第 ${start + 1}–${start + visible.length} / ${matches.length} 份合同`
      : `显示 ${visible.length} / ${value.contracts.length} 份合同`}</Typography.Caption>
    {!visible.length ? <EmptyState title="没有匹配的合同" description="请调整搜索条件或状态筛选。" />
      : <Table label="当前客户合同与回款明细">
        <TableHeader>
          <TableHeaderCell>项目</TableHeaderCell>
          <TableHeaderCell>合同</TableHeaderCell>
          <TableHeaderCell>合同金额</TableHeaderCell>
          <TableHeaderCell>已回款 / 进度</TableHeaderCell>
          <TableHeaderCell>待回款</TableHeaderCell>
          <TableHeaderCell>计划日期</TableHeaderCell>
          <TableHeaderCell>状态</TableHeaderCell>
        </TableHeader>
        <TableBody>{visible.map(contract => {
          const projectLabel = contract.projectName?.trim() || contract.projectCode?.trim();
          const progress = ratio(contract.receivedAmount, contract.contractAmount);
          const days = contract.status === '已逾期'
            ? Math.floor((Date.parse(value.asOfDate) - Date.parse(contract.dueDate)) / 86_400_000) : 0;
          return <TableRow key={contract.id}>
            <TableCell><div style={{ minWidth: 90 }}>
              {contract.projectId && projectLabel ? recordLink({ objectType: 'Project',
                objectId: contract.projectId, billTypeId: contract.projectBillTypeId,
                label: projectLabel })
                : <span style={{ color: 'var(--muted-foreground)' }}>-</span>}
            </div></TableCell>
            <TableCell><div style={{ minWidth: 190, maxWidth: 300, paddingTop: 6, paddingBottom: 6 }}>
              {recordLink({ objectType: 'ArContract', objectId: contract.id,
                billTypeId: contract.billTypeId, label: contract.name?.trim() || contract.code })}
            </div></TableCell>
            <TableCell><Amount amount={contract.contractAmount} currency={value.currencyCode} /></TableCell>
            <TableCell><div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 112 }}>
              <Amount amount={contract.receivedAmount} currency={value.currencyCode} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div aria-hidden style={{ flexGrow: 1, height: 4, borderRadius: 4,
                  backgroundColor: 'var(--muted)', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(0, Math.min(100, progress))}%`, height: 4,
                    backgroundColor: 'var(--primary)', borderRadius: 4 }} />
                </div>
                <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{`${progress}%`}</span>
              </div>
            </div></TableCell>
            <TableCell><Amount amount={contract.outstandingAmount} currency={value.currencyCode}
              warning={contract.status === '已逾期'} /></TableCell>
            <TableCell><div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 86 }}>
              <span>{contract.dueDate}</span>
              {Number.isFinite(days) && days > 0 ? <small style={{ color: 'var(--option-red)' }}>{`逾期 ${days} 天`}</small> : null}
            </div></TableCell>
            <TableCell><StatusBadge color={statusColor(contract.status)}>{contract.status}</StatusBadge></TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>}
    {pageCount > 1 ? <Stack direction="row" gap="small" align="center" wrap>
      <Button variant="outline" disabled={page === 0} onClick={() => setPageIndex(page - 1)}>上一页</Button>
      <Typography.Caption>{`第 ${page + 1} / ${pageCount} 页`}</Typography.Caption>
      <Button variant="outline" disabled={page === pageCount - 1} onClick={() => setPageIndex(page + 1)}>下一页</Button>
    </Stack> : null}
  </Stack>;
}

export function ContractPaymentView({ value, busy, onReload, recordLink, navigationError, showHeader = true, showSummary = true }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const form = useForm({ schema: Forms.schema({ query: Forms.string().label('搜索合同或项目').max(100) }),
    initialValues: { query: '' } });
  const hasData = value.contractCount > 0;
  const overdue = value.contracts.filter(contract => contract.status === '已逾期').length;
  const collecting = value.contracts.filter(contract => contract.status === '回款中').length;
  return <Stack gap="large">
    {showHeader ? <Stack direction="row" gap="small" align="center" justify="between">
      <Stack direction="row" gap="small" align="center" wrap>
        <Typography.Title variant="large" level={2}>合同与回款</Typography.Title>
        <StatusBadge color={!hasData ? 'grey' : value.risk === 'overdue' ? 'red'
          : value.risk === 'attention' ? 'yellow' : 'green'}>
          {!hasData ? value.dataVisibility === 'not-visible' ? '暂无可见数据' : '暂无数据' : value.riskLabel}
        </StatusBadge>
      </Stack>
      <Button variant="ghost" icon="refresh-cw" iconOnly label="刷新合同与回款" pending={busy} onClick={onReload} />
    </Stack> : null}
    {showSummary&&<Grid maxColumns={4} minColumnWidth="small" gap="large" style={{ padding: 20,
      borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)', borderRadius: 12 }}>
      <Metric title="合同金额" amount={value.contractAmount} currency={value.currencyCode}
        hint={`${value.contractCount} 份应收合同 · ${value.projectCount} 个项目`} />
      <Metric title="已开票" amount={value.invoicedAmount} currency={value.currencyCode}
        hint={`开票率 ${ratio(value.invoicedAmount, value.contractAmount)}%`} />
      <Metric title="已回款" amount={value.receivedAmount} currency={value.currencyCode}
        hint={`回款率 ${ratio(value.receivedAmount, value.contractAmount)}%`} />
      <Metric title="待回款" amount={value.outstandingAmount} currency={value.currencyCode}
        warning={value.overdueAmount > 0} hint={value.overdueAmount > 0
          ? `其中逾期 ${money(value.overdueAmount, value.currencyCode)}` : `下次计划 ${value.nextCollectionDate}`} />
    </Grid>}
    {navigationError ? <Banner tone="error" title="无法打开企企单据">{navigationError}</Banner> : null}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{showSummary?'合同履约与回款计划':'合同清单'}</h3>
        <span style={{ color: 'var(--muted-foreground)', fontSize: 12 }}>{`数据日期 ${value.asOfDate} · 共 ${value.contractCount} 份应收合同`}</span>
      </div>
      {!hasData ? <EmptyState title="当前没有可展示的合同与回款"
        description={value.dataVisibility === 'not-visible'
          ? '当前企企人员的数据权限范围内没有可见数据。' : '当前客户暂无合同与回款数据。'} />
        : <form.Form onSubmit={() => {}}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <Stack direction="row" gap="extraSmall" wrap>
              <Button variant={filter === 'all' ? 'secondary' : 'ghost'} onClick={() => setFilter('all')}>{`全部 ${value.contracts.length}`}</Button>
              <Button variant={filter === 'overdue' ? 'secondary' : 'ghost'} onClick={() => setFilter('overdue')}>{`已逾期 ${overdue}`}</Button>
              <Button variant={filter === 'collecting' ? 'secondary' : 'ghost'} onClick={() => setFilter('collecting')}>{`回款中 ${collecting}`}</Button>
            </Stack>
            <div style={{ width: 260, maxWidth: '100%' }}>
              <form.TextInput name="query" placeholder="合同编号、名称或项目" />
            </div>
          </div>
          <form.WithState selection={{ values: ['query'] }}>{state => <ContractTable
            key={`${filter}:${state.values.query ?? ''}`} value={value} keyword={state.values.query ?? ''} filter={filter} recordLink={recordLink} />}</form.WithState>
        </form.Form>}
    </div>
  </Stack>;
}
