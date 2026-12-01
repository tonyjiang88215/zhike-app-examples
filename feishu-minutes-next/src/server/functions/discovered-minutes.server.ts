import { idPattern, loadTarget, request, type Target } from '../crm.js';
import { readMinuteMetadata, readMinuteTranscript } from '../feishu.js';
import { isDiscoveryCandidateSynced, loadDiscoveredBatch } from '../discovered-minutes-history.js';
import { readPersonalFeishuConnection } from '../personal-connection.js';
import { isCrmRecordingSource } from '../recording-workflow.js';

const pageSize = 8;
const metadataConcurrency = 4;
type Input = { discoveryRef: string } & (
  | { action: 'list'; offset?: number }
  | { action: 'preview'; candidateRef: string }
  | { action: 'searchTargets'; object: Target['object']; query: string }
  | { action: 'targetOption'; object: Target['object']; recordId: string }
);

type RecordOption = { objectSlug: string; recordId: string; displayLabel: string };
type Result =
  | { kind: 'list'; items: { ref: string; title: string; startedAt: string | null; duration: string | null }[]; nextOffset: number | null }
  | { kind: 'preview'; title: string; preview: string }
  | { kind: 'options'; items: { value: { objectSlug: Target['object']; recordId: string }; label: string }[] };

export default async function discoveredMinutes(input: Input): Promise<Result> {
  const { member, connection, identity } = await readPersonalFeishuConnection();
  const batch = await loadDiscoveredBatch(input.discoveryRef, member);
  switch (input.action) {
    case 'list': {
      const offset = input.offset ?? 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > batch.length) throw new Error('feishu_discovery_page_invalid');
      const candidates = batch.slice(offset, offset + pageSize);
      const items: Extract<Result, { kind: 'list' }>['items'] = [];
      // 同一 App 执行的公网请求最多并发四个，分页内按顺序分批核对飞书权限。
      for (let index = 0; index < candidates.length; index += metadataConcurrency) {
        const group = candidates.slice(index, index + metadataConcurrency);
        const eligible = await Promise.all(group.map(async ({ ref, item }) => {
          if (await isCrmRecordingSource(item.source)
            || await isDiscoveryCandidateSynced(ref, item.source, member, identity.tenantKey)) return null;
          try {
            const metadata = await readMinuteMetadata(item.source, connection.accessToken, identity.openId);
            return { ref, title: metadata.title, startedAt: item.startedAt ?? null, duration: item.duration ?? null };
          } catch (error) {
            if (error instanceof Error && ['feishu_permission_denied', 'feishu_minute_owner_mismatch'].includes(error.message)) return null;
            throw error;
          }
        }));
        items.push(...eligible.flatMap(item => item ? [item] : []));
      }
      return { kind: 'list' as const, items,
        nextOffset: offset + pageSize < batch.length ? offset + pageSize : null };
    }
    case 'preview': {
      const candidate = batch.find(item => item.ref === input.candidateRef);
      if (!candidate || await isCrmRecordingSource(candidate.item.source)) throw new Error('feishu_discovery_batch_unavailable');
      const minute = await readMinuteTranscript(candidate.item.source, connection.accessToken, identity.openId);
      return { kind: 'preview' as const, title: minute.title, preview: minute.transcript.slice(0, 12000) };
    }
    case 'searchTargets':
    case 'targetOption': {
      const { object } = input;
      if (object !== 'accounts' && object !== 'opportunities') throw new Error('invalid_target');
      let rows: RecordOption[];
      if (input.action === 'searchTargets') {
        if (typeof input.query !== 'string' || input.query.length > 200) throw new Error('invalid_target');
        const query = input.query.trim();
        const page = query ? await request<{ items: RecordOption[] }>(`/objects/${object}/records/search`, { query, limit: 20 }) : { items: [] };
        if (!Array.isArray(page.items) || page.items.length > 20) throw new Error('crm_response_invalid');
        rows = page.items;
      } else {
        rows = [(await loadTarget({ object, recordId: input.recordId })).target];
      }
      return { kind: 'options' as const, items: rows.map(row => {
        if (row.objectSlug !== object || typeof row.recordId !== 'string' || !idPattern.test(row.recordId)
          || typeof row.displayLabel !== 'string') throw new Error('crm_response_invalid');
        return { value: { objectSlug: object, recordId: row.recordId }, label: row.displayLabel.slice(0, 200) };
      }) };
    }
    default: throw new Error('invalid_target');
  }
}
