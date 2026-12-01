import type { QuoteRevision, RevisionReceipt } from './quote-revision.js';
import type { QuoteInput } from './quote.js';
import { jsonBytes } from './quote.js';

export type QuoteDraft = { revision?: QuoteRevision; revisionReceipt?: RevisionReceipt; schemaVersion: 1; input: QuoteInput; sourceId: string; opportunityId: string; updatedAt: string; conversationScenario?: string; /** 多份任务内目标；旧单份草稿缺省。 */ quoteId?: string };
export class DraftValidationError extends Error {}
const reject = (): never => { throw new DraftValidationError('临时草稿格式不正确或超过容量，当前输入仍在页面中。'); };
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(key => !keys.includes(key))) return reject();
  return value as Record<string, unknown>;
}
function strings(row: Record<string, unknown>, limits: Record<string, number>) { for (const [key, limit] of Object.entries(limits)) if (typeof row[key] !== 'string' || (row[key] as string).length > limit) reject(); }
/** 接受尚未完成的数值、日期和条款；只校验有界结构，不把草稿冒充正式快照。 */
export function draftInput(value: unknown): QuoteInput {
  const input = object(value, ['mode', 'templateId', 'deliverables', 'acceptance', 'exclusions', 'projectItems', 'serviceContract', 'commercialReview', 'title', 'currency', 'validUntil', 'tax', 'months', 'volumeMode', 'lines', 'delivery', 'warranty', 'note', 'internalNote', 'payments']);
  strings(input, { title: 160, currency: 3, validUntil: 10, tax: 13, months: 2, volumeMode: 12, delivery: 12000, warranty: 12000, note: 12000, internalNote: 4000 });
  if (!['CNY', 'USD'].includes(String(input.currency)) || !['all', 'graduated'].includes(String(input.volumeMode))) reject();
  if (input.mode !== undefined && !['equipment', 'distribution', 'project', 'recurring'].includes(String(input.mode))) reject();
  for (const [key, limit] of Object.entries({ templateId: 80, deliverables: 3000, acceptance: 3000, exclusions: 3000 })) if (input[key] !== undefined) strings(input, { [key]: limit });
  if (!Array.isArray(input.lines) || input.lines.length > 20 || !Array.isArray(input.payments) || input.payments.length > 5) return reject();
  for (const value of input.lines) {
    const row = object(value, ['id', 'catalogItemId', 'catalogRecordId', 'catalogRevision', 'name', 'description', 'unit', 'quantity', 'price', 'discount', 'kind', 'included', 'tier']);
    strings(row, { id: 80, name: 160, description: 1000, unit: 32, quantity: 13, price: 13, discount: 13, kind: 7 });
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(row.id)) || !['once', 'monthly', 'tier'].includes(String(row.kind)) || typeof row.included !== 'boolean') reject();
    if (row.catalogItemId !== undefined) strings(row, { catalogItemId: 80 });
    if (row.catalogRecordId !== undefined || row.catalogRevision !== undefined) {
      if (!row.catalogItemId || typeof row.catalogRecordId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(row.catalogRecordId) || !Number.isSafeInteger(row.catalogRevision) || Number(row.catalogRevision) < 1) reject();
    }
    if (row.tier !== undefined) strings(object(row.tier, ['minimum', 'threshold', 'abovePrice']), { minimum: 13, threshold: 13, abovePrice: 13 });
  }
  for (const value of input.payments) strings(object(value, ['name', 'percent']), { name: 160, percent: 13 });
  if (input.projectItems !== undefined) {
    if (!Array.isArray(input.projectItems) || input.projectItems.length > 20) return reject();
    for (const value of input.projectItems) { const row = object(value, ['lineId', 'basis', 'outcome', 'acceptance']); strings(row, { lineId: 80, basis: 8, outcome: 1000, acceptance: 1000 }); if (!['quantity', 'fixed', 'effort'].includes(String(row.basis))) reject(); }
  }
  if (input.serviceContract !== undefined) {
    const row = object(input.serviceContract, ['start', 'billing', 'quota', 'overage', 'renewal']); strings(row, { start: 10, billing: 9, quota: 3000, overage: 1000, renewal: 1000 });
    if (!['monthly', 'quarterly', 'annual', 'prepaid'].includes(String(row.billing))) reject();
  }
  if (input.commercialReview !== undefined) strings(object(input.commercialReview, ['scope', 'terms']), { scope: 16, terms: 16 });
  if (jsonBytes(input) > 48 * 1024) reject();
  return JSON.parse(JSON.stringify(input)) as QuoteInput;
}
export function draftRequest(value: unknown): Omit<QuoteDraft, 'updatedAt' | 'schemaVersion'> {
  const row = object(value, ['input', 'sourceId', 'opportunityId', 'conversationScenario']); strings(row, { sourceId: 100, opportunityId: 100 });
  for (const key of ['sourceId', 'opportunityId']) if (row[key] && !/^[A-Za-z0-9_-]+$/.test(String(row[key]))) reject();
  if (row.conversationScenario !== undefined && (typeof row.conversationScenario !== 'string' || !/^quote:[A-Za-z0-9_-]+$/.test(row.conversationScenario) || row.conversationScenario.length > 64)) reject();
  return { input: draftInput(row.input), sourceId: row.sourceId as string, opportunityId: row.opportunityId as string, ...(row.conversationScenario ? { conversationScenario: row.conversationScenario as string } : {}) };
}
