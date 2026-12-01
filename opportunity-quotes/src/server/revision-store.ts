import { applySuggestion, quoteDraftVersion, selectSuggestion, suggestionGroups } from '../domain/assistant.js';
import { validateRevision } from '../domain/quote-revision.js';
import type { QuoteDraft } from '../domain/draft.js';
import type { CatalogState } from '../domain/catalog.js';
import { strictObject, QuoteUserError } from './quote-store.js';
import type { DraftStore } from './draft-store.js';
import type { TaskDraftStore } from './task-drafts.js';

/** 修订与报价正文由同一次KV写入替换，不能先清修订再异步写工作报价。 */
export async function updateRevision(action: string, raw: unknown, legacy: DraftStore, tasks: TaskDraftStore, catalog: () => Promise<CatalogState>): Promise<QuoteDraft> {
  const request = strictObject(raw, ['scenario', 'quoteId', 'revision', 'operationKey', 'all']);
  if (typeof request.scenario !== 'string' || typeof request.quoteId !== 'string') throw new QuoteUserError('修订缺少报价目标。');
  const task = await tasks.task();
  const draft = request.quoteId ? await tasks.get(request.quoteId, request.scenario) : task ? null : await legacy.get();
  if (!draft || draft.conversationScenario !== request.scenario || (draft.quoteId ?? '') !== request.quoteId) throw new QuoteUserError('修订不属于当前成员工作报价。');
  const payload = { input: draft.input, sourceId: draft.sourceId, opportunityId: draft.opportunityId, conversationScenario: draft.conversationScenario, ...(draft.quoteId ? { quoteId: draft.quoteId } : {}) };
  const write = (revision: QuoteDraft['revision'] | null, input = draft.input, receipt?: QuoteDraft['revisionReceipt']) => draft.quoteId ? tasks.put({ ...payload, input }, revision, receipt) : legacy.put({ ...payload, input }, revision, receipt);
  if (action === 'revisionPut') {
    const revision = validateRevision(request.revision), basis = revision.choices[0]!.patch.basis!;
    if (basis.scenario !== request.scenario || (basis.quoteId ?? '') !== request.quoteId || revision.sourceId !== draft.sourceId) throw new QuoteUserError('修订来源与当前报价不一致。');
    // 旧基线修订仍可保存勾选与原文；采用必须另行重验，不在保存时套用。
    return write(revision);
  }
  const revision = draft.revision;
  if (!revision && draft.revisionReceipt && draft.revisionReceipt.operationKey === request.operationKey && draft.revisionReceipt.action === action && draft.revisionReceipt.inputVersion === await quoteDraftVersion(draft.input)) return draft;
  if (!revision || typeof request.operationKey !== 'string' || request.operationKey !== revision.operationKey) throw new QuoteUserError('待核对修订已变化，请重新读取。');
  if (action === 'revisionDismiss') return write(null, draft.input, { operationKey: revision.operationKey, action, inputVersion: await quoteDraftVersion(draft.input) });
  if (action !== 'revisionAdopt' || typeof request.all !== 'boolean') throw new QuoteUserError('修订操作不正确。');
  const option = revision.choices[revision.active]!, basis = option.patch.basis!, currentCatalog = await catalog();
  if (revision.obsolete || revision.sourceId !== draft.sourceId || await quoteDraftVersion(draft.input) !== basis.draftVersion || revision.base !== JSON.stringify(draft.input) || currentCatalog.revision !== basis.catalogRevision) throw new QuoteUserError('报价或目录已变化，修订已保留，请重新生成建议。');
  if (revision.target?.kind === 'task' && (option.patch.questions?.length || option.patch.checks?.some(check => check.status !== 'pass') || suggestionGroups(option.patch).some(group => !option.selected.includes(group)))) throw new QuoteUserError('请先补齐条件并整组核对本次调整。');
  applySuggestion(draft.input, option.patch, () => `check_${crypto.randomUUID().replaceAll('-', '')}`, currentCatalog.catalog);
  const patch = selectSuggestion(option.patch, request.all ? suggestionGroups(option.patch) : option.selected);
  if (!patch) throw new QuoteUserError('请先选择需要采用的修改。');
  const input = applySuggestion(draft.input, patch, () => `line_${crypto.randomUUID().replaceAll('-', '')}`, currentCatalog.catalog);
  return write(null, input, { operationKey: revision.operationKey, action: 'revisionAdopt', inputVersion: await quoteDraftVersion(input) });
}
