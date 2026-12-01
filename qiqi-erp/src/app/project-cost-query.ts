import { getCurrentUser } from '@77-zhike/app-sdk/client';
import readProjectCost from '../server/functions/read-opportunity-project-cost.server';
export type ProjectCostSnapshot = Awaited<ReturnType<typeof readProjectCost>>;
type Entry = { expiresAt: number; value?: ProjectCostSnapshot; promise?: Promise<ProjectCostSnapshot> };
const cache = new Map<string, Entry>();
type Update = { value: ProjectCostSnapshot } | { error: unknown };
const listeners = new Map<string, Set<(update: Update) => void>>();
const identityKey = (input: { object: string; recordId: string }) =>
  `${getCurrentUser().workspaceMemberId}:${input.object}:${input.recordId}`;
export function subscribeProjectCostSnapshot(input: { object: string; recordId: string }, listener: (update: Update) => void) {
  const key = identityKey(input);
  const subscriptions = listeners.get(key) ?? new Set();
  subscriptions.add(listener); listeners.set(key, subscriptions);
  return () => { subscriptions.delete(listener); if (!subscriptions.size) listeners.delete(key); };
}
export function readProjectCostSnapshot(input: { object: string; recordId: string; forceRefresh?: boolean }) {
  const key = identityKey(input);
  const now = Date.now();
  for (const [id, entry] of cache) if (!entry.promise && entry.expiresAt <= now) cache.delete(id);
  const entry = cache.get(key);
  if (!input.forceRefresh && entry?.promise) return entry.promise;
  if (!input.forceRefresh && entry?.value && entry.expiresAt > now) return Promise.resolve(entry.value);
  const promise = readProjectCost({ object: input.object, recordId: input.recordId });
  cache.delete(key);
  cache.set(key, { promise, expiresAt: now + 60_000 });
  while (cache.size > 32) cache.delete(cache.keys().next().value!);
  void promise.then(value => {
    if (cache.get(key)?.promise !== promise) return;
    cache.set(key, { value, expiresAt: Date.now() + 60_000 });
    for (const listener of listeners.get(key) ?? []) listener({ value });
  }, error => {
    if (cache.get(key)?.promise !== promise) return;
    cache.delete(key);
    for (const listener of listeners.get(key) ?? []) listener({ error });
  });
  return promise;
}
