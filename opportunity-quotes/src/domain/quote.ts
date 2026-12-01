import type { Preset } from './presets.js';
import { validateDocument, type QuoteDocument, type DocumentContext } from './document.js';
export const budgets = { snapshotBytes: 48 * 1024, functionBytes: 256 * 1024, lines: 20, payments: 5 } as const;

export type QuoteLine = {
  id: string;
  /** 稳定目录来源；旧快照与临时增项可缺省，不能冒充行身份。 */
  catalogItemId?: string;
  /** 选入时冻结的标准价记录及业务revision；旧目录/临时项同时缺省。 */
  catalogRecordId?: string;
  catalogRevision?: number;
  name: string;
  description: string;
  unit: string;
  /** 非负十进制字符串，最多 8 位整数、4 位小数；数量须大于零。 */
  quantity: string;
  /** 币种主单位的单价，不使用浮点数传输。 */
  price: string;
  /** 百分比，例如 "10" 表示优惠 10%。 */
  discount: string;
  kind: 'once' | 'monthly' | 'tier';
  included: boolean;
  /** 档价的起订量、第一档上限和超档单价，随报价冻结。 */
  tier?: { minimum: string; threshold: string; abovePrice: string };
}
export type QuoteInput = {
  /** 旧报价可缺省；显式身份用于历史重开，不按名称猜模式。 */
  mode?: Preset;
  /** 场景来源仅用于说明，不是价格或客户身份。 */
  templateId?: string;
  /** 对客成果或月度服务内容，原文保留，最多3000字符。 */
  deliverables?: string;
  /** 双方确认的验收依据或月度核对方式；不是审批状态。 */
  acceptance?: string;
  /** 本次范围以外的工作与费用，客户件明确展示。 */
  exclusions?: string;
  /** 与真实明细 ID 绑定；固定成果按1项，人天估算按人天工作量。旧报价缺省。 */
  projectItems?: { lineId: string; basis: 'quantity' | 'fixed' | 'effort'; outcome: string; acceptance: string }[];
  /** 整月服务合同；结算周期只分配既有合同金额，不另行计价。 */
  serviceContract?: { start: string; billing: 'monthly' | 'quarterly' | 'annual' | 'prepaid'; quota: string; overage: string; renewal: string };
  /** 商务复核的内容指纹，不是权限或审批凭证。 */
  commercialReview?: { scope: string; terms: string };
  title: string;
  currency: 'CNY' | 'USD';
  /** 仅日期，无时区；合法性校验不以测试机今天为报价日期。 */
  validUntil: string;
  tax: string;
  /** 合同期 1–60 个整月，仅影响 monthly 明细。 */
  months: string;
  volumeMode: 'all' | 'graduated';
  lines: QuoteLine[];
  delivery: string;
  warranty: string;
  /** 对客条款，保存原文，不 trim 或截断。 */
  note: string;
  /** 内部备注，不进入客户输出模型。 */
  internalNote: string;
  payments: { name: string; percent: string }[];
}
export type LineAmount = { id: string; raw: string; net: string; discount: string }
export type QuoteTotals = {
  /** 金额均为分的十进制整数字符串；monthly 为每月净额。 */
  once: string;
  monthly: string;
  discount: string;
  base: string;
  tax: string;
  total: string;
  lines: LineAmount[];
  /** 含税总额按累计比例分配，每阶段非负且合计精确。 */
  payments: string[];
}
export type QuoteSnapshot = {
  schemaVersion: 1;
  pricingVersion: 'quote-pricing.v1';
  input: QuoteInput;
  /** 已保存合计；历史读取只校验，不自动调用新计价规则。 */
  totals: QuoteTotals;
  /** 同一报价方案从起草到后续版本沿用的对话分区；旧快照缺省时按记录ID恢复，不授予权限。 */
  conversationScenario?: string;
  /** 文书来源随版本冻结；旧快照没有该字段，不回填当前 CRM。 */
  document?: QuoteDocument;
}

