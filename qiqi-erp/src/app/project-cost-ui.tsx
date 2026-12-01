import React from 'react';
import type { RecordComponentProps } from '@77-zhike/app-sdk/client';
import { StatusBadge, Widget } from '@77-zhike/app-sdk/ui';
import { businessFeedback } from './business-feedback.js';
import { preprojectFeedback } from './preproject-feedback.js';
import { readProjectCostSnapshot, subscribeProjectCostSnapshot, type ProjectCostSnapshot } from './project-cost-query.js';

export const expenseMoney = (value: number, currency: string) => new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency, maximumFractionDigits: 2,
}).format(value);
export function projectCostFeedback(error: unknown) {
  const code = error instanceof Error ? error.message : (error as { code?: string } | null)?.code ?? '';
  if (code.includes('project_cost_')) return '报销明细不完整或字段口径异常，未显示部分合计。请重新读取，仍失败时联系管理员检查 App 日志。';
  return code.startsWith('preproject_') ? preprojectFeedback(error) : businessFeedback(error);
}
export function useProjectCost({ object, recordId }: RecordComponentProps) {
  const [value, setValue] = React.useState<ProjectCostSnapshot | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(true);
  const request = React.useRef(0);
  const load = async (forceRefresh = false) => {
    const id = ++request.current;
    setBusy(true); setError('');
    try {
      const result = await readProjectCostSnapshot({ object, recordId, forceRefresh });
      if (request.current === id) setValue(result);
    } catch (failure) { if (request.current === id) { setError(projectCostFeedback(failure)); setValue(null); } }
    finally { if (request.current === id) setBusy(false); }
  };
  React.useEffect(() => {
    const unsubscribe = subscribeProjectCostSnapshot({ object, recordId }, update => {
      request.current += 1;
      if ('value' in update) { setValue(update.value); setError(''); }
      else { setValue(null); setError(projectCostFeedback(update.error)); }
      setBusy(false);
    });
    setValue(null); void load();
    return () => { request.current += 1; unsubscribe(); };
  }, [object, recordId]);
  return { value, error, busy, load };
}
function ProjectWidget(props: RecordComponentProps & { kind: 'status' | 'cost' }) {
  const { value, error, busy, load } = useProjectCost(props);
  const title = props.kind === 'status' ? '立项状态' : '报销成本';
  if (busy) return <Widget.Loading />;
  if (error || !value) return <Widget.TextWidget onTrigger={() => load(true)}>
    <Widget.Title>{title}</Widget.Title><Widget.Text.Primary>读取失败</Widget.Text.Primary>
    <Widget.Text.Secondary>{`${error} 点击重试`}</Widget.Text.Secondary>
    <Widget.Decoration><StatusBadge color="red">需处理</StatusBadge></Widget.Decoration>
  </Widget.TextWidget>;
  const project = value.project;
  const cost = value.totals.length === 1 ? value.totals[0] : null;
  const status = project ? project.billStatus === 'BillStatus.draft' ? '草稿'
    : project.billStatus === 'BillStatus.effective' ? '已生效'
      : project.billStatus === 'BillStatus.submitted' ? '已提交' : '后续流程中' : '未预立项';
  return <Widget.TextWidget onTrigger={() => load(true)}>
    <Widget.Title>{title}</Widget.Title>
    <Widget.Text.Primary>{props.kind === 'status'
      ? project ? project.documentKind === 'preproject' ? '已预立项' : '已关联项目' : '未预立项'
      : !project ? '—' : cost ? expenseMoney(cost.effectiveAmount, cost.currencyCode)
        : value.totals.length > 1 ? '多币种' : '0'}</Widget.Text.Primary>
    <Widget.Text.Secondary>{props.kind === 'status'
      ? project ? `${project.code} · ${status}` : '点击更多操作中的「预立项」创建草稿'
      : !project ? '关联项目后读取报销成本' : cost ? `待生效 ${expenseMoney(cost.pendingAmount, cost.currencyCode)} · ${value.documentCount} 张报销单`
        : value.totals.length > 1 ? '按币种分别统计，详见费用分类' : '暂无可见的已生效或待生效报销'}</Widget.Text.Secondary>
    <Widget.Decoration><StatusBadge color={props.kind === 'status'
      ? project ? 'green' : 'grey' : cost?.pendingAmount ? 'yellow' : 'grey'}>
      {props.kind === 'status' ? status : cost?.pendingAmount ? '有待生效' : '已生效口径'}</StatusBadge></Widget.Decoration>
  </Widget.TextWidget>;
}
export function ProjectStatusWidget(props: RecordComponentProps) { return <ProjectWidget {...props} kind="status" />; }
export function ProjectExpenseWidget(props: RecordComponentProps) { return <ProjectWidget {...props} kind="cost" />; }
