import { Forms, type FormHandle, type FormValues, type FormFieldErrors, type FormValidationResult } from '@77-zhike/app-sdk/forms';
import type { QuoteInput, QuoteLine } from '../domain/quote.js';
import { quoteIssues } from '../domain/quote.js';
import { presetLabels } from '../domain/presets.js';

export const currencyOptions = [{ value: 'CNY', label: '人民币 CNY' }, { value: 'USD', label: '美元 USD' }];
export const presetOptions = Object.entries(presetLabels).map(([value, label]) => ({ value, label }));
export const lineFields = {
  id: Forms.string().label('项目编号').max(80),
  name: Forms.string().label('产品 / 服务名称').max(160),
  description: Forms.string().label('规格 / 服务范围').max(1000),
  unit: Forms.string().label('单位').max(32),
  quantity: Forms.string().label('数量 / 工作量').max(13),
  price: Forms.string().label('未税单价').max(13),
  discount: Forms.string().label('优惠 %').max(13),
  kind: Forms.enum([{ value: 'once', label: '一次性 / 按数量' }, { value: 'monthly', label: '每月计费' }, { value: 'tier', label: '两档数量价格' }]).label('计价方式'),
  included: Forms.boolean().label('计入报价'),
  minimum: Forms.string().label('起订量').max(13),
  threshold: Forms.string().label('第一档上限').max(13),
  abovePrice: Forms.string().label('超档单价（未税）').max(13),
};
const { minimum: _minimum, threshold: _threshold, abovePrice: _abovePrice, ...quoteLineFields } = lineFields;
export const quoteSchema = Forms.schema({
  batchDiscount: Forms.string().label('批量优惠 %').max(13),
  deliverables: Forms.string().label('交付成果').max(3000),
  acceptance: Forms.string().label('验收与确认').max(3000),
  exclusions: Forms.string().label('不包含的服务与费用').max(3000),
  title: Forms.string().label('方案名称').max(160),
  validUntil: Forms.plainDate().label('有效期至'),
  currency: Forms.enum(currencyOptions).label('币种'),
  tax: Forms.string().label('税率 %').max(13),
  months: Forms.string().label('合同周期（月）').max(2),
  volumeMode: Forms.enum([{ value: 'all', label: '整单档价' }, { value: 'graduated', label: '分段累进' }]).label('档价方式'),
  delivery: Forms.string().label('交付安排').max(10000),
  deliveryRest: Forms.string().label('交付安排（续）').max(3000),
  warranty: Forms.string().label('质保与支持').max(10000),
  warrantyRest: Forms.string().label('质保与支持（续）').max(3000),
  note: Forms.string().label('对客条款').max(10000),
  noteRest: Forms.string().label('对客条款（续）').max(3000),
  internalNote: Forms.string().label('内部备注').max(4000),
  serviceStart: Forms.plainDate().label('服务开始日期'),
  billing: Forms.enum([{ value: 'monthly', label: '按月预付' }, { value: 'quarterly', label: '按季预付' }, { value: 'annual', label: '按年预付' }, { value: 'prepaid', label: '全期预付' }]).label('结算频率'),
  quota: Forms.string().label('服务额度与频次').max(3000),
  overage: Forms.string().label('超额与范围变更').max(1000),
  renewal: Forms.string().label('续约与退出约定').max(1000),
  lines: Forms.array({ ...quoteLineFields, selected: Forms.boolean().label('选中明细') }).label('报价明细').min(1).max(20),
  projectItems: Forms.array({ lineId: Forms.string().label('对应明细').max(80), basis: Forms.enum([{ value: 'quantity', label: '按数量计价' }, { value: 'fixed', label: '成果固定价' }, { value: 'effort', label: '人天估算' }]).label('项目计价'), outcome: Forms.string().label('本项交付成果').max(1000), acceptance: Forms.string().label('本项验收依据').max(1000) }).label('项目成果').max(20),
  payments: Forms.array({ name: Forms.string().label('付款触发条件').max(160), percent: Forms.string().label('付款比例 %').max(13) }).label('付款计划').min(1).max(5),
});
export type QuoteForm = FormHandle<typeof quoteSchema>;
export type QuoteValues = FormValues<typeof quoteSchema>;
/** 诊断回传 SDK 字段路径；档价弹窗字段由明细提示定位。 */
export function quoteFormErrors(input: QuoteInput, formError: string): FormValidationResult<typeof quoteSchema> {
  const fields: Record<string, unknown> = {}, arrays: Record<string, string> = {};
  for (const issue of quoteIssues(input)) {
    let field = issue.field, array = '', index = issue.index;
    if (issue.lineId && ['outcome', 'acceptance'].includes(field)) { array = 'projectItems'; index = input.projectItems?.findIndex(item => item.lineId === issue.lineId); }
    else if (issue.lineId && field in quoteLineFields) array = 'lines';
    else if (issue.lineId) { arrays.lines = issue.message; continue; }
    else if (field === 'payments') { arrays.payments = issue.message; continue; }
    else { const match = /^payments\[(\d+)\]\.(name|percent)$/.exec(field); if (match) { array = 'payments'; index = Number(match[1]); field = match[2]!; } }
    if (array && index !== undefined && index >= 0) { const rows = (fields[array] ??= []) as (Record<string, string> | null)[]; while (rows.length <= index) rows.push(null); rows[index] = { ...rows[index], [field]: issue.message }; }
    else if (field in quoteSchema.fields) fields[field] = issue.message;
  }
  return { formError, fieldErrors: fields as FormFieldErrors<typeof quoteSchema>, arrayErrors: arrays };
}
export type LineValues = QuoteValues['lines'][number];
type ReadonlyValues = Omit<Readonly<QuoteValues>, 'lines' | 'payments' | 'projectItems'> & { readonly lines: readonly Readonly<LineValues>[]; readonly payments: readonly Readonly<QuoteValues['payments'][number]>[]; readonly projectItems: readonly Readonly<QuoteValues['projectItems'][number]>[] };
/** 目录来源属于不可编辑的行身份；SDK 行结构只保留 12 个叶字段。 */
export type LineSources = ReadonlyMap<string, string | { catalogItemId: string; catalogRecordId: string; catalogRevision: number } | undefined>;
export function lineSource(line: QuoteLine): LineSources extends ReadonlyMap<string, infer Value> ? Value : never {
  return line.catalogItemId && line.catalogRecordId && line.catalogRevision ? { catalogItemId: line.catalogItemId, catalogRecordId: line.catalogRecordId, catalogRevision: line.catalogRevision } : line.catalogItemId;
}
export type LineRules = ReadonlyMap<string, QuoteLine['tier']>;
type CatalogLineValues = FormValues<{ fields: typeof lineFields }>;
export function lineToValues(line: QuoteLine): CatalogLineValues {
  return { id: line.id, name: line.name, description: line.description, unit: line.unit, quantity: line.quantity, price: line.price, discount: line.discount, kind: line.kind, included: line.included, minimum: line.tier?.minimum ?? '1', threshold: line.tier?.threshold ?? '100', abovePrice: line.tier?.abovePrice ?? line.price };
}
export function quoteLineToValues(line: QuoteLine): LineValues {
  const { minimum: _minimum, threshold: _threshold, abovePrice: _abovePrice, ...values } = lineToValues(line);
  return { ...values, selected: false };
}
export function valuesToLine(value: Readonly<LineValues | CatalogLineValues>, sources?: LineSources, rules?: LineRules): QuoteLine {
  const { selected: _selected, minimum, threshold, abovePrice, ...line } = { selected: false, minimum: '1', threshold: '100', abovePrice: value.price, ...value };
  const source = sources?.get(value.id);
  return { ...line, kind: value.kind as QuoteLine['kind'], ...(typeof source === 'string' ? { catalogItemId: source } : source ?? {}), ...(value.kind === 'tier' ? { tier: rules?.get(value.id) ?? { minimum, threshold, abovePrice } } : {}) };
}
/** SDK 单字段上限 10000 字符；续段拼接不增加换行、不截断原文。 */
function splitTerm(value: string): [string, string] {
  let end = Math.min(value.length, 10000);
  if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1]!)) end--;
  return [value.slice(0, end), value.slice(end)];
}
export function quoteToValues(input: QuoteInput): QuoteValues {
  const [delivery, deliveryRest] = splitTerm(input.delivery), [warranty, warrantyRest] = splitTerm(input.warranty), [note, noteRest] = splitTerm(input.note);
  const { mode: _mode, templateId: _templateId, serviceContract, commercialReview: _review, projectItems, ...fields } = input;
  return { ...fields, batchDiscount: '', serviceStart: serviceContract?.start ?? null, billing: serviceContract?.billing ?? 'monthly', quota: serviceContract?.quota ?? '', overage: serviceContract?.overage ?? '', renewal: serviceContract?.renewal ?? '', projectItems: projectItems?.map(item => ({ ...item })) ?? [], deliverables: input.deliverables ?? '', acceptance: input.acceptance ?? '', exclusions: input.exclusions ?? '', delivery, deliveryRest, warranty, warrantyRest, note, noteRest, lines: input.lines.map(quoteLineToValues), payments: input.payments.map(item => ({ ...item })) };
}
export function valuesToQuote(values: ReadonlyValues, sources: LineSources, metadata?: Pick<QuoteInput, 'mode' | 'templateId' | 'commercialReview'>, rules?: LineRules, serviceContractEnabled = false): QuoteInput {
  const { batchDiscount: _batchDiscount, deliveryRest, warrantyRest, noteRest, serviceStart, billing, quota, overage, renewal, projectItems, ...fields } = values;
  // 宿主校验严格 JSON，未设置的可选字段必须省略，不能发送 undefined。
  const context = { ...(metadata?.mode === undefined ? {} : { mode: metadata.mode }), ...(metadata?.templateId === undefined ? {} : { templateId: metadata.templateId }), ...(metadata?.commercialReview === undefined ? {} : { commercialReview: metadata.commercialReview }) };
  return { ...fields, ...context, ...(metadata?.mode === 'project' && projectItems.length ? { projectItems: projectItems.map(item => ({ ...item, basis: item.basis as 'quantity' | 'fixed' | 'effort' })) } : {}), ...(metadata?.mode === 'recurring' && (serviceContractEnabled || serviceStart) ? { serviceContract: { start: serviceStart ?? '', billing: billing as 'monthly' | 'quarterly' | 'annual' | 'prepaid', quota, overage, renewal } } : {}), delivery: values.delivery + deliveryRest, warranty: values.warranty + warrantyRest, note: values.note + noteRest, currency: values.currency as QuoteInput['currency'], validUntil: values.validUntil ?? '', volumeMode: values.volumeMode as QuoteInput['volumeMode'], lines: values.lines.map(line => valuesToLine(line, sources, rules)), payments: values.payments.map(item => ({ ...item })) };
}
