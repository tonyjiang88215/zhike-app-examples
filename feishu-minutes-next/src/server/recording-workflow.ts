import { kv } from '@77-zhike/app-sdk/server';
import { hash, type Target } from './crm.js';
import { appendIndex, pageIndex, type ReservationBinding } from './reservations.js';

const routeKey = 'feishu-recording-workflow:route';
const recordingRefPattern = /^[a-f0-9]{64}$/;
export const recordingArchiveIndex = 'feishu-recording-archive-pending';
const activationIdPattern = /^[A-Za-z0-9_-]{1,26}$/;
const revokedKey = (activationId: string) => `${routeKey}:revoked:${activationId}`;
const successorKey = (activationId: string) => `${routeKey}:successor:${activationId}`;

type Route = { activationId: string; callbackUrl: string };

async function latestRoute(): Promise<Route | null> {
  let stored = await kv.get(routeKey);
  while (stored) {
    const route: Route = JSON.parse(stored);
    stored = await kv.get(successorKey(route.activationId));
    if (!stored) return route;
  }
  return null;
}

export async function activateRecordingWorkflow(activationId: string, callbackUrl: string) {
  const url = new URL(callbackUrl);
  const path = /^\/api\/workflow-trigger-callbacks\/([A-Za-z0-9_-]{1,26})\/[A-Za-z0-9_.-]{1,256}$/.exec(url.pathname);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || path?.[1] !== activationId) {
    throw new Error('feishu_recording_callback_invalid');
  }
  if (await kv.get(revokedKey(activationId))) throw new Error('feishu_recording_callback_invalid');
  const route = JSON.stringify({ activationId, callbackUrl });
  if (await kv.setIfAbsent(routeKey, route)) return { subscriptionRef: activationId };
  const current = await latestRoute();
  if (!current) throw new Error('feishu_recording_callback_invalid');
  if (current.activationId === activationId) {
    if (current.callbackUrl !== callbackUrl) throw new Error('feishu_recording_callback_invalid');
    return { subscriptionRef: activationId };
  }
  if (!await kv.get(revokedKey(current.activationId))) {
    // 旧 Bundle 已失效时平台可能无法再调用其 deactivate。只接受旧地址明确停用。
    let inactive = false;
    if (new URL(current.callbackUrl).origin === url.origin) {
      try {
        const response = await fetch(current.callbackUrl, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(2500),
          headers: { 'content-type': 'application/json' }, body: '{}',
        });
        inactive = response.status === 410;
        await response.body?.cancel();
      } catch { /* 请求失败不代表旧订阅已停用。 */ }
    }
    if (!inactive) throw new Error('feishu_recording_workflow_already_active');
  }
  // 每个旧路由只有一个后继，避免并发激活覆盖已经接管的订阅。
  const successor = successorKey(current.activationId);
  if (!await kv.setIfAbsent(successor, route) && await kv.get(successor) !== route) {
    throw new Error('feishu_recording_workflow_already_active');
  }
  await kv.setIfAbsent(revokedKey(current.activationId), 'true');
  return { subscriptionRef: activationId };
}

export async function deactivateRecordingWorkflow(activationId: string) {
  if (!activationIdPattern.test(activationId)) throw new Error('feishu_recording_callback_invalid');
  await kv.setIfAbsent(revokedKey(activationId), 'true');
}

async function recordingReady(ref: string) {
  const key = `feishu-meeting-instance:${ref}`;
  const [reservation, ended, source, conflict, sourceConflict] = await Promise.all([
    kv.get(key), kv.get(`${key}:ended`), kv.get(`${key}:source`), kv.get(`${key}:conflict`), kv.get(`${key}:source:conflict`),
  ]);
  return Boolean(reservation && ended && source && !conflict && !sourceConflict);
}

export async function relayRecordingReady(ref: string): Promise<boolean> {
  if (!await recordingReady(ref)) return true;
  const { reservation, source } = await loadReadyRecording(ref);
  // 已核对归属的录制沿旧来源键写入，历史通知可识别后来到达的预约录制。
  if (/^[A-Za-z0-9]{24}$/.test(source)) {
    try { await kv.setIfAbsent(await recordingSourceKey(source), 'true'); }
    catch { return false; }
  }
  await appendIndex(await recordingIndex(reservation), ref);
  await appendIndex(recordingArchiveIndex, ref);
  return (await dispatchRecording(ref)) !== 'failed';
}