export class QuoteValidationError extends Error {
  constructor(message: string) { super(message); this.name = 'QuoteValidationError'; }
}
const fail = (message: string): never => { throw new QuoteValidationError(message); };
export function validateConversationScenario(value: unknown): string {
  if (typeof value !== 'string' || !/^quote:[A-Za-z0-9_-]{1,58}$/.test(value)) return fail('报价对话分区不合法。');
  return value;
}
const object = (value: unknown, keys: string[], label: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return fail(`${label}格式不正确。`);
  if (Object.keys(value).some(key => !keys.includes(key))) return fail(`${label}含不支持的字段。`);
  return value as Record<string, unknown>;
};
const text = (value: unknown, label: string, maximum: number, required = false): string => {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) return fail(`${label}须为${required ? '非空' : ''}文本，最多 ${maximum} 字符。`);
  return value;
};
const choice = <T extends string>(value: unknown, choices: readonly T[], label: string): T => {
  if (typeof value !== 'string' || !choices.includes(value as T)) return fail(`${label}不支持。`);
  return value as T;
};
const decimal = (value: unknown, label: string): bigint => {
  if (typeof value !== 'string' || !/^\d{1,8}(\.\d{1,4})?$/.test(value)) return fail(`${label}须为非负数，最多 8 位整数、4 位小数。`);
  const [integer, fraction = ''] = value.split('.');
  return BigInt(integer!) * 10000n + BigInt(fraction.padEnd(4, '0'));
};
const percent = (value: unknown, label: string): bigint => {
  const parsed = decimal(value, label);
  if (parsed > 1000000n) return fail(`${label}须在 0–100% 之间。`);
  return parsed;
};
const array = (value: unknown, maximum: number, label: string): unknown[] => {
  if (!Array.isArray(value) || !value.length || value.length > maximum) return fail(`${label}须为 1–${maximum} 项。`);
  return value;
};
const round = (value: bigint, divisor: bigint): bigint => (value + divisor / 2n) / divisor;
export function jsonBytes(value: unknown): number { return new TextEncoder().encode(JSON.stringify(value)).byteLength; }
function assertSnapshotBudget(value: unknown): void {
  if (jsonBytes(value) > budgets.snapshotBytes) fail('报价内容超过 48 KiB，请精简条款或拆分方案。');
}

/** 编号与时间均为固定 ASCII 长度；仅估算新版本容量，不生成展示或保存身份。 */
export function assertDocumentSnapshotBudget(snapshot: QuoteSnapshot, context: DocumentContext): void {
  assertSnapshotBudget({ ...snapshot, document: { number: 'Q-00000000-0000-4000-8000-000000000000', issuedAt: '2000-01-01T00:00:00.000Z', context } });
}

