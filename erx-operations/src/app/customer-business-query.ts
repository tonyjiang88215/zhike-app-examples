import { getCurrentUser } from '@77-zhike/app-sdk/client';
import readCustomerBusiness from '../server/functions/read-customer-business.server';

export type CustomerBusinessSnapshot = Awaited<ReturnType<typeof readCustomerBusiness>>;

type CacheEntry = {
  expiresAt: number;
  value?: CustomerBusinessSnapshot;
  promise?: Promise<CustomerBusinessSnapshot>;
};

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 32;
const snapshotCache = new Map<string, CacheEntry>();
const invalidationListeners = new Set<() => void>();
export function invalidateCustomerBusinessMemory() {
  snapshotCache.clear();
  for (const listener of invalidationListeners) listener();
}
export function onCustomerBusinessInvalidation(listener: () => void) {
  invalidationListeners.add(listener);
  return () => { invalidationListeners.delete(listener); };
}

function trimCache(now: number) {
  for (const [key, entry] of snapshotCache) {
    if (!entry.promise && entry.expiresAt <= now) snapshotCache.delete(key);
  }
  while (snapshotCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = snapshotCache.keys().next().value;
    if (typeof oldestKey !== 'string') return;
    snapshotCache.delete(oldestKey);
  }
}

export function readCustomerBusinessSnapshot(input: {
  object: string;
  recordId: string;
  forceRefresh?: boolean;
  includeFinancial?: boolean;
}): Promise<CustomerBusinessSnapshot> {
  const memberId = getCurrentUser().workspaceMemberId;
  const prefix = `${memberId}:${input.object}:${input.recordId}`;
  const key = `${prefix}:${!!input.includeFinancial}`;
  const alternateKey = `${prefix}:${!input.includeFinancial}`;
  const now = Date.now();
  trimCache(now);
  const cached = snapshotCache.get(key);
  if (!input.forceRefresh && cached?.promise) return cached.promise;
  if (!input.forceRefresh && cached?.value && cached.expiresAt > now) {
    return Promise.resolve(cached.value);
  }

  const alternate = snapshotCache.get(alternateKey);
  if (!input.forceRefresh && alternate?.value && alternate.expiresAt > now
    && (!input.includeFinancial || alternate.value.financialSnapshot)) return Promise.resolve(alternate.value);
  if (!input.forceRefresh && alternate?.promise) return alternate.promise.then(value => {
    if (!input.includeFinancial || value.financialSnapshot) return value;
    return readCustomerBusinessSnapshot(input);
  });
  // 强刷废弃两种入口的旧结果；迟到的旧Promise也不能重新发布。
  if (input.forceRefresh) snapshotCache.delete(alternateKey);

  const promise = readCustomerBusiness({
    object: input.object,
    recordId: input.recordId,
    forceRefresh: input.forceRefresh,
    ...(input.includeFinancial ? {includeFinancial:true} : {}),
  });
  snapshotCache.set(key, { expiresAt: now + CACHE_TTL_MS, promise });
  trimCache(now);
  void promise.then(value => {
    if (snapshotCache.get(key)?.promise !== promise) return;
    snapshotCache.delete(key);
    snapshotCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  }, () => {
    if (snapshotCache.get(key)?.promise === promise) snapshotCache.delete(key);
  });
  return promise;
}
