import { kv } from '@77-zhike/app-sdk/server';
import { hash, idPattern, type Target } from './crm.js';

const routeKey = 'feishu-archive-completed:route';
const activationPattern = /^[A-Za-z0-9_-]{1,26}$/;
const referencePattern = /^[a-f0-9]{64}$/;
const revokedKey = (activationId: string) => `${routeKey}:revoked:${activationId}`;
const successorKey = (activationId: string) => `${routeKey}:successor:${activationId}`;

type Route = { activationId: string; callbackUrl: string };
type VerifiedArchive = Target & { sourceKey: string; member: string; fileId: string };

async function latestRoute(): Promise<Route | null> {
  let route = await kv.get(routeKey);
  while (route) {
    const current: Route = JSON.parse(route);
    route = await kv.get(successorKey(current.activationId));
    if (!route) return current;
  }
  return null;
}

async function postReference(url: string, archiveRef?: string) {
  const response = await fetch(url, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(1200),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(archiveRef ? { archiveRef } : {}),
  });
  await response.body?.cancel();
  return response.status;
}

export async function activateArchiveNotification(activationId: string, callbackUrl: string) {
  const url = new URL(callbackUrl);
  const path = /^\/api\/workflow-trigger-callbacks\/([A-Za-z0-9_-]{1,26})\/[A-Za-z0-9_.-]{1,256}$/.exec(url.pathname);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || path?.[1] !== activationId
    || await kv.get(revokedKey(activationId))) throw new Error('feishu_archive_callback_invalid');

  const route = JSON.stringify({ activationId, callbackUrl });
  if (await kv.setIfAbsent(routeKey, route)) return { subscriptionRef: activationId };
  const current = await latestRoute();
  if (!current) throw new Error('feishu_archive_callback_invalid');
  if (current.activationId === activationId) {
    if (current.callbackUrl !== callbackUrl) throw new Error('feishu_archive_callback_invalid');
    return { subscriptionRef: activationId };
  }
  if (!await kv.get(revokedKey(current.activationId))) {
    const inactive = new URL(current.callbackUrl).origin === url.origin
      && await postReference(current.callbackUrl).then(status => status === 410, () => false);
    if (!inactive) throw new Error('feishu_archive_notification_already_active');
  }
  const successor = successorKey(current.activationId);
  if (!await kv.setIfAbsent(successor, route) && await kv.get(successor) !== route) {
    throw new Error('feishu_archive_notification_already_active');
  }
  await kv.setIfAbsent(revokedKey(current.activationId), 'true');
  return { subscriptionRef: activationId };
}

export async function deactivateArchiveNotification(activationId: string) {
  if (!activationPattern.test(activationId)) throw new Error('feishu_archive_callback_invalid');
  await kv.setIfAbsent(revokedKey(activationId), 'true');
}

function validArchive(value: unknown): value is VerifiedArchive {
  if (!value || typeof value !== 'object') return false;
  const { object, recordId, sourceKey, member, fileId } = value as Partial<VerifiedArchive>;
  return (object === 'accounts' || object === 'opportunities')
    && typeof sourceKey === 'string' && /^feishu-minute:[a-f0-9]{64}$/.test(sourceKey)
    && [recordId, member, fileId].every(id => typeof id === 'string' && idPattern.test(id));
}

function archiveReference({ sourceKey, object, recordId, fileId }: VerifiedArchive) {
  return hash(JSON.stringify([sourceKey, object, recordId, fileId]));
}

function archiveFact({ object, recordId, sourceKey, member, fileId }: VerifiedArchive) {
  return JSON.stringify({ object, recordId, sourceKey, member, fileId });
}

export async function archiveNotificationPending(input: VerifiedArchive, canRegister: boolean): Promise<boolean> {
  if (!validArchive(input)) return false;
  const key = `feishu-archive-completed:${await archiveReference(input)}`;
  const [saved, accepted] = await Promise.all([kv.get(key), kv.get(`${key}:accepted`)]);
  return !accepted && (saved === archiveFact(input) || (saved === null && canRegister));
}

export async function relayArchiveCompleted(input: VerifiedArchive, canRegister: boolean): Promise<boolean> {
  if (!validArchive(input)) throw new Error('feishu_archive_completion_invalid');
  const archiveRef = await archiveReference(input);
  const key = `feishu-archive-completed:${archiveRef}`;
  const value = archiveFact(input);
  if ((!canRegister || !await kv.setIfAbsent(key, value)) && await kv.get(key) !== value) {
    throw new Error('feishu_archive_completion_conflict');
  }
  const accepted = `${key}:accepted`;
  if (await kv.get(accepted)) return true;
  const bindingKey = `${key}:route`;
  const bound = await kv.get(bindingKey);
  let route: Route | null = bound ? JSON.parse(bound) : await latestRoute();
  if (!route || await kv.get(revokedKey(route.activationId))) return false;
  if (!bound && !await kv.setIfAbsent(bindingKey, JSON.stringify(route))) {
    const savedRoute = await kv.get(bindingKey);
    if (!savedRoute) return false;
    route = JSON.parse(savedRoute) as Route;
    if (await kv.get(revokedKey(route.activationId))) return false;
  }
  if (await postReference(route.callbackUrl, archiveRef).catch(() => null) !== 202) return false;
  await kv.setIfAbsent(accepted, 'true');
  return true;
}

export async function receiveArchiveCompleted(body: string) {
  const noOp = { type: 'no-op' } as const;
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { return noOp; }
  if (!payload || typeof payload !== 'object' || Object.keys(payload).length !== 1 || !('archiveRef' in payload)) return noOp;
  const { archiveRef } = payload;
  if (typeof archiveRef !== 'string' || !referencePattern.test(archiveRef)) return noOp;
  const saved = await kv.get(`feishu-archive-completed:${archiveRef}`);
  if (!saved) return noOp;
  const archive: unknown = JSON.parse(saved);
  if (!validArchive(archive) || await archiveReference(archive) !== archiveRef) return noOp;
  return {
    type: 'outcome', id: 'archived', eventKey: archiveRef,
    data: { recipientMemberId: archive.member, objectType: archive.object, objectId: archive.recordId, attachmentId: archive.fileId,
      contextRefs: JSON.stringify({ object_type: archive.object, object_id: archive.recordId, attachment_id: archive.fileId }),
      starterMessage: '请读取原对象的完整会议附件，先预览纪要；得到我的明确授权后再提交正式分析。' },
  } as const;
}
