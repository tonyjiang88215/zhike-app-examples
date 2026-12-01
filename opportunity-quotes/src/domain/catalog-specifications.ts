export class CatalogSpecificationsError extends Error {}
/** 属性定义由管理员核对；规格语义归 App，值保存在逐产品 JSON 中。 */
export type SpecificationDefinition = { fieldSlug: string; label: string; type: 'text' | 'number' | 'boolean'; unit?: string };
export type SpecificationValue = SpecificationDefinition & { value: string | number | boolean };
export function specificationDefinitions(input: unknown): SpecificationDefinition[] {
  if (!Array.isArray(input) || input.length > 40) throw new CatalogSpecificationsError('规格属性最多40项，请合并重复含义。');
  const result = input.map((entry: SpecificationDefinition) => {
    if (!entry || Object.keys(entry).some(key => !['fieldSlug', 'label', 'type', 'unit'].includes(key)) || !/^spec_[a-z][a-z0-9_]{0,40}$/.test(entry.fieldSlug) || typeof entry.label !== 'string' || !entry.label.trim() || entry.label.length > 50 || !['text', 'number', 'boolean'].includes(entry.type) || entry.unit !== undefined && (entry.type !== 'number' || typeof entry.unit !== 'string' || !entry.unit.trim() || entry.unit.length > 20)) throw new CatalogSpecificationsError('请核对规格名称、类型和计量单位。');
    return { fieldSlug: entry.fieldSlug, label: entry.label.trim(), type: entry.type, ...(entry.unit ? { unit: entry.unit } : {}) };
  });
  if (new Set(result.map(item => item.fieldSlug)).size !== result.length || new Set(result.map(item => item.label)).size !== result.length) throw new CatalogSpecificationsError('规格名称或编号重复，请复用已有属性。');
  return result;
}
const unitFactors: Record<string, { dimension: string; factor: number }> = {
  V: { dimension: 'voltage', factor: 1 }, mV: { dimension: 'voltage', factor: 0.001 }, kV: { dimension: 'voltage', factor: 1000 },
  mm: { dimension: 'length', factor: 0.001 }, cm: { dimension: 'length', factor: 0.01 }, m: { dimension: 'length', factor: 1 },
  g: { dimension: 'mass', factor: 0.001 }, kg: { dimension: 'mass', factor: 1 },
  h: { dimension: 'duration', factor: 1 }, min: { dimension: 'duration', factor: 1 / 60 },
};
/** AI提供原始数值和原单位；只做已知同维度换算，不把天猜成人天或工作时长。 */
export function specificationValue(input: SpecificationValue, definition: SpecificationDefinition): SpecificationValue {
  if (!input || Object.keys(input).some(key => !['fieldSlug', 'label', 'type', 'unit', 'value'].includes(key)) || input.fieldSlug !== definition.fieldSlug || input.label !== definition.label || input.type !== definition.type || typeof input.value !== (definition.type === 'text' ? 'string' : definition.type) || typeof input.value === 'string' && (!input.value.trim() || new TextEncoder().encode(input.value).length > 128 * 1024) || typeof input.value === 'number' && (!Number.isFinite(input.value) || Math.abs(input.value) > Number.MAX_SAFE_INTEGER)) throw new CatalogSpecificationsError('规格值与已确认的属性不一致；未知参数请留空。');
  let value = input.value;
  if (input.unit !== definition.unit) {
    const from = unitFactors[input.unit ?? ''], to = unitFactors[definition.unit ?? ''];
    if (typeof value !== 'number' || !from || !to || from.dimension !== to.dimension) throw new CatalogSpecificationsError('该规格单位不能可靠换算，请先核对单位。');
    value = Number((value * from.factor / to.factor).toPrecision(15));
  }
  return { ...definition, value };
}
