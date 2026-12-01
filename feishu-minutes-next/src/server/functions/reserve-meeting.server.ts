import { kv } from '@77-zhike/app-sdk/server';
import { dateTime, hash, loadTarget, type Target } from '../crm.js';
import { cancelMeeting, reserveMeeting } from '../feishu.js';
import { readPersonalFeishuConnection } from '../personal-connection.js';
import {
  getOwnedReservation, indexReservation, listReservations, reservationBindingKey, reservationNumberKey,
  reservationStatus, type ReservationBinding, type ReservationContext,
} from '../reservations.js';
import { connectFeishuWorkspace } from '../workspace-connection.js';

type Input = Target & (
  | { action: 'reserve'; topic: string; endsAt: string; confirmed: true }
  | { action: 'list'; before?: number }
  | { action: 'find'; meetingNo: string }
  | { action: 'cancel'; reserveId: string }
);
type SavedReservation = Pick<ReservationBinding, 'createdAt' | 'managed' | 'recordName' | 'recordsActivity'
  | 'workspaceAppId' | 'recordingOwner'> & {
  reservation: Awaited<ReturnType<typeof reserveMeeting>>;
};
type Result =
  | { kind: 'reserved'; targetName: string; meetingNo: string; url: string }
  | ({ kind: 'list' } & Awaited<ReturnType<typeof listReservations>>)
  | { kind: 'cancelled' | 'found' };

export default async function reserve(input: Input): Promise<Result> {
  const { object, recordId } = input;
  const { target, account } = await loadTarget({ object, recordId });
  const { member, connection, identity, workspace } = await readPersonalFeishuConnection();
  const owner = { member, ...identity, object, recordId };
  if (input.action === 'find') {
    const meetingNo = typeof input.meetingNo === 'string' ? input.meetingNo.replace(/\s/g, '') : '';
    if (!/^\d{9}$/.test(meetingNo)) throw new Error('reservation_unavailable');
    const numberKey = await reservationNumberKey(identity.tenantKey, identity.openId, meetingNo);
    const key = await kv.get(numberKey);
    const raw = key && await kv.get(key);
    if (!key || !raw || await kv.get(`${numberKey}:ambiguous`)) throw new Error('reservation_unavailable');
    const { reserveId } = JSON.parse(raw);
    const owned = await getOwnedReservation(owner, reserveId);
    if (owned.key !== key || owned.binding.meetingNo !== meetingNo) throw new Error('reservation_unavailable');
    await indexReservation(owner, key);
    return { kind: 'found' };
  }
  if (input.action === 'list') {
    if (input.before !== undefined && (!Number.isSafeInteger(input.before) || input.before <= 1)) {
      throw new Error('reservation_unavailable');
    }
    return { kind: 'list', ...await listReservations(owner, input.before) };
  }
  if (input.action === 'cancel') {
    const { key, binding } = await getOwnedReservation(owner, input.reserveId);
    const status = await reservationStatus(key, binding);
    if (status === 'cancelled') return { kind: 'cancelled' };
    if (status !== 'scheduled') throw new Error('reservation_not_cancellable');
    if (binding.workspaceAppId && workspace?.appId !== binding.workspaceAppId) throw new Error('feishu_workspace_changed');
    const accessToken = binding.workspaceAppId && workspace
      ? (await connectFeishuWorkspace(workspace.appId, workspace)).accessToken
      : connection.accessToken;
    await cancelMeeting(accessToken, binding.reserveId);
    await kv.setIfAbsent(`${key}:cancelled`, 'true');
    return { kind: 'cancelled' };
  }
  if (input.action !== 'reserve' || input.confirmed !== true) {
    throw new Error('meeting_confirmation_required');
  }
  if (typeof input.topic !== 'string' || !input.topic.trim() || input.topic.trim().length > 100) {
    throw new Error('meeting_topic_invalid');
  }
  const topic = input.topic.trim();
  const endsAt = dateTime(input.endsAt);
  const context: ReservationContext = { member, ...identity, object, recordId, accountId: account.recordId, topic, endsAt };
  const intent = await hash(JSON.stringify(context));

  const intentKey = `feishu-reservation-intent:${intent}`;
  const resultKey = `${intentKey}:result`;
  const existing = await kv.get(resultKey);
  let saved: SavedReservation;
  if (existing) saved = JSON.parse(existing);
  else {
    if (await kv.get(intentKey)) throw new Error('reservation_unknown');
    const createdAt = Date.now();
    const recordName = typeof target.displayLabel === 'string' ? target.displayLabel.trim().slice(0, 200) || undefined : undefined;
    if (Date.parse(endsAt) <= createdAt) throw new Error('invalid_meeting_time');
    const app = workspace ? await connectFeishuWorkspace(workspace.appId, workspace).catch((error: unknown) => {
      if (error instanceof Error && ['connection_unavailable', 'connection_not_configured', 'connection_not_connected',
        'connection_credential_unavailable', 'connection_temporarily_unavailable'].includes(error.message)) return null;
      throw error;
    }) : null;
    if (!await kv.setIfAbsent(intentKey, JSON.stringify({ ...context, createdAt }))) {
      throw new Error('reservation_unknown');
    }
    // 飞书预约未提供幂等键。结果未知时保留原认领，避免重复建会。
    const reservation = await reserveMeeting(app?.accessToken ?? connection.accessToken,
      topic, Date.parse(endsAt), app ? identity.openId : undefined);
    saved = { reservation, createdAt, managed: true, recordName, workspaceAppId: app?.appId };
    await kv.set(resultKey, JSON.stringify(saved));
  }

  const { reservation, createdAt, managed, recordName, recordsActivity, workspaceAppId, recordingOwner } = saved;
  const reservationKey = await reservationBindingKey(identity.tenantKey, reservation.reserveId);
  const binding = JSON.stringify({
    ...context, ...reservation, createdAt, managed, recordName, recordsActivity, workspaceAppId, recordingOwner,
  });
  if (!await kv.setIfAbsent(reservationKey, binding) && await kv.get(reservationKey) !== binding) {
    throw new Error('reservation_conflict');
  }
  if (await kv.get(`${reservationKey}:cancelled`)) throw new Error('reservation_cancelled');
  // 保留发起人的历史查询入口，同时按飞书预约归属接收会议事件。
  const ownerOpenIds = new Set([identity.openId, recordingOwner?.openId ?? identity.openId]);
  for (const openId of ownerOpenIds) {
    const numberKey = await reservationNumberKey(identity.tenantKey, openId, reservation.meetingNo);
    if (!await kv.setIfAbsent(numberKey, reservationKey) && await kv.get(numberKey) !== reservationKey) {
      await kv.setIfAbsent(`${numberKey}:ambiguous`, 'true');
    }
  }
  await indexReservation(owner, reservationKey);
  return { kind: 'reserved', targetName: target.displayLabel, meetingNo: reservation.meetingNo, url: reservation.url };
}
