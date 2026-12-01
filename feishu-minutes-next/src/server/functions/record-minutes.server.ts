import { minuteSourceKey, readArchiveState } from '../archive-minute.js';
import { archiveNotificationPending, relayArchiveCompleted } from '../archive-notification.js';
import { loadTarget, request, type Target } from '../crm.js';
import { readPersonalFeishuConnection } from '../personal-connection.js';
import { listRecordRecordings, loadReadyRecording, type RecordingPageCursor } from '../recording-workflow.js';

type Input = Target & ({ action: 'list'; before?: RecordingPageCursor } | { action: 'use' | 'notify'; ref: string });
type Result =
  | { kind: 'list'; items: { ref: string; title: string; startedAt: string; archived: boolean; needsReview: boolean }[]; nextBefore: RecordingPageCursor | null }
  | { kind: 'saved'; targetName: string; fileName: string; fileId: string; activityId: null; notificationPending?: true }
  | { kind: 'notification'; accepted: boolean }
  | { kind: 'pending' | 'needs_review' };

export default async function recordMinutes(input: Input): Promise<Result> {
  const { object, recordId } = input;
  const { target, account } = await loadTarget({ object, recordId });
  const { member, identity } = await readPersonalFeishuConnection();
  async function read(ref: string) {
    const recording = await loadReadyRecording(ref).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'feishu_recording_unavailable') return null;
      throw error;
    });
    const reservation = recording?.reservation;
    if (!recording || !reservation || reservation.member !== member || reservation.openId !== identity.openId
      || reservation.tenantKey !== identity.tenantKey || reservation.object !== object
      || reservation.recordId !== recordId || reservation.accountId !== account.recordId) return null;
    const state = await readArchiveState(reservation.tenantKey, recording.source);
    return { title: reservation.topic, startedAt: new Date(recording.startedAt).toISOString(), source: recording.source, ...state };
  }

  if (input.action === 'list') {
    const { entries, nextBefore } = await listRecordRecordings({ object, recordId, member }, input.before);
    const items = await Promise.all(entries.filter(ref => ref !== null).map(async ref => {
      const recording = await read(ref);
      return recording && { ref, title: recording.title, startedAt: recording.startedAt,
        archived: Boolean(recording.fileId), needsReview: recording.needsReview };
    }));
    return { kind: 'list' as const, items: items.filter(item => item !== null), nextBefore };
  }
  if ((input.action !== 'use' && input.action !== 'notify') || typeof input.ref !== 'string') {
    throw new Error('feishu_recording_unavailable');
  }
  const recording = await read(input.ref);
  if (!recording) throw new Error('feishu_recording_unavailable');
  if (!recording.fileId) {
    if (input.action === 'notify') throw new Error('feishu_recording_unavailable');
    return { kind: recording.needsReview ? 'needs_review' : 'pending' };
  }
  const file = await request<{ fileId: string; objectSlug: string; recordId: string; name: string; mimeType: string }>(
    `/objects/${object}/records/${recordId}/files/${recording.fileId}`,
  );
  if (file.fileId !== recording.fileId || file.objectSlug !== object || file.recordId !== recordId
    || file.mimeType !== 'text/plain' || typeof file.name !== 'string') throw new Error('feishu_recording_unavailable');
  const sourceKey = await minuteSourceKey(identity.tenantKey, recording.source);
  const archive = { object, recordId, sourceKey, member, fileId: file.fileId };
  const canRegister = recording.claim?.member === member && recording.claim.recordingRef === input.ref;
  if (input.action === 'notify') return {
    kind: 'notification' as const, accepted: await relayArchiveCompleted(archive, canRegister).catch(() => false),
  };
  const notificationPending = await archiveNotificationPending(archive, canRegister).catch(() => false);
  return { kind: 'saved' as const, targetName: target.displayLabel, fileName: file.name, fileId: file.fileId, activityId: null,
    ...(notificationPending ? { notificationPending: true as const } : {}) };
}
