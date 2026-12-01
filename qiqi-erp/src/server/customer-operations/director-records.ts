import { getCurrentUser } from '@77-zhike/app-sdk/server';
import { createNote, getNote, getRecord, listRecords, queryRecords, type WorkspaceRecord } from '../zhike-open-api.js';
import { allPages } from '../mappings/pages.js';
import { resolveScope } from './reviews.js';
import { nativeDirectorFields, nativeDirectorFieldsFor, readDirectorFieldMetadata, type NativeDirectorFields } from './director-fields.js';
import { DIRECTOR_PREFIX, customerPremiseKeys, directorBasis, directorContent, parseDirectorContent, recordLabel, validateDirectorData, validateDirectorScope, validDirectorId, type DirectorEntry, type DirectorEnvelope, type DirectorScope } from '../../shared/director-records.js';

function related(refs: unknown, scope: DirectorScope) {
  if (!Array.isArray(refs)) return false;
  const accounts = refs.filter(r => r?.objectSlug === 'accounts'), opportunities = refs.filter(r => r?.objectSlug === 'opportunities');
  return accounts.length === 1 && accounts[0].recordId === scope.recordId && (scope.cooperation?.kind === 'opportunity' ? opportunities.length === 1 && opportunities[0].recordId === scope.cooperation.recordId : opportunities.length === 0);
}
function project(row: WorkspaceRecord, accountIds: Set<string>): DirectorEntry | null {
  const v = row.values;
  if (row.objectSlug !== 'notes' || row.recordId !== v.id || !validDirectorId(row.recordId) || typeof v.title !== 'string' || typeof v.content !== 'string') throw new Error('director_note_invalid');
  const envelope = parseDirectorContent(v.content);
  if (!envelope) return null;
  if (!accountIds.has(envelope.scope.recordId)) return null;
  if (!v.title.startsWith(`${DIRECTOR_PREFIX}${envelope.scope.recordId}】`) || !related(v.related_records, envelope.scope) || typeof v.created_at !== 'string' || !Number.isFinite(Date.parse(v.created_at))) throw new Error('director_note_scope_mismatch');
  return { ...envelope, id: row.recordId, savedAt: v.created_at, cooperationLabel: v.title.split(' · ').slice(1, -1).join(' · ') };
}
export async function readDirectorRecords(input: { recordId?: string; cursor?: string } = {}) {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !['recordId', 'cursor'].includes(k)) || input.recordId !== undefined && !validDirectorId(input.recordId) || input.cursor !== undefined && (typeof input.cursor !== 'string' || !input.cursor || input.cursor.length > 8192)) throw new Error('director_read_invalid');
  const [accounts, metadata] = await Promise.all([input.recordId ? getRecord('accounts', input.recordId).then(account => [account]) : allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) })), !input.cursor ? readDirectorFieldMetadata() : Promise.resolve(undefined)]);
  if (accounts.some(a => a.objectSlug !== 'accounts' || !validDirectorId(a.recordId) || !a.displayLabel) || input.recordId && accounts[0]?.recordId !== input.recordId) throw new Error('director_account_mismatch');
  const ids = new Set(accounts.map(a => a.recordId));
  // 公开分页保持5行；App游标允许把较大的依据快照拆成安全的响应，不能突破Host的256KiB消息上限。
  let apiCursor = input.cursor, offset = 0, expectedDigest: string | null = null;
  if (input.cursor?.startsWith('DR1:')) {
    const parsed: unknown = JSON.parse(decodeURIComponent(input.cursor.slice(4)));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).sort().join() !== 'cursor,digest,offset,recordId') throw new Error('director_page_invalid');
    const v = parsed as Record<string, unknown>;
    if (v.recordId !== (input.recordId ?? null) || v.cursor !== null && (typeof v.cursor !== 'string' || !v.cursor) || !Number.isInteger(v.offset) || (v.offset as number) < 0 || (v.offset as number) > 5 || typeof v.digest !== 'string' || !/^[a-f0-9]{64}$/.test(v.digest)) throw new Error('director_page_invalid');
    apiCursor = v.cursor === null ? undefined : v.cursor as string; offset = v.offset as number; expectedDigest = v.digest;
  }
  const [page, nativeFields] = await Promise.all([queryRecords('notes', { filter: { $and: [{ field: 'title', operator: 'contains', value: input.recordId ? `${DIRECTOR_PREFIX}${input.recordId}】` : DIRECTOR_PREFIX }] }, sorts: [{ field: 'created_at', direction: 'desc' }], limit: 5, ...(apiCursor ? { cursor: apiCursor } : {}) }), !input.cursor ? nativeDirectorFields(accounts, !input.recordId, metadata) : Promise.resolve<Record<string, NativeDirectorFields>>({})]);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(page.items)));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (expectedDigest && expectedDigest !== digest || offset > page.items.length) throw new Error('director_page_changed');
  const items: DirectorEntry[] = []; let unrecognized = 0, consumed = offset;
  const bytes = (values: DirectorEntry[]) => new TextEncoder().encode(JSON.stringify({ items: values, nativeFields })).byteLength;
  if (bytes([]) > 190 * 1024) throw new Error('director_directory_too_large');
  for (const row of page.items.slice(offset)) {
    const value = project(row, ids);
    if (value && bytes([...items, value]) > 190 * 1024) break;
    consumed++; if (value) items.push(value); else unrecognized++;
  }
  if (new Set(items.map(i => i.id)).size !== items.length || page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || page.nextCursor === apiCursor)) throw new Error('director_page_invalid');
  const nextCursor = consumed < page.items.length ? 'DR1:' + encodeURIComponent(JSON.stringify({ recordId: input.recordId ?? null, cursor: apiCursor ?? null, offset: consumed, digest })) : page.nextCursor;
  if (consumed < page.items.length && !items.length && consumed === offset && !Object.keys(nativeFields).length) throw new Error('director_entry_too_large');
  return { items, nextCursor, unrecognized, nativeFields };

}
async function verifyScope(scope: DirectorScope) {
  if (scope.cooperation) return resolveScope({ recordId: scope.recordId, cooperation: scope.cooperation });
  const account = await getRecord('accounts', scope.recordId);
  if (account.objectSlug !== 'accounts' || account.recordId !== scope.recordId || !account.displayLabel) throw new Error('director_account_mismatch');
  return { customer: account.displayLabel, title: '客户整体' };
}
export async function saveDirectorRecord(input: { scope: DirectorScope; data: unknown; submissionId: string }) {
  if (!input || Object.keys(input).sort().join() !== 'data,scope,submissionId' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.submissionId)) throw new Error('director_save_invalid');
  const scope = validateDirectorScope(input.scope), data = validateDirectorData(input.data), context = await verifyScope(scope);
  if (data.kind === 'premises' && Object.keys(data.values).some(key => customerPremiseKeys.includes(key as typeof customerPremiseKeys[number]) !== (scope.cooperation === null)) || (data.kind === 'evidence' || data.kind === 'arrangement') && !scope.cooperation || data.kind === 'attribution' && scope.cooperation) throw new Error('director_data_scope_mismatch');
  if (data.kind === 'attribution' && data.status === 'verified') await verifyScope({ recordId: scope.recordId, cooperation: data.target });
  const author = getCurrentUser().displayName;
  if (typeof author !== 'string' || !author.trim()) throw new Error('director_author_unavailable');
  const envelope: DirectorEnvelope = { version: 2, scope, submissionId: input.submissionId, author, data };
  const content = directorContent(envelope), title = `${DIRECTOR_PREFIX}${scope.recordId}】${recordLabel(data)} · ${context.title.slice(0, 300)} · ${input.submissionId}`;
  if (data.kind === 'arrangement') {
    // 重试已落库的同一意图不重新替换依据快照；先回读原请求，再核对当前资料。
    const existing = await queryRecords('notes', { filter: { $and: [{ field: 'title', operator: 'contains', value: input.submissionId }] }, limit: 10 });
    const own = existing.items.filter(row => row.values.title === title);
    if (own.length > 1 || own.length === 1 && own[0]!.values.content !== content) throw new Error('director_submission_conflict');
    if (!own.length) {
      let cursor: string | undefined; const entries: DirectorEntry[] = [];
      do { const page = await readDirectorRecords({ recordId: scope.recordId, ...(cursor ? { cursor } : {}) }); entries.push(...page.items); cursor = page.nextCursor ?? undefined; if (entries.length > 1000) throw new Error('director_history_too_large'); } while (cursor);
      const native = await nativeDirectorFieldsFor(scope.recordId);
      const actual = await directorBasis(entries, scope, native?.values, native?.ownerField ? native.ownerId : undefined);
      if (JSON.stringify(actual) !== JSON.stringify(data.basis)) throw new Error('director_basis_changed');
    }
  }
  const result = await createNote({ title, content, relatedRecords: [{ objectSlug: 'accounts', recordId: scope.recordId }, ...(scope.cooperation?.kind === 'opportunity' ? [{ objectSlug: 'opportunities', recordId: scope.cooperation.recordId }] : [])] }, { idempotencyKey: `director-record-${input.submissionId}` });
  if (!validDirectorId(result.id?.noteId)) throw new Error('director_save_unverified');
  const note = await getNote(result.id.noteId);
  if (note.id.noteId !== result.id.noteId || note.content !== content || note.title !== title || !related(note.relatedRecords, scope) || !Number.isFinite(Date.parse(note.createdAt)) || !parseDirectorContent(note.content)) throw new Error('director_save_unverified');
  return { ...envelope, id: note.id.noteId, savedAt: note.createdAt, cooperationLabel: context.title } satisfies DirectorEntry;
}
