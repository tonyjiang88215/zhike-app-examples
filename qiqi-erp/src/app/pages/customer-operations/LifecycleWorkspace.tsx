import React, { useEffect, useState } from 'react';
import { showDialog } from '@77-zhike/app-sdk/client';
import { Button, Icon } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import type { OperatingRelationships } from '../../../server/customer-operations/relationships.js';
import readProjects from '../../../server/functions/read-operating-projects.server';
import readRelationships from '../../../server/functions/read-operating-relationships.server';
import { cooperationsFor, resolveCooperation, type OperatingSpace, type ManagementRole, type ProjectRead } from './lifecycle-model.js';
import { CooperationSelector, LifecycleCooperation } from './LifecycleCooperation.js';
import { LifecycleRelationships } from './LifecycleRelationships.js';
import { LifecycleReview, type ReviewCache } from './LifecycleReview.js';
import { CustomerSwitchDialog } from './MobilePresentation.js';
import type { OpenPanel } from './records.js';

export type LifecycleCache = ReviewCache & { projects: Map<string, ProjectRead>; relationships: Map<string, OperatingRelationships> };
export function LifecycleWorkspace({ customer, customers, erp, space, role, cooperationKey, selectCooperation, selectCustomer, review, relations, back, refresh, open, cache }: {
  customer: OperatingDossier; customers: OperatingDossier[]; erp: Map<string, ErpCustomerSnapshot>; space: OperatingSpace; role: ManagementRole;
  cooperationKey?: string; selectCooperation: (key: string) => void; selectCustomer: (id: string) => void; review: () => void; relations: () => void;
  back: () => void; refresh: () => void; open: OpenPanel; cache: LifecycleCache;
}) {
  const [projectState, setProjectState] = useState<{ id: string; value: ProjectRead } | null>(null);
  const [relationState, setRelationState] = useState<{ id: string; value: OperatingRelationships } | null>(null);
  const [projectError, setProjectError] = useState(''), [relationError, setRelationError] = useState(''), [switchError, setSwitchError] = useState('');
  const [projectAttempt, setProjectAttempt] = useState(0), [relationAttempt, setRelationAttempt] = useState(0);
  const needsProjects = space === 'cooperation' || space === 'review';
  useEffect(() => {
    if (!needsProjects) return;
    let active = true; setProjectError(''); setProjectState(null);
    const cached = cache.projects.get(customer.id);
    if (cached) { setProjectState({ id: customer.id, value: cached }); return; }
    readProjects({ recordId: customer.id }).then(value => { if (active) { cache.projects.set(customer.id, value); setProjectState({ id: customer.id, value }); } }, () => { if (active) setProjectError('关联项目未能读取，请重试项目资料。'); });
    return () => { active = false; };
  }, [customer.id, needsProjects, projectAttempt, cache]);
  useEffect(() => {
    if (space !== 'relationships') return;
    let active = true; setRelationError(''); setRelationState(null);
    const cached = cache.relationships.get(customer.id);
    if (cached) { setRelationState({ id: customer.id, value: cached }); return; }
    readRelationships({ recordId: customer.id }).then(value => { if (active) { cache.relationships.set(customer.id, value); setRelationState({ id: customer.id, value }); } }, () => { if (active) setRelationError('双方关系未能读取，请重新核对。'); });
    return () => { active = false; };
  }, [customer.id, space, relationAttempt, cache]);
  const projects = projectState?.id === customer.id ? projectState.value : cache.projects.get(customer.id) ?? null;
  const relationships = relationState?.id === customer.id ? relationState.value : cache.relationships.get(customer.id) ?? null;
  const items = cooperationsFor(customer, projects);
  // 所有来源到齐前不以较早到达的新商机替代正在核验的旧项目。
  const item = projects || projectError ? resolveCooperation(items, cooperationKey) : null;
  const switchCustomer = async () => {
    setSwitchError(''); let chosen: string | undefined;
    try { await showDialog({ title: '选择经营客户', Dialog: ({ hideDialog }) => <CustomerSwitchDialog items={customers} erp={erp} currentId={customer.id} hideDialog={hideDialog} choose={id => { chosen = id; }} /> }); if (chosen) selectCustomer(chosen); }
    catch { setSwitchError('客户选择未能打开，请重试。'); }
  };
  return <div className="lifecycle-customer-workspace"><div className="lifecycle-customer-navigation"><Button variant="link" onClick={back}><Icon name="arrow-left" />返回客户组合</Button><Button variant="outline" onClick={switchCustomer}>切换客户</Button></div>{switchError && <p role="alert">{switchError}</p>}<header className="lifecycle-customer-heading"><div><h1>{customer.name}</h1><p>{role === 'sales' ? '客户目标、购买条件与经营投入' : '合作承诺、客户成果与持续经营'}</p></div><Button variant="outline" onClick={refresh}>刷新资料</Button></header>
    {space !== 'relationships' && <><CooperationSelector items={items} selected={item} select={selectCooperation} />{projectError && <div className="availability" role="alert"><p>{projectError}</p><Button variant="outline" onClick={() => { cache.projects.delete(customer.id); setProjectAttempt(value => value + 1); }}>重试项目资料</Button></div>}{!projects && !projectError && <p className="lifecycle-reading" role="status">正在读取本客户的逐项合作…</p>}{projects?.status === 'not-configured' && <p className="manager-meta">项目来源未配置，当前仅联看可读商机。</p>}{customer.contextLoading && <p className="lifecycle-reading" role="status">正在补充本客户的商机与经营记录…</p>}{!customer.contextLoading && customer.opportunityStatus !== 'ready' && <p className="availability">商机来源未能完整读取；可读 ERP 项目保持独立。</p>}{(projects || projectError) && !item && <div className="lifecycle-empty"><h2>{cooperationKey !== undefined ? '这项合作当前无法核验' : '当前没有可读的逐项合作'}</h2><p>选择来源中明确关联的项目或商机后进行复盘，不借用客户汇总建立合作。</p></div>}</>}
    {space === 'cooperation' && item && <LifecycleCooperation key={item.key} customer={customer} item={item} role={role} open={open} review={review} snapshot={erp.get(customer.id)} />}
    {space === 'relationships' && <>{relationError && <div className="availability" role="alert"><p>{relationError}</p><Button variant="outline" onClick={() => { cache.relationships.delete(customer.id); setRelationAttempt(value => value + 1); }}>重试双方关系</Button></div>}<LifecycleRelationships customer={customer} relationships={relationships} role={role} open={open} review={review} /></>}
    {space === 'review' && item && <LifecycleReview key={item.key} customer={customer} item={item} role={role} snapshot={erp.get(customer.id)} open={open} relations={relations} cache={cache} />}
  </div>;
}
