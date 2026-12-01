import { draftInput, DraftValidationError } from './draft.js';
import { suggestionGroups, type SuggestionGroup } from './assistant.js';
import { validateProposal, type Alternative } from './quote-proposals.js';
import { validateConversationScenario, jsonBytes } from './quote.js';

export type QuoteAIField = 'title' | 'delivery' | 'deliverables' | 'acceptance' | 'exclusions' | 'note';
type QuoteAIAnchor = { kind: 'line'; lineId: string } | { kind: 'field'; field: QuoteAIField };
/** 局部目标只约束本次建议，不授予业务权限。 */
export type QuoteAITarget = QuoteAIAnchor | { kind: 'add' } | { kind: 'task'; anchor?: QuoteAIAnchor };
/** 与工作草稿一起保存；base保留修订前全文，失效后仍可核对，不能充当采用权限。 */
export type QuoteRevision = { id: number; target?: QuoteAITarget; choices: (Alternative & { selected: SuggestionGroup[] })[]; active: number; base: string; operationKey: string; toolCallId: string; sourceId: string; obsolete?: boolean };
const fail = (): never => { throw new DraftValidationError('修订格式或容量不正确，尚未保存，请保留当前页面。'); };
function object(value: unknown, keys: string[]) { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) return fail(); return value as Record<string, unknown>; }
function target(value: unknown, anchor = false): QuoteAITarget {
  const row = object(value, ['kind', 'lineId', 'field', 'anchor']);
  if (row.kind === 'task' && !anchor) { if (row.lineId !== undefined || row.field !== undefined) fail(); return { kind: 'task', ...(row.anchor !== undefined ? { anchor: target(row.anchor, true) as QuoteAIAnchor } : {}) }; }
  if (row.anchor !== undefined) fail();
  if (row.kind === 'add' && !anchor && row.lineId === undefined && row.field === undefined) return { kind: 'add' };
  if (row.kind === 'line' && typeof row.lineId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(row.lineId) && row.field === undefined) return { kind: 'line', lineId: row.lineId };
  if (row.kind === 'field' && ['title', 'delivery', 'deliverables', 'acceptance', 'exclusions', 'note'].includes(String(row.field)) && row.lineId === undefined) return { kind: 'field', field: row.field as QuoteAIField };
  return fail();
}
export function validateRevision(value: unknown): QuoteRevision {
  const row = object(value, ['id', 'target', 'choices', 'active', 'base', 'operationKey', 'toolCallId', 'sourceId', 'obsolete']);
  if (!Number.isSafeInteger(row.id) || Number(row.id) < 1 || typeof row.base !== 'string' || typeof row.operationKey !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(row.operationKey) || typeof row.toolCallId !== 'string' || !row.toolCallId || row.toolCallId.length > 200 || typeof row.sourceId !== 'string' || !/^[A-Za-z0-9_-]{0,100}$/.test(row.sourceId) || !Array.isArray(row.choices) || row.choices.length < 1 || row.choices.length > 3 || !Number.isSafeInteger(row.active) || Number(row.active) < 0 || Number(row.active) >= row.choices.length || jsonBytes(value) > 100 * 1024) return fail();
  try { draftInput(JSON.parse(row.base)); } catch { return fail(); }
  if (row.obsolete !== undefined && typeof row.obsolete !== 'boolean') return fail();
  const choices = row.choices.map(value => {
    const choice = object(value, ['name', 'reason', 'patch', 'selected']);
    if (typeof choice.name !== 'string' || choice.name.length > 160 || typeof choice.reason !== 'string' || choice.reason.length > 300) return fail();
    const patch = validateProposal(choice.patch, true);
    if (patch.initial || patch.companion || patch.alternatives || !patch.basis) return fail();
    validateConversationScenario(patch.basis.scenario);
    const groups = suggestionGroups(patch);
    if (!Array.isArray(choice.selected) || choice.selected.length > groups.length || new Set(choice.selected).size !== choice.selected.length || choice.selected.some(group => !groups.includes(group as SuggestionGroup))) return fail();
    return { name: choice.name, reason: choice.reason, patch, selected: choice.selected as SuggestionGroup[] };
  });
  const basis = choices[0]!.patch.basis;
  if (choices.some(choice => JSON.stringify(choice.patch.basis) !== JSON.stringify(basis))) return fail();
  return { ...row, choices, ...(row.target !== undefined ? { target: target(row.target) } : {}) } as QuoteRevision;
}

/** 显式处理结果的幂等回执，仅用于响应丢失后的重试，不自动执行处理。 */
export type RevisionReceipt = { operationKey: string; action: 'revisionAdopt' | 'revisionDismiss'; inputVersion: string };
export function validateRevisionReceipt(value: unknown): RevisionReceipt {
  const row = object(value, ['operationKey', 'action', 'inputVersion']);
  if (typeof row.operationKey !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(row.operationKey) || !['revisionAdopt', 'revisionDismiss'].includes(String(row.action)) || typeof row.inputVersion !== 'string' || !/^[a-f0-9]{64}$/.test(row.inputVersion)) return fail();
  return row as RevisionReceipt;
}
