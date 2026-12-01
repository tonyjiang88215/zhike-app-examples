import { specificationDefinitions, specificationValue, type SpecificationValue } from './catalog-specifications.js';
import { jsonBytes, validateQuote, type QuoteLine, type QuoteInput } from './quote.js';
import { presetLabels, newQuote, type Preset } from './presets.js';
export class CatalogValidationError extends Error {}
export type CatalogItem = {
  /** 已确认属性的候选值；缺失代表未知，不自动补零。 */
  specifications?: SpecificationValue[];
  /** 企业给定的产品/服务编码，保留前导零；不是数据库唯一键或Record ID。 */
  code?: string;
  /** 仅新目录reader附加的真实来源，AI输入与旧配置不接受自行声明。 */
  source?: { recordId: string; revision: number };
  /** 检索分类，不强制切换报价税率或商业条件。 */
  mode: Preset;
  currency: QuoteInput['currency'];
  /** 管理员确认允许零单价，不代表整个产品的所有价格档均免费。 */
  free: boolean;
  /** 目录标准价与默认数量；选入时复制为独立的报价行。 */
  line: QuoteLine;
};
export type QuoteCatalog = { schemaVersion: 1; /** 企业目录已由管理员明确确认，可用于正式保存。 */ confirmed: boolean; items: CatalogItem[]; /** 管理员为场景模板配置本企业的稳定目录引用，沿用目录 CAS。 */ templateBindings?: { templateId: string; catalogIds: string[] }[] };
export type CatalogState = { catalog: QuoteCatalog; revision: number; /** 当前仅为按需检索的目录上下文，不是完整目录。 */ paged?: boolean };
const strict = (value: unknown, keys: string[]): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new CatalogValidationError('目录格式不正确。');
  return value as Record<string, unknown>;
};
/** 目录是有界管理配置；不是报价正文，也不保存客户或商机数据。 */
export function validateCatalog(value: unknown, maximumBytes = 48 * 1024): QuoteCatalog {
  const root = strict(value, ['schemaVersion', 'confirmed', 'items', 'templateBindings']);
  if (root.schemaVersion !== 1 || typeof root.confirmed !== 'boolean' || !Array.isArray(root.items) || (root.confirmed && !root.items.length) || root.items.length > 50) throw new CatalogValidationError('目录须包含 1–50 项产品或服务。');
  const items = root.items.map(value => {
    const item = strict(value, ['mode', 'currency', 'free', 'line', 'code', 'specifications']);
    if (item.code !== undefined && (typeof item.code !== 'string' || !item.code.trim() || item.code.length > 100)) throw new CatalogValidationError('产品编码须为1–100字符，保留资料中的原始编码。');
    if (typeof item.mode !== 'string' || !Object.hasOwn(presetLabels, item.mode) || typeof item.free !== 'boolean') throw new CatalogValidationError('目录分类或免费标识不正确。');
    const quote = validateQuote({ ...newQuote('equipment'), delivery: '目录校验', currency: item.currency, lines: [item.line] });
    const line = quote.lines[0]!;
    if (line.catalogItemId !== undefined) throw new CatalogValidationError('目录条目不能带报价来源。');
    if (!line.included || line.discount !== '0') throw new CatalogValidationError('目录项须启用，优惠由具体报价填写。');
    if ((Number(line.price) === 0 || line.tier && Number(line.tier.abovePrice) === 0) && !item.free) throw new CatalogValidationError(`${line.name} 缺少有效价格；免费项目须显式确认。`);
    let specifications: SpecificationValue[] | undefined;
    if (item.specifications !== undefined) {
      if (!Array.isArray(item.specifications)) throw new CatalogValidationError('规格应为属性列表。');
      const definitions = specificationDefinitions(item.specifications.map(({ value, ...definition }) => definition));
      specifications = item.specifications.map((value, index) => specificationValue(value, definitions[index]!));
    }
    return { ...(specifications?.length ? { specifications } : {}), mode: item.mode as Preset, currency: quote.currency, free: item.free, line, ...(item.code === undefined ? {} : { code: item.code as string }) };
  });
  if (new Set(items.map(item => item.line.id)).size !== items.length) throw new CatalogValidationError('目录项目编号重复。');
  let templateBindings: QuoteCatalog['templateBindings'];
  if (root.templateBindings !== undefined) {
    if (!Array.isArray(root.templateBindings) || root.templateBindings.length > 8) throw new CatalogValidationError('模板组合最多8套。');
    templateBindings = root.templateBindings.map(value => {
      const binding = strict(value, ['templateId', 'catalogIds']);
      if (typeof binding.templateId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(binding.templateId) || !Array.isArray(binding.catalogIds) || binding.catalogIds.length > 20 || binding.catalogIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) || new Set(binding.catalogIds).size !== binding.catalogIds.length) throw new CatalogValidationError('模板目录组合格式不正确。');
      return { templateId: binding.templateId, catalogIds: binding.catalogIds as string[] };
    });
    if (new Set(templateBindings.map(binding => binding.templateId)).size !== templateBindings.length) throw new CatalogValidationError('模板组合重复。');
  }
  const catalog: QuoteCatalog = { schemaVersion: 1, confirmed: root.confirmed, items, ...(templateBindings === undefined ? {} : { templateBindings }) };
  if (jsonBytes(catalog) > maximumBytes) throw new CatalogValidationError(`本次目录内容超过 ${maximumBytes / 1024} KiB，请减少本次核对项目。`);
  return catalog;
}
export function emptyCatalog(): QuoteCatalog { return { schemaVersion: 1, confirmed: false, items: [] }; }
/** 选入后是独立行；同一商品可按不同规格或交付阶段多次加入。 */
export function catalogLine(item: CatalogItem): QuoteLine {
  return { ...item.line, catalogItemId: item.line.id, ...(item.source ? { catalogRecordId: item.source.recordId, catalogRevision: item.source.revision } : {}), id: `line_${crypto.randomUUID().replaceAll('-', '')}`, ...(item.line.tier ? { tier: { ...item.line.tier } } : {}) };
}
