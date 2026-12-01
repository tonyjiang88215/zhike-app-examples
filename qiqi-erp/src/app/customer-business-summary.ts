import { useEffect, useState } from 'react';
import { getCurrentUser } from '@77-zhike/app-sdk/client';
import { readCustomerBusinessSnapshot, onCustomerBusinessInvalidation, type CustomerBusinessSnapshot } from './customer-business-query.js';
import { businessFeedback } from './business-feedback.js';

export type BusinessSummary = CustomerBusinessSnapshot;
export type BusinessSummaryState = { status: 'loading' } | { status: 'ready'; value: BusinessSummary }
  | { status: 'error'; message: string };
type CacheEntry = {
  state: BusinessSummaryState;
  /** 仅成功结果可复用 15 秒；主动刷新与失败均不展示旧快照。 */
  expiresAt: number;
  promise?: Promise<void>;
  listeners: Set<(state: BusinessSummaryState) => void>;
};

const CACHE_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 32;
// 沿用 App Worker 内的客户缓存；三卡与明细共享同一份读取状态。
const summaryCache = new Map<string, CacheEntry>();

function cacheEntry(key: string) {
  let entry = summaryCache.get(key);
  if (!entry) {
    entry = { state: { status: 'loading' }, expiresAt: 0, listeners: new Set() };
    summaryCache.set(key, entry);
  }
  return entry;
}

function trimCache() {
  for (const [key, entry] of summaryCache) {
    if (summaryCache.size <= MAX_CACHE_ENTRIES) break;
    if (!entry.listeners.size && !entry.promise) summaryCache.delete(key);
  }
}

function publish(entry: CacheEntry, state: BusinessSummaryState) {
  entry.state = state;
  for (const listener of entry.listeners) listener(state);
}

function readSummary(entry: CacheEntry, object: string, recordId: string, force: boolean, includeFinancial = false) {
  if (entry.promise) return entry.promise;
  if (!force && entry.state.status === 'ready' && entry.expiresAt > Date.now()) return Promise.resolve();
  includeFinancial ||= entry.state.status === 'ready' && Boolean(entry.state.value.financialSnapshot);
  publish(entry, { status: 'loading' });
  entry.expiresAt = 0;
  const promise = (async () => {
    try {
      const value = await readCustomerBusinessSnapshot({ object, recordId, forceRefresh: force,includeFinancial });
      entry.expiresAt = Date.now() + CACHE_TTL_MS;
      publish(entry, { status: 'ready', value });
    } catch (error) {
      publish(entry, { status: 'error', message: businessFeedback(error) });
    } finally {
      entry.promise = undefined;
      trimCache();
    }
  })();
  entry.promise = promise;
  return promise;
}

/** 明细每次激活复验；同一客户正在读取时合并请求。 */
export function useCustomerBusinessSummary(object: string, recordId: string, refreshOnMount = false, includeFinancial = false) {
  const key = `${getCurrentUser().workspaceMemberId}:${object}:${recordId}`;
  const [snapshot, setSnapshot] = useState<{ key: string; state: BusinessSummaryState }>(
    () => ({ key, state: { status: 'loading' } }),
  );
  useEffect(() => {
    const entry = cacheEntry(key);
    const listener = (state: BusinessSummaryState) => setSnapshot({ key, state });
    entry.listeners.add(listener);
    listener(entry.state);
    void readSummary(entry, object, recordId, refreshOnMount,includeFinancial);
    const stop = onCustomerBusinessInvalidation(() => { entry.expiresAt = 0; void readSummary(entry,object,recordId,false,includeFinancial); });
    trimCache();
    return () => { stop(); entry.listeners.delete(listener); trimCache(); };
  }, [key, object, recordId, refreshOnMount,includeFinancial]);

  // 切换客户时即刻隐藏上一客户，不能等 effect 清理后再更新。
  const state: BusinessSummaryState = snapshot.key === key ? snapshot.state : { status: 'loading' };
  return {
    state,
    reload: () => readSummary(cacheEntry(key), object, recordId, true,includeFinancial),
  };
}
