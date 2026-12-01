import { useCatalogEvidence } from './CatalogEvidence.js';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { catalogReviewItem } from '../../domain/catalog-records.js';
import type { BulkView } from '../../server/catalog-bulk-store.js';
import { catalogRpc, catalogError } from '../catalogRpc.js';
import { CatalogReviewContext } from './CatalogPrepareResult.js';
import { useLiveAction } from '../useLiveAction.js';
import styles from '../catalog-workspace.css?inline';
const blocked = new Set(['failed', 'partial', 'cancelled', 'cancel_requested', 'interrupted']);
export function CatalogBulkResult(view: ToolResultView) {
  const snapshot = useMemo(() => { try { const result = view.result as { data: string[] }; const value = JSON.parse(result.data.join('')); return value.id && value.products && value.prices ? value as BulkView : null; } catch { return null; } }, [view.result]);
  const workspace = useContext(CatalogReviewContext), openBulk = workspace?.openBulk;
  useEffect(() => { if (snapshot && !view.readOnly) openBulk?.(snapshot, false); }, [openBulk, snapshot?.id, view.readOnly]);
  const open = useLiveAction(() => { if (snapshot) openBulk?.(snapshot, view.readOnly); });
  if (!snapshot) return null;
  return <NativeDOM label="目录导入入口" styles={styles}><div className="catalog-result-link"><strong>Excel 目录任务</strong><p>{snapshot.total} 行 · 在左侧查看进度、核对产品和来源。</p><button type="button" onClick={open}>查看导入核对</button></div></NativeDOM>;
}
export function CatalogBulkReview({ snapshot, readOnly, onCompleted, height = 480 }: { snapshot: BulkView; readOnly: boolean; onCompleted(): void; height?: number }) {
  const showEvidence = useCatalogEvidence();
  const [jump, setJump] = useState('');
  const [current, setCurrent] = useState(snapshot), [error, setError] = useState(''), [busy, setBusy] = useState(false), [after, setAfter] = useState(0);
  const locked = useRef(false);
  const [pollRevision, setPollRevision] = useState(0);
  const request = useLiveAction(async (action: string, payload: object = {}) => {
    if (!current || locked.current || readOnly && action !== 'bulkView') return;
    locked.current = true; setBusy(true); setError('');
    try { setCurrent(await catalogRpc<BulkView>(action, { id: current.id, ...payload })); }
    catch (error) { setError(catalogError(error)); }
    finally { locked.current = false; setBusy(false); }
  });
  useEffect(() => { if (snapshot) void request('bulkView'); }, [snapshot?.id, readOnly, request]);
  const progressing = !!current && !current.stopped && !blocked.has(current.products.state) && !blocked.has(current.prices.state) && ['preparing', 'products', 'prices'].includes(current.phase);
  useEffect(() => {
    if (!progressing || busy || error || readOnly) return;
    // 定时器只触发重渲染；RPC由挂载组件的effect执行，保留SDK执行所有者。
    const timer = setTimeout(() => setPollRevision(value => value + 1), current?.approved ? 1500 : 250);
    return () => clearTimeout(timer);
  }, [progressing, busy, error, readOnly, current, request]);
  useEffect(() => {
    if (pollRevision && progressing && !busy && !error && !readOnly) {
      setAfter(0); void request('bulkStep');
    }
  }, [pollRevision]);
  const turnPage = useLiveAction((query: { queryKey: string; page: number }) => { if (query.queryKey === current.id) { const offset = (query.page - 1) * 10; setAfter(offset); void request('bulkView', { after: offset }); } });
  const jumpPage = useLiveAction(() => { const number = Number(jump); if (Number.isSafeInteger(number) && number >= 1 && number <= current.total) { const offset = Math.floor((number - 1) / 10) * 10; setAfter(offset); void request('bulkView', { after: offset }); } });
  const confirm = useLiveAction(() => request('bulkConfirm', { productDigest: current?.products.confirmationDigest, previewDigest: current?.prices.confirmationDigest }));
  const stop = useLiveAction(() => request('bulkStop'));
  const refresh = useLiveAction(() => request('bulkView', { after }));
  const resume = useLiveAction(() => request('bulkResume'));
  const last = useLiveAction(() => { if (current) { const offset = Math.floor((current.total - 1) / 10) * 10; setAfter(offset); void request('bulkView', { after: offset }); } });
  const first = useLiveAction(() => { setAfter(0); void request('bulkView'); });
  useEffect(() => { if (current?.phase === 'completed') onCompleted(); }, [current?.phase, onCompleted]);
  if (!current) return null;
  const finished = current.phase === 'completed';
  const reviewRows = current.prices.rows.map(row => ({ row, item: catalogReviewItem(row.values) }));
  return <section className="catalog-review catalog-bulk-review" aria-label="整表目录核对"><header className="catalog-task-head"><div><h2>{finished ? `${current.total} 项已更新` : `${current.total} 项目录核对`}</h2><p className="catalog-summary">{current.description}</p></div><span className="catalog-badge">{readOnly ? '历史任务' : finished ? '已完成' : current.approved ? '后台处理中' : '新增'}</span></header>
    <div className="catalog-review-toolbar"><strong>全部 {current.total}</strong><span>新增 {current.total}</span><small role="status">{current.stopped ? '已停止，成功项保留' : current.phase === 'preparing' ? `已整理 ${current.prepared} / ${current.total}` : current.phase === 'review' ? '已整理，等待确认' : `产品 ${current.products.succeeded} / ${current.total} · 标准价 ${current.prices.succeeded} / ${current.total}`}</small><div className="catalog-jump-controls"><button disabled={busy || after === 0} onClick={first}>回到首页</button><button disabled={busy || current.phase === 'preparing' || after + current.prices.rows.length >= current.total} onClick={last}>末页</button><label>跳至 <input type="number" min={1} max={current.total} value={jump} onChange={event => setJump(event.target.value)} aria-label="跳至第几项"/></label><button disabled={busy || current.phase === 'preparing' || !jump || Number(jump) < 1 || Number(jump) > current.total} onClick={jumpPage}>跳转</button></div></div>
    {error && <p role="alert">{error}</p>}{(blocked.has(current.products.state) || blocked.has(current.prices.state)) && !current.stopped && <p role="alert">部分内容尚未完成，成功项已保留。请核对结果后继续，勿重复新增整份文件。</p>}
    <div className="catalog-list-heading"><span>产品 / 服务与规格</span><span>标准单价</span><span>操作</span></div>
    <DataTable tableId={`catalog-bulk-${current.id}`} label="Excel目录核对清单" presentation="list" pagination={false} height={Math.max(180, height - 232)} getRowId={row => row.rowKey}
      source={{ kind: 'serverPage', rows: current.prices.rows, status: busy ? 'loading' : 'ready', queryKey: current.id, page: Math.floor(after / 10) + 1, pageSize: 10, count: { total: current.phase === 'preparing' ? current.prices.total : current.total }, onQueryChange: turnPage }}
      virtualization={{ enabled: true, estimateRowHeight: 106, overscan: 2 }} renderItem={({ data: row }) => <BulkRow row={row} bulkId={current.id} open={showEvidence}/>}/>
    <footer className="catalog-review-actions"><div><p>{finished ? '整份目录已保存' : current.approved ? '已确认，关闭页面后自动继续' : `确认范围：整份文件 ${current.total} 项`}</p><small>{current.approved ? '已有报价保留原价格与范围' : '确认前不修改目录 · 包含所有分页'}</small></div><div><button disabled={busy} onClick={refresh}>刷新</button>{!readOnly && <>{!current.stopped && !finished && <button disabled={busy} onClick={stop}>{current.approved ? '停止后续' : '取消本次'}</button>}{(current.products.state === 'interrupted' || current.prices.state === 'interrupted') && !current.stopped && <button disabled={busy} onClick={resume}>继续未完成项</button>}{current.phase === 'review' && !current.stopped && <button className="primary" disabled={busy || reviewRows.some(value => !value.item)} onClick={confirm}>确认新增 {current.total} 项产品及标准价</button>}</>}</div></footer>
  </section>;
}
function BulkRow({ row, bulkId, open }: { row: BulkView['prices']['rows'][number]; bulkId: string; open: ReturnType<typeof useCatalogEvidence> }) {
  const item = catalogReviewItem(row.values);
  const inspect = useLiveAction(() => { if (item) open?.({ bulkId, rowKey: row.rowKey, item }); });
  return <article className="catalog-review-row"><div><strong>{String(row.values.name)}</strong><span className="catalog-operation">新增</span><p className="catalog-summary">{String(row.values.description ?? '')}</p><small>{String(row.values.code ?? '未提供编码')} · Excel 第 {Number(row.rowKey.replace('row_', ''))} 行</small>{!item && <p role="alert">本行价格、数量或规格待核对</p>}</div><div className="catalog-price"><strong>{String(row.values.currency)} {String(row.values.unit_price)}</strong><small>未税 / {String(row.values.unit)}</small></div><div className="catalog-row-actions"><button type="button" disabled={!item} onClick={inspect}>查看依据</button></div></article>;
}
