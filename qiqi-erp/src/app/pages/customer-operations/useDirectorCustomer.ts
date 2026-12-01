import { useEffect, useState } from 'react';
import readCustomer from '../../../server/functions/read-director-customer.server';
import readWorkbench from '../../../server/functions/read-operating-workbench.server';
import readProjects from '../../../server/functions/read-operating-projects.server';
import readRelationships from '../../../server/functions/read-operating-relationships.server';
import readRecords from '../../../server/functions/read-director-records.server';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { OperatingRelationships } from '../../../server/customer-operations/relationships.js';
import type { DirectorEntry } from '../../../shared/director-records.js';
import type { NativeDirectorFields } from '../../../server/customer-operations/director-fields.js';
import type { ProjectRead } from './lifecycle-model.js';
export type DirectorCustomerData = { coreOnly?: boolean; projectsRead?: boolean; customer: OperatingDossier; projects: ProjectRead; relationships: OperatingRelationships; entries: DirectorEntry[]; unrecognized: number; nativeFields: NativeDirectorFields | null };
export type DirectorCache = { generation: number; customers: Map<string, DirectorCustomerData>; pending: Map<string, Promise<DirectorCustomerData>> };
export function useDirectorCustomer(recordId: string | null, cache: DirectorCache, accept: (value: DirectorCustomerData) => void) {
  const [state, setState] = useState<{ id: string; value: DirectorCustomerData } | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setState(null); setError('');
    if (!recordId) return;
    const generation = cache.generation;
    const cached = cache.customers.get(recordId);
    if (cached) { setState({ id: recordId, value: cached }); return; }
    let pending = cache.pending.get(recordId);
    if (!pending) {
      pending = (async () => {
        const combined = await readCustomer({ recordId });
        let customer: OperatingDossier, projects: ProjectRead, relationships: OperatingRelationships;
        let first: Awaited<ReturnType<typeof readRecords>>;
        if (combined.status === 'ready') {
          ({ customer, projects, relationships } = combined); first = combined.history;
        } else {
          // 仅超出合并消息预算的大客户使用独立响应；不裁掉历史或降低校验。
          const [workbench, projectRead, relationshipRead, history] = await Promise.all([readWorkbench({ recordId }), readProjects({ recordId }), readRelationships({ recordId }), readRecords({ recordId })]);
          if (workbench.items.length !== 1 || workbench.items[0]?.id !== recordId) throw new Error('director_customer_mismatch');
          customer = workbench.items[0]; projects = projectRead; relationships = relationshipRead; first = history;
        }
        const entries = [...first.items], nativeFields = first.nativeFields[recordId] ?? null;
        let cursor = first.nextCursor, unrecognized = first.unrecognized;
        while (cursor) {
          const page = await readRecords({ recordId, cursor }); entries.push(...page.items); unrecognized += page.unrecognized;
          cursor = page.nextCursor; if (entries.length > 1000) throw new Error('director_history_too_large');
        }
        if (customer.id !== recordId) throw new Error('director_customer_mismatch');
        return { customer, projects, relationships, entries, unrecognized, nativeFields };
      })();
      cache.pending.set(recordId, pending);
    }
    pending.then(value => {
      if (cache.generation !== generation) return;
      cache.customers.set(recordId, value); cache.pending.delete(recordId);
      if (active) { accept(value); setState({ id: recordId, value }); }
    }, () => { if (cache.generation === generation) cache.pending.delete(recordId); if (active) setError('这位客户的合作与管理资料未能完整读取。已读首页资料保留，请重试当前客户。'); });
    return () => { active = false; };
  }, [recordId, cache, cache.generation, attempt]);
  return { data: state?.id === recordId ? state.value : recordId ? cache.customers.get(recordId) ?? null : null, error, retry: () => { if (recordId) cache.customers.delete(recordId); setAttempt(a => a + 1); } };
}
