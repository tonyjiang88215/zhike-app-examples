import React from 'react';
import { Destinations } from '@77-zhike/app-sdk/client';
import { Link, Icon } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import { TaskButton, SourceButton, type OpenPanel } from './records.js';
import { MobileMore } from './MobilePresentation.js';
import { recordDisplayText, dateLabel, money, tasks } from './view-model.js';
/** 分字符串直接拆小数，展示不经过浮点金额运算。 */
export function quoteAmount(cents: string, currency: string) {
  const padded = cents.padStart(3, '0'), integer = padded.slice(0, -2).replace(/^0+(?=\d)/, '');
  return (currency === 'CNY' ? '¥' : '$') + integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + padded.slice(-2);
}
export function CurrentEvidence({ customer: c, text, refs, open }: { customer: OperatingDossier; text: string; refs: string[]; open: OpenPanel }) {
  return refs.length ? <SourceButton open={open} panel={{ kind: 'fact', customer: c, title: text, refs }}>查看依据</SourceButton> : null;
}
export function Ongoing({ customer: c, open }: { customer: OperatingDossier; open: OpenPanel }) {
  if (!['ready', 'partial'].includes(c.truth.status) || !c.truth.ongoingStates.length) return null;
  return <section className="operating-block"><div className="manager-section-head"><h2>持续关注的事项</h2><span className="manager-meta">业务事实中的持续状态</span></div><MobileMore key={c.id} initial={2} label="事项">{c.truth.ongoingStates.map((s, i) => <article className="operating-state" key={i}><p>{s.text}</p><CurrentEvidence customer={c} text={s.text} refs={s.evidenceRefs} open={open} /></article>)}</MobileMore></section>;
}
export function Opportunities({ customer: c }: { customer: OperatingDossier }) {
  const opportunities = c.opportunities ?? [];
  return <section className="operating-block"><div className="manager-section-head"><h2>正在推进的合作</h2><Link destination={Destinations.record({ object: 'accounts', recordId: c.id })}>客户的全部商机 <Icon name="arrow-up-right" /></Link></div>
    {c.contextLoading ? <p className="manager-meta">正在读取关联商机…</p> : c.opportunityStatus !== 'ready' ? <p className="availability">商机资料未能完整读取，请核对访问范围后刷新。</p> : !opportunities.length ? <p className="manager-meta">当前没有可读的关联商机。</p> : <div className="operating-opportunities"><MobileMore key={c.id} initial={1} label="合作">{opportunities.map(o => <article key={o.id}><header><div><span className="operating-kicker">{o.stage ?? '阶段未提供'}</span><h3>{o.name}</h3></div><strong>{money(o.amount)}</strong></header><p className="manager-meta">预计关单 {dateLabel(o.closeDate)}</p>{o.description && <p className="operating-excerpt">{o.description}</p>}
      <div className="operating-quotes"><div className="manager-section-head"><h4>报价进展</h4><span className="manager-meta">当前成员的保存版本</span></div>{c.quoteStatus !== 'ready' ? <p className="manager-meta">{c.quoteStatus === 'not-configured' ? '尚未接入可读报价摘要，请进入商机查看报价搭档。' : '报价摘要未能读取，请进入商机核对。'}</p> : !o.quotes.length ? <p className="manager-meta">尚无当前成员保存的报价版本，可从商机的更多动作新建报价。</p> : <>{o.quotes.slice(0, 3).map(q => <div className="operating-quote" key={q.id}><div><Link destination={Destinations.record({ object: q.objectSlug, recordId: q.id })}>{q.title}</Link><span className="manager-meta">{q.state === 'ready' ? '已保存' : '保存未完成'} · {dateLabel(q.savedAt)} · 有效至 {dateLabel(q.validUntil)}</span></div><strong>{quoteAmount(q.totalCents, q.currency)}</strong></div>)}{o.quotes.length > 3 && <p className="manager-meta">另有 {o.quotes.length - 3} 个版本，可在商机报价单中查看。</p>}<p className="manager-meta">保存版本不代表已发送或客户接受。</p></>}</div>
      <footer><Link destination={Destinations.record({ object: 'opportunities', recordId: o.id })}>进入商机，使用报价搭档 <Icon name="arrow-up-right" /></Link></footer></article>)}</MobileMore></div>}
  </section>;
}
export function Arrangements({ customer: c, open }: { customer: OperatingDossier; open: OpenPanel }) {
  const scheduled = tasks(c);
  return <section className="operating-block"><div className="manager-section-head"><h2>下一步执行</h2><span className="manager-meta">{scheduled.length} 项未完成任务 · 按截止日期</span></div>{c.sourceStates.task !== 'ready' ? <p className="availability">任务来源未能完整读取，请核对后刷新。</p> : scheduled.length ? <MobileMore key={c.id} initial={1} label="任务">{scheduled.map(t => <article className="operating-task" key={t.id}><Icon name="circle-check" /><div><TaskButton customer={c} event={t} open={open} />{t.body && <p className="operating-excerpt">{recordDisplayText(t.body)}</p>}</div></article>)}</MobileMore> : <p className="manager-meta">当前没有可读的未完成任务。</p>}</section>;
}