export function validateQuote(value: unknown, requireDelivery = true, pricingOnly = false): QuoteInput {
  const input = object(value, ['mode', 'templateId', 'deliverables', 'acceptance', 'exclusions', 'projectItems', 'serviceContract', 'commercialReview', 'title', 'currency', 'validUntil', 'tax', 'months', 'volumeMode', 'lines', 'delivery', 'warranty', 'note', 'internalNote', 'payments'], '报价');
  const title = text(input.title, '方案名称', 160, true);
  const currency = choice(input.currency, ['CNY', 'USD'], '币种');
  const validUntil = text(input.validUntil, '有效日期', 10, true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || Number.isNaN(Date.parse(`${validUntil}T00:00:00Z`)) || new Date(`${validUntil}T00:00:00Z`).toISOString().slice(0, 10) !== validUntil) fail('有效日期不合法。');
  percent(input.tax, '税率');
  if (typeof input.months !== 'string' || !/^(?:[1-9]|[1-5]\d|60)$/.test(input.months)) fail('合同周期须为 1–60 个整月。');
  const volumeMode = choice(input.volumeMode, ['all', 'graduated'], '档价方式');
  const lines = array(input.lines, budgets.lines, '报价明细').map(value => {
    const item = object(value, ['id', 'name', 'description', 'unit', 'quantity', 'price', 'discount', 'kind', 'included', 'tier', 'catalogItemId', 'catalogRecordId', 'catalogRevision'], '明细');
    const id = text(item.id, '明细标识', 80, true);
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) fail('明细标识不合法。');
    const catalogItemId = item.catalogItemId === undefined ? undefined : text(item.catalogItemId, '目录来源', 80, true);
    if (catalogItemId !== undefined && !/^[a-zA-Z0-9_-]+$/.test(catalogItemId)) fail('目录来源不合法。');
    let catalogSource: Pick<QuoteLine, 'catalogRecordId' | 'catalogRevision'> = {};
    if (item.catalogRecordId !== undefined || item.catalogRevision !== undefined) {
      const record = text(item.catalogRecordId, '标准价来源', 80, true);
      if (!catalogItemId || !/^[a-zA-Z0-9_-]+$/.test(record) || !Number.isSafeInteger(item.catalogRevision) || Number(item.catalogRevision) < 1) fail('标准价来源与版本须同时完整。');
      catalogSource = { catalogRecordId: record, catalogRevision: Number(item.catalogRevision) };
    }
    const kind = choice(item.kind, ['once', 'monthly', 'tier'], '计价类型');
    const quantity = decimal(item.quantity, '数量');
    if (quantity <= 0n) fail('数量须大于零。');
    decimal(item.price, '单价'); percent(item.discount, '优惠');
    if (typeof item.included !== 'boolean') fail('是否计入报价须为布尔值。');
    let tier: QuoteLine['tier'];
    if (kind === 'tier') {
      const rule = object(item.tier, ['minimum', 'threshold', 'abovePrice'], '档价规则');
      const minimum = decimal(rule.minimum, '起订量'), threshold = decimal(rule.threshold, '档价上限');
      decimal(rule.abovePrice, '超档单价');
      if (minimum <= 0n || threshold < minimum) fail('档价上限不得小于起订量。');
      if (item.included && quantity < minimum) fail(`未达到 ${rule.minimum} 的起订量。`);
      tier = { minimum: rule.minimum as string, threshold: rule.threshold as string, abovePrice: rule.abovePrice as string };
    } else if (item.tier !== undefined) fail('普通明细不能附加档价规则。');
    return { id, ...(catalogItemId === undefined ? {} : { catalogItemId }), ...catalogSource, name: text(item.name, '产品名称', 160, true), description: text(item.description, '明细说明', 1000), unit: text(item.unit, '单位', 32, true), quantity: item.quantity as string, price: item.price as string, discount: item.discount as string, kind, included: item.included as boolean, ...(tier ? { tier } : {}) };
  });
  if (new Set(lines.map(line => line.id)).size !== lines.length) fail('明细标识重复。');
  if (!lines.some(line => line.included)) fail('至少一条明细须计入报价。');
  let paymentPercent = 0n;
  const payments = pricingOnly ? [] : array(input.payments, budgets.payments, '付款阶段').map(value => {
    const item = object(value, ['name', 'percent'], '付款阶段');
    paymentPercent += percent(item.percent, '付款比例');
    return { name: text(item.name, '阶段名称', 160, true), percent: item.percent as string };
  });
  if (!pricingOnly && paymentPercent !== 1000000n) fail('付款比例合计须为 100%。');
  const metadata = { ...(input.mode === undefined ? {} : { mode: choice(input.mode, ['equipment', 'distribution', 'project', 'recurring'], '报价模式') }), ...(input.templateId === undefined ? {} : { templateId: text(input.templateId, '模板标识', 80, true) }), ...Object.fromEntries(['deliverables', 'acceptance', 'exclusions'].filter(key => input[key] !== undefined && input[key] !== '').map(key => [key, text(input[key], '服务约定', 3000)])) };
  const validated: QuoteInput = { ...metadata, title, currency, validUntil, tax: input.tax as string, months: input.months as string, volumeMode, lines, delivery: text(input.delivery, '交付安排', 12000, requireDelivery), warranty: text(input.warranty, '质保条款', 12000), note: text(input.note, '对客条款', 12000), internalNote: text(input.internalNote, '内部备注', 4000), payments };
  if (input.projectItems !== undefined) {
    if (validated.mode !== 'project' || !Array.isArray(input.projectItems) || input.projectItems.length > budgets.lines) return fail('项目成果格式不正确。');
    const projectItems = input.projectItems.map(value => {
      const row = object(value, ['lineId', 'basis', 'outcome', 'acceptance'], '项目成果');
      const lineId = text(row.lineId, '对应报价项', 80, true), line = lines.find(item => item.id === lineId);
      if (!line) fail('项目成果须对应当前报价明细。');
      const basis = choice(row.basis, ['quantity', 'fixed', 'effort'], '项目计价');
      if (line!.included && basis === 'fixed' && (decimal(line!.quantity, '数量') !== 10000n || line!.kind !== 'once')) fail('成果固定价须按1项一次性计价，请核对数量与计价方式。');
      if (line!.included && basis === 'effort' && (line!.unit !== '人天' || line!.kind !== 'once')) fail('人天估算须使用人天单位和一次性计价。');
      return { lineId, basis, outcome: text(row.outcome, '交付成果', 1000, requireDelivery && line!.included), acceptance: text(row.acceptance, '验收依据', 1000, requireDelivery && line!.included) };
    });
    validated.projectItems = projectItems;
    if (new Set(projectItems.map(item => item.lineId)).size !== projectItems.length || lines.some(line => line.included && !projectItems.some(item => item.lineId === line.id))) fail('每条项目报价须有唯一对应的成果与验收。');
  }
  if (input.serviceContract !== undefined) {
    if (validated.mode !== 'recurring') fail('服务合同仅用于周期报价。');
    const contract = object(input.serviceContract, ['start', 'billing', 'quota', 'overage', 'renewal'], '服务合同');
    const start = text(contract.start, '服务开始日期', 10, true);
    if (!isPlainDate(start)) fail('服务开始日期不合法。');
    validated.serviceContract = { start, billing: choice(contract.billing, ['monthly', 'quarterly', 'annual', 'prepaid'], '结算频率'), quota: text(contract.quota, '服务额度', 3000, requireDelivery), overage: text(contract.overage, '超额处理', 1000, requireDelivery), renewal: text(contract.renewal, '续约约定', 1000) };
  }
  if (input.commercialReview !== undefined) {
    const review = object(input.commercialReview, ['scope', 'terms'], '商务复核');
    validated.commercialReview = { scope: text(review.scope, '范围核对依据', 16), terms: text(review.terms, '条款核对依据', 16) };
    if (requireDelivery && !reviewIsCurrent(validated)) fail('报价范围或商务条件尚未复核，请核对成果、排除范围和条款后确认。');
  }
  assertSnapshotBudget(validated);
  return validated;
}

