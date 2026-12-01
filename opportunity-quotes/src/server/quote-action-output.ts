import type { JsonValue } from '@77-zhike/app-sdk';
import type { QuoteSnapshot } from '../domain/quote.js';
/** 只投影报价业务事实；附件、页内分区和复核指纹始终留在App内部。 */
export function quoteFacts(snapshot: QuoteSnapshot) {
  const { input, totals, document } = snapshot;
  const terms = { delivery: input.delivery, warranty: input.warranty, note: input.note, internalNote: input.internalNote, deliverables: input.deliverables, acceptance: input.acceptance, exclusions: input.exclusions };
  const truncatedFields = Object.entries(terms).filter(([, value]) => value && value.length > 3000).map(([key]) => `terms.${key}`);
  return { title: input.title, currency: input.currency, mode: input.mode, validUntil: input.validUntil, taxPercent: input.tax, ...(input.lines.some(line => line.included && line.kind === 'monthly') ? { months: input.months } : {}), volumeMode: input.volumeMode,
    totalCents: totals.total, baseCents: totals.base, taxCents: totals.tax, onceCents: totals.once, monthlyCents: totals.monthly, discountCents: totals.discount,
    lines: input.lines.map(line => {
      const amount = totals.lines.find(value => value.id === line.id);
      return { ...line, ...(line.kind === 'monthly' ? { billingPeriodMonths: input.months } : {}), ...(amount ? { netCents: amount.net, fullTermNetCents: String(BigInt(amount.net) * (line.kind === 'monthly' ? BigInt(input.months) : 1n)) } : {}) };
    }),
    payments: input.payments.map((payment, index) => ({ ...payment, ...(totals.payments[index] === undefined ? {} : { amountCents: totals.payments[index] }) })),
    terms: Object.fromEntries(Object.entries(terms).map(([key, value]) => [key, value?.slice(0, 3000)])),
    serviceContract: input.serviceContract, projectItems: input.projectItems,
    ...(document ? { number: document.number, issuedAt: document.issuedAt, companyName: document.context.company.name, customer: document.context.customer ? { recordId: document.context.customer.accountId, name: document.context.customer.name } : undefined } : {}),
    coverage: { lineCount: input.lines.length, returnedLineCount: input.lines.length, includesInternalNotes: true, complete: truncatedFields.length === 0, truncatedFields } };
}
export function quoteActionOutput(value: unknown): Record<string, JsonValue> {
  const { snapshot, ...fields } = value as Record<string, unknown>;
  const versionFacts = (value: unknown) => {
    const row = value as Record<string, unknown>;
    if (!row || typeof row.savedAt !== 'string' || !Number.isFinite(Date.parse(row.savedAt))) return value;
    return { ...row, savedAtDisplay: `${new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(row.savedAt))}（北京时间）` };
  };
  if (fields.version) fields.version = versionFacts(fields.version);
  if (Array.isArray(fields.items)) fields.items = fields.items.map(versionFacts);

  const sentFacts = (value: unknown) => { const row = value as Record<string, unknown>; return { id: row.id, recordId: row.recordId, recipient: row.recipient, channel: row.channel, occurredOn: row.occurredOn, period: row.period, status: row.status, source: row.source }; };
  const comparison = fields.comparison as Record<string, unknown> | undefined;
  const differenceFacts = (value: unknown) => { const row = value as { before: string; after: string }; return { ...row, before: row.before.slice(0, 500), after: row.after.slice(0, 500), beforeTruncated: row.before.length > 500, afterTruncated: row.after.length > 500 }; };
  const changes = Array.isArray(fields.changes) ? fields.changes : undefined;
  const comparisonChanges = comparison?.changes as unknown[] | undefined;
  const projected = { ...fields,
    ...(changes ? { changes: changes.slice(0, 5).map(differenceFacts), changeCoverage: { totalChanges: changes.length, returnedChanges: Math.min(5, changes.length), complete: changes.length <= 5 } } : {}),
    ...(comparison && comparisonChanges ? { comparison: { amountComparable: comparison.deltaCents != null, ...comparison, changes: comparisonChanges.slice(0, 10).map(differenceFacts), coverage: { totalChanges: comparisonChanges.length, returnedChanges: Math.min(10, comparisonChanges.length), complete: comparisonChanges.length <= 10 }, ...(comparison.source ? { source: sentFacts(comparison.source) } : {}) } } : {}),
    ...(Array.isArray(fields.candidates) ? { candidates: fields.candidates.map(sentFacts) } : {}), ...(snapshot ? { quote: quoteFacts(snapshot as QuoteSnapshot) } : {}) };
  // SDK封闭Schema不支持联合类型；不可比金额不提供数值，原因仍原样保留。
  const cleaned = JSON.parse(JSON.stringify(projected, (_key, item) => item === null ? undefined : item)) as Record<string, JsonValue>;
  if (new TextEncoder().encode(JSON.stringify(cleaned)).byteLength > 60 * 1024) throw new Error('本次资料超过60 KiB，请缩小报价或目录读取范围。');
  return cleaned;
}
export function catalogActionOutput(value: unknown) {
  const result = value as Record<string, unknown>;
  const items = result.items as { item?: unknown; recordId?: string; revision?: number }[];
  return quoteActionOutput({ ...result, items: items.map(row => {
    const item = (row.item ?? row) as import('../domain/catalog.js').CatalogItem;
    return { name: item.line.name, code: item.code, ...(row.recordId ? { recordId: row.recordId, revision: row.revision } : {}), itemId: item.line.id, id: item.line.id, mode: item.mode, currency: item.currency, free: item.free, description: item.line.description, unit: item.line.unit, quantity: item.line.quantity, price: item.line.price, discount: item.line.discount, kind: item.line.kind, included: item.line.included, ...(item.line.tier ? { tier: item.line.tier } : {}),
      specifications: (item.specifications ?? []).slice(0, 20).map(spec => ({ ...spec, value: String(spec.value).slice(0, 500), truncated: String(spec.value).length > 500 })), specificationCoverage: { totalSpecifications: item.specifications?.length ?? 0, returnedSpecifications: Math.min(20, item.specifications?.length ?? 0), complete: (item.specifications?.length ?? 0) <= 20 } };
  }) });
}
