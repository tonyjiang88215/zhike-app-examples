import { useEffect, useState } from 'react';
import { catalogError, catalogRpc } from '../catalogRpc.js';
import { useLiveAction } from '../useLiveAction.js';

type Source = { recordRevision?: number; status: 'available' | 'not_recorded' | 'unavailable'; evidence?: {
  kind: 'attachment' | 'message'; fileName?: string; location?: Record<string, unknown>;
  quote?: string; region?: string; originalValue?: unknown; verification: string;
} };
function original(value: unknown): string {
  if (value == null) return '空白';
  if (typeof value !== 'object') return String(value);
  const cell = value as { value?: unknown; formatted?: unknown; text?: unknown };
  return String(cell.formatted ?? cell.text ?? cell.value ?? '无法展示此原值');
}
function locationLabel(location: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof location.sheetName === 'string') parts.push(location.sheetName);
  if (typeof location.column === 'string' && typeof location.row === 'number') {
    parts.push(`${location.column}${location.row} 单元格`);
  }
  if (typeof location.page === 'number') parts.push(`第 ${location.page} 页`);
  if (typeof location.slide === 'number') parts.push(`第 ${location.slide} 张幻灯片`);
  return parts.join(' · ');
}
export function CatalogFieldSource({ fieldSlug, recordId, importId, rowKey, label, bulkId, expectedRevision, autoRead = false }: {
  autoRead?: boolean; expectedRevision?: number; bulkId?: string; fieldSlug: string; recordId?: string; importId?: string; rowKey?: string; label: string;
}) {
  const [result, setResult] = useState<Source | null>(null), [fault, setFault] = useState(''), [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const read = useLiveAction(async (fullText: boolean = false) => {
    if (busy) return;
    setBusy(true); setFault('');
    try { const next = await catalogRpc<Source>(bulkId ? 'bulkSource' : 'source', { fieldSlug, ...(bulkId ? { id: bulkId, rowKey: rowKey! } : recordId ? { recordId } : { importId: importId!, rowKey: rowKey! }) }, fullText);
      if (recordId && expectedRevision !== undefined && next.recordRevision !== undefined && next.recordRevision !== expectedRevision) throw new Error('来源对应的目录项已变化，请重新读取后查看。');
      setResult(next); setFull(fullText); }
    catch (error) { setResult(null); setFull(false); setFault(catalogError(error)); }
    finally { setBusy(false); }
  });
  useEffect(() => { if (autoRead) void read(); }, [autoRead]);
  const evidence = result?.evidence;
  const content = evidence?.originalValue !== undefined ? original(evidence.originalValue) : evidence?.quote ?? '';
  const showFull = useLiveAction(() => { void read(true); });
  const showPreview = useLiveAction(() => { void read(); });
  const showSource = useLiveAction(() => { void read(); });
  return <div className="catalog-field-source">
    <button type="button" disabled={busy} onClick={showSource}>{busy ? '正在读取原文…' : `查看${label}依据`}</button>
    {fault && <p role="alert">{fault}</p>}
    {result?.status === 'not_recorded' && <p>这项内容没有可追溯的来源记录。</p>}
    {result?.status === 'unavailable' && <p>原始资料已不可用，或你没有查看权限。目录内容仍然保留。</p>}
    {result?.status === 'available' && evidence && <blockquote>
      <strong>{evidence.kind === 'message' ? '用户原始消息' : evidence.fileName}</strong>
      {evidence.location && locationLabel(evidence.location) && <small>{locationLabel(evidence.location)}</small>}
      {evidence.region && <small>{evidence.region}</small>}
      {(evidence.originalValue !== undefined || evidence.quote) && <p className={full ? 'catalog-full-text' : undefined}>{content}</p>}
      {!full && content.endsWith('…') && <button type="button" disabled={busy} onClick={showFull}>查看依据全文</button>}{full && <button type="button" disabled={busy} onClick={showPreview}>收起依据全文</button>}
      {evidence.verification === 'confirmed_extraction' && <small>AI 从图片提取，请结合原图核对。</small>}
    </blockquote>}
  </div>;
}
