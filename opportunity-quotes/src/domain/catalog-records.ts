import type { SpecificationDefinition } from './catalog-specifications.js';
import { validateCatalog, type CatalogItem } from './catalog.js';

export class CatalogRecordsError extends Error {}
export class PlatformPayloadTooLargeError extends Error {}
export type CatalogRecord = { objectSlug: string; recordId: string; revision: number; values: Record<string, unknown> };
export type CatalogEntry = { item: CatalogItem; recordId: string; revision: number; productId: string; enabled: boolean };
export type CatalogPage = { items: CatalogEntry[]; nextCursor: string | null; retrievalStatus?: string; resultScope?: 'catalog_page' | 'candidates' };
export type CatalogBinding = {
  schemaVersion: 2; productsSlug: string; pricesSlug: string; state: 'preparing' | 'active';
};
export type ImportRow = { rowKey: string; ordinal: number; operation: 'create' | 'update'; recordId?: string; expectedRevision?: number; values: Record<string, unknown>; sourceRef: Record<string, unknown>; payloadDigest?: string };
export type ImportReview = { importId: string; objectSlug: string; sourceDescription: string; state: 'preparing' | 'pending' | 'running' | 'completed' | 'partial' | 'failed' | 'cancel_requested' | 'cancelled' | 'interrupted'; confirmationDigest: string | null; preparation?: { prepared: number; total: number; nextAfter: number | null }; total: number; processed: number; succeeded: number; failed: number; failureCode: string | null; rows: ImportRow[]; receipts: { rowKey: string; status: string; recordId: string | null; recordRevision: number | null; errorCode: string | null }[]; nextAfter: number | null };

export function catalogItem(value: unknown): CatalogItem {
  // 单项沿用完整的确定性报价/计价校验；这里的预算不限制目录总条数。
  return validateCatalog({ schemaVersion: 1, confirmed: true, items: [value] }, 256 * 1024).items[0]!;
}
/** 公开字段可直接用于通用导入；十进制金额保持字符串，不经过浮点数。 */
export function itemFromPriceValues(values: Record<string, unknown>, definitions: SpecificationDefinition[] = []): CatalogItem {
  let specifications: unknown[] = [];
  if (values.specifications_json != null && values.specifications_json !== '') {
    if (typeof values.specifications_json === 'string' && new TextEncoder().encode(values.specifications_json).length > 112 * 1024) throw new CatalogRecordsError('单个产品的规格超过 112 KiB，请拆分产品资料。');
    if (typeof values.specifications_json !== 'string') throw new CatalogRecordsError('规格资料不是有效 JSON 文本。');
    let payload: { version?: unknown; items?: unknown };
    try { payload = JSON.parse(values.specifications_json); }
    catch { throw new CatalogRecordsError('规格 JSON 已损坏，请核对原资料。'); }
    if (!payload || payload.version !== 1 || !Array.isArray(payload.items) || Object.keys(payload).some(key => !['version', 'items'].includes(key))) throw new CatalogRecordsError('规格 JSON 格式不兼容。');
    specifications = payload.items;
  } else {
    specifications = definitions.filter(definition => values[definition.fieldSlug] != null).map(definition => ({ ...definition, value: values[definition.fieldSlug] }));
  }
  const item = {
    ...(specifications.length ? { specifications } : {}),
    mode: values.category, currency: values.currency, free: values.free,
    ...(values.code ? { code: values.code } : {}),
    line: { id: values.catalog_key, name: values.name, description: values.description, unit: values.unit,
      quantity: values.default_quantity, price: values.unit_price, discount: '0', kind: values.pricing_mode, included: true,
      ...(values.pricing_mode === 'tier' ? { tier: { minimum: values.tier_minimum, threshold: values.tier_threshold, abovePrice: values.tier_above_price } } : {}) },
  };
  if (values.pricing_mode !== 'tier' && [values.tier_minimum, values.tier_threshold, values.tier_above_price].some(value => value !== '' && value != null)) throw new CatalogRecordsError('非阶梯计费不能包含阶梯条件。');
  return catalogItem(item);
}
export function normalizeRecordSpecifications(input: Record<string, unknown>, definitions: SpecificationDefinition[]) {
  // 公开Record将Decimal保真返回字符串；仅在正式数值属性读取处归一化。
  const values = { ...input };
  for (const definition of definitions) {
    const value = values[definition.fieldSlug];
    if (definition.type === 'number' && typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) values[definition.fieldSlug] = Number(value);
  }
  return values;
}
export function entryFromRecord(record: CatalogRecord, definitions: SpecificationDefinition[] = []): CatalogEntry {
  if (!Number.isSafeInteger(record.revision) || record.revision < 1) throw new CatalogRecordsError('价格记录格式不完整。');
  const values = normalizeRecordSpecifications(record.values, definitions);
  const item = itemFromPriceValues(values, definitions);
  const productId = record.values.product;
  if (typeof productId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(productId)) throw new CatalogRecordsError('价格与产品来源不一致，请管理员核对。');
  if (typeof record.values.enabled !== 'boolean') throw new CatalogRecordsError('目录启用状态不完整。');
  return { item, productId, recordId: record.recordId, revision: record.revision, enabled: record.values.enabled };
}
export function priceValues(item: CatalogItem, productId: string, enabled = true) {
  const validated = catalogItem(item), line = validated.line;
  return { specifications_json: specificationJson(validated), search_summary: catalogSearchSummary(validated), name: line.name, catalog_key: line.id, code: validated.code ?? '', product: productId,
    currency: validated.currency, category: validated.mode, description: line.description, unit: line.unit,
    default_quantity: line.quantity, unit_price: line.price, pricing_mode: line.kind, free: validated.free,
    tier_minimum: line.tier?.minimum ?? '', tier_threshold: line.tier?.threshold ?? '', tier_above_price: line.tier?.abovePrice ?? '', enabled };
}
export function productValues(item: CatalogItem) {
  const validated = catalogItem(item);
  return { specifications_json: specificationJson(validated), search_summary: catalogSearchSummary(validated), name: validated.line.name, catalog_key: validated.line.id, code: validated.code ?? '', description: validated.line.description, unit: validated.line.unit };
}
/** 比较的是这次读取/选中的Record版本；不把配置revision冒充全部目录的版本。 */
export async function catalogSelectionRevision(entries: CatalogEntry[], bindingRevision: number): Promise<number> {
  const identity = entries.map(entry => [entry.recordId, entry.revision]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([bindingRevision, identity])));
  return Number.parseInt(Array.from(new Uint8Array(hash)).slice(0, 6).map(byte => byte.toString(16).padStart(2, '0')).join(''), 16);
}

