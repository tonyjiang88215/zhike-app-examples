import { useMemo, useState } from 'react';
import { DataTable } from '@77-zhike/app-sdk/ui';
import type { CatalogItem } from '../../domain/catalog.js';
import { catalogReviewItem, type ImportReview, type ImportRow } from '../../domain/catalog-records.js';
import type { CatalogChangeReview as ChangeReview } from '../../server/catalog-record-store.js';
import { useCatalogEvidence } from './CatalogEvidence.js';
import { useLiveAction } from '../useLiveAction.js';

const states = { interrupted: '处理已中断，可继续未完成项', preparing: '确认前不修改目录', pending: '已确认，等待后台处理', running: '后台处理中，可离开后返回查看', completed: '目录已更新，已有报价保持原内容', partial: '部分成功，请核对未完成项', failed: '本次未完成，请核对原因', cancel_requested: '正在停止后续处理', cancelled: '已停止后续处理，已成功的结果保留' };
type ReviewEntry = { row: ImportRow; item: CatalogItem | null; previous?: CatalogItem; receipt?: ImportReview['receipts'][number]; priceChanged: boolean; important: boolean; changedFields?: string[] };
function ReviewRow({ entry, importId, preparing, busy, exclude }: { entry: ReviewEntry; importId: string; preparing: boolean; busy: boolean; exclude(row: ImportRow): void }) {
  const { row, item, previous, receipt, important } = entry, showEvidence = useCatalogEvidence();
  const inspect = useLiveAction(() => { if (item) showEvidence?.({ importId, rowKey: row.rowKey, item, before: previous, changedFields: entry.changedFields }); });
  const excludeRow = useLiveAction(() => exclude(row));
  return <article className="catalog-review-row"><div><strong>{item?.line.name ?? String(row.values.name ?? '产品与服务')}</strong><span className={`catalog-badge${important ? ' catalog-badge-warning' : ''}`}>{important ? '重要变化' : row.operation === 'create' ? '新增' : '调整'}</span>
    <p className="catalog-summary">{item?.line.description ?? String(row.values.description ?? '')}</p><small>{item?.code ?? '未提供编码'}{row.values.enabled === false ? ' · 本次停用' : ''}</small>
    {receipt && receipt.status !== 'completed' && <p role="status">{receipt.status === 'conflict' ? '已被其他人修改，请重新核对' : '本项未完成，请核对结果'}</p>}</div>
    <div className="catalog-price">{previous && item && entry.priceChanged && <span className="catalog-old">{previous.currency} {previous.line.price}</span>}<strong>{item ? `${item.currency} ${item.line.price}` : '待核对'}</strong><small>未税 / {item?.line.unit ?? String(row.values.unit ?? '待确认')}</small></div>
    <div className="catalog-row-actions"><button type="button" disabled={!item} onClick={inspect}>查看差异与依据</button>{preparing && <button type="button" disabled={busy || !row.payloadDigest} onClick={excludeRow}>本次不改</button>}</div></article>;
}
export type CatalogReviewActions = { busy: boolean; apply(): void; cancel(): void; next(): void; refresh(): void; correct(): void; exclude(row: ImportRow): void; resume(): void };
export function CatalogChangeReview({ value, busy, apply, cancel, next, refresh, correct, exclude, resume, readOnly = false, height = 480 }: CatalogReviewActions & { value: ChangeReview; readOnly?: boolean; height?: number }) {
  const { review, stage, before } = value;
  const [filter, setFilter] = useState('all'), [query, setQuery] = useState('');
  const stale = readOnly || !value.latest, preparing = review.state === 'preparing' && !value.approved && !stale;
  const executing = review.state === 'pending' || review.state === 'running', pendingPrices = stage === 'products' && review.state === 'completed';
  const entries = useMemo(() => {
    const planned = value.planned ?? [];
    const rows: ImportRow[] = planned.length ? planned.map((change, index) => review.rows.find(row => row.rowKey === change.item.line.id) ?? { rowKey: change.item.line.id, ordinal: index + 1, operation: change.recordId ? 'update' as const : 'create' as const, values: { name: change.item.line.name, description: change.item.line.description, enabled: change.enabled }, sourceRef: {} }) : review.rows;
    return rows.map(row => {
      const item = planned.find(change => change.item.line.id === row.rowKey)?.item ?? catalogReviewItem(row.values), previous = before[row.rowKey];
      const priceChanged = !!previous && !!item && previous.line.price !== item.line.price;
      const important = !!previous && !!item && (priceChanged || previous.currency !== item.currency || previous.line.unit !== item.line.unit || previous.line.kind !== item.line.kind || row.values.enabled === false || !!value.displayChangedFields?.[row.rowKey]?.some(field => field === 'description' || field.startsWith('spec_')));
      return { row, item, previous, priceChanged, important, changedFields: value.displayChangedFields?.[row.rowKey], receipt: review.receipts.find(receipt => receipt.rowKey === row.rowKey && (stage !== 'products' || receipt.status !== 'completed')) };
    });
  }, [value]);
  const filters = [{ key: 'all', label: '全部', count: entries.length }, { key: 'important', label: '重要变化', count: entries.filter(row => row.important).length }, { key: 'create', label: '新增', count: entries.filter(row => row.row.operation === 'create').length }, { key: 'price', label: '调价', count: entries.filter(row => row.priceChanged).length }, { key: 'issues', label: '未完成', count: entries.filter(row => row.receipt && row.receipt.status !== 'completed').length }];
  const visible = entries.filter(entry => (filter === 'all' || filter === 'important' && entry.important || filter === 'create' && entry.row.operation === 'create' || filter === 'price' && entry.priceChanged || filter === 'issues' && entry.receipt && entry.receipt.status !== 'completed') && (!query.trim() || `${entry.item?.line.name ?? entry.row.values.name} ${entry.item?.code ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const changeFilter = useLiveAction((key: string) => setFilter(key));
  return <section className="catalog-review" aria-label="核对目录更新"><header className="catalog-task-head"><div><h2>{review.state === 'completed' && !pendingPrices ? `${entries.length} 项核对结果` : `${entries.length} 项目录核对`}</h2><p className="catalog-summary">{review.sourceDescription}</p></div>{preparing && <button type="button" disabled={busy} onClick={correct}>继续更正</button>}</header>
    <div className="catalog-review-toolbar">{filters.map(option => <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => changeFilter(option.key)}>{option.label} {option.count}</button>)}<input aria-label="搜索本次名称或编码" placeholder="搜索本次名称或编码" value={query} onChange={event => setQuery(event.target.value)}/></div>
    <div className="catalog-list-heading"><span>产品 / 服务与规格</span><span>标准单价</span><span>操作</span></div>
    <DataTable tableId={`catalog-change-${value.flowId}`} label="目录变更核对清单" presentation="list" pagination={false} height={Math.max(180, height - 154)} getRowId={entry => entry.row.rowKey} source={{ kind: 'complete', rows: visible, status: busy ? 'loading' : 'ready' }} virtualization={{ enabled: true, estimateRowHeight: 108, overscan: 2 }} renderItem={({ data }) => <ReviewRow entry={data} importId={review.importId} preparing={preparing} busy={busy} exclude={exclude}/>}/>
    {!visible.length && <p className="catalog-empty">{entries.length ? '当前筛选没有匹配项目。清除筛选可查看全部核对内容。' : '本次没有待应用条目。'}</p>}
    <div className="catalog-review-paging"><small>显示 {visible.length} 项，共 {entries.length} 项{filter !== 'all' || query ? ' · 筛选仅用于查看' : ''}</small></div>
    {review.failureCode && review.state !== 'interrupted' && <p role="alert">部分内容未完成，成功项已保留，请核对结果。</p>}
    <footer className="catalog-review-actions"><div><p>{stale ? '历史核对内容，仅供查看' : pendingPrices ? '正在衔接标准价格' : states[review.state]}</p><small>{preparing ? `确认范围：本次全部 ${entries.length} 项，包含筛选外项目` : '已有报价保留原价格与范围'}</small></div>{!stale && <div>{(executing || preparing || review.state === 'interrupted') && <button type="button" disabled={busy} onClick={cancel}>{preparing ? '取消本次' : '停止后续'}</button>}<button type="button" disabled={busy} onClick={refresh}>刷新</button>{review.state === 'interrupted' && <button type="button" className="primary" disabled={busy} onClick={resume}>继续未完成项</button>}{preparing && <button type="button" className="primary" disabled={busy || !entries.length || !visible.length || !value.approvalDigest} onClick={apply}>确认全部 {entries.length} 项</button>}{pendingPrices && <button type="button" disabled={busy} onClick={next}>继续保存目录</button>}</div>}</footer>
  </section>;
}