function calculateValidated(input: QuoteInput): QuoteTotals {
  let once = 0n, monthly = 0n, discount = 0n;
  const months = BigInt(input.months);
  const lines = input.lines.filter(line => line.included).map(line => {
    const amount = calculateLineAmount(line, input.volumeMode), net = BigInt(amount.net), reduction = BigInt(amount.discount);
    if (line.kind === 'monthly') monthly += net; else once += net;
    discount += reduction * (line.kind === 'monthly' ? months : 1n);
    return amount;
  });
  const base = once + monthly * months, tax = round(base * percent(input.tax, '税率'), 1000000n), total = base + tax;
  let cumulativePercent = 0n, allocated = 0n;
  const payments = input.payments.map(payment => {
    cumulativePercent += percent(payment.percent, '付款比例');
    const cumulativeAmount = round(total * cumulativePercent, 1000000n);
    const amount = cumulativeAmount - allocated; allocated = cumulativeAmount;
    return String(amount);
  });
  return { once: String(once), monthly: String(monthly), discount: String(discount), base: String(base), tax: String(tax), total: String(total), lines, payments };
}
/** 可选项与计入项共用同一规则；不依赖其它行是否填写完成。 */
export function calculateLineAmount(line: QuoteLine, volumeMode: QuoteInput['volumeMode']): LineAmount {
  const quantity = decimal(line.quantity, '数量'), price = decimal(line.price, '单价');
  if (quantity <= 0n) fail('数量须大于零。');
  let raw = round(quantity * price, 1000000n);
  if (line.kind === 'tier') {
    if (!line.tier) fail('档价规则未填写。');
    const minimum = decimal(line.tier!.minimum, '起订量'), threshold = decimal(line.tier!.threshold, '档价上限'), above = decimal(line.tier!.abovePrice, '超档单价');
    if (minimum <= 0n || threshold < minimum) fail('档价上限不得小于起订量。');
    if (quantity < minimum) fail(`未达到 ${line.tier!.minimum} 的起订量。`);
    if (quantity > threshold) raw = volumeMode === 'all' ? round(quantity * above, 1000000n) : round(threshold * price, 1000000n) + round((quantity - threshold) * above, 1000000n);
  }
  const net = round(raw * (1000000n - percent(line.discount, '优惠')), 1000000n);
  return { id: line.id, raw: String(raw), net: String(net), discount: String(raw - net) };
}
/** 付款编辑不影响已有效的价格；结果不能作为正式保存快照。 */
export function calculateDraftPricing(value: unknown): QuoteTotals { return calculateValidated(validateQuote(value, false, true)); }
export function calculateQuote(value: unknown): QuoteTotals { return calculateValidated(validateQuote(value)); }
function buildSnapshot(value: unknown, requireDelivery: boolean): QuoteSnapshot {
  const input = validateQuote(value, requireDelivery);
  const snapshot: QuoteSnapshot = { schemaVersion: 1, pricingVersion: 'quote-pricing.v1', input, totals: calculateValidated(input) };
  assertSnapshotBudget(snapshot);
  return snapshot;
}
export function createSnapshot(value: unknown): QuoteSnapshot { return buildSnapshot(value, true); }
/** 编辑中允许交付暂空以核对金额；服务端正式保存仍调用 createSnapshot。 */
export function createDraftSnapshot(value: unknown): QuoteSnapshot { return buildSnapshot(value, false); }