export type RecordingPageCursor = number | 'legacy' | `legacy:${number}`;

export async function listRecordRecordings(owner: Target & { member: string }, before?: RecordingPageCursor) {
  const legacy = typeof before === 'string' && /^legacy(?::([1-9]\d*))?$/.exec(before);
  const offset = legacy ? (legacy[1] === undefined ? undefined : Number(legacy[1])) : before;
  if (offset !== undefined && (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset <= 1)) {
    throw new Error('feishu_recording_unavailable');
  }
  const legacyPrefix = () => hash(JSON.stringify([owner.object, owner.recordId]))
    .then(value => `feishu-recording-list:${value}`);
  const legacyPage = async (cursor?: number) => {
    const { entries, nextBefore } = await pageIndex(await legacyPrefix(), cursor);
    return { entries, nextBefore: nextBefore === null ? null : `legacy:${nextBefore}` as const };
  };
  if (legacy) return legacyPage(offset);
  const page = await pageIndex(await recordingIndex(owner), offset);
  if (page.entries.length === 0 && offset === undefined) return legacyPage();
  const nextBefore = page.nextBefore ?? (await kv.get(`${await legacyPrefix()}:1`) ? 'legacy' : null);
  return { entries: page.entries, nextBefore: nextBefore as RecordingPageCursor | null };
}

function recordingIndex({ object, recordId, member }: Target & { member: string }) {
  return hash(JSON.stringify([object, recordId, member])).then(value => `feishu-recording-list:${value}`);
}

async function recordingSourceKey(source: string) {
  return `feishu-discovery-crm-source:${await hash(source)}`;
}

export async function isCrmRecordingSource(source: string) {
  return await kv.get(await recordingSourceKey(source)) === 'true';
}

async function dispatchRecording(ref: string): Promise<'pending' | 'unavailable' | 'failed'> {
  const route = await latestRoute();
  if (!route || await kv.get(revokedKey(route.activationId)) || !await recordingReady(ref)) return 'unavailable';
  const dispatched = `feishu-meeting-instance:${ref}:dispatched:${route.activationId}`;
  if (await kv.get(dispatched)) return 'pending';
  try {
    const response = await fetch(route.callbackUrl, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(1200),
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recordingRef: ref }),
    });
    await response.body?.cancel();
    if (response.status === 410) return 'unavailable';
    if (response.status !== 202) return 'failed';
  } catch { return 'failed'; }
  await kv.setIfAbsent(dispatched, 'true');
  return 'pending';
}

export async function receiveRecordingReady(body: string) {
  let ref: unknown;
  try { ref = JSON.parse(body)?.recordingRef; } catch { return { type: 'no-op' } as const; }
  if (typeof ref !== 'string' || !recordingRefPattern.test(ref) || !await recordingReady(ref)) {
    return { type: 'no-op' } as const;
  }
  const { reservation } = await loadReadyRecording(ref);
  if (!/^\d{1,30}$/.test(reservation.reserveId)) return { type: 'no-op' } as const;
  return { type: 'outcome', id: 'recording_ready', eventKey: `${ref}:${reservation.reserveId}`,
    data: { recordingRef: ref } } as const;
}

export async function loadReadyRecording(ref: string) {
  if (!recordingRefPattern.test(ref) || !await recordingReady(ref)) throw new Error('feishu_recording_unavailable');
  const key = `feishu-meeting-instance:${ref}`;
  const [reservationKey, rawMeeting, source] = await Promise.all([
    kv.get(key), kv.get(`${key}:ended`), kv.get(`${key}:source`),
  ]);
  const rawReservation = reservationKey && await kv.get(reservationKey);
  if (!rawReservation || !rawMeeting || !source) throw new Error('feishu_recording_unavailable');
  const reservation: ReservationBinding = JSON.parse(rawReservation);
  const meeting: { reserveId: string; startedAt: number; endedAt: number } = JSON.parse(rawMeeting);
  if (meeting.reserveId !== reservation.reserveId) throw new Error('feishu_recording_unavailable');
  return { reservation, reservationKey, source, startedAt: meeting.startedAt, endedAt: meeting.endedAt };
}
