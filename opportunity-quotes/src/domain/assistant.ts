import { validateQuote, calculateDraftPricing, jsonBytes, type QuoteInput, type QuoteLine } from './quote.js';
import type { QuoteCatalog } from './catalog.js';
import { validateAnalysis, applyQuoteChanges, type QuoteAnalysis } from './assistant-workspace.js';
export { quoteDraftVersion, hasQuoteChanges } from './assistant-workspace.js';

/** 只修改用户明确描述的字段；新增行不携带目录、客户或持久化身份。 */
export type QuoteSuggestion = QuoteAnalysis & {
  title?: string; tax?: string; delivery?: string; note?: string;
  deliverables?: string; acceptance?: string; exclusions?: string;
  months?: string;
  /** 只改明确提供的周期合同字段；其他已确认条件保持。 */
  serviceContract?: Partial<NonNullable<QuoteInput['serviceContract']>>;
  lines?: { name: string; description: string; unit: string; quantity: string; price: string }[];
};
const selectableFields = ['title', 'tax', 'delivery', 'note', 'deliverables', 'acceptance', 'exclusions'] as const;
const pricingFields = ['changes', 'lines', 'months', 'serviceContract'] as const;
/** 明细与周期条件没有独立关联标记，必须整组选择以保留拆分及配套语义。 */
export type SuggestionGroup = typeof selectableFields[number] | 'pricing';
export function suggestionGroups(patch: QuoteSuggestion): SuggestionGroup[] {
  return [...selectableFields.filter(key => patch[key] !== undefined), ...(pricingFields.some(key => patch[key] !== undefined) ? ['pricing' as const] : [])];
}
/** 先校验完整候选，再派生原值子集；不接受借局部选择跳过未知或非法字段。 */
export function selectSuggestion(raw: QuoteSuggestion, selected: readonly SuggestionGroup[]): QuoteSuggestion | null {
  const patch = validateSuggestion(raw), available = suggestionGroups(patch);
  if (selected.some(key => !available.includes(key))) throw new Error('选择范围已变化，请重新审阅本轮调整。');
  if (!selected.length) return null;
  const result: QuoteSuggestion = patch.basis ? { basis: patch.basis } : {};
  for (const key of selectableFields) if (selected.includes(key) && patch[key] !== undefined) result[key] = patch[key];
  if (selected.includes('pricing')) {
    result.changes = patch.changes; result.lines = patch.lines; result.months = patch.months; result.serviceContract = patch.serviceContract;
    for (const key of pricingFields) if (result[key] === undefined) delete result[key];
  }
  return result;
}
export function validateSuggestion(value: unknown): QuoteSuggestion {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('报价建议格式不正确');
  const allowed = ['title', 'tax', 'delivery', 'note', 'deliverables', 'acceptance', 'exclusions', 'lines', 'months', 'serviceContract', 'basis', 'facts', 'questions', 'matches', 'checks', 'changes'];
  const entries = Object.entries(value);
  if (!entries.length || entries.some(([key]) => !allowed.includes(key))) throw new Error('报价建议含不支持的字段');
  for (const [key, item] of entries) {
    if (['lines', 'serviceContract', 'basis', 'facts', 'questions', 'matches', 'checks', 'changes'].includes(key)) continue;
    const maximum = key === 'title' ? 160 : key === 'tax' ? 16 : key === 'delivery' ? 1000 : 3000;
    if (typeof item !== 'string' || item.length > maximum) throw new Error('报价字段格式不正确');
  }
  const patch = structuredClone(value) as QuoteSuggestion;
  if (jsonBytes(patch) > 48 * 1024) throw new Error('本轮分析超过48 KiB，请分步整理需求与调整。');
  validateAnalysis(patch);
  if (patch.months !== undefined && (!/^[1-9]\d?$/.test(patch.months) || Number(patch.months) > 60)) throw new Error('合同月数须为1–60的整数');
  if (patch.serviceContract !== undefined) {
    const contract = patch.serviceContract;
    if (!contract || typeof contract !== 'object' || Array.isArray(contract) || !Object.keys(contract).length || Object.keys(contract).some(key => !['start', 'billing', 'quota', 'overage', 'renewal'].includes(key))) throw new Error('周期合同字段不正确');
    for (const [key, value] of Object.entries(contract)) if (typeof value !== 'string' || value.length > (key === 'quota' ? 3000 : key === 'start' ? 10 : key === 'billing' ? 9 : 1000)) throw new Error('周期合同字段不正确');
    if (contract.billing !== undefined && !['monthly', 'quarterly', 'annual', 'prepaid'].includes(contract.billing)) throw new Error('结算周期不正确');
    if (!patch.basis) throw new Error('周期合同调整缺少版本依据');
  }
  if (Object.keys(patch).every(key => key === 'basis')) throw new Error('报价建议没有分析或调整内容');
  // 只兼容模型在自然语言块内多转义的换行，不再次解码JSON或其他转义。
  const normalizeLines = (text: string) => text.replace(/\\+r\\+n|\\+n|\r\n?/g, '\n');
  for (const key of ['delivery', 'note', 'deliverables', 'acceptance', 'exclusions'] as const) {
    if (patch[key] !== undefined) patch[key] = normalizeLines(patch[key]);
  }
  if (patch.tax !== undefined && (!/^\d{1,3}(\.\d{1,4})?$/.test(patch.tax) || Number(patch.tax) > 100)) throw new Error('税率须在0–100%之间');
  if (patch.title !== undefined && !patch.title.trim()) throw new Error('方案名称不能为空');
  if (patch.lines !== undefined) {
    if (!Array.isArray(patch.lines) || !patch.lines.length || patch.lines.length > 20) throw new Error('新增明细须为1–20项');
    for (const line of patch.lines) {
      if (!line || typeof line !== 'object' || Array.isArray(line) || Object.keys(line).some(key => !['name', 'description', 'unit', 'quantity', 'price'].includes(key))) throw new Error('新增明细含不支持的字段');
      for (const [key, max] of [['name', 160], ['description', 1000], ['unit', 20], ['quantity', 16], ['price', 16]] as const) {
        if (typeof line[key] !== 'string' || line[key].length > max) throw new Error('新增明细字段不正确');
      }
      if (!line.name.trim() || !line.unit.trim() || !/^\d{1,8}(\.\d{1,4})?$/.test(line.quantity) || Number(line.quantity) <= 0 || !/^\d{1,8}(\.\d{1,4})?$/.test(line.price)) throw new Error('请核对明细名称、单位、数量与单价');
      line.description = normalizeLines(line.description);
    }
  }
  return patch;
}
export function applySuggestion(input: QuoteInput, raw: unknown, makeId: () => string = () => crypto.randomUUID(), catalog?: QuoteCatalog): QuoteInput {
  const { lines, basis, facts, questions, matches, checks, changes, serviceContract, ...fields } = validateSuggestion(raw);
  const added: QuoteLine[] = (lines ?? []).map(line => ({ ...line, id: makeId(), discount: '0', included: true, kind: 'once' }));
  const base = changes ? applyQuoteChanges(input, changes, catalog, makeId) : structuredClone(input);
  if (serviceContract && !base.serviceContract) throw new Error('当前报价没有周期合同，请先选择周期服务报价。');
  const next = { ...base, ...fields, ...(serviceContract ? { serviceContract: { ...base.serviceContract!, ...serviceContract } } : {}), lines: [...base.lines, ...added], ...(base.projectItems ? { projectItems: [...base.projectItems, ...added.map(line => ({ lineId: line.id, basis: 'quantity' as const, outcome: '', acceptance: '' }))] } : {}) };
  // 不要求草稿已完成交付，但合并不能越过报价内核的行数/计价/容量约束。
  const checked = validateQuote(next, false);
  calculateDraftPricing(checked);
  return checked;
}
