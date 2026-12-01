import React from 'react';
import type { RecordComponentProps } from '@77-zhike/app-sdk/client';
import { StatusBadge, Widget } from '@77-zhike/app-sdk/ui';
import { useCustomerBusinessSummary, type BusinessSummary } from './customer-business-summary.js';

type BusinessWidgetKind = 'contract' | 'invoice' | 'payment';

const compactMoney = (value: number, currency: string) => new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency,
  notation: Math.abs(value) >= 10000 ? 'compact' : 'standard',
  minimumFractionDigits: 0,
  maximumFractionDigits: Math.abs(value) >= 10000 ? 1 : 0,
}).format(value);

const ratio = (value: number, total: number) => total > 0
  ? Math.max(0, Math.min(100, Math.floor(value / total * 100))) : 0;

function widgetCopy(kind: BusinessWidgetKind, summary: BusinessSummary) {
  const hasData = summary.contractCount > 0;
  const emptyBadge = summary.dataVisibility === 'not-visible' ? '暂无可见数据' : '暂无数据';
  if (kind === 'contract') {
    return {
      title: '合同规模',
      primary: compactMoney(summary.contractAmount, summary.currencyCode),
      secondary: `${summary.projectCount} 个项目 · ${summary.contractCount} 份合同`,
      badge: hasData ? summary.riskLabel : emptyBadge,
      color: !hasData ? 'grey' as const : summary.risk === 'overdue' ? 'red' as const
        : summary.risk === 'attention' ? 'yellow' as const : 'green' as const,
    };
  }
  if (kind === 'invoice') {
    const invoiceRate = ratio(summary.invoicedAmount, summary.contractAmount);
    return {
      title: '开票进度',
      primary: compactMoney(summary.invoicedAmount, summary.currencyCode),
      secondary: `合同 ${compactMoney(summary.contractAmount, summary.currencyCode)} · 开票率 ${invoiceRate}%`,
      badge: !hasData ? emptyBadge
        : summary.contractAmount > 0 && invoiceRate >= 100 ? '已开齐' : invoiceRate > 0 ? '开票中' : '待开票',
      color: !hasData ? 'grey' as const
        : summary.contractAmount > 0 && invoiceRate >= 100 ? 'green' as const : 'yellow' as const,
    };
  }

  const receiptRate = ratio(summary.receivedAmount, summary.contractAmount);
  return {
    title: '回款进度',
    primary: compactMoney(summary.receivedAmount, summary.currencyCode),
    secondary: `待回款 ${compactMoney(summary.outstandingAmount, summary.currencyCode)} · 回款率 ${receiptRate}%`,
    badge: !hasData ? emptyBadge : summary.overdueAmount > 0
      ? `逾期 ${compactMoney(summary.overdueAmount, summary.currencyCode)}`
      : summary.outstandingAmount === 0 ? '已结清' : '回款中',
    color: !hasData ? 'grey' as const : summary.overdueAmount > 0 ? 'red' as const
      : summary.outstandingAmount === 0 ? 'green' as const : 'yellow' as const,
  };
}

function CustomerBusinessWidget({ kind, object, recordId }: RecordComponentProps & {
  kind: BusinessWidgetKind;
}) {
  const { state, reload } = useCustomerBusinessSummary(object, recordId);
  const loading = state.status === 'loading';
  const copy = state.status === 'ready' ? widgetCopy(kind, state.value) : {
    title: kind === 'contract' ? '合同规模' : kind === 'invoice' ? '开票进度' : '回款进度',
    primary: loading ? '正在读取企企业务数据' : '读取失败',
    secondary: state.status === 'error' ? `${state.message} 点击重试` : '客户经营事实',
    badge: loading ? '读取中' : '需处理',
    color: loading ? 'blue' as const : 'red' as const,
  };
  // 刷新保持卡片节点，避免正在执行的受控回调随 Loading 组件替换而失效。
  return <Widget.TextWidget onTrigger={() => { if (!loading) void reload(); }}>
    <Widget.Title>{copy.title}</Widget.Title>
    <Widget.Text.Primary>{copy.primary}</Widget.Text.Primary>
    <Widget.Text.Secondary>{copy.secondary}</Widget.Text.Secondary>
    <Widget.Decoration><StatusBadge color={copy.color}>{copy.badge}</StatusBadge></Widget.Decoration>
  </Widget.TextWidget>;
}

export function ContractOverviewWidget(props: RecordComponentProps) {
  return <CustomerBusinessWidget {...props} kind="contract" />;
}

export function InvoiceOverviewWidget(props: RecordComponentProps) {
  return <CustomerBusinessWidget {...props} kind="invoice" />;
}

export function PaymentOverviewWidget(props: RecordComponentProps) {
  return <CustomerBusinessWidget {...props} kind="payment" />;
}
