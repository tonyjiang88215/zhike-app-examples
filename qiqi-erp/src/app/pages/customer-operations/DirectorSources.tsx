import React, { useEffect, useState } from 'react';
import { Destinations } from '@77-zhike/app-sdk/client';
import { Button, Icon, Link } from '../../native-ui.js';
import readRelationships from '../../../server/functions/read-operating-relationships.server';
import readWorkbench from '../../../server/functions/read-operating-workbench.server';
import { cooperationEvents, type Cooperation } from './lifecycle-model.js';
import { dateLabel, recordDisplayText } from './view-model.js';
import type { DirectorCache, DirectorCustomerData } from './useDirectorCustomer.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { OpenPanel } from './records.js';

export function DirectorRelationships({ data, cache, authority }: { data: DirectorCustomerData; cache: DirectorCache; authority?: string }) {
  const key = 'relationships:' + data.customer.id;
  const [value, setValue] = useState(data.coreOnly ? cache.customers.get(key)?.relationships ?? null : data.relationships), [requested, setRequested] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!requested || value) return;
    let active = true; const epoch = cache.generation; setError('');
    readRelationships({ recordId: data.customer.id }).then(relationships => {
      if (!active || cache.generation !== epoch) return;
      cache.customers.set(key, { ...data, relationships }); setValue(relationships);
    }, () => { if (active && cache.generation === epoch) setError('双方关系未能读取，请重试。'); });
    return () => { active = false; };
  }, [requested, attempt, cache.generation]);
  if (value) return <Relationships data={{ ...data, relationships: value }} authority={authority} />;
  return <section className="director-reading-section"><h2>这次经营对话，请谁参与</h2><p>{authority || '批准、验收和签署作用仍按本项依据核实。'}</p>{error && <p role="alert">{error}</p>}<Button variant="outline" disabled={requested && !error} onClick={() => { setRequested(true); setAttempt(a => a + 1); }}>{requested && !error ? '正在读取双方关系…' : '查看客户联系人与负责人'}</Button></section>;
}

export function DirectorBackground({ data, cache, open, item, auto = false }: { data: DirectorCustomerData; cache: DirectorCache; open: OpenPanel; item?: Cooperation; auto?: boolean }) {
  const key = 'background:' + data.customer.id;
  const [customer, setCustomer] = useState<OperatingDossier | null>(data.coreOnly ? cache.customers.get(key)?.customer ?? null : data.customer), [requested, setRequested] = useState(auto), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!requested || customer) return;
    let active = true; const epoch = cache.generation; setError('');
    readWorkbench({ recordId: data.customer.id }).then(value => {
      if (!active || cache.generation !== epoch) return;
      if (value.items.length !== 1 || value.items[0]?.id !== data.customer.id) { setError('当前客户背景身份无法核验。'); return; }
      cache.customers.set(key, { ...data, customer: value.items[0] }); setCustomer(value.items[0]);
    }, () => { if (active && cache.generation === epoch) setError('本客户背景未能读取，请重试。'); });
    return () => { active = false; };
  }, [requested, attempt, cache.generation]);
  if (!customer) return <section className="director-reading-section"><h2>来源与客户背景</h2><p>沟通、普通笔记和客户层事实在这里独立核对，不替代本项管理记录。</p>{error && <p role="alert">{error}</p>}<Button variant="outline" disabled={requested && !error} onClick={() => { setRequested(true); setAttempt(a => a + 1); }}>{requested && !error ? '正在读取本客户背景…' : '读取本客户背景资料'}</Button></section>;
  return <>{item && <section className="director-reading-section"><h2>明确关联本项的原始记录</h2>{cooperationEvents(customer, item).scoped.filter(e => !e.title.startsWith('【经营管理-v2:')).map(e => <article className="director-history-entry" key={e.kind + e.id}><h3>{recordDisplayText(e.title)}</h3><small>{dateLabel(e.date)} · 明确关联本项商机</small><Button variant="link" onClick={() => open({ kind: 'event', customer, event: e })}>展开这条原文<Icon name="arrow-up-right" /></Button></article>)}<p className="director-meta">ERP项目未建立CRM商机关联时，客户层记录作为背景；人工核验记录另行保留。</p></section>}<CustomerBackground data={{ ...data, customer }} open={open} /></>;
}

function Relationships({ data, authority }: { data: DirectorCustomerData; authority?: string }) {
  return <section className="director-reading-section"><h2>这次经营对话，请谁参与</h2><p>{authority || '批准、验收和签署作用尚待本项核实；联系人职称不代表决定权限。'}</p><div className="director-relationship-row">{data.relationships.contacts.map(c => <Link key={c.id} destination={Destinations.record({ object: 'contacts', recordId: c.id })}><strong>{c.name}</strong><span>{c.title ?? '职位未提供'}</span><Icon name="arrow-up-right" /></Link>)}</div>{data.relationships.contactStatus !== 'ready' && <p className="director-warning">联系人来源未能完整读取，请回到客户资料核对。</p>}<small>我方客户原生负责人：{data.relationships.owner?.name || '尚未核验'}。客户成功责任按实际补充记录核对。</small></section>;
}
function CustomerBackground({ data, open }: { data: DirectorCustomerData; open: OpenPanel }) {
  const c = data.customer;
  return <section className="director-reading-section"><h2>已有客户层背景与变化</h2><p className="director-meta">这些记录适用于客户整体，未自动转为本项成果或客户共同认可。</p>{c.truth.facts.slice(0, 6).map((f, index) => <article className="director-fact" key={index}><h3>{f.title}</h3><p>{f.evidenceSummary || '事实摘要未提供'}</p><small>{dateLabel(f.occurredAt)} · 客户层</small><Button variant="link" disabled={!f.evidenceRefs.length} onClick={() => open({ kind: 'fact', customer: c, title: f.title, refs: f.evidenceRefs })}>回看精确依据<Icon name="arrow-up-right" /></Button></article>)}{c.truth.status !== 'ready' && <p className="director-warning">业务事实按实际覆盖呈现，当前读取未完整。</p>}{c.truth.hasMoreFacts && <Link destination={Destinations.record({ object: 'accounts', recordId: c.id })}>查看客户的其余经营记录</Link>}<details><summary>按需展开已有沟通与笔记</summary>{c.events.filter(e => e.kind !== 'task' && !e.title.startsWith('【经营管理-v2:')).slice(0, 12).map(e => <article key={e.kind + e.id}><strong>{recordDisplayText(e.title)}</strong><small>{dateLabel(e.date)}</small><Button variant="link" onClick={() => open({ kind: 'event', customer: c, event: e })}>读取这条原文</Button></article>)}</details></section>;
}
