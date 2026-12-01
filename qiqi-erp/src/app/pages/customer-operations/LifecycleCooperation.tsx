import React, { useEffect, useRef, useState } from 'react';
import { Destinations } from '@77-zhike/app-sdk/client';
import { useForm, type OptionsProvider } from '@77-zhike/app-sdk/forms';
import { Button, Icon, Link } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import { questions, cooperationEvents, type Cooperation, type ManagementRole } from './lifecycle-model.js';
import { dateLabel, money, recordDisplayText } from './view-model.js';
import { SourceButton, Facts, type OpenPanel } from './records.js';
import { quoteAmount } from './OperatingFlow.js';
import { CooperationFinance, cooperationMoney } from './CooperationFinance.js';

function SelectionMirror({ value, selected, select }: { value: string; selected: string; select: (key: string) => void }) {
  const callback = useRef(select); callback.current = select;
  useEffect(() => { if (value && value !== selected) callback.current(value); }, [value, selected]);
  return null;
}

function CooperationChooser({ items, selected, select }: { items: Cooperation[]; selected: string; select: (key: string) => void }) {
  const form = useForm({ schema: { fields: { cooperation: { type: 'string', label: '当前合作' } } }, initialValues: { cooperation: selected } });
  const option = (item: Cooperation) => ({ value: item.key, label: item.title.slice(0, 200), description: item.ref.kind === 'project' ? '既有项目' : '关联商机' });
  const options: OptionsProvider = {
    async search({ query, cursor }) {
      const offset = cursor === undefined ? 0 : Number(cursor);
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('cooperation_cursor_invalid');
      const found = items.filter(item => `${item.title} ${item.project?.projectCode ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      return { items: found.slice(offset, offset + 100).map(option), nextCursor: offset + 100 < found.length ? String(offset + 100) : null };
    },
    async getOption(value) { const item = items.find(item => item.key === value); return item ? option(item) : null; },
  };
  return <form.Form onSubmit={() => ({ ok: true })}><form.Combobox name="cooperation" options={options} placeholder="选择本次合作" /><form.WithState selection={{ values: ['cooperation'] }}>{state => <SelectionMirror value={state.values.cooperation} selected={selected} select={select} />}</form.WithState></form.Form>;
}

export function CooperationSelector({ items, selected, select }: { items: Cooperation[]; selected: Cooperation | null; select: (key: string) => void }) {
  return <><div className="lifecycle-cooperation-rail desktop-only" aria-label="逐项合作选择">{items.map(item => <Button key={item.key} variant="ghost" className={selected?.key === item.key ? 'selected' : ''} onClick={() => select(item.key)}><span className="lifecycle-cooperation-type">{item.ref.kind === 'project' ? '既有项目' : '商机'}</span><strong>{item.title}</strong><span>{item.status ?? '状态未提供'} · {cooperationMoney(item.amount, item.currency)}</span></Button>)}</div><div className="mobile-only lifecycle-cooperation-select"><CooperationChooser key={selected?.key ?? 'unselected'} items={items} selected={selected?.key ?? ''} select={select} /></div></>;
}

export function CooperationBasis({ customer, item, open }: { customer: OperatingDossier; item: Cooperation; open: OpenPanel }) {
  const records = cooperationEvents(customer, item);
  return <div className="lifecycle-cooperation-basis"><h3>本项合作的依据</h3>{item.project ? <><dl className="lifecycle-basis-values"><div><dt>项目编码</dt><dd>{item.project.projectCode ?? '未提供'}</dd></div><div><dt>来源状态</dt><dd>{item.status ?? '未提供'}</dd></div><div><dt>项目合同金额</dt><dd>{cooperationMoney(item.amount, item.currency)}</dd></div><div><dt>来源负责人</dt><dd>{item.project.ownerUser ?? '未提供'}</dd></div><div><dt>计划日期</dt><dd>{dateLabel(item.project.plannedStart)} — {dateLabel(item.project.plannedEnd)}</dd></div><div><dt>快照日期</dt><dd>{item.project.snapshotDate ?? '未提供'}</dd></div></dl><p className="manager-meta">合同范围、验收约定与客户成果仍需核验；项目状态不替代客户认可。</p></> : item.opportunity ? <><p>{item.opportunity.description ? recordDisplayText(item.opportunity.description) : '商机尚未提供范围说明。'}</p><dl className="lifecycle-basis-values"><div><dt>商机阶段</dt><dd>{item.status ?? '未提供'}</dd></div><div><dt>内部预计</dt><dd>{cooperationMoney(item.amount, item.currency)}</dd></div><div><dt>内部计划关单</dt><dd>{dateLabel(item.opportunity.closeDate)}</dd></div></dl><Link destination={Destinations.record({ object: 'opportunities', recordId: item.ref.recordId })}>查看本项商机与报价 <Icon name="arrow-up-right" /></Link><details className="lifecycle-quotes"><summary>报价与承诺核对</summary>{customer.quoteStatus !== 'ready' ? <p className="manager-meta">请在本项商机核对可读报价。</p> : item.opportunity.quotes.length ? <>{item.opportunity.quotes.slice(0, 3).map(quote => <div key={quote.id}><Link destination={Destinations.record({ object: quote.objectSlug, recordId: quote.id })}>{quote.title}</Link><span>{quoteAmount(quote.totalCents, quote.currency)} · {quote.state === 'ready' ? '已保存' : '保存未完成'}</span></div>)}<p className="manager-meta">当前成员保存的版本；是否发送、客户是否接受分别核对。</p></> : <p className="manager-meta">当前成员尚无可读保存版本；可从商机新建报价。</p>}</details></> : null}
    <CooperationFinance key={item.key} item={item} />{records.scoped.length > 0 && <details><summary>明确关联本项的记录 · {records.scoped.length}</summary>{records.scoped.slice(0, 10).map(event => <div className="lifecycle-related-record" key={event.kind + event.id}><strong>{recordDisplayText(event.title)}</strong><span>{dateLabel(event.date)}</span><SourceButton open={open} panel={{ kind: 'event', customer, event }}>查看记录</SourceButton></div>)}</details>}
  </div>;
}

export function CustomerBackground({ customer, snapshot, open }: { customer: OperatingDossier; snapshot?: ErpCustomerSnapshot; open: OpenPanel }) {
  return <details className="lifecycle-customer-background"><summary>客户整体背景 <span>不替代本项合作依据</span></summary><div><dl className="lifecycle-background-values"><div><dt>客户合同规模</dt><dd>{money(snapshot?.contractGross)}</dd></div><div><dt>{snapshot?.amountBasis === 'contract-outstanding' ? '客户合同待回款' : '客户应收余额'}</dt><dd>{money(snapshot?.outstanding)}</dd></div><div><dt>来源项目数量</dt><dd>{snapshot?.projectCount == null ? '未覆盖' : `${snapshot.projectCount} 个`}</dd></div></dl><SourceButton open={open} panel={{ kind: 'erp', customer, snapshot }}>查看经营口径</SourceButton><Facts customer={customer} open={open} limit={5} /><p className="manager-meta">客户级事实与记录尚未明确归属本项合作，不能据此判断本项目成果。</p>{customer.events.filter(event => event.kind !== 'task' && !event.relatedRecords?.some(ref => ref.objectSlug === 'opportunities')).slice(0, 4).map(event => <div className="lifecycle-related-record" key={event.kind + event.id}><strong>{recordDisplayText(event.title)}</strong><SourceButton open={open} panel={{ kind: 'event', customer, event }}>查看客户背景</SourceButton></div>)}</div></details>;
}

export function LifecycleCooperation({ customer, item, role, open, review, snapshot }: { customer: OperatingDossier; item: Cooperation; role: ManagementRole; open: OpenPanel; review: () => void; snapshot?: ErpCustomerSnapshot }) {
  const [question, setQuestion] = useState(0);
  const prompts = role === 'sales' ? ['客户要改变什么，怎样才值得投入？', '范围、价格与例外是否理解一致？', '已有承诺能否兑现，再谈新增合作？', '客户认可哪些成果，购买条件还缺什么？', '下一次投入需要什么依据与支持？'] : ['客户要达成什么结果，如何共同核验？', '原承诺、成功标准与验收边界是否一致？', '服务是否在使用，哪些阻碍需要协调？', '交付、客户认可与业务成果分别有什么依据？', '既有成果如何连接后续合作？'];
  return <div className="lifecycle-cooperation"><div className="lifecycle-section-heading"><div><h2>{item.title}</h2><p>{item.ref.kind === 'project' ? '既有项目' : '关联商机'} · {item.status ?? '状态待核实'}</p></div><Button onClick={review}>复盘这项合作 <Icon name="arrow-right" /></Button></div><div className="lifecycle-attention-track" role="group" aria-label="合作经营关注点">{questions.map((title, index) => <Button key={title} variant="ghost" className={index === question ? 'selected' : ''} onClick={() => setQuestion(index)}><span className="lifecycle-track-node" />{title}</Button>)}</div><section className="lifecycle-question"><h3>{prompts[question]}</h3><p>{question === 0 && item.opportunity?.description ? recordDisplayText(item.opportunity.description) : '将已知依据、经理判断和需要与客户核对的事项分别记录。当前关注点不代表合作已处于这个阶段。'}</p><Button variant="link" onClick={review}>对照依据，记录本次判断</Button></section><div className="lifecycle-cooperation-columns"><CooperationBasis customer={customer} item={item} open={open} /><section className="lifecycle-next-dialogue"><Icon name="messages-square" /><h3>下一次安排与共同约定</h3><p>{item.opportunity?.closeDate ? `内部计划关单：${dateLabel(item.opportunity.closeDate)}。` : item.project?.plannedEnd ? `来源计划截止：${dateLabel(item.project.plannedEnd)}。` : '来源未提供下一次共同约定。'} 双方负责人、成果及客户是否接受仍需核实。</p><Link destination={Destinations.record({ object: 'accounts', recordId: customer.id })}>在客户资料补充里程碑与交接</Link><div className="lifecycle-handoff"><h3>销售与客户成功共用合作背景</h3><p>客户目标、已承诺范围、尚未确认的条件与下一次安排。</p><Button variant="outline" onClick={review}>准备本项合作复盘</Button></div></section></div><CustomerBackground customer={customer} snapshot={snapshot} open={open} /></div>;
}
