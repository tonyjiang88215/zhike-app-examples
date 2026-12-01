import { useEffect, useState } from 'react';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import { DataTable, NativeDOM, SearchInput } from '@77-zhike/app-sdk/ui';
import { catalogLine } from '../../domain/catalog.js';
import type { CatalogEntry } from '../../domain/catalog-records.js';
import { budgets, type QuoteInput, type QuoteLine } from '../../domain/quote.js';
import { catalogRpc, catalogError } from '../catalogRpc.js';
import styles from '../catalog-workspace.css?inline';
import { useLiveAction } from '../useLiveAction.js';
import { afterEvent } from '../afterEvent.js';
import { useCatalogPage, catalogPageSize, catalogRecordId } from '../useCatalogPage.js';

export function RecordCatalogSelection({ input, select, hideDialog }: DialogProps & { input: QuoteInput; select(lines: QuoteLine[]): void }) {
  const { page, loading, read } = useCatalogPage();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Record<string, CatalogEntry>>({}), [busy, setBusy] = useState(false), [fault, setFault] = useState('');
  const slots = budgets.lines - input.lines.length;
  const load = useLiveAction(async (number: number = 1, text: string = query) => {
    setFault('');
    try { await read(text, 'active', number); } catch (error) { setFault(catalogError(error)); }
  });
  useEffect(() => { void load(); }, []);
  const chosen = Object.values(selected);
  const apply = useLiveAction(async () => {
    if (busy || loading || !chosen.length || chosen.length > slots) return;
    setBusy(true); setFault('');
    try {
      const entries = await catalogRpc<CatalogEntry[]>('selectIds', { selected: chosen.map(entry => ({ recordId: entry.recordId, revision: entry.revision })) });
      if (entries.some(entry => entry.item.currency !== input.currency)) throw new Error('所选项目币种与本报价不一致。');
      const lines = entries.map(entry => catalogLine({ ...entry.item, source: { recordId: entry.recordId, revision: entry.revision } }));
      afterEvent(() => { select(lines); hideDialog(); });
    } catch (error) { setFault(catalogError(error)); setBusy(false); }
  });
  const first = useLiveAction(() => { void load(); });
  const turnPage = useLiveAction((next: { queryKey: string; page: number }) => { if (next.queryKey === page.key && !busy && !loading) void load(next.page, page.query); });
  const cancel = useLiveAction(() => afterEvent(hideDialog));
  const toggle = useLiveAction((entry: CatalogEntry) => setSelected(previous => { const next = { ...previous }; if (next[entry.recordId]) delete next[entry.recordId]; else next[entry.recordId] = entry; return next; }));
  return <NativeDOM label="分页选择企业产品与服务" styles={styles}><section className="catalog-main"><div className="catalog-heading"><div><h2>选择产品与服务</h2><p>支持跨批次勾选；加入前会核对当前价格版本。</p></div><small>{input.currency} · 还可加入 {slots} 项</small></div>
    <div className="catalog-main-tools"><SearchInput label="产品或服务名称" value={query} onValueChange={setQuery} disabled={busy || loading}/><button type="button" disabled={busy || loading} onClick={first}>搜索</button></div>
    {fault && <p className="catalog-fault" role="alert">{fault}</p>}
    <DataTable key={page.key} tableId="catalog-picker" label="可选企业产品与服务" presentation="list" getRowId={catalogRecordId} height={420}
      source={{ kind: 'serverPage', rows: page.items, status: loading ? 'loading' : 'ready', queryKey: page.key, page: page.number, pageSize: catalogPageSize, count: { hasNextPage: !!page.nextCursor }, onQueryChange: turnPage }}
      virtualization={{ enabled: true, estimateRowHeight: 116, overscan: 3 }}
      renderItem={({ data: entry }) => <PickerRow entry={entry} picked={!!selected[entry.recordId]} mismatch={entry.item.currency !== input.currency} disabled={busy || loading || !selected[entry.recordId] && chosen.length >= slots} toggle={toggle}/>}/>
    {!page.items.length && query && <p className="catalog-empty">没有匹配项目，请调整名称或编码。</p>}
    {!!chosen.length && <details><summary>查看跨批次已选项目（{chosen.length}）</summary>{chosen.map(entry => <p key={entry.recordId}>{entry.item.line.name} · {entry.item.currency} {entry.item.line.price}</p>)}</details>}
    <footer className="catalog-review-actions"><p>已选 {chosen.length} 项 · 加入后保留本次价格</p><div><button type="button" disabled={busy || loading} onClick={cancel}>取消</button><button type="button" className="primary" disabled={busy || loading || !chosen.length || chosen.length > slots} onClick={apply}>加入报价（{chosen.length}）</button></div></footer>
  </section></NativeDOM>;
}

function PickerRow({ entry, picked, mismatch, disabled, toggle }: { entry: CatalogEntry; picked: boolean; mismatch: boolean; disabled: boolean; toggle(entry: CatalogEntry): void }) {
  const choose = useLiveAction(() => toggle(entry));
  return <article className="catalog-list-row"><div><strong>{entry.item.line.name}</strong><p>{entry.item.line.description}</p><small>{entry.item.code ? `编码 ${entry.item.code} · ` : ''}{entry.item.line.kind === 'monthly' ? '按月计费' : entry.item.line.kind === 'tier' ? '阶梯计费' : '按数量计费'}</small></div><div className="catalog-price"><strong>{entry.item.currency} {entry.item.line.price}</strong><small>未税 / {entry.item.line.unit}</small></div><button type="button" aria-pressed={picked} aria-label={`${picked ? '取消选择' : '选择'} ${entry.item.line.name}`} disabled={disabled || mismatch} onClick={choose}>{mismatch ? '币种不同' : picked ? '已选择' : '选择'}</button></article>;
}
