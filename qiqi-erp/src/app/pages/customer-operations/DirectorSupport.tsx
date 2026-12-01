import React, { useState } from 'react';
import { FilterSelect } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import { currentPremises, directorScopeKey, evidenceEntries, valueState, type DirectorEntry, type DirectorScope } from '../../../shared/director-records.js';
import { cooperationsFor } from './lifecycle-model.js';
import { cooperationScope, latestArrangement, resolveDirectorCooperation } from './director-model.js';
import { useDirectorCustomer, type DirectorCache, type DirectorCustomerData } from './useDirectorCustomer.js';
import { cooperationMoney } from './CooperationFinance.js';
import { dateLabel } from './view-model.js';
export function DirectorSupport({ scope, customers, cache, entries, accept, enter }: { scope: DirectorScope | null; customers: OperatingDossier[]; cache: DirectorCache; entries: DirectorEntry[]; accept: (v: DirectorCustomerData) => void; enter: (s: DirectorScope) => void }) {
  const [left, setLeft] = useState<DirectorScope | null>(scope ?? (customers[0] ? { recordId: customers[0].id, cooperation: null } : null));
  const [right, setRight] = useState<DirectorScope | null>(null);
  const l = useDirectorCustomer(left?.recordId ?? null, cache, accept), r = useDirectorCustomer(right?.recordId ?? null, cache, accept);
  const columns = [{ scope: left, set: setLeft, read: l }, { scope: right, set: setRight, read: r }];
  const items = columns.map(c => c.read.data && c.scope ? resolveDirectorCooperation(c.read.data.customer, c.read.data.projects, c.scope) : null);
  const values = columns.map(c => c.scope ? currentPremises(entries, c.scope, c.read.data?.nativeFields?.values) : {});
  const latest = columns.map(c => c.scope ? latestArrangement(entries, c.scope) : undefined);
  const evidence = columns.map(c => valueState(c.scope ? evidenceEntries(entries, c.scope).map(e => e.data) : []));
  const dimensions = [
    { title: '要取得的客户结果', text: (i: number) => evidence[i]!.standard?.text || '共同成功标准尚未确认', detail: (i: number) => evidence[i]!.standard ? `${evidence[i]!.standard!.who} · ${dateLabel(evidence[i]!.standard!.date)} · ${evidence[i]!.standard!.period}` : '不以合同规模或节点状态代替结果' },
    { title: '客户实际所得、质量与体验', text: (i: number) => [evidence[i]!.result, evidence[i]!.quality, evidence[i]!.experience].map((v, index) => `${['实际成果', '专业质量', '服务体验'][index]}：${v?.text ?? '尚无本项核对记录'}`).join('\n'), detail: (i: number) => [evidence[i]!.result, evidence[i]!.quality, evidence[i]!.experience].filter(Boolean).map(v => `${v!.status === 'confirmed' ? '已记录客户认可' : '观察仍需核对'} · ${v!.period} · ${v!.who} · ${v!.date} · ${v!.evidence}`).join('；') || '观察与认可分开；各自保留人、范围和依据' },
    { title: '当前请求的范围', text: (i: number) => values[i]!.support || '剩余范围与专业支持请求尚待明确', detail: () => '请求不代表资源已可用' },
    { title: '专业角色与时间窗', text: (i: number) => values[i]!.support_timing || '所需角色、时间窗及容量核验尚未提供', detail: () => '已发生工时不是组织剩余专业容量' },
    { title: '已有决定与支持上限', text: (i: number) => latest[i]?.data.support || '尚未留下本项支持决定', detail: (i: number) => latest[i] ? `${latest[i]!.author} · ${dateLabel(latest[i]!.savedAt)}` : '本次需要经理作出可回看的安排' },
    { title: '继续承担的义务与例外', text: (i: number) => latest[i]?.data.exceptions || '既有义务及总体安排的例外尚未明确', detail: () => '暂缓新增投入不自动解除既有义务' },
    { title: '再次判断的条件', text: (i: number) => latest[i]?.data.next || values[i]!.conditions || '下一次应取得的依据尚需核对', detail: (i: number) => latest[i] ? `我方计划复查 ${dateLabel(latest[i]!.data.due)}` : '不是客户已约定日期' },
    { title: '本项已覆盖投入参照', text: (i: number) => items[i] ? cooperationMoney(items[i]!.project?.dynamicCost, items[i]!.currency) : '先选实际合作', detail: () => '按本项来源与币种；不补完整利润或空闲容量' },
  ];
  return <><div className="director-page-heading"><div><h1>这次支持，怎样取舍</h1><p>先看必须兑现的义务，再对照本次请求、已有决定与实际支持条件。</p></div></div><div className="director-support-selectors">{columns.map((c, index) => <section key={index}><h2>{index === 0 ? '当前合作' : '对照合作'}</h2><FilterSelect label={index === 0 ? '当前客户' : '对照客户'} value={c.scope?.recordId ?? '__none__'} onValueChange={id => c.set(id !== '__none__' ? { recordId: id, cooperation: null } : null)} options={[{ value: '__none__', label: '选择一位客户' }, ...customers.map(c => ({ value: c.id, label: c.name }))]} />{c.read.data && <FilterSelect label={index === 0 ? '当前单项合作' : '对照单项合作'} value={items[index]?.key ?? '__none__'} onValueChange={key => { const item = cooperationsFor(c.read.data!.customer, c.read.data!.projects).find(i => i.key === key); c.set(item ? cooperationScope(item) : { recordId: c.read.data!.customer.id, cooperation: null }); }} options={[{ value: '__none__', label: '选择实际合作' }, ...cooperationsFor(c.read.data.customer, c.read.data.projects).map(i => ({ value: i.key, label: i.title, disabled: columns[1 - index]?.scope ? directorScopeKey(cooperationScope(i)) === directorScopeKey(columns[1 - index]?.scope!) : false }))]} />}{c.read.error && <p className="director-warning">{c.read.error}<Button variant="outline" onClick={c.read.retry}>重试</Button></p>}{c.scope && !c.read.data && !c.read.error && <p role="status">正在读取所选客户的实际合作…</p>}</section>)}</div><div className="director-support-headings"><span>经营取舍的依据</span>{columns.map((c, i) => <div key={i}><h2>{c.read.data?.customer.name ?? '请选择客户'}</h2><p>{items[i]?.title ?? '选择明确归属的单项合作'}</p></div>)}</div><div className="director-support-comparison">{dimensions.map(d => <section key={d.title}><h3>{d.title}</h3>{columns.map((c, i) => <div key={i}><small className="director-mobile-compare-name">{c.read.data?.customer.name ?? '未选择客户'} · {items[i]?.title ?? '合作尚未选择'}</small><p>{items[i] ? d.text(i) : '选择一项实际合作后联看本项依据。'}</p><small>{d.detail(i)}</small></div>)}</section>)}</div><div className="director-support-actions">{columns.map((c, i) => <Button key={i} disabled={!items[i]} onClick={() => { if (items[i]) enter(cooperationScope(items[i]!)); }}>进入{c.read.data?.customer.name ?? '该客户'}作判断<Icon name="arrow-right" /></Button>)}</div><p className="director-meta">对照帮助经理决定，不自动承诺排期或根据合同金额分配资源。</p></>;
}
