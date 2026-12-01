import { kv, listScheduledUserConnections, requestWithUserConnection } from '@77-zhike/app-sdk/server';
import { archiveMinute, minuteSourceKey, resumeArchive } from './archive-minute.js';
import { relayArchiveCompleted } from './archive-notification.js';
import { hash, installationRequest, loadTarget } from './crm.js';
import { readFeishuResponse, readIdentityWithRequest, readMinuteTranscriptWithRequest, type FeishuRequest } from './feishu.js';
import { findMemberLink } from './member-links.js';
import { loadReadyRecording, recordingArchiveIndex } from './recording-workflow.js';
import { pageIndex } from './reservations.js';
import { readWorkspaceSetting } from './workspace-connection.js';

type Cursor = { refs: string[]; before: number | null; afterMemberId?: string };
type Job = Awaited<ReturnType<typeof loadJob>>;
type Completed = { object: 'accounts' | 'opportunities'; recordId: string; sourceKey: string; member: string; fileId: string };
const cursorKey = `${recordingArchiveIndex}:cursor`;
const jobKey = (ref: string) => `feishu-recording-archive:${ref}`;
const maxRunMs = 15_000;
const maxJobs = 4;
const maxSourceJobs = 2;
const maxMemberPages = 16;

async function loadJob(ref: string) {
  const ready = await loadReadyRecording(ref);
  const { reservation } = ready;
  const { account } = await loadTarget(reservation, installationRequest);
  if (account.recordId !== reservation.accountId) throw new Error('feishu_recording_target_changed');
  const sourceKey = await minuteSourceKey(reservation.tenantKey, ready.source);
  return { ...ready, ref, context: {
    object: reservation.object, recordId: reservation.recordId, accountId: reservation.accountId,
    member: reservation.member, sourceKey, recordingRef: ref, mode: 'reservation-auto' as const,
  } };
}

async function saveReason(ref: string, error: unknown) {
  const inProgress = error instanceof Error && 'remoteCode' in error && error.remoteCode === 'idempotency_in_progress';
  const reason = inProgress ? 'idempotency_in_progress'
    : error instanceof Error && /^[a-z][a-z0-9_]{0,63}$/.test(error.message)
      ? error.message : 'archive_reconciliation_required';
  await kv.set(`${jobKey(ref)}:reason`, reason);
  console.warn('飞书会议自动归档暂未完成', { reason });
}