const cents = (value: unknown): string => {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,25})$/.test(value)) return fail('快照金额不合法。');
  return value;
};
export function readSnapshot(serialized: string): QuoteSnapshot {
  if (typeof serialized !== 'string' || new TextEncoder().encode(serialized).byteLength > budgets.snapshotBytes) fail('报价内容超过 48 KiB。');
  let parsed: unknown;
  try { parsed = JSON.parse(serialized); } catch { return fail('报价快照 JSON 不合法。'); }
  const root = object(parsed, ['schemaVersion', 'pricingVersion', 'input', 'totals', 'conversationScenario', 'document'], '快照');
  if (root.schemaVersion !== 1 || root.pricingVersion !== 'quote-pricing.v1') fail('报价快照版本不支持，请使用兼容版本打开。');
  const input = validateQuote(root.input);
  const saved = object(root.totals, ['once', 'monthly', 'discount', 'base', 'tax', 'total', 'lines', 'payments'], '快照合计');
  const totals: QuoteTotals = {
    once: cents(saved.once), monthly: cents(saved.monthly), discount: cents(saved.discount), base: cents(saved.base), tax: cents(saved.tax), total: cents(saved.total),
    lines: array(saved.lines, budgets.lines, '快照金额明细').map(value => { const line = object(value, ['id', 'raw', 'net', 'discount'], '快照金额明细'); return { id: text(line.id, '金额明细标识', 80, true), raw: cents(line.raw), net: cents(line.net), discount: cents(line.discount) }; }),
    payments: array(saved.payments, budgets.payments, '快照付款金额').map(cents),
  };
  const selected = input.lines.filter(line => line.included);
  if (totals.lines.length !== selected.length || totals.lines.some((line, index) => line.id !== selected[index]!.id || BigInt(line.raw) !== BigInt(line.net) + BigInt(line.discount)) || totals.payments.length !== input.payments.length || totals.payments.reduce((sum, value) => sum + BigInt(value), 0n) !== BigInt(totals.total) || BigInt(totals.total) !== BigInt(totals.base) + BigInt(totals.tax) || BigInt(totals.base) !== BigInt(totals.once) + BigInt(totals.monthly) * BigInt(input.months)) fail('报价快照合计不一致，请核对原始版本。');
  return { schemaVersion: 1, pricingVersion: 'quote-pricing.v1', input, totals,
    ...(root.conversationScenario === undefined ? {} : { conversationScenario: validateConversationScenario(root.conversationScenario) }),
    ...(root.document === undefined ? {} : { document: validateDocument(root.document) }) };
}

