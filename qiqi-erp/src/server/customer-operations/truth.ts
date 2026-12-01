import { queryBusinessTruth, queryBusinessTruthEvidence, OpenApiDataError } from '../zhike-open-api.js';

export type SourceStatus = 'ready' | 'partial' | 'unavailable' | 'denied';
export type TruthFact = { title: string; evidenceSummary: string | null; occurredAt: string; evidenceRefs: string[] };
export type TruthSnapshot = {
  status: SourceStatus;
  /** 原因只用于解释覆盖，不据此推断客户缺少业务条件。 */
  reasons: string[];
  facts: TruthFact[];
  currentState: { text: string; evidenceRefs: string[] } | null;
  ongoingStates: { text: string; evidenceRefs: string[] }[];
  contactDynamics: { name: string | null; title: string | null; factText: string; evidenceRefs: string[] }[];
  hasMoreFacts: boolean; asOf: string | null;
};
export type EvidenceSource = { objectSlug: 'notes' | 'activities' | 'tasks'; recordId: string;
  title: string | null; excerpt: string | null; occurredAt: string | null };
export const unavailableTruth = (status: SourceStatus = 'unavailable'): TruthSnapshot => ({ status, reasons: [],
  facts: [], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: null });
export const sourceFailure = (error: unknown): SourceStatus => error instanceof OpenApiDataError && error.status === 403 ? 'denied' : 'unavailable';
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_truth_invalid');
  return value as Record<string, unknown>;
};
const text = (value: unknown): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw new Error('operating_truth_invalid');
  return value;
};
const optional = (value: unknown) => value === null ? null : text(value);
const list = (value: unknown, max = 50): unknown[] => {
  if (!Array.isArray(value) || value.length > max) throw new Error('operating_truth_invalid');
  return value;
};
const refs = (value: unknown) => [...new Set(list(value).map(text))];
function identity(value: unknown, expected: string) {
  const record = object(value);
  if (record.objectSlug !== 'accounts' || record.recordId !== expected) throw new Error('operating_truth_customer_mismatch');
}
function project(value: unknown): TruthSnapshot {
  const data = object(value), availability = object(data.availability);
  if (!['ready', 'partial', 'unavailable'].includes(String(availability.status)) || typeof data.hasMoreBusinessFacts !== 'boolean') throw new Error('operating_truth_invalid');
  // 不可用快照不作为当前事实；独立可读的任务由其他来源提供。
  if (availability.status === 'unavailable') return { ...unavailableTruth(), reasons: refs(availability.reasons), asOf: text(data.asOf) };
  const state = data.currentState === null ? null : object(data.currentState);
  return { status: availability.status as SourceStatus, reasons: refs(availability.reasons),
    facts: list(data.businessFacts, 20).map(value => { const f = object(value); return {
      title: text(f.title), evidenceSummary: optional(f.evidenceSummary), occurredAt: text(f.occurredAt), evidenceRefs: refs(f.evidenceRefs),
    }; }), currentState: state ? { text: text(state.text), evidenceRefs: refs(state.evidenceRefs) } : null,
    ongoingStates: list(data.ongoingStates, 20).map(value => { const s = object(value); return { text: text(s.text), evidenceRefs: refs(s.evidenceRefs) }; }),
    contactDynamics: list(data.contactDynamics, 20).map(value => { const c = object(value); return {
      name: optional(c.name), title: optional(c.title), factText: text(c.factText), evidenceRefs: refs(c.evidenceRefs),
    }; }), hasMoreFacts: data.hasMoreBusinessFacts, asOf: text(data.asOf) };
}

/** 最多三个批次并行；每批最多50，响应按身份关联，异常批次不交付部分结果。 */
export async function readTruthBatch(accountIds: string[], factLimit = 20): Promise<Record<string, TruthSnapshot>> {
  if (new Set(accountIds).size !== accountIds.length) throw new Error('operating_truth_duplicate');
  const chunks: string[][] = [];
  for (let i = 0; i < accountIds.length; i += 50) chunks.push(accountIds.slice(i, i + 50));
  const result: Record<string, TruthSnapshot> = Object.create(null);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, async () => {
    for (;;) {
      const ids = chunks[next++]; if (!ids) return;
      try {
        const response = object(await queryBusinessTruth({ records: ids.map(recordId => ({ objectSlug: 'accounts', recordId })), factLimit }));
        const items = list(response.items), wanted = new Set(ids), batch: Record<string, TruthSnapshot> = Object.create(null);
        for (const value of items) {
          const item = object(value), record = object(item.record), id = text(record.recordId);
          if (!wanted.delete(id)) throw new Error('operating_truth_customer_mismatch');
          identity(record, id);
          if (item.error !== undefined) {
            if (item.data !== undefined) throw new Error('operating_truth_invalid');
            const error = object(item.error);
            batch[id] = unavailableTruth(error.code === 'insufficient_scope' ? 'denied' : 'unavailable');
          } else batch[id] = project(item.data);
        }
        if (wanted.size) throw new Error('operating_truth_incomplete');
        Object.assign(result, batch);
      } catch (error) {
        console.warn('customer_operations.truth_read_failed', error instanceof OpenApiDataError
          ? { status: error.status, code: error.code, requestId: error.requestId }
          : { code: 'response_contract_invalid' });
        for (const id of ids) result[id] = { ...unavailableTruth(sourceFailure(error)), reasons: ['api_read_failed'] };
      }
    }
  }));
  return result;
}

export async function readTruthEvidence(accountId: string, evidenceRefs: string[]) {
  if (!evidenceRefs.length || evidenceRefs.length > 50 || new Set(evidenceRefs).size !== evidenceRefs.length) throw new Error('operating_evidence_invalid');
  const response = object(await queryBusinessTruthEvidence({ items: evidenceRefs.map(evidenceRef => ({ record: { objectSlug: 'accounts', recordId: accountId }, evidenceRef })) }));
  const wanted = new Set(evidenceRefs), sources = new Map<string, EvidenceSource>();
  let incomplete = false;
  for (const value of list(response.items)) {
    const item = object(value); identity(item.record, accountId);
    if (!wanted.delete(text(item.evidenceRef))) throw new Error('operating_evidence_mismatch');
    if (item.error !== undefined) { if (item.data !== undefined) throw new Error('operating_evidence_invalid'); incomplete = true; continue; }
    const data = object(item.data);
    if (typeof data.hasUnavailableSources !== 'boolean' || typeof data.hasMoreSources !== 'boolean') throw new Error('operating_evidence_invalid');
    incomplete ||= data.hasUnavailableSources || data.hasMoreSources;
    for (const value of list(data.sources, 20)) {
      const s = object(value);
      if (!['notes', 'activities', 'tasks'].includes(String(s.objectSlug))) throw new Error('operating_evidence_invalid');
      const source: EvidenceSource = { objectSlug: s.objectSlug as EvidenceSource['objectSlug'], recordId: text(s.recordId),
        title: optional(s.title), excerpt: optional(s.excerpt), occurredAt: optional(s.occurredAt) };
      sources.set(`${source.objectSlug}:${source.recordId}`, source);
    }
  }
  if (wanted.size) throw new Error('operating_evidence_incomplete');
  return { sources: [...sources.values()], incomplete };
}
