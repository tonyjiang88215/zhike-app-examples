import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { DraftStore } from './draft-store.js';
import { quoteActions } from './quote-actions-runtime.js';
import { quoteActionOutput } from './quote-action-output.js';
import { createDraftSnapshot, publicDocument } from '../domain/quote.js';
import { personalPlatformApi } from './platform-api.js';
import { quoteDraftVersion } from '../domain/assistant-workspace.js';
import type { SimulateInput } from './quote-actions.js';
import { QuoteUserError, strictObject } from './quote-store.js';

const plans = (planId: string) => new DraftStore({ memberId: () => getCurrentUser().workspaceMemberId, kv }, planId);
/** 方案暂存与当前工作草稿分槽；不创建正式报价或覆盖当前任务。 */
export async function generateQuotePlan(input: SimulateInput) {
  const actions = quoteActions();
  const result = await actions.simulate(input);
  const recordId = input.recordId ?? input.basis.recordId;
  const source = recordId ? await actions.read({ operation: 'read', recordId, subject: input.subject }) : null;
  if (recordId && !source?.version) throw new QuoteUserError('来源报价不可用。');
  const opportunityId = input.subject?.object === 'opportunities' ? input.subject.recordId : source?.version?.opportunityId ?? '';
  // 先完成当次个人授权、目录版本和计价校验；相同结果复用同一成员的暂存方案，绝不复用旧授权。
  const fingerprint = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([getCurrentUser().workspaceMemberId, await quoteDraftVersion(result.snapshot.input), recordId ?? '', opportunityId, [input.basis.recordId, input.basis.snapshotFingerprint, input.basis.catalogRevision], [...new Map([...(input.catalogReferences ?? []).map(ref => [ref.recordId, ref.revision] as const), ...(input.adjustments.changes ?? []).filter(change => 'catalogRecordId' in change).map(change => ['catalogRecordId' in change ? change.catalogRecordId : '', 'catalogRevision' in change ? change.catalogRevision : 0] as const)]).entries()].sort(([a], [b]) => a.localeCompare(b))])));
  const planId = `plan_${[...new Uint8Array(fingerprint)].slice(0, 16).map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
  const reused = !!await plans(planId).get();
  const output = quoteActionOutput({ ...result, status: 'ready', planId, reused, notice: '未保存方案，仅在当前成员的App暂存区保留；编辑与正式保存须进入App。' });
  if (!reused) await plans(planId).put({ input: result.snapshot.input, sourceId: recordId ?? '', opportunityId });
  return output;
}
export async function readQuotePlan(planId: string) {
  if (!/^plan_[a-f0-9]{32}$/.test(planId)) throw new QuoteUserError('方案引用不正确。');
  const draft = await plans(planId).get();
  if (!draft) throw new QuoteUserError('方案已失效，请重新生成。');
  if (draft.sourceId) await quoteActions().read({ operation: 'read', recordId: draft.sourceId });
  if (draft.opportunityId) {
    const opportunity = await personalPlatformApi.request<{ recordId: string; objectSlug: string }>(`/objects/opportunities/records/${draft.opportunityId}`);
    if (opportunity.recordId !== draft.opportunityId || opportunity.objectSlug !== 'opportunities') throw new QuoteUserError('当前无法访问方案关联的商机。');
  }
  return draft;
}
export async function readQuoteDocument(input: { planId?: string; recordId?: string }) {
  strictObject(input, ['planId', 'recordId']);
  if (!!input.planId === !!input.recordId) throw new QuoteUserError('请明确一份方案或已保存版本。');
  if (input.planId) {
    const draft = await readQuotePlan(input.planId);
    return { saved: false, document: publicDocument(createDraftSnapshot(draft.input)), planId: input.planId };
  }
  const result = await quoteActions().read({ operation: 'read', recordId: input.recordId });
  if (!('snapshot' in result) || !result.snapshot) throw new QuoteUserError('报价版本不可用。');
  return { saved: true, document: publicDocument(result.snapshot), recordId: input.recordId };
}
