import { kv } from '@77-zhike/app-sdk/server';
import { hash, idPattern, idempotentWriteRetryWindowMs, installationRequest, request, type Target } from './crm.js';
import { normalizeMinuteTranscript } from './minute-transcript.js';

type Activity = { id: { activityId: string }; relatedRecords: Array<{ objectSlug: string; recordId: string }> };
type FileView = { fileId: string; objectSlug: string; recordId: string; mimeType: string; sizeBytes: number; name?: string };
type Claim = {
  member: string;
  intent: string;
  createdAt: number;
  /** V2 沿本人确认合同；V3 固定入口和字节。缺版本的历史认领仅回查原件。 */
  version?: 2 | 3;
  /** 首次认领入口，仅约束部分结果恢复；两个入口均按安装权限写入。 */
  mode?: 'interactive' | 'reservation-auto';
  /** 可重放的目标、活动和正文摘要，不保存 Token 或正文副本。 */
  payload?: FrozenArchive;
  // 仅首次从预约录制确认保存时写入，用于恢复该预约的归档通知。
  recordingRef?: string;
  // 有会议时间的归档要同时收到活动回执，才对用户显示完成。
  requiresActivity?: true;
  /** 历史归档主体，用来保留原附件展示。 */
  writer?: 'installation' | 'managed';
};
type LegacyProgress = Claim & { activityId?: string; fileId?: string };
type FrozenArchive = Target & {
  accountId: string; summary: string; startsAt: string | null; endsAt: string | null;
  // 字节编码随首次认领固定，避免升级后改变旧 Files 幂等请求摘要。
  contentHash: string; fileBytes: number; fileEncoding: 'utf8-bom';
  /** 有标记才整理正文；历史认领缺省沿原导出字节恢复。 */
  transcriptFormat?: 'speaker-lines-v1';
};
type ArchiveContext = Target & {
  member: string; accountId: string; sourceKey: string; recordingRef?: string;
  mode?: 'interactive' | 'reservation-auto'; intent?: string;
};
export async function minuteSourceKey(tenantKey: string, token: string) {
  return `feishu-minute:${await hash(JSON.stringify([tenantKey, token]))}`;
}

export async function readArchiveState(tenantKey: string, token: string) {
  const key = await minuteSourceKey(tenantKey, token);
  const [fileId, saved] = await Promise.all([kv.get(`${key}:file`), kv.get(key)]);
  const claim: Claim | null = saved ? JSON.parse(saved) : null;
  if (fileId && idPattern.test(fileId)) {
    if (claim?.requiresActivity && !await kv.get(`${key}:activity`)) {
      return { fileId: null, needsReview: Date.now() - claim.createdAt >= idempotentWriteRetryWindowMs, claim };
    }
    return { fileId, needsReview: false, claim };
  }
  // 旧联调版本可能已认领并部分提交，只展示待核对，避免重复归档。
  const progress = claim && await kv.get(`${key}:progress`);
  const legacy: LegacyProgress | null = progress ? JSON.parse(progress) : null;
  if (legacy && legacy.member === claim?.member && legacy.intent === claim?.intent
    && legacy.fileId && idPattern.test(legacy.fileId)) {
    return { fileId: legacy.fileId, needsReview: false, claim };
  }
  return { fileId: null, needsReview: claim !== null && claim.version !== 2 && claim.version !== 3, claim };
}

export async function isMinuteArchivedByMember(tenantKey: string, token: string, member: string) {
  const key = await minuteSourceKey(tenantKey, token);
  const saved = await kv.get(key);
  if (!saved) return false;
  const claim: Claim = JSON.parse(saved);
  if (claim.member !== member) return false;
  const fileId = await kv.get(`${key}:file`);
  if (fileId && idPattern.test(fileId)) return !claim.requiresActivity || Boolean(await kv.get(`${key}:activity`));
  const progress = await kv.get(`${key}:progress`);
  if (!progress) return false;
  const legacy: LegacyProgress = JSON.parse(progress);
  return legacy.member === member && legacy.intent === claim.intent
    && typeof legacy.fileId === 'string' && idPattern.test(legacy.fileId);
}

async function saveReceipt(key: string, id: string) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('crm_response_invalid');
  if (!await kv.setIfAbsent(key, id) && await kv.get(key) !== id) {
    throw new Error('archive_reconciliation_required');
  }
}

type ArchiveInput = Target & {
  member: string;
  accountId: string;
  sourceKey: string;
  recordingRef?: string;
  intent: string;
  summary: string;
  startsAt: string | null;
  endsAt: string | null;
  transcript: string;
  mode?: 'interactive' | 'reservation-auto';
};

