import { createContext, useContext, useState } from 'react';
import { evidenceValues } from '../../domain/catalog-records.js';
import type { CatalogItem } from '../../domain/catalog.js';
import type { CatalogTextRequest } from '../../server/catalog-presentation.js';
import { CatalogFieldSource } from './CatalogFieldSource.js';
import { catalogError, catalogRpc } from '../catalogRpc.js';
import { useLiveAction } from '../useLiveAction.js';

export type CatalogEvidenceTarget = Omit<CatalogTextRequest, 'fieldSlug' | 'side'> & { item: CatalogItem; before?: CatalogItem; changedFields?: string[] };
export const CatalogEvidenceContext = createContext<((target: CatalogEvidenceTarget) => void) | null>(null);
export function CatalogText({ text, reference }: { text: string; reference: CatalogTextRequest }) {
  const [full, setFull] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const read = useLiveAction(async () => {
    if (busy) return;
    if (full !== null) { setFull(null); return; }
    setBusy(true); setError('');
    try { setFull((await catalogRpc<{ value: string }>('fieldText', reference)).value); }
    catch (error) { setError(catalogError(error)); }
    finally { setBusy(false); }
  });
  return <div className="catalog-text"><p>{text}</p>{text.endsWith('…') && <button type="button" onClick={read} disabled={busy}>{busy ? '正在读取全文…' : full !== null ? '收起全文' : '查看全文'}</button>}{error && <p role="alert">{error}</p>}{full !== null && <pre className="catalog-full-text" tabIndex={0}>{full}</pre>}</div>;
}
export function useCatalogEvidence() { return useContext(CatalogEvidenceContext); }
export function CatalogEvidencePanel({ target, close }: { target: CatalogEvidenceTarget; close(): void }) {
  const { item, before, changedFields, ...reference } = target;
  const oldValues = before ? evidenceValues(before) : {}, nextValues = evidenceValues(item);
  const fields: [string, string][] = [['name', '名称'], ['code', '编码'], ['description', '规格与范围'], ['unit_price', '标准单价'], ['currency', '币种'], ['unit', '计价单位'], ['pricing_mode', '计费方式'], ['default_quantity', '默认数量'], ['free', '允许免费'], ...[...new Map([...(before?.specifications ?? []), ...(item.specifications ?? [])].map(spec => [spec.fieldSlug, spec])).values()].map(spec => [spec.fieldSlug, `${spec.label}${spec.unit ? `（${spec.unit}）` : ''}`] as [string, string])];
  const differences = fields.filter(([field]) => changedFields ? changedFields.includes(field) : JSON.stringify(oldValues[field]) !== JSON.stringify(nextValues[field]));
  return <section className="catalog-evidence-panel" aria-label="产品资料与依据"><header><button type="button" onClick={close}>← 返回讨论</button><strong>资料与依据</strong></header><div className="catalog-evidence-body"><h2>{item.line.name}</h2><small>{item.code ? `编码 ${item.code}` : '未提供编码'}</small>
    {before && <section><h3>本次变化</h3>{differences.map(([field, label]) => <div className="catalog-diff" key={field}><small>{label}</small><div className="catalog-old"><CatalogText text={String(oldValues[field] ?? '未填写')} reference={{ ...reference, fieldSlug: field, side: 'before' }}/></div><CatalogText text={String(nextValues[field] ?? '未填写')} reference={{ ...reference, fieldSlug: field }}/></div>)}{!differences.length && <p>产品资料与标准价格未变化，请核对本次启停状态。</p>}</section>}
    <section><h3>标准价格</h3><div className="catalog-evidence-price">{item.currency} {item.line.price}<small>未税 / {item.line.unit}</small></div>{before && before.line.price !== item.line.price && <p>原价 {before.currency} {before.line.price} / {before.line.unit}</p>}<CatalogFieldSource {...reference} fieldSlug="unit_price" label="价格" autoRead/></section>
    <section><h3>规格与服务范围</h3><CatalogText text={item.line.description} reference={{ ...reference, fieldSlug: 'description' }}/><CatalogFieldSource {...reference} fieldSlug="description" label="范围"/></section>
    {(item.specifications ?? []).map(spec => <section key={spec.fieldSlug}><h3>{spec.label}{spec.unit ? `（${spec.unit}）` : ''}</h3><CatalogText text={String(spec.value)} reference={{ ...reference, fieldSlug: spec.fieldSlug }}/><CatalogFieldSource {...reference} fieldSlug={spec.fieldSlug} label={spec.label}/></section>)}
    <p className="catalog-evidence-hint">查看依据不会修改目录，确认操作仍在左侧。</p>
  </div></section>;
}
