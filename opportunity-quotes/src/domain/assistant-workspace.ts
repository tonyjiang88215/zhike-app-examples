import { catalogLine, type QuoteCatalog } from './catalog.js';
import type { QuoteInput } from './quote.js';

export type QuoteBasis = { scenario: string; /** 多份任务必须明确目标；旧单份路径缺省。 */ quoteId?: string; /** 完整草稿或需求准备版本的 SHA-256，仅作内容一致性依据，不授予权限。 */ draftVersion: string; catalogRevision: number };
export type QuoteChange = { action: 'add'; catalogItemId: string; quantity: string; /** 仅覆写本单规格/服务范围；省略沿用目录说明，不改变目录或计价来源。 */ description?: string } | { action: 'remove'; lineId: string } | { action: 'update'; lineId: string; quantity?: string; price?: string; discount?: string; description?: string; included?: boolean };
export type QuoteAnalysis = {
  basis?: QuoteBasis;
  facts?: { text: string; source: string }[];
  questions?: string[];
  matches?: { catalogItemId: string; reason: string; source: string; uncertainty: string }[];
  checks?: { label: string; status: 'pass' | 'pending' | 'conflict'; detail: string; source: string }[];
  changes?: QuoteChange[];
};
const fail = (): never => { throw new Error('报价分析格式或版本依据不正确，请重新生成。'); };
function row(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) return fail();
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, nonempty = true): asserts value is string { if (typeof value !== 'string' || value.length > max || nonempty && !value.trim()) fail(); }
const identity = (value: unknown) => { text(value, 80); if (!/^[A-Za-z0-9_-]+$/.test(value)) fail(); };
export function validateAnalysis(value: QuoteAnalysis): void {
  const enriched = ['facts', 'questions', 'matches', 'checks', 'changes'].some(key => key in value);
  if (enriched && !value.basis) fail();
  if (value.basis !== undefined) {
    const basis = row(value.basis, ['scenario', 'quoteId', 'draftVersion', 'catalogRevision']);
    if (basis.quoteId !== undefined) identity(basis.quoteId);
    text(basis.scenario, 64); text(basis.draftVersion, 64);
    if (!/^quote:[A-Za-z0-9_-]+$/.test(basis.scenario) || !/^[a-f0-9]{64}$/.test(basis.draftVersion) || !Number.isSafeInteger(basis.catalogRevision) || Number(basis.catalogRevision) < 0) fail();
  }
  for (const key of ['facts', 'questions', 'matches', 'checks', 'changes'] as const) {
    const items = value[key];
    if (items === undefined) continue;
    if (!Array.isArray(items) || !items.length || items.length > (key === 'changes' ? 40 : 20)) fail();
    for (const item of items) {
      if (key === 'questions') { text(item, 500); continue; }
      const fields = key === 'facts' ? ['text', 'source'] : key === 'matches' ? ['catalogItemId', 'reason', 'source', 'uncertainty'] : key === 'checks' ? ['label', 'status', 'detail', 'source'] : ['action', 'lineId', 'catalogItemId', 'quantity', 'price', 'discount', 'description', 'included'];
      const data = row(item, fields);
      if (key !== 'changes') {
        for (const name of fields) text(data[name], name === 'source' ? 1000 : 500, name !== 'uncertainty');
        if (key === 'matches') identity(data.catalogItemId);
        if (key === 'checks' && !['pass', 'pending', 'conflict'].includes(String(data.status))) fail();
        continue;
      }
      if (data.action === 'add') { row(data, ['action', 'catalogItemId', 'quantity', 'description']); identity(data.catalogItemId); text(data.quantity, 13); if (data.description !== undefined) text(data.description, 1000, false); }
      else if (data.action === 'remove') { row(data, ['action', 'lineId']); identity(data.lineId); }
      else if (data.action === 'update') {
        row(data, ['action', 'lineId', 'quantity', 'price', 'discount', 'description', 'included']); identity(data.lineId);
        if (Object.keys(data).length < 3) fail();
        for (const name of ['quantity', 'price', 'discount', 'description']) if (data[name] !== undefined) text(data[name], name === 'description' ? 1000 : 13, name !== 'description');
        if (data.included !== undefined && typeof data.included !== 'boolean') fail();
      } else fail();
    }
  }
}
export function hasQuoteChanges(value: Record<string, unknown>): boolean { return Object.keys(value).some(key => !['basis', 'facts', 'questions', 'matches', 'checks'].includes(key)); }
export function applyQuoteChanges(input: QuoteInput, changes: QuoteChange[], catalog: QuoteCatalog | undefined, makeId: () => string): QuoteInput {
  const next = structuredClone(input), touched = new Set<string>();
  for (const change of changes) {
    if (change.action === 'add') {
      const item = catalog?.items.find(item => item.line.id === change.catalogItemId);
      if (!catalog?.confirmed || !item || item.currency !== input.currency) throw new Error('目录未启用、条目不存在或币种不一致，请核对后重新生成。');
      const line = { ...catalogLine(item), id: makeId(), quantity: change.quantity, ...(change.description === undefined ? {} : { description: change.description }) };
      next.lines.push(line);
      if (next.projectItems) next.projectItems.push({ lineId: line.id, basis: line.unit === '人天' ? 'effort' : 'quantity', outcome: '', acceptance: '' });
    } else {
      if (touched.has(change.lineId)) throw new Error('同一明细含重复调整，请合并后重新生成。');
      touched.add(change.lineId);
      const index = next.lines.findIndex(line => line.id === change.lineId);
      if (index < 0) throw new Error('调整所引用的明细已不存在，请重新读取当前报价。');
      if (change.action === 'remove') { next.lines.splice(index, 1); if (next.projectItems) next.projectItems = next.projectItems.filter(item => item.lineId !== change.lineId); }
      else { const { action, lineId, ...fields } = change; next.lines[index] = { ...next.lines[index]!, ...fields }; }
    }
  }
  return next;
}
/** 排序消除 JSON 属性顺序差异；保留半输入和内部字段，避免覆盖人工编辑。 */
export async function quoteDraftVersion(input: QuoteInput): Promise<string> {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, canonical(value)])) : value;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical(input))));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