async function receipts(sourceKey: string) {
  const [raw, file, activity, progress] = await Promise.all([
    kv.get(sourceKey), kv.get(`${sourceKey}:file`), kv.get(`${sourceKey}:activity`), kv.get(`${sourceKey}:progress`),
  ]);
  const claim: Claim | null = raw ? JSON.parse(raw) : null;
  const legacy: LegacyProgress | null = progress ? JSON.parse(progress) : null;
  if (legacy && (legacy.member !== claim?.member || legacy.intent !== claim?.intent)) {
    throw new Error('archive_conflict');
  }
  return { claim, fileId: file ?? legacy?.fileId, activityId: activity ?? legacy?.activityId };
}

function related(input: Pick<ArchiveContext, 'object' | 'recordId' | 'accountId'>) {
  const values = [{ objectSlug: 'accounts', recordId: input.accountId }];
  if (input.object === 'opportunities') values.push({ objectSlug: input.object, recordId: input.recordId });
  return values;
}

function requireSamePartial(claim: Claim, input: ArchiveContext) {
  const mode = claim.version === 2 ? 'interactive' : claim.mode;
  if ((claim.version !== 2 && claim.version !== 3) || !mode) throw new Error('archive_reconciliation_required');
  if (claim.member !== input.member || mode !== (input.mode ?? 'interactive')
    || (claim.recordingRef && claim.recordingRef !== input.recordingRef)
    || (input.intent !== undefined && claim.intent !== input.intent)) throw new Error('archive_conflict');
  if (Date.now() - claim.createdAt >= idempotentWriteRetryWindowMs) throw new Error('archive_reconciliation_required');
}

function requireSameTarget(claim: Claim, input: ArchiveContext) {
  const frozen = claim.payload;
  if (frozen && (frozen.object !== input.object || frozen.recordId !== input.recordId
    || frozen.accountId !== input.accountId)) throw new Error('archive_conflict');
}

/** 已交接的正文和活动仅沿原阶段键恢复，完成事实不依赖飞书连接仍然有效。 */
export async function resumeArchive(input: ArchiveContext) {
  if (input.mode === 'reservation-auto' && !input.recordingRef) throw new Error('archive_conflict');
  const { claim, fileId, activityId: savedActivity } = await receipts(input.sourceKey);
  if (!claim) {
    if (fileId || savedActivity) throw new Error('archive_reconciliation_required');
    return null;
  }
  requireSameTarget(claim, input);
  let activityId = savedActivity;
  const complete = Boolean(fileId && (!claim.requiresActivity || activityId));
  if (!complete) requireSamePartial(claim, input);
  if (!fileId) return null;
  const read = claim.version === 2 || claim.version === 3 || input.mode === 'reservation-auto' ? installationRequest : request;
  const file = await read<FileView>(`/objects/${input.object}/records/${input.recordId}/files/${fileId}`);
  if (file.fileId !== fileId || file.objectSlug !== input.object || file.recordId !== input.recordId
    || file.mimeType !== 'text/plain' || (claim.payload && file.sizeBytes !== claim.payload.fileBytes)) {
    throw new Error('crm_response_invalid');
  }
  if (!complete) {
    const frozen = claim.payload;
    if (!frozen || !claim.requiresActivity || !frozen.startsAt
      || ((input.mode ?? 'interactive') === 'interactive' && input.intent === undefined)) return null;
    const activity = await installationRequest<Activity>('/activities', {
      activityType: 'meeting', summary: frozen.summary, startsAt: frozen.startsAt,
      ...(frozen.endsAt ? { endsAt: frozen.endsAt } : {}), relatedRecords: related(input),
    }, `${input.sourceKey}:activity`);
    activityId = activity.id?.activityId ?? '';
    await saveReceipt(`${input.sourceKey}:activity`, activityId);
  }
  if (activityId) {
    const activity = await read<Activity>(`/activities/${activityId}`);
    const expected = related(input);
    if (activity.id?.activityId !== activityId || activity.relatedRecords.length !== expected.length
      || !expected.every(ref => activity.relatedRecords.some(actual => actual.objectSlug === ref.objectSlug
        && actual.recordId === ref.recordId))) throw new Error('crm_response_invalid');
  }
  return { fileName: file.name ?? `飞书妙记-${input.sourceKey.slice(-12)}.txt`, fileId,
    activityId: activityId ?? null, claimedRecordingRef: claim.recordingRef };
}

