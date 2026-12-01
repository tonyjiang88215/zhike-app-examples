import { kv } from '@77-zhike/app-sdk/server';
import { hash, type Target } from './crm.js';

export type ReservationContext = Target & {
  member: string;
  openId: string;
  tenantKey: string;
  accountId: string;
  topic: string;
  endsAt: string;
};

export type ReservationBinding = ReservationContext & {
  reserveId: string;
  meetingNo: string;
  createdAt: number;
  /** 发起人预约时已读取的对象名称。历史预约可能没有。 */
  recordName?: string;
  /** 预约是否由能追踪开始状态的版本创建。 */
  managed?: true;
  /** 新预约单独记录预约动态，归档时沿用其活动。 */
  recordsActivity?: true;
  /** 通过飞书应用身份预约时记录凭据所属应用。 */
  workspaceAppId?: string;
  /** 旧预约的录制归属，用于历史事件匹配。 */
  recordingOwner?: { memberId: string; openId: string };
};

type ReservationOwner = Pick<ReservationContext, 'member' | 'tenantKey' | 'openId' | 'object' | 'recordId'>;
const pageSize = 12;

export function reservationBindingKey(tenantKey: string, reserveId: string) {
  return hash(JSON.stringify([tenantKey, reserveId])).then(value => `feishu-reservation:${value}`);
}

function reservationIndex(owner: ReservationOwner) {
  const { member, tenantKey, openId, object, recordId } = owner;
  return hash(JSON.stringify([member, tenantKey, openId, object, recordId])).then(value => `feishu-reservation-list:${value}`);
}

export async function indexReservation(owner: ReservationOwner, bindingKey: string) {
  await appendIndex(await reservationIndex(owner), bindingKey);
}

export async function appendIndex(prefix: string, value: string) {
  // 每个槽位原子首次写入，避免两场同时预约时覆盖，重复提交复用原槽位。
  for (let index = 1; ; index += 1) {
    const slot = `${prefix}:${index}`;
    const entry = await kv.get(slot);
    if (entry === value) return;
    if (entry === null && (
      await kv.setIfAbsent(slot, value) || await kv.get(slot) === value
    )) return;
  }
}

export async function getOwnedReservation(owner: ReservationOwner, reserveId: string) {
  if (typeof reserveId !== 'string' || !/^\d{1,30}$/.test(reserveId)) throw new Error('reservation_unavailable');
  const key = await reservationBindingKey(owner.tenantKey, reserveId);
  const stored = await kv.get(key);
  if (!stored) throw new Error('reservation_unavailable');
  const binding: ReservationBinding = JSON.parse(stored);
  if (binding.member !== owner.member || binding.openId !== owner.openId || binding.tenantKey !== owner.tenantKey
    || binding.object !== owner.object || binding.recordId !== owner.recordId || binding.reserveId !== reserveId) {
    throw new Error('reservation_unavailable');
  }
  return { key, binding };
}

export async function reservationStatus(key: string, binding: ReservationBinding): Promise<'scheduled' | 'started' | 'cancelled' | 'expired' | 'history'> {
  if (await kv.get(`${key}:cancelled`)) return 'cancelled';
  if (await kv.get(`${key}:started`)) return 'started';
  if (!binding.managed) return 'history';
  return Date.parse(binding.endsAt) <= Date.now() ? 'expired' : 'scheduled';
}

export async function listReservations(owner: ReservationOwner, before?: number) {
  const { entries, nextBefore } = await pageIndex(await reservationIndex(owner), before);
  const items = [];
  for (const key of entries) {
    const raw = key && await kv.get(key);
    if (!raw || !key) continue;
    const binding: ReservationBinding = JSON.parse(raw);
    const { reserveId, meetingNo, topic, endsAt, createdAt } = binding;
    items.push({ reserveId, meetingNo, topic, endsAt, createdAt: Number.isFinite(createdAt) ? createdAt : null,
      status: await reservationStatus(key, binding) });
  }
  return { items, nextBefore };
}

export async function pageIndex(prefix: string, before?: number) {
  const probes = new Map<number, Promise<string | null>>();
  function readSlot(slot: number) {
    const known = probes.get(slot);
    if (known) return known;
    const value = kv.get(`${prefix}:${slot}`);
    probes.set(slot, value);
    return value;
  }
  let upper = before;
  if (upper === undefined) {
    let low = 0;
    let high = 1;
    while (await readSlot(high)) {
      low = high;
      high *= 2;
    }
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (await readSlot(mid)) low = mid;
      else high = mid;
    }
    upper = low + 1;
  }
  const lower = Math.max(1, upper - pageSize);
  const entries = [];
  for (let slot = upper - 1; slot >= lower; slot -= 1) entries.push(await readSlot(slot));
  return { entries, nextBefore: lower > 1 ? lower : null };
}

export async function reservationNumberKey(tenantKey: string, openId: string, meetingNo: string) {
  return `feishu-reservation-number:${await hash(JSON.stringify([tenantKey, openId, meetingNo]))}`;
}
