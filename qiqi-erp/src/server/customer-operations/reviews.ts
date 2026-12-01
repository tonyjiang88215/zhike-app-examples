import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getRecord, queryRecords, createNote, getNote } from '../zhike-open-api.js';
import { ERP_SOURCE_KEY, parseErpSource } from './erp-source.js';
import { readProjectSnapshots } from './project-source.js';
import { snapshotProjectScope } from './snapshot-read.js';
import { parseReviewContent, reviewContent, validateReviewValues, type CooperationRef, type SavedReview } from '../../shared/operating-review.js';

export type ReviewScope = { recordId: string; cooperation: CooperationRef };
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
function assertScope(input: ReviewScope) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !validId(input.recordId)
    || !input.cooperation || typeof input.cooperation !== 'object' || Array.isArray(input.cooperation)) throw new Error('operating_review_scope_invalid');
  const ref = input.cooperation;
  if (!validId(ref.recordId) || !['opportunity', 'project'].includes(ref.kind) || Object.keys(ref).sort().join() !== (ref.kind === 'project' ? ref.originKey ? 'kind,originKey,recordId,sourceId' : 'kind,recordId,sourceId' : 'kind,recordId')
    || ref.kind === 'project' && ref.originKey !== undefined && !validId(ref.originKey)
    || ref.kind === 'project' && !validId(ref.sourceId)) throw new Error('operating_review_scope_invalid');
}
export async function resolveScope(input: ReviewScope) {
  assertScope(input);
  const account = await getRecord('accounts', input.recordId);
  if (account.objectSlug !== 'accounts' || account.recordId !== input.recordId || !account.displayLabel) throw new Error('operating_review_customer_mismatch');
  const ref = input.cooperation;
  let title: string, projectCode: string | null = null;
  if (ref.kind === 'opportunity') {
    const opportunity = await getRecord('opportunities', ref.recordId);
    if (opportunity.objectSlug !== 'opportunities' || opportunity.recordId !== ref.recordId || opportunity.values.account_id !== input.recordId || !opportunity.displayLabel) throw new Error('operating_review_cooperation_mismatch');
    title = opportunity.displayLabel;
  } else if (ref.originKey) {
    const snapshot = await snapshotProjectScope(input.recordId, ref.recordId);
    if (!snapshot || snapshot.active.sourceId !== ref.sourceId || snapshot.active.originKey !== ref.originKey) throw new Error('operating_review_project_mismatch');
    const project = snapshot.project;
    if (!project?.name) throw new Error('operating_review_project_mismatch');
    title = String(project.name); projectCode = project.code ? String(project.code) : null;
  } else {
    const config = parseErpSource((await getSetting(ERP_SOURCE_KEY)).value);
    const code = config?.customerCodes[input.recordId];
    if (!config?.projects || config.projects.sourceId !== ref.sourceId || !code) throw new Error('operating_review_project_mismatch');
    const projects = await readProjectSnapshots(config.projects, input.recordId, code);
    const project = projects.items.find(row => row.recordId === ref.recordId);
    if (!project?.projectName) throw new Error('operating_review_project_mismatch');
    title = project.projectName; projectCode = project.projectCode;
  }
  const canonical = JSON.stringify([input.recordId, ref.kind, ref.kind === 'project' ? ref.sourceId : '', ref.recordId, ...(ref.kind === 'project' && ref.originKey ? [ref.originKey] : [])]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  // 标准笔记标题中的复盘编号用于同合作读取；完整身份仍由当前源与原生关联重新核验。
  const tag = `【合作复盘-${Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, '0')).join('').slice(0, 24)}】`;
  return { customer: account.displayLabel, title, projectCode, tag };
}
function related(refs: unknown, scope: ReviewScope) {
  if (!Array.isArray(refs)) return false;
  const accounts = refs.filter(ref => ref?.objectSlug === 'accounts'), opportunities = refs.filter(ref => ref?.objectSlug === 'opportunities');
  return accounts.length === 1 && accounts[0].recordId === scope.recordId && (scope.cooperation.kind === 'opportunity'
    ? opportunities.length === 1 && opportunities[0].recordId === scope.cooperation.recordId : opportunities.length === 0);
}
export async function readOperatingReviews(input: ReviewScope & { cursor?: string }) {
  if (!input || Object.keys(input).some(key => !['recordId', 'cooperation', 'cursor'].includes(key)) || input.cursor !== undefined && (typeof input.cursor !== 'string' || !input.cursor || input.cursor.length > 4096)) throw new Error('operating_review_scope_invalid');
  const scope = await resolveScope(input);
  const page = await queryRecords('notes', { filter: { $and: [{ field: 'title', operator: 'contains', value: scope.tag }] }, sorts: [{ field: 'created_at', direction: 'desc' }], limit: 20, ...(input.cursor ? { cursor: input.cursor } : {}) });
  const items: SavedReview[] = [], seen = new Set<string>(); let unrecognized = 0;
  for (const row of page.items) {
    if (row.objectSlug !== 'notes' || !validId(row.recordId) || seen.has(row.recordId) || row.values.id !== row.recordId
      || typeof row.values.title !== 'string' || !row.values.title.startsWith(scope.tag) || !related(row.values.related_records, input)) throw new Error('operating_review_note_mismatch');
    seen.add(row.recordId);
    const values = typeof row.values.content === 'string' ? parseReviewContent(row.values.content) : null;
    const savedAt = row.values.created_at;
    if (!values || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) { unrecognized++; continue; }
    items.push({ ...values, noteId: row.recordId, savedAt, author: null });
  }
  if (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || page.nextCursor === input.cursor)) throw new Error('operating_review_cursor_invalid');
  return { items, nextCursor: page.nextCursor, unrecognized };
}
export async function saveOperatingReview(input: ReviewScope & { values: unknown; submissionId: string }) {
  if (!input || Object.keys(input).sort().join() !== 'cooperation,recordId,submissionId,values' || typeof input.submissionId !== 'string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.submissionId)) throw new Error('operating_review_invalid');
  const values = validateReviewValues(input.values), scope = await resolveScope(input);
  const author = getCurrentUser().displayName;
  if (typeof author !== 'string' || !author.trim()) throw new Error('operating_review_author_unavailable');
  const content = reviewContent(values, { customer: scope.customer, cooperation: scope.title, author, projectCode: scope.projectCode });
  const result = await createNote({ title: (scope.tag + scope.title).slice(0, 500), content, relatedRecords: [{ objectSlug: 'accounts', recordId: input.recordId },
    ...(input.cooperation.kind === 'opportunity' ? [{ objectSlug: 'opportunities', recordId: input.cooperation.recordId }] : [])] }, { idempotencyKey: `operating-review-${input.submissionId}` });
  if (!validId(result.id?.noteId)) throw new Error('operating_review_save_unverified');
  const note = await getNote(result.id.noteId);
  if (note.id?.noteId !== result.id.noteId || !note.title.startsWith(scope.tag) || note.content !== content || !related(note.relatedRecords, input)
    || !Number.isFinite(Date.parse(note.createdAt))) throw new Error('operating_review_save_unverified');
  return { ...values, noteId: note.id.noteId, savedAt: note.createdAt, author } satisfies SavedReview;
}
