import { QuoteHistoryStore } from '../quote-history-store.js';
import { updateRevision } from '../revision-store.js';
import { QuoteValidationError } from '../../domain/quote.js';
import { CatalogRecordsError } from '../../domain/catalog-records.js';
import { CatalogValidationError } from '../../domain/catalog.js';
import { DocumentValidationError } from '../../domain/document.js';
import type { JsonValue } from '@77-zhike/app-sdk';
import { getCurrentUser, getSetting, setSetting, requireWorkspaceAdmin, kv } from '@77-zhike/app-sdk/server';
import { DraftValidationError } from '../../domain/draft.js';
import { DraftStore } from '../draft-store.js';
import { PreparationStore, preparationHash } from '../preparation-store.js';
import { TaskDraftStore } from '../task-drafts.js';
import { validateProposal, companionInput, initialInput, proposalFingerprint } from '../../domain/quote-proposals.js';
import { quoteDraftVersion } from '../../domain/assistant-workspace.js';
import { QuoteStore, QuoteUserError, strictObject } from '../quote-store.js';
import { platformApi } from '../platform-api.js';
import { catalogRecordStore } from './catalog-storage.server.js';

/** 成员来源只允许本次 SDK 执行上下文。 */
export default async function quoteStorage(request: JsonValue): Promise<JsonValue> {
  try { return await execute(request); }
  catch (error) {
    if (error instanceof QuoteUserError || error instanceof QuoteValidationError || error instanceof CatalogValidationError || error instanceof CatalogRecordsError || error instanceof DocumentValidationError || error instanceof DraftValidationError) return { quoteError: error.message };
    throw error;
  }
}
async function execute(request: JsonValue): Promise<JsonValue> {
  const input = strictObject(request, ['action', 'payload']);
  const store = new QuoteStore({ ...platformApi, memberId: () => getCurrentUser().workspaceMemberId,
    preparedBy: () => ({ name: getCurrentUser().displayName, email: getCurrentUser().primaryEmailAddress ?? '' }),
    requireAdmin: requireWorkspaceAdmin, getSetting,
    readCatalog: () => catalogRecordStore().quoteContext(),
    setSetting: (key, value, revision) => setSetting(key, { ...value }, { expectedRevision: revision }),
  });
  let result: unknown;
  const drafts = new TaskDraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv });
  const preparations = new PreparationStore({ memberId: () => getCurrentUser().workspaceMemberId, kv });
  const legacy = new DraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv });
  switch (input.action) {
    case 'historyRead': case 'sentConfirm': case 'sentRevoke': case 'sentCancel': {
      const target = strictObject(input.payload, ['scenario', 'quoteId', 'request']);
      if (typeof target.scenario !== 'string' || !/^quote:[A-Za-z0-9_-]{1,58}$/.test(target.scenario)) throw new QuoteUserError('报价会话分区不正确。');
      const task = await drafts.task();
      const draft = target.quoteId ? await drafts.get(String(target.quoteId), target.scenario) : task ? await drafts.get(task.activeId, task.scenario) : await legacy.get();
      const current = draft?.conversationScenario === target.scenario ? draft : null;
      const preparation = current ? null : await preparations.get();
      if (!current && (target.quoteId || preparation?.scenario !== target.scenario)) throw new QuoteUserError('报价任务已切换，请重新打开当前报价。');
      const history = new QuoteHistoryStore(store, { memberId: () => getCurrentUser().workspaceMemberId, kv, scenario: target.scenario, getSetting, setSetting: (key, value, revision) => setSetting(key, value, { expectedRevision: revision }) }, current);
      try { result = input.action === 'historyRead' ? await history.read(target.request) : input.action === 'sentConfirm' ? await history.confirm(target.request) : input.action === 'sentCancel' ? await history.cancel(target.request) : await history.revoke(target.request); }
      catch (error) { if (error instanceof Error) throw new QuoteUserError(error.message); throw error; }
      break;
    }
    case 'revisionPut': case 'revisionDismiss': case 'revisionAdopt': try { result = await updateRevision(String(input.action), input.payload, legacy, drafts, () => store.catalog()); } catch (error) { if (error instanceof Error && !(error instanceof QuoteUserError || error instanceof DraftValidationError)) throw new QuoteUserError(error.message); throw error; } break;
    case 'preparationGet': if (input.payload != null) throw new QuoteUserError('准备读取不接受额外参数。'); result = await preparations.get(); break;
    case 'preparationBegin': {
      const target = strictObject(input.payload, ['scenario', 'opportunityId', 'previousTaskScenario']);
      const previousTask = await drafts.task();
      if (previousTask && target.previousTaskScenario !== previousTask.scenario) throw new QuoteUserError('当前配套任务已变化，请确认后重试。');
      if (target.opportunityId) await store.opportunity(target.opportunityId);
      const current = await legacy.get();
      result = await preparations.begin(String(target.scenario), String(target.opportunityId ?? ''), current ? await preparationHash(current) : null);
      if (previousTask) await drafts.leave(previousTask.scenario); break;
    }
    case 'preparationAdvance': { const target = strictObject(input.payload, ['scenario']); result = await preparations.advance(String(target.scenario)); break; }
    case 'initialAdopt': {
      const request = strictObject(input.payload, ['proposal', 'operationKey']), proposal = validateProposal(request.proposal, true);
      const preparation = await preparations.get(), basis = proposal.basis, current = await legacy.get();
      if (!proposal.initial || !basis || basis.quoteId || !preparation || preparation.scenario !== basis.scenario || typeof request.operationKey !== 'string' || await drafts.task()) throw new QuoteUserError('首份候选不属于当前准备任务。');
      const requestHash = await proposalFingerprint(proposal);
      if (preparation.adoption?.operationKey === request.operationKey && preparation.adoption.requestHash === requestHash && current && await preparationHash(current.input) === preparation.adoption.targetHash && current.conversationScenario === basis.scenario) { result = current; break; }
      if (basis.draftVersion !== await preparationHash({ scenario: preparation.scenario, revision: preparation.revision })) throw new QuoteUserError('需求已变化，请重新生成首次候选。');
      const catalog = await store.catalog();
      if (catalog.revision !== basis.catalogRevision) throw new QuoteUserError('目录已变化，请重新生成。');
      if (preparation.opportunityId) await store.opportunity(preparation.opportunityId);
      let n = 0; const value = initialInput(proposal, catalog.catalog, () => `initial_${++n}`);
      await preparations.reserve(preparation, request.operationKey, requestHash, await preparationHash(value), current ? await preparationHash(current) : null);
      result = await legacy.put({ input: value, sourceId: '', opportunityId: preparation.opportunityId, conversationScenario: basis.scenario }); break;
    }
    case 'draftGet': {
      if (input.payload != null) { const target = strictObject(input.payload, ['quoteId', 'scenario']); result = await drafts.get(String(target.quoteId), String(target.scenario)); }
      else { const task = await drafts.task(); result = task ? await drafts.get(task.activeId, task.scenario) : await new DraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv }).get(); }
      break;
    }
    case 'draftPut': {
      if (input.payload && typeof input.payload === 'object' && 'quoteId' in input.payload) result = await drafts.put(input.payload);
      else { if (await drafts.task()) throw new QuoteUserError('多份任务写入必须提供报价目标，请重新读取。'); result = await new DraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv }).put(input.payload); }
      break;
    }
    case 'taskGet': if (input.payload != null) throw new QuoteUserError('任务读取不接受额外参数。'); result = await drafts.task(); break;
    case 'taskActivate': { const target = strictObject(input.payload, ['quoteId', 'scenario']); result = await drafts.activate(String(target.quoteId), String(target.scenario)); break; }
    case 'taskBind': { const target = strictObject(input.payload, ['scenario', 'opportunityId']); const opportunity = await store.opportunity(target.opportunityId); result = await drafts.bindOpportunity(String(target.scenario), opportunity.recordId); break; }
    case 'taskLeave': { const target = strictObject(input.payload, ['scenario']); await drafts.leave(String(target.scenario)); result = null; break; }
    case 'companionCreate': {
      const request = strictObject(input.payload, ['proposal', 'operationKey']), proposal = validateProposal(request.proposal, true);
      if (!proposal.companion || !proposal.basis || typeof request.operationKey !== 'string') throw new QuoteUserError('配套创建请求不正确。');
      const basis = proposal.basis, task = await drafts.task();
      const fingerprint = await proposalFingerprint(proposal);
      const prior = task?.scenario === basis.scenario && task.quotes.find(ref => ref.operationKey === request.operationKey);
      if (prior) { if (prior.requestHash !== fingerprint) throw new QuoteUserError('配套重试内容已变化，请重新生成。'); result = task; break; }
      const source = basis.quoteId ? await drafts.get(basis.quoteId, basis.scenario) : await new DraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv }).get();
      if (!source || source.conversationScenario !== basis.scenario || !prior && (await quoteDraftVersion(source.input) !== basis.draftVersion || !!task && !basis.quoteId)) throw new QuoteUserError('配套来源已更新或缺少目标，请重新读取并生成。');
      const catalog = await store.catalog();
      if (!prior && catalog.revision !== basis.catalogRevision) throw new QuoteUserError('目录已更新，请重新生成配套建议。');
      let sequence = 0;
      const value = companionInput(proposal, source.input, catalog.catalog, () => `companion_${++sequence}`);
      result = await drafts.create(source, value, proposal.companion.name, request.operationKey, fingerprint); break;
    }
    case 'initialize': if (input.payload != null) throw new Error('初始化不接受额外参数。'); result = await store.initialize(); break;
    case 'list': result = await store.list(input.payload); break;
    case 'opportunity': result = await store.opportunity(input.payload); break;
    case 'listOpportunity': { const args = strictObject(input.payload, ['opportunityId', 'cursor']); const opportunity = await store.opportunity(args.opportunityId); result = await store.list(args.cursor, opportunity.recordId); break; }
    case 'load': result = await store.load(input.payload); break;
    case 'save': result = await store.save(input.payload); break;
    case 'catalog': if (input.payload != null) throw new Error('目录读取不接受额外参数。'); result = await store.catalog(); break;
    case 'catalogAdmin': if (input.payload != null) throw new Error('目录读取不接受额外参数。'); result = await store.catalog(true); break;
    case 'saveCatalog': result = await store.saveCatalog(input.payload); break;
    case 'company': if (input.payload != null) throw new Error('企业抬头读取不接受额外参数。'); result = await store.company(); break;
    case 'companyAdmin': if (input.payload != null) throw new Error('企业抬头读取不接受额外参数。'); result = await store.company(true); break;
    case 'saveCompany': result = await store.saveCompany(input.payload); break;
    case 'documentContext': result = await store.documentContext(input.payload); break;
    case 'opportunities': result = await store.opportunities(input.payload); break;
    default: throw new Error('不支持的报价操作。');
  }
  return JSON.parse(JSON.stringify(result)) as JsonValue;
}
