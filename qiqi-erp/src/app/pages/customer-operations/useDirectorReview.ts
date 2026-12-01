import { useEffect, useState } from 'react';
import readReview from '../../../server/functions/read-director-review.server';
import readRecords from '../../../server/functions/read-director-records.server';
import { directorScopeKey, type DirectorScope } from '../../../shared/director-records.js';
import type { DirectorCache, DirectorCustomerData } from './useDirectorCustomer.js';

/** 缓存按完整合作身份隔离；不同合作不能复用另一项的身份核验。 */
export function useDirectorReview(scope: DirectorScope | null, cache: DirectorCache, accept: (value: DirectorCustomerData) => void) {
  const key = scope ? 'review:' + directorScopeKey(scope) : '';
  const [state, setState] = useState<{ key: string; value: DirectorCustomerData } | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setState(null); setError(''); const generation = cache.generation;
    if (!scope) return;
    const cached = cache.customers.get(key); if (cached) { setState({ key, value: cached }); return; }
    let pending = cache.pending.get(key);
    if (!pending) {
      pending = (async () => {
        const core = await readReview(scope);
        const first = core.status === 'ready' ? core.history : await readRecords({ recordId: scope.recordId });
        const entries = [...first.items], nativeFields = first.nativeFields[scope.recordId] ?? null;
        let cursor = first.nextCursor, unrecognized = first.unrecognized;
        while (cursor) {
          const page = await readRecords({ recordId: scope.recordId, cursor }); entries.push(...page.items); unrecognized += page.unrecognized;
          cursor = page.nextCursor; if (entries.length > 1000) throw new Error('director_history_too_large');
        }
        if (core.customer.id !== scope.recordId) throw new Error('director_customer_mismatch');
        return { customer: core.customer, projects: core.projects, relationships: { contacts: [], owner: null, contactStatus: 'unavailable' as const, ownerStatus: 'unavailable' as const }, entries, unrecognized, nativeFields, coreOnly: true, projectsRead: core.projectsRead };
      })();
      cache.pending.set(key, pending);
    }
    pending.then(value => {
      if (cache.generation !== generation) return;
      cache.customers.set(key, value); cache.pending.delete(key);
      if (active) { accept(value); setState({ key, value }); }
    }, () => {
      if (cache.generation !== generation) return;
      cache.pending.delete(key); if (active) setError('本项合作身份或管理依据未能完整核验，请重试。');
    });
    return () => { active = false; };
  }, [key, cache, cache.generation, attempt]);
  return { data: !scope ? null : state?.key === key ? state.value : cache.customers.get(key) ?? null, error, retry: () => { cache.customers.delete(key); setAttempt(a => a + 1); } };
}
