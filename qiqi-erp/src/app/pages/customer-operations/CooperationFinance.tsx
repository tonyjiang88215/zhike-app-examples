import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../native-ui.js';
import readDetail from '../../../server/functions/read-operating-financial-detail.server';
import type { Cooperation } from './lifecycle-model.js';
import type { SnapshotRow } from '../../../server/customer-operations/snapshot-model.js';
import { dateLabel, money } from './view-model.js';

export function cooperationMoney(value: number | null | undefined, currency: string) {
  if (value == null) return '未提供';
  return currency === 'CNY' ? money(value) : new Intl.NumberFormat('zh-CN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
}
type Detail = Awaited<ReturnType<typeof readDetail>>;
export function CooperationFinance({ item }: { item: Cooperation }) {
  const project = item.project;
  if (!project?.originKey || !project.snapshotBatchId || item.ref.kind !== 'project') return null;
  const money = (value: number | null | undefined) => cooperationMoney(value, item.currency);
  return <section><h3>本项合同资金</h3><dl className="lifecycle-basis-values"><div><dt>已开票</dt><dd>{money(project.invoicedAmount)}</dd></div><div><dt>已回款</dt><dd>{money(project.receivedAmount)}</dd></div><div><dt>合同待回款</dt><dd>{money(project.outstandingAmount)}</dd></div><div><dt>收款计划逾期</dt><dd>{money(project.overdueAmount)}</dd></div></dl><FinanceRows key={`${item.key}:${project.snapshotBatchId}`} item={item} kind="contract" /><p className="manager-meta">合同资金与客户认可、验收和服务收入分别核验。</p></section>;
}
function FinanceRows({ item, kind, contract }: { item: Cooperation; kind: 'contract' | 'settlement'; contract?: SnapshotRow }) {
  const [state, setState] = useState<Detail | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [request, setRequest] = useState<{ cursor?: string } | null>(null);
  const pending = useRef(false), project = item.project!;
  const load = (cursor?: string) => {
    if (pending.current || item.ref.kind !== 'project') return; pending.current = true; setLoading(true); setError('');
    setRequest(cursor ? { cursor } : {});
  };
  useEffect(() => {
    if (!request || item.ref.kind !== 'project') return;
    let live = true;
    const ref = item.ref;
    void (async () => {
      try {
        const value = await readDetail({ recordId: item.accountId, projectId: ref.recordId, sourceId: ref.sourceId, originKey: project.originKey!, batchId: project.snapshotBatchId!, kind, ...(request.cursor ? { cursor: request.cursor } : {}),
          ...(kind === 'settlement' ? { contractId: String(contract!.entity_id) } : {}) });
        if (live) setState(current => ({ ...value, items: request.cursor && current ? [...current.items, ...value.items] : value.items }));
      } catch { if (live) setError('本项明细未能读取。请重试；快照更新后需先刷新客户资料。'); }
      finally { if (live) { pending.current = false; setLoading(false); setRequest(null); } }
    })();
    return () => { live = false; };
  }, [request]);
  const money = (value: string | number | null) => cooperationMoney(typeof value === 'number' ? value : null, item.currency);
  return <div className="lifecycle-financial-detail">{!state && <Button variant="outline" disabled={loading} onClick={() => load()}>{loading ? '正在读取…' : kind === 'contract' ? '展开本项合同' : '展开收款计划'}</Button>}
    {error && <p className="availability" role="alert">{error}<Button variant="link" onClick={() => load(state?.nextCursor ?? undefined)}>重试本项明细</Button></p>}
    {state && <>{!state.items.length ? <p className="manager-meta">当前没有本项可读{kind === 'contract' ? '正式应收合同' : '收款计划'}。</p> : state.items.map(row => <article className="lifecycle-related-record" key={String(row.snapshot_key)}>{kind === 'contract' ? <><strong>{String(row.name)}</strong><p className="manager-meta">{row.code ? String(row.code) : '编码未提供'} · 合同 {money(row.amount)} · 已回款 {money(row.received)} · 待回款 {money(row.outstanding)}</p><FinanceRows item={item} kind="settlement" contract={row} /></> : <><strong>{dateLabel(row.business_date ? String(row.business_date) : null)}</strong><p>计划 {money(row.amount)} · 已回款 {money(row.received)} · 未结清 {money(row.outstanding)}</p></>}</article>)}{state.nextCursor !== null && <Button variant="outline" disabled={loading} onClick={() => load(state.nextCursor!)}>{loading ? '正在读取…' : kind === 'contract' ? '更多合同' : '更多收款计划'}</Button>}</>}
  </div>;
}
