import { CatalogRecordsError, evidenceValues, type ImportReview } from '../domain/catalog-records.js';
import type { CatalogRecordStore } from './catalog-record-store.js';
import type { CatalogBulkStore } from './catalog-bulk-store.js';

export const catalogPreviewLength = 160;
export function previewText(value: string) { return value.length > catalogPreviewLength ? `${value.slice(0, catalogPreviewLength)}…` : value; }
/** 仅裁剪交付给界面的副本；正式值、来源、确认摘要及写入计划始终使用完整原文。 */
export function catalogPresentation<T>(value: T): T {
  const visit = (node: unknown, key = ''): unknown => {
    if (Array.isArray(node)) return node.map(item => visit(item));
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([name, child]) => [name, name === 'sourceRef' ? {} : visit(child, name)]));
    if (typeof node !== 'string') return node;
    if (key === 'specifications_json') {
      try { return JSON.stringify(visit(JSON.parse(node))); } catch { return ''; }
    }
    return ['description', 'sourceDescription', 'quote', 'originalValue', 'formatted', 'text', 'value'].includes(key) ? previewText(node) : node;
  };
  const result = visit(value) as T;
  // 在裁剪之前按真实值计算变更，防止相同长前缀掩盖尾部变化。
  const review = value as { planned?: { item: Parameters<typeof evidenceValues>[0] }[]; before?: Record<string, Parameters<typeof evidenceValues>[0]> };
  if (review?.planned && review.before && result && typeof result === 'object') Object.assign(result, { displayChangedFields: Object.fromEntries(review.planned.map(({ item }) => {
    const before = review.before![item.line.id], old = before ? evidenceValues(before) : {}, next = evidenceValues(item);
    return [item.line.id, [...new Set([...Object.keys(old), ...Object.keys(next)])].filter(field => JSON.stringify(old[field]) !== JSON.stringify(next[field]))];
  })) });
  return result;
}
export type CatalogTextRequest = { recordId?: string; expectedRevision?: number; importId?: string; bulkId?: string; rowKey?: string; fieldSlug: string; side?: 'before' | 'after' };
export async function readCatalogText(store: CatalogRecordStore, bulk: CatalogBulkStore, args: CatalogTextRequest): Promise<{ value: string }> {
  if (!['description', 'name'].includes(args.fieldSlug) && !/^spec_[a-z0-9_]{1,75}$/.test(args.fieldSlug)) throw new CatalogRecordsError('该字段不支持全文读取。');
  if ([args.recordId, args.importId, args.bulkId].filter(Boolean).length !== 1 || args.side && !['before', 'after'].includes(args.side)) throw new CatalogRecordsError('全文引用不正确。');
  let value: unknown;
  if (args.recordId) {
    if (!Number.isSafeInteger(args.expectedRevision) || args.rowKey || args.side === 'before') throw new CatalogRecordsError('请重新读取目录项后查看全文。');
    value = evidenceValues((await store.get(args.recordId, args.expectedRevision)).item)[args.fieldSlug];
  } else if (args.bulkId) {
    if (!args.rowKey || args.side === 'before') throw new CatalogRecordsError('导入行引用不正确。');
    value = await bulk.fieldText(args.bulkId, args.rowKey, args.fieldSlug);
  } else {
    const review = await store.review(args.importId);
    const change = review?.planned.find(change => change.item.line.id === args.rowKey);
    const item = args.side === 'before' ? review?.before[args.rowKey ?? ''] : change?.item;
    if (!change || !item) throw new CatalogRecordsError('这项核对内容已不存在，请重新读取。');
    value = evidenceValues(item)[args.fieldSlug];
  }
  if (typeof value !== 'string') throw new CatalogRecordsError('这项内容没有文字全文。');
  return { value };
}
/** 界面不能用裁剪后的规格参与确认校验；完整校验仍由导入服务完成。 */
export function importRowText(review: ImportReview, rowKey: string, fieldSlug: string): unknown {
  const row = review.rows.find(row => row.rowKey === rowKey);
  if (!row) throw new CatalogRecordsError('导入行引用已失效。');
  if (fieldSlug.startsWith('spec_')) {
    const json = JSON.parse(String(row.values.specifications_json ?? '{}'));
    return json.items?.find((item: { fieldSlug: string }) => item.fieldSlug === fieldSlug)?.value;
  }
  return row.values[fieldSlug];
}