/** JSON 不含原始私有引用；参数、单位及值的语义完全归 App。 */
export function specificationJson(item: CatalogItem): string {
  const value = JSON.stringify({ version: 1, items: item.specifications ?? [] });
  if (new TextEncoder().encode(value).length > 112 * 1024) throw new CatalogRecordsError('单个产品的规格超过 112 KiB，请拆分产品资料。');
  return value;
}
export function evidenceValues(item: CatalogItem): Record<string, unknown> {
  return { ...priceValues(item, 'source-validation'), ...Object.fromEntries((item.specifications ?? []).map(spec => [spec.fieldSlug, spec.value])) };
}

/** 仅为候选召回构建有界摘要，正式说明与规格 JSON 保持完整。 */
export function catalogSearchSummary(item: CatalogItem): string {
  const full = [item.line.description, ...(item.specifications ?? []).map(spec => `${spec.label} ${spec.value}${spec.unit ?? ''}`)].join('；');
  let result = '', bytes = 0;
  for (const character of full) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > 1024) break;
    result += character; bytes += size;
  }
  return result;
}

/** 对话只冻结选择身份与版本；长规格由工具按原权限读取，避免撑满轮次输入。 */
export function catalogReferenceSnapshot(entry: CatalogEntry) {
  return { snapshotScope: 'identity' as const, recordId: entry.recordId, revision: entry.revision,
    name: entry.item.line.name, ...(entry.item.code ? { code: entry.item.code } : {}),
    specificationCount: entry.item.specifications?.length ?? 0 };
}

/** 准备中的行可能尚未通过业务校验；核对界面不能让单行错误中断整个会话。 */
export function catalogReviewItem(values: Record<string, unknown>): CatalogItem | null {
  try { return itemFromPriceValues(values); } catch { return null; }
}