export async function archiveMinute(input: ArchiveInput) {
  const restored = await resumeArchive(input);
  if (restored) return restored;
  const { object, recordId, member, accountId, sourceKey, recordingRef, intent, summary, startsAt, endsAt } = input;
  const relatedRecords = [{ objectSlug: 'accounts', recordId: accountId }];
  if (object === 'opportunities') relatedRecords.push({ objectSlug: object, recordId });
  const mode = input.mode ?? 'interactive';
  if (mode === 'reservation-auto' && !recordingRef) throw new Error('archive_conflict');
  const normalizedTranscript = normalizeMinuteTranscript(input.transcript);
  const payload: FrozenArchive = { object, recordId, accountId, summary, startsAt, endsAt,
    contentHash: await hash(normalizedTranscript), fileBytes: new Blob(['\ufeff', normalizedTranscript]).size,
    fileEncoding: 'utf8-bom', transcriptFormat: 'speaker-lines-v1' };
  const initial: Claim = { version: 3, mode, payload, member, intent, createdAt: Date.now(), ...(recordingRef ? { recordingRef } : {}),
    ...(startsAt ? { requiresActivity: true } : {}) };
  const claimed = await kv.setIfAbsent(sourceKey, JSON.stringify(initial));
  const saved = claimed ? null : await kv.get(sourceKey);
  if (!claimed && !saved) throw new Error('archive_reconciliation_required');
  const claim: Claim = saved ? JSON.parse(saved) : initial;
  const archivedTranscript = claim.payload?.transcriptFormat === 'speaker-lines-v1' ? normalizedTranscript : input.transcript;
  if (claim.member !== member) throw new Error('archive_conflict');
  const activityKey = `${sourceKey}:activity`;
  const fileKey = `${sourceKey}:file`;
  const [activityReceipt, fileReceipt, legacyReceipt] = await Promise.all([
    kv.get(activityKey), kv.get(fileKey), kv.get(`${sourceKey}:progress`),
  ]);
  const legacy: LegacyProgress | null = legacyReceipt ? JSON.parse(legacyReceipt) : null;
  if (legacy && (legacy.member !== member || legacy.intent !== claim.intent)) throw new Error('archive_conflict');
  let activityId = activityReceipt ?? legacy?.activityId;
  let fileId = fileReceipt ?? legacy?.fileId;
  const writesAsApp = claim.version === 2 || claim.version === 3;
  const needActivity = Boolean(writesAsApp && startsAt && !activityId);
  const needsWrite = needActivity || !fileId;
  if (needsWrite && !writesAsApp) {
    // OpenAPI 按写入主体隔离幂等记录。旧请求可能已经提交，不能用 App 票替它重放。
    throw new Error('archive_reconciliation_required');
  }
  if (needsWrite) requireSamePartial(claim, input);
  requireSameTarget(claim, input);
  const contentHash = archivedTranscript === normalizedTranscript ? payload.contentHash : await hash(archivedTranscript);
  if (needsWrite && claim.payload?.contentHash !== undefined && claim.payload.contentHash !== contentHash) {
    throw new Error('archive_conflict');
  }
  if (needsWrite && claim.recordingRef && claim.recordingRef !== recordingRef) {
    throw new Error('archive_conflict');
  }
  if (needsWrite && claim.intent !== intent) {
    throw new Error('archive_conflict');
  }
  if (needsWrite && Date.now() - claim.createdAt >= idempotentWriteRetryWindowMs) {
    throw new Error('archive_reconciliation_required');
  }

  const read = writesAsApp ? installationRequest : request;
  const fileName = `飞书妙记-${sourceKey.slice(-12)}.txt`;
  const filePath = `/objects/${object}/records/${recordId}/files`;
  // 编码随首次认领冻结，旧来源重放继续使用原字节及原幂等键。
  const transcript = new Blob([...(claim.payload?.fileEncoding === 'utf8-bom' ? ['\ufeff'] : []), archivedTranscript], { type: 'text/plain' });
  if (!fileId) {
    const form = new FormData();
    form.append('file', transcript, fileName);
    const file = await installationRequest<FileView>(filePath, form, fileKey);
    const uploadedFileId = file.fileId ?? '';
    fileId = uploadedFileId;
    await saveReceipt(fileKey, uploadedFileId);
  }
  const file = await read<FileView>(`${filePath}/${fileId}`);
  if (file.fileId !== fileId || file.objectSlug !== object || file.recordId !== recordId
    || file.mimeType !== 'text/plain' || file.sizeBytes !== transcript.size) throw new Error('crm_response_invalid');

  if (needActivity) {
    const activity = await installationRequest<Activity>('/activities', {
      activityType: 'meeting', summary, startsAt, ...(endsAt ? { endsAt } : {}), relatedRecords,
    }, activityKey);
    activityId = activity.id?.activityId ?? '';
    await saveReceipt(activityKey, activityId);
  }
  if (activityId) {
    const activity = await read<Activity>(`/activities/${activityId}`);
    if (activity.id?.activityId !== activityId || activity.relatedRecords.length !== relatedRecords.length
      || !relatedRecords.every(expected => activity.relatedRecords.some(actual =>
        actual.objectSlug === expected.objectSlug && actual.recordId === expected.recordId))) {
      throw new Error('crm_response_invalid');
    }
  }

  return { fileName: claim.writer === 'managed' && file.name ? file.name : fileName, fileId, activityId: activityId ?? null,
    claimedRecordingRef: claim.recordingRef };
}
