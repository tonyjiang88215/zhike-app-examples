import quoteStorage from './functions/quote-storage.server.js';
import type { QuoteDraft } from '../domain/draft.js';
import type { CatalogState } from '../domain/catalog.js';
import { PreparationStore, preparationHash } from './preparation-store.js';
import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { quoteDraftVersion, type QuoteBasis } from '../domain/assistant-workspace.js';

async function read<T>(action: string, payload?: { quoteId: string; scenario: string }): Promise<T> {
  const value = await quoteStorage({ action, ...(payload ? { payload } : {}) });
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.quoteError === 'string') throw new Error(value.quoteError);
  return value as unknown as T;
}
/** 成员身份完全来自 SDK；模型只能给出会话分区及任务内目标，不能指定其他成员。 */
export async function readAssistantSource(scenario: string, quoteId?: string) {
  if (typeof scenario !== 'string' || !/^quote:[A-Za-z0-9_-]{1,58}$/.test(scenario)) throw new Error('报价会话分区不正确。');
  const draft = await read<QuoteDraft | null>('draftGet', quoteId ? { quoteId, scenario } : undefined);
  const catalog = await read<CatalogState>('catalog');
  if (!draft || draft.conversationScenario !== scenario) {
    const preparation = await new PreparationStore({ memberId: () => getCurrentUser().workspaceMemberId, kv }).get();
    if (quoteId || !preparation || preparation.scenario !== scenario) throw new Error('当前报价尚未同步或已切换，请返回报价页面等待暂存完成后重试。');
    const basis: QuoteBasis = { scenario, draftVersion: await preparationHash({ scenario, revision: preparation.revision }), catalogRevision: catalog.revision };
    return { state: 'preparing' as const, draft: null, preparation, catalog, basis };
  }
  const basis: QuoteBasis = { scenario, ...(draft.quoteId ? { quoteId: draft.quoteId } : {}), draftVersion: await quoteDraftVersion(draft.input), catalogRevision: catalog.revision };
  return { state: 'quoted' as const, draft, catalog, basis };
}
export async function requireAssistantBasis(basis: QuoteBasis) {
  const current = await readAssistantSource(basis.scenario, basis.quoteId);
  if (current.basis.quoteId !== basis.quoteId || current.basis.draftVersion !== basis.draftVersion || current.basis.catalogRevision !== basis.catalogRevision) throw new Error('报价或目录已更新，请重新读取并生成建议。');
  return current;
}