export function linePricingExplanation(line: Pick<QuoteLine, 'quantity' | 'price' | 'unit' | 'kind' | 'tier'>, volumeMode: QuoteInput['volumeMode'], currency: QuoteInput['currency']): string {
  if (!line.tier) return `${currency} ${line.price} / ${line.unit}${line.kind === 'monthly' ? '（按月计费）' : ''}`;
  const quantity = decimal(line.quantity, '数量'), threshold = decimal(line.tier.threshold, '上限');
  if (quantity <= threshold) return `成交单价 ${currency} ${line.price} / ${line.unit} · 起订 ${line.tier.minimum} ${line.unit}`;
  if (volumeMode === 'all') return `整单档价 · ${line.quantity} ${line.unit} × ${currency} ${line.tier.abovePrice}（未税，优惠前）`;
  const remainder = quantity - threshold;
  const rest = `${remainder / 10000n}${remainder % 10000n ? '.' + String(remainder % 10000n).padStart(4, '0').replace(/0+$/, '') : ''}`;
  return `分段累进 · ${line.tier.threshold} ${line.unit} × ${currency} ${line.price} + ${rest} ${line.unit} × ${currency} ${line.tier.abovePrice}（未税，优惠前）`;
}
export function publicDocument(snapshot: QuoteSnapshot, draftContext?: DocumentContext | null) {
  const { input, totals } = snapshot;
  const document = draftContext ? { context: draftContext, number: '', issuedAt: '' } : snapshot.document;
  return {
    header: document ? { number: document.number, issuedAt: document.issuedAt,
      company: { name: document.context.company.name, address: document.context.company.address, phone: document.context.company.phone, email: document.context.company.email },
      customer: document.context.customer ? { name: document.context.customer.name, websites: [...document.context.customer.websites] } : null,
      preparedBy: { ...document.context.preparedBy } } : null,
    mode: input.mode ?? null, deliverables: input.deliverables ?? '', acceptance: input.acceptance ?? '', exclusions: input.exclusions ?? '',
    once: totals.once, monthly: totals.monthly,
    title: input.title, currency: input.currency, validUntil: input.validUntil, delivery: input.delivery, warranty: input.warranty, note: input.note,
    lines: input.lines.filter(line => line.included).map(line => ({ name: line.name, description: line.description, unit: line.unit, quantity: line.quantity, price: line.price, discount: line.discount, kind: line.kind, project: input.projectItems?.find(item => item.lineId === line.id) ?? null, pricingExplanation: linePricingExplanation(line, input.volumeMode, input.currency), ...(line.tier ? { tier: { ...line.tier }, volumeMode: input.volumeMode } : {}), net: totals.lines.find(amount => amount.id === line.id)!.net, fullTermNet: String(BigInt(totals.lines.find(amount => amount.id === line.id)!.net) * (line.kind === 'monthly' ? BigInt(input.months) : 1n)) })),
    optionalLines: input.lines.filter(line => !line.included).map(line => { let amount: LineAmount | null = null; try { amount = calculateLineAmount(line, input.volumeMode); } catch { /* 未达起订量的可选项不可承诺加选价格。 */ } return { name: line.name, description: line.description, quantity: line.quantity, unit: line.unit, kind: line.kind, discount: line.discount, net: amount?.net ?? null, fullTermNet: amount ? String(BigInt(amount.net) * (line.kind === 'monthly' ? BigInt(input.months) : 1n)) : null, pricingExplanation: linePricingExplanation(line, input.volumeMode, input.currency) }; }),
    serviceContract: input.serviceContract ? { ...input.serviceContract, end: contractEnd(input.serviceContract.start, Number(input.months)) } : null,
    billingSchedule: billingSchedule(snapshot),
    months: input.months, taxPercent: input.tax, base: totals.base, tax: totals.tax, total: totals.total,
    paymentValid: totals.payments.length === input.payments.length,
    payments: totals.payments.length === input.payments.length ? input.payments.map((payment, index) => ({ name: payment.name, percent: payment.percent, amount: totals.payments[index]! })) : [],
  };
}
export type PublicDocument = ReturnType<typeof publicDocument>;
function isPlainDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
/** 以合同开始日为锚点逐期加月，月底夹取；不逐期累加造成日期漂移。 */
function monthBoundary(start: string, months: number): string {
  const date = new Date(`${start}T00:00:00Z`), day = date.getUTCDate();
  date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString().slice(0, 10);
}
export function contractEnd(start: string, months: number): string {
  return new Date(Date.parse(`${monthBoundary(start, months)}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
}
export const billingLabels = { monthly: '按月预付', quarterly: '按季预付', annual: '按年预付', prepaid: '全期预付' } as const;
export function billingSchedule(snapshot: QuoteSnapshot) {
  const { input, totals } = snapshot, contract = input.serviceContract;
  if (!contract) return [];
  const months = Number(input.months), interval = contract.billing === 'monthly' ? 1 : contract.billing === 'quarterly' ? 3 : contract.billing === 'annual' ? 12 : months;
  let cumulativeBase = 0n, allocatedTax = 0n;
  const result: { start: string; end: string; months: number; once: string; base: string; tax: string; amount: string }[] = [];
  for (let offset = 0; offset < months; offset += interval) {
    const count = Math.min(interval, months - offset), once = offset === 0 ? BigInt(totals.once) : 0n, base = once + BigInt(totals.monthly) * BigInt(count);
    cumulativeBase += base;
    const cumulativeTax = BigInt(totals.base) === 0n ? 0n : round(BigInt(totals.tax) * cumulativeBase, BigInt(totals.base));
    const tax = cumulativeTax - allocatedTax; allocatedTax = cumulativeTax;
    result.push({ start: monthBoundary(contract.start, offset), end: contractEnd(contract.start, offset + count), months: count, once: String(once), base: String(base), tax: String(tax), amount: String(base + tax) });
  }
  return result;
}
/** 内容变化检测，不承担安全鉴权；服务端以相同有界输入重新生成。 */
function contentFingerprint(value: unknown): string {
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(JSON.stringify(value))) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return hash.toString(16).padStart(16, '0');
}
export function reviewBasis(input: QuoteInput): { scope: string; terms: string } {
  return {
    scope: contentFingerprint({ mode: input.mode ?? null, currency: input.currency, tax: input.tax, months: input.months, volumeMode: input.volumeMode, lines: input.lines.map(({ id, catalogItemId, name, description, unit, kind, included, tier }) => ({ id, catalogItemId, name, description, unit, kind, included, tier: tier ? { minimum: tier.minimum, threshold: tier.threshold } : null })), projectItems: input.projectItems ?? null, serviceContract: input.serviceContract ?? null }),
    terms: contentFingerprint({ delivery: input.delivery, warranty: input.warranty, note: input.note, deliverables: input.deliverables ?? '', acceptance: input.acceptance ?? '', exclusions: input.exclusions ?? '', payments: input.payments }),
  };
}
export function reviewIsCurrent(input: QuoteInput): boolean {
  if (!input.commercialReview) return true;
  const basis = reviewBasis(input);
  return basis.scope === input.commercialReview.scope && basis.terms === input.commercialReview.terms;
}
export type QuoteIssue = { section: 'lines' | 'payments' | 'terms'; field: string; message: string; index?: number; lineId?: string };
/** 行级诊断用于输入定位；正式保存仍通过严格白名单校验。 */
export function quoteIssues(input: QuoteInput): QuoteIssue[] {
  const issues: QuoteIssue[] = [];
  const check = (field: string, section: QuoteIssue['section'], action: () => unknown, index?: number, lineId?: string) => { try { action(); } catch (error) { issues.push({ field, section, message: error instanceof Error ? error.message : '请核对输入。', ...(index === undefined ? {} : { index, lineId }) }); } };
  check('title', 'lines', () => text(input.title, '方案名称', 160, true));
  check('validUntil', 'lines', () => { if (!isPlainDate(input.validUntil)) fail('有效日期不合法。'); });
  check('tax', 'lines', () => percent(input.tax, '税率'));
  check('months', 'lines', () => { if (!/^(?:[1-9]|[1-5]\d|60)$/.test(input.months)) fail('合同周期须为1–60个整月。'); });
  input.lines.forEach((line, index) => {
    const row = (field: string, action: () => unknown) => check(field, 'lines', action, index, line.id);
    row('name', () => text(line.name, '产品 / 服务名称', 160, true));
    row('unit', () => text(line.unit, '单位', 32, true));
    row('quantity', () => { if (decimal(line.quantity, '数量') <= 0n) fail('数量须大于零。'); });
    row('price', () => decimal(line.price, '未税单价')); row('discount', () => percent(line.discount, '优惠'));
    if (line.kind === 'tier' && line.tier) {
      row('minimum', () => { const minimum = decimal(line.tier!.minimum, '起订量'); if (minimum <= 0n) fail('起订量须大于零。'); if (line.included && decimal(line.quantity, '数量') < minimum) fail(`未达到${line.tier!.minimum}的起订量。`); });
      row('threshold', () => { if (decimal(line.tier!.threshold, '第一档上限') < decimal(line.tier!.minimum, '起订量')) fail('第一档上限不得小于起订量。'); });
      row('abovePrice', () => decimal(line.tier!.abovePrice, '超档单价'));
    }
    const project = input.projectItems?.find(item => item.lineId === line.id);
    if (project && line.included) {
      row('quantity', () => { if (project.basis === 'fixed' && decimal(line.quantity, '数量') !== 10000n) fail('成果固定价的数量须为1。'); });
      row('unit', () => { if (project.basis === 'effort' && line.unit !== '人天') fail('人天估算的单位须为人天。'); });
      if (!project.outcome.trim()) issues.push({ section: 'lines', field: 'outcome', index, lineId: line.id, message: '请写明本项交付成果。' });
      if (!project.acceptance.trim()) issues.push({ section: 'lines', field: 'acceptance', index, lineId: line.id, message: '请写明本项验收依据。' });
    }
  });
  input.payments.forEach((payment, index) => {
    check(`payments[${index}].name`, 'payments', () => text(payment.name, '付款触发条件', 160, true));
    check(`payments[${index}].percent`, 'payments', () => percent(payment.percent, '付款比例'));
  });
  check('payments', 'payments', () => { if (input.payments.reduce((sum, payment) => sum + percent(payment.percent, '付款比例'), 0n) !== 1000000n) fail('付款比例合计须为100%。'); });
  if (input.serviceContract) {
    check('serviceStart', 'lines', () => { if (!isPlainDate(input.serviceContract!.start)) fail('请填写合法的服务开始日期。'); });
    for (const field of ['quota', 'overage'] as const) check(field, 'terms', () => text(input.serviceContract![field], field === 'quota' ? '服务额度' : '超额处理', 3000, true));
  }
  return issues;
}
export function formatMoney(value: string, currency: QuoteInput['currency']): string {
  const amount = BigInt(cents(value));
  return `${currency === 'CNY' ? '¥' : '$'}${String(amount / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(amount % 100n).padStart(2, '0')}`;
}
