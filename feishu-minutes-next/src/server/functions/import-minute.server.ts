import { readMinuteTranscript, transcriptRecordingTime } from '../feishu.js';

import { dateTime, hash, loadTarget, type Target } from '../crm.js';
import { archiveMinute, minuteSourceKey } from '../archive-minute.js';
import { relayArchiveCompleted } from '../archive-notification.js';
import { readPersonalFeishuConnection } from '../personal-connection.js';
import { isCrmRecordingSource, loadReadyRecording } from '../recording-workflow.js';
import { loadDiscoveredBatch } from '../discovered-minutes-history.js';

type Input = Target & { source?: string; recordingRef?: string; discoveryRef?: string; candidateRef?: string; expectedAccountId?: string } & (
  | { action: 'preview' }
  | { action: 'save'; confirmation: string; confirmed: boolean; summary?: string; startsAt?: string; endsAt?: string }
);
type ImportResult =
  | { kind: 'preview'; targetName: string; accountName: string; title: string; preview: string; confirmation: string; recordingTime: ReturnType<typeof transcriptRecordingTime> }
  | { kind: 'saved'; targetName: string; fileName: string; fileId: string; activityId: string | null; notificationPending?: true };
export default async function importMinute(input: Input): Promise<ImportResult> {
  const { object, recordId, source, recordingRef, discoveryRef, candidateRef, expectedAccountId } = input;
  const discovered = discoveryRef !== undefined || candidateRef !== undefined;
  if ((object !== 'accounts' && object !== 'opportunities')
    || (discovered ? typeof discoveryRef !== 'string' || typeof candidateRef !== 'string' || source !== undefined || recordingRef !== undefined
      : recordingRef === undefined ? typeof source !== 'string' || source.length > 2048
      : typeof recordingRef !== 'string' || source !== undefined)) {
    throw new Error('invalid_target');
  }
  const { target, account } = await loadTarget({ object, recordId });
  const accountId = account.recordId;
  if (expectedAccountId !== undefined && expectedAccountId !== accountId) throw new Error('invalid_target');
  const { member, connection, identity } = await readPersonalFeishuConnection();
  let minuteSource = source;
  if (discoveryRef !== undefined) {
    const batch = await loadDiscoveredBatch(discoveryRef, member);
    minuteSource = batch.find(candidate => candidate.ref === candidateRef)?.item.source;
    if (!minuteSource || await isCrmRecordingSource(minuteSource)) throw new Error('feishu_discovery_batch_unavailable');
  }
  if (recordingRef !== undefined) {
    const { reservation, source: recordedSource } = await loadReadyRecording(recordingRef);
    if (reservation.member !== member || reservation.openId !== identity.openId || reservation.tenantKey !== identity.tenantKey
      || reservation.object !== object || reservation.recordId !== recordId || reservation.accountId !== accountId) {
      throw new Error('feishu_recording_unavailable');
    }
    minuteSource = recordedSource;
  }
  if (minuteSource === undefined) throw new Error('feishu_recording_unavailable');
  const minute = await readMinuteTranscript(minuteSource, connection.accessToken, discovered ? identity.openId : undefined);
  const sourceKey = await minuteSourceKey(identity.tenantKey, minute.token);
  const recordingTime = transcriptRecordingTime(minute.transcript);
  const confirmation = await hash(JSON.stringify([member, connection.id, connection.generation,
    identity.openId, sourceKey, object, recordId, accountId, minute.title, minute.transcript,
    ...(recordingRef ? [recordingRef] : []), ...(discoveryRef ? [discoveryRef, candidateRef] : [])]));
  if (input.action === 'preview') return {
    kind: 'preview' as const, targetName: target.displayLabel, accountName: account.displayLabel,
    title: minute.title, preview: minute.transcript.slice(0, 12000), confirmation, recordingTime,
  };

  if (input.action !== 'save' || input.confirmed !== true || input.confirmation !== confirmation) {
    throw new Error('archive_confirmation_required');
  }
  // 旧 Dialog 可能在开发版本切换时提交原有的显式时间。
  const legacyTimes = input.startsAt !== undefined || input.endsAt !== undefined;
  if (legacyTimes && (!input.startsAt || !input.endsAt || typeof input.summary !== 'string'
    || !input.summary.trim() || input.summary.trim().length > 200)) throw new Error('archive_confirmation_required');
  const startsAt = legacyTimes ? dateTime(input.startsAt!) : recordingTime?.startsAt ?? null;
  const endsAt = legacyTimes ? dateTime(input.endsAt!) : recordingTime?.endsAt ?? null;
  if (startsAt && endsAt && endsAt < startsAt) throw new Error('invalid_meeting_time');
  const summary = legacyTimes ? input.summary!.trim() : minute.title.trim().slice(0, 200) || '飞书会议';
  const intent = await hash(JSON.stringify(legacyTimes ? [confirmation, summary, startsAt, endsAt]
    : [member, object, recordId, accountId, sourceKey, summary, startsAt, endsAt, minute.transcript]));
  if (discovered && await isCrmRecordingSource(minute.token)) throw new Error('feishu_discovery_batch_unavailable');
  const current = await loadTarget({ object, recordId });
  if (current.account.recordId !== accountId) throw new Error('invalid_target');
  const { claimedRecordingRef, ...result } = await archiveMinute({
    object, recordId, member, accountId, sourceKey, recordingRef, intent, summary, startsAt, endsAt,
    transcript: minute.transcript,
  });
  if (recordingRef && claimedRecordingRef === recordingRef
    && !await relayArchiveCompleted({ object, recordId, sourceKey, member, fileId: result.fileId }, true)
    .catch(() => false)) {
    return { kind: 'saved', targetName: target.displayLabel, ...result, notificationPending: true };
  }
  return { kind: 'saved', targetName: target.displayLabel, ...result };
}