/** 消费事件待办；已完成事实与通知的恢复不依赖任何成员凭据。 */
export async function archiveReadyRecordings() {
  const started = Date.now();
  const canContinue = () => Date.now() - started < maxRunMs;
  let cursor: Cursor = JSON.parse(await kv.get(cursorKey) ?? '{"refs":[],"before":null}');
  if (!cursor.refs.length) {
    const page = await pageIndex(recordingArchiveIndex, cursor.before ?? undefined);
    cursor = { refs: page.entries.filter((ref): ref is string => ref !== null), before: page.nextBefore };
  }
  let archivedCount = 0;
  let notificationPendingCount = 0;
  const remaining = new Set(cursor.refs);
  const needsSource: Job[] = [];

  async function complete(job: Job, result: NonNullable<Awaited<ReturnType<typeof resumeArchive>>>) {
    if (result.claimedRecordingRef && result.claimedRecordingRef !== job.ref) throw new Error('archive_conflict');
    const fact = { object: job.reservation.object, recordId: job.reservation.recordId,
      sourceKey: job.context.sourceKey, member: job.reservation.member, fileId: result.fileId };
    const key = `${jobKey(job.ref)}:complete`;
    const value = JSON.stringify(fact);
    if (!await kv.setIfAbsent(key, value) && await kv.get(key) !== value) throw new Error('archive_conflict');
    await notify(job.ref, fact);
  }

  async function notify(ref: string, fact: Completed) {
    archivedCount += 1;
    if (canContinue() && await relayArchiveCompleted(fact, true)) {
      await kv.setIfAbsent(`${jobKey(ref)}:notified`, 'true');
    } else notificationPendingCount += 1;
  }

  // 原件提交后至通知登记前中断，下一轮仍能由同一来源回执恢复。
  const local = await Promise.all(cursor.refs.map(async ref => ({ ref, completed: await kv.get(`${jobKey(ref)}:complete`) })));
  local.sort((left, right) => Number(Boolean(right.completed)) - Number(Boolean(left.completed)));
  let jobs = 0;
  for (const { ref, completed } of local) {
    if (!canContinue()) break;
    try {
      if (!await kv.get(`${jobKey(ref)}:notified`)) {
        if (jobs >= maxJobs) break;
        jobs += 1;
        if (completed) {
          // 完成事实已冻结接收人和原件，后来的源事件变化不能阻断通知补偿。
          const fact: Completed = JSON.parse(completed);
          const { account } = await loadTarget(fact, installationRequest);
          const result = await resumeArchive({ ...fact, accountId: account.recordId, recordingRef: ref, mode: 'reservation-auto' });
          if (!result || result.fileId !== fact.fileId || (result.claimedRecordingRef && result.claimedRecordingRef !== ref)) {
            throw new Error('archive_reconciliation_required');
          }
          await notify(ref, fact);
          remaining.delete(ref);
          continue;
        }
        const job = await loadJob(ref);
        const result = await resumeArchive(job.context);
        if (result) await complete(job, result);
        else { needsSource.push(job); continue; }
      }
      remaining.delete(ref);
    } catch (error) {
      await saveReason(ref, error);
      remaining.delete(ref);
    }
  }

  let afterMemberId = cursor.afterMemberId;
  if (needsSource.length && canContinue()) {
    try {
      const { identity: workspace } = await readWorkspaceSetting();
      if (!workspace) throw new Error('feishu_workspace_required');
      let page = await listScheduledUserConnections(afterMemberId ? { afterWorkspaceMemberId: afterMemberId } : {});
      const targets = new Set(needsSource.map(job => job.reservation.recordingOwner?.memberId ?? job.reservation.member));
      const refs = new Map<string, string>();
      let exhausted = false;
      for (let count = 0; count < maxMemberPages && canContinue(); count += 1) {
        for (const member of page.members) {
          if (targets.has(member.workspaceMemberId)) refs.set(member.workspaceMemberId, member.memberRef);
        }
        afterMemberId = page.members.at(-1)?.workspaceMemberId ?? afterMemberId;
        // 找到一位就先取材；不能把全部软预算花在枚举后续成员上。
        if (refs.size) break;
        if (!page.nextCursor) { exhausted = true; afterMemberId = undefined; break; }
        if (count === maxMemberPages - 1 || !canContinue()) break;
        page = await listScheduledUserConnections({ cursor: page.nextCursor });
      }
      let sourced = 0;
      let unattempted = false;
      for (const job of needsSource) {
        const owner = job.reservation.recordingOwner ?? { memberId: job.reservation.member, openId: job.reservation.openId };
        const memberRef = refs.get(owner.memberId);
        if (!memberRef) {
          if (exhausted) {
            await saveReason(job.ref, new Error('user_connection_authorization_required'));
            remaining.delete(job.ref);
          }
          continue;
        }
        if (!canContinue() || sourced >= maxSourceJobs) { unattempted = true; continue; }
        sourced += 1;
        try {
          if (workspace.tenantKey !== job.reservation.tenantKey
            || (job.reservation.workspaceAppId && workspace.appId !== job.reservation.workspaceAppId)) {
            throw new Error('feishu_workspace_changed');
          }
          const send: FeishuRequest = async (path, body) => {
            if (!canContinue()) throw new Error('feishu_archive_budget');
            const { response } = await requestWithUserConnection(memberRef, {
              path: `/open-apis${path}`, method: body === undefined ? 'GET' : 'POST',
              ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
            });
            return { text: await readFeishuResponse(response), scanRef: null };
          };
          const [identity, link] = await Promise.all([
            readIdentityWithRequest(send), findMemberLink(owner.memberId, job.reservation.tenantKey),
          ]);
          if (identity.tenantKey !== job.reservation.tenantKey || identity.openId !== owner.openId || link !== owner.openId) {
            throw new Error('feishu_member_link_mismatch');
          }
          const minute = await readMinuteTranscriptWithRequest(send, job.source, owner.openId);
          if (!canContinue()) throw new Error('feishu_archive_budget');
          const current = await loadJob(job.ref);
          if (current.reservationKey !== job.reservationKey || current.context.sourceKey !== job.context.sourceKey) {
            throw new Error('archive_conflict');
          }
          const summary = minute.title.trim().slice(0, 200) || '飞书会议';
          const startsAt = new Date(job.startedAt).toISOString();
          const endsAt = new Date(job.endedAt).toISOString();
          const intent = await hash(JSON.stringify([job.reservation.member, job.reservation.object, job.reservation.recordId,
            job.reservation.accountId, job.context.sourceKey, summary, startsAt, endsAt, minute.transcript]));
          const result = await archiveMinute({ ...job.context, intent, summary, startsAt, endsAt, transcript: minute.transcript });
          await complete(job, result);
        } catch (error) { await saveReason(job.ref, error); }
        remaining.delete(job.ref);
      }
      // 没来得及消费的引用不能跨执行保存，下一轮从成员稳定位置重新领取。
      if (unattempted || !remaining.size) afterMemberId = undefined;
    } catch (error) {
      for (const job of needsSource) {
        await saveReason(job.ref, error);
        remaining.delete(job.ref);
      }
      afterMemberId = undefined;
    }
  }
  cursor = { refs: [...remaining], before: cursor.before, ...(afterMemberId ? { afterMemberId } : {}) };
  await kv.set(cursorKey, JSON.stringify(cursor));
  return { archivedCount, pendingCount: cursor.refs.length, notificationPendingCount };
}
