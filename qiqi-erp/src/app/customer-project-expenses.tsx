import React, { useEffect, useState } from 'react';
import { Button } from './native-ui.js';
import type { ContractRecordLink } from './contract-payment-view.js';
import { businessMoney } from './customer-business-presentation.js';
import readExpenses from '../server/functions/read-customer-project-expenses.server';

type Snapshot = Awaited<ReturnType<typeof readExpenses>>;
type State = { recordId: string; status: 'loading' } | { recordId: string; status: 'error' }
  | { recordId: string; status: 'ready'; value: Snapshot };
type Props = { recordId: string; recordLink: (input: ContractRecordLink, native?: boolean) => React.JSX.Element };

export function CustomerProjectExpenses({ recordId, recordLink }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ recordId, status: 'loading' });
  useEffect(() => {
    let active = true; setState({ recordId, status: 'loading' });
    void readExpenses({ object: 'accounts', recordId }).then(value => {
      if (!active) return;
      setState(value.recordId === recordId ? { recordId, status: 'ready', value } : { recordId, status: 'error' });
    }, () => { if (active) setState({ recordId, status: 'error' }); });
    return () => { active = false; };
  }, [recordId, attempt]);
  const current = state.recordId === recordId ? state : { recordId, status: 'loading' as const };
  return <section className="business-visual-panel"><header><div><h3>关联项目报销 · 实际投入来源</h3>
    <p>当前人员可见 · 原币含税 · 全部期间；已生效与待生效分别呈现。</p></div><span className="business-coverage-label">部分成本</span></header>
    {current.status === 'loading' ? <p role="status">正在读取当前客户关联项目的报销…</p>
      : current.status === 'error' ? <div role="alert"><p>项目报销未能完整读取，请核对当前人员权限后重试。</p><Button variant="outline" onClick={() => setAttempt(n => n + 1)}>重新读取项目报销</Button></div>
        : current.value.status === 'not-visible' ? <p role="status">当前人员没有可见的客户数据，未读取关联项目费用。</p>
          : !current.value.projects.length ? <p className="business-scope-note">当前应收合同没有可用于读取报销的项目关联；不能据此确认客户成本为零。</p>
            : <div className="business-expense-projects">{current.value.projects.map(project => <article key={project.id}>
              <header><strong>{project.label ? recordLink({ objectType: 'Project', objectId: project.id,
                billTypeId: project.billTypeId, label: project.label }, true) : '-'}</strong><span className="business-coverage-label">{project.documentCount} 张可见报销单</span></header>
              {!project.totals.length ? <p className="business-scope-note">暂无已生效或待生效的可见项目报销，不代表没有其他投入。</p>
                : project.totals.map(total => {
                  const categories = project.categories.filter(c => c.currencyCode === total.currencyCode)
                    .sort((a, b) => Math.abs(b.effectiveAmount) - Math.abs(a.effectiveAmount));
                  const maximum = Math.max(1, ...categories.map(c => Math.abs(c.effectiveAmount)));
                  return <div key={total.currencyCode} className="business-expense-currency"><div className="business-cash-totals">
                    <div><span>已生效项目报销 · {total.currencyCode}</span><strong>{businessMoney(total.effectiveAmount, total.currencyCode)}</strong></div>
                    <div><span>待生效报销</span><strong>{businessMoney(total.pendingAmount, total.currencyCode)}</strong></div>
                  </div><div aria-label={`${total.currencyCode}已生效报销分类比较`}>{categories.slice(0, 10).map(category => <div className="business-funds-row" key={category.categoryId}>
                    <div className="business-funds-label"><span>{category.categoryName}{category.effectiveAmount < 0 ? ' · 冲销' : ''}</span><strong>{businessMoney(category.effectiveAmount, total.currencyCode)}</strong></div>
                    <div className="business-funds-track" aria-hidden="true"><span className={`business-funds-fill ${category.effectiveAmount < 0 ? 'business-funds-overdue' : 'business-funds-received'}`}
                      style={{ left: 0, width: `${Math.abs(category.effectiveAmount) / maximum * 100}%` }} /></div>
                  </div>)}</div>{categories.length > 10 && <p className="business-scope-note">这里只比较金额最高的 10 类；完整合计包含全部 {categories.length} 类，明细请进入 ERP 项目核对。</p>}</div>;
                })}
              {project.excludedCount > 0 && <p className="business-scope-note">{project.excludedCount} 条草稿、撤回或作废等未计入生效/待生效金额。</p>}
            </article>)}</div>}
    <p className="business-scope-note">按合同关联项目读取报销，未分摊到客户；不含采购、对公报销与工时成本，不等于客户完整成本，也不用于计算客户毛利。</p>
    {current.status === 'ready' && <p className="business-scope-note">实际读取时间：{current.value.asOf}</p>}
  </section>;
}
