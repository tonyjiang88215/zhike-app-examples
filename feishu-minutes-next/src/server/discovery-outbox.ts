import { kv, recheckScheduledUserConnection } from '@77-zhike/app-sdk/server';
import { hash } from './crm.js';
import type { DiscoveryFile } from './discovery-material.js';
import { appendDiscoveryIndex } from './discovery-index.js';
import { dayMs, receiveRepair, type SearchWindow } from './discovery-progress.js';
import { isDiscoveryCandidateSynced } from './discovered-minutes-history.js';
import { discoveryNotificationRoute, postDiscoveryNotification, type NotificationRoute } from './notification-route.js';
import { isCrmRecordingSource } from './recording-workflow.js';
import { pageIndex } from './reservations.js';

const refPattern = /^[a-f0-9]{64}$/;
const daysIndex = 'feishu-discovery-outbox:days';
const maxAttempts = 3;
const maxRecoveryBatches = 4;
const maxRecoveryEntries = 24;
const batchKey = (ref: string) => `feishu-discovery-batch:${ref}`;
const decisionKey = (ref: string) => `${batchKey(ref)}:delivery-decision`;
const retirementKey = (ref: string) => `${batchKey(ref)}:recoverable`;
type MinuteItem = { source: string; startedAt?: string; duration?: string; file?: DiscoveryFile };
type Candidate = { ref: string; batchRef: string; item: MinuteItem };
export type DiscoveryBatch = {
  member: string; occurrenceKey: string; tenantKey: string; scanRef: string;
  expiresAt: number; window: SearchWindow; items: MinuteItem[];
};
export type NotificationRun = { pending: Set<string>; canContinue: () => boolean; chargeOutbound: () => boolean };
type Repair = { member: string; window: SearchWindow };

export function discoveryRef(member: string, value: string) {
  return hash(JSON.stringify([member, value]));
}

async function readJson<T>(key: string) {
  const value = await kv.get(key);
  return value ? JSON.parse(value) as T : null;
}

async function claimCandidate(candidateRef: string, ref: string) {
  const prefix = `feishu-discovery-candidate:${candidateRef}`;
  let key = prefix;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (await kv.setIfAbsent(key, ref)) return true;
    const owner = await kv.get(key);
    if (!owner) throw new Error('feishu_discovery_candidate_unavailable');
    if (owner === ref) return true;
    // 旧试点的 cancelled 或空尝试台账不能证明该批次从未进入通知链路。
    if (!await kv.get(retirementKey(owner))) return false;
    key = `${prefix}:after:${owner}`;
  }
  throw new Error('feishu_discovery_candidate_unavailable');
}

async function isVisible(candidate: Candidate, batch: DiscoveryBatch) {
  return !await isCrmRecordingSource(candidate.item.source)
    && !await isDiscoveryCandidateSynced(candidate.ref, candidate.item.source, batch.member, batch.tenantKey);
}

export async function readNewBatch(ref: string) {
  const batch = await readJson<DiscoveryBatch>(`${batchKey(ref)}:material-ready`) ?? await readJson<DiscoveryBatch>(batchKey(ref));
  // 旧批次缺可证明的搜索区间。保留历史链接和认领，不能据此重扫或重发。
  return batch?.window && Number.isFinite(batch.expiresAt) ? batch : null;
}

async function finalizeBatch(ref: string, batch: DiscoveryBatch) {
  const key = `${batchKey(ref)}:final`;
  const finalized = await readJson<Candidate[]>(key);
  if (finalized) return finalized;
  const candidates: Candidate[] = [];
  for (const item of batch.items) {
    const candidate = { ref: await discoveryRef(batch.member, item.source), batchRef: ref, item };
    if (await isVisible(candidate, batch) && await claimCandidate(candidate.ref, ref)) candidates.push(candidate);
  }
  if (await kv.setIfAbsent(key, JSON.stringify(candidates))) return candidates;
  const saved = await readJson<Candidate[]>(key);
  if (!saved) throw new Error('feishu_discovery_batch_unavailable');
  return saved;
}

export async function saveBatch(ref: string, batch: DiscoveryBatch) {
  const inserted = await kv.setIfAbsent(batchKey(ref), JSON.stringify(batch));
  const stored = inserted ? batch : await readNewBatch(ref);
  if (!stored || stored.member !== batch.member || stored.occurrenceKey !== batch.occurrenceKey) {
    throw new Error('feishu_discovery_batch_unavailable');
  }
  const day = String(Math.floor(stored.expiresAt / dayMs));
  await appendDiscoveryIndex(daysIndex, day);
  await appendDiscoveryIndex(`${daysIndex}:${day}:batches`, ref);
  if (await kv.get(`${batchKey(ref)}:stopped`) || !await canNotify(stored)) {
    await retireBatch(ref, stored);
    return null;
  }
  const count = (await finalizeBatch(ref, stored)).length;
  if (!await canNotify(stored)) {
    await retireBatch(ref, stored);
    return null;
  }
  return { batch: stored, count };
}

async function retireBatch(ref: string, batch: DiscoveryBatch) {
  const key = batchKey(ref);
  await kv.setIfAbsent(`${key}:stopped`, 'true');
  const [accepted, decision, ...registered] = await Promise.all([
    kv.get(`${key}:accepted`), kv.get(decisionKey(ref)),
    ...Array.from({ length: maxAttempts }, (_, index) => kv.get(`${key}:attempt:${index + 1}`)),
  ]);
  const results = await Promise.all(registered.map((attempt, index) =>
    attempt !== null ? kv.get(`${key}:attempt:${index + 1}:result`) : 'not_sent'));
  if (!accepted && decision !== 'issued' && results.every(outcome => outcome === 'not_sent' || outcome === 'rejected')) {
    await kv.setIfAbsent(retirementKey(ref), JSON.stringify({ member: batch.member, window: batch.window } satisfies Repair));
  }
  const repair = await readJson<Repair>(retirementKey(ref));
  if (repair) await receiveRepair(repair.member, ref, repair.window);
  // 只有派生待补已经持久化，旧索引才可被略过。保留原批次和结果供历史回查。
  await kv.setIfAbsent(`${key}:settled`, 'true');
}

async function registerAttempt(key: string) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const attemptKey = `${key}:attempt:${attempt}`;
    if (await kv.setIfAbsent(attemptKey, 'registered')) return attemptKey;
  }
  return null;
}

function sameRoute(binding: NotificationRoute, route: NotificationRoute | null) {
  return route?.activationId === binding.activationId && route.callbackUrl === binding.callbackUrl;
}

async function canNotify(batch: DiscoveryBatch) {
  const result = await recheckScheduledUserConnection({ scanRef: batch.scanRef });
  return result.allowed && result.workspaceMemberId === batch.member;
}

export async function relayBatch(ref: string, batch: DiscoveryBatch, now: number, run: NotificationRun) {
  const key = batchKey(ref);
  if (await kv.get(`${key}:accepted`) || await kv.get(`${key}:settled`)) return;
  if (!run.canContinue()) {
    run.pending.add(ref);
    return;
  }
  if (await kv.get(`${key}:stopped`) || batch.expiresAt <= now || !await canNotify(batch)) {
    await retireBatch(ref, batch);
    run.pending.delete(ref);
    return;
  }
  const candidates: Candidate[] = [];
  for (const candidate of await finalizeBatch(ref, batch)) {
    if (await isVisible(candidate, batch)) candidates.push(candidate);
  }
  if (candidates.some(candidate => !batch.items.find(item => item.source === candidate.item.source)?.file)) {
    run.pending.add(ref);
    return;
  }
  if (!candidates.length) {
    await kv.setIfAbsent(`${key}:settled`, 'true');
    return;
  }
  run.pending.add(ref);
  const route = await discoveryNotificationRoute.current();
  const bindingKey = `${key}:binding`;
  let binding = await readJson<NotificationRoute>(bindingKey);
  if (!binding && route) {
    await kv.setIfAbsent(bindingKey, JSON.stringify(route));
    binding = await readJson<NotificationRoute>(bindingKey);
  }
  if (!binding) return;
  if (!sameRoute(binding, route)) {
    await retireBatch(ref, batch);
    run.pending.delete(ref);
    return;
  }
  // 受信服务暂不可用时尚未登记出站，不消耗重试额度。
  if (!await canNotify(batch)) {
    await retireBatch(ref, batch);
    run.pending.delete(ref);
    return;
  }
  if (!run.chargeOutbound()) return;
  const attempt = await registerAttempt(key);
  if (!attempt) {
    await retireBatch(ref, batch);
    run.pending.delete(ref);
    return;
  }
  const stillCurrent = sameRoute(binding, await discoveryNotificationRoute.current());
  const [stopped, accepted] = await Promise.all([kv.get(`${key}:stopped`), kv.get(`${key}:accepted`)]);
  if (!run.canContinue() || !stillCurrent || stopped || accepted) {
    await kv.setIfAbsent(`${attempt}:result`, 'not_sent');
    if (stopped || !stillCurrent) await retireBatch(ref, batch);
    return;
  }
  const status = await postDiscoveryNotification(binding.callbackUrl, ref).catch(() => null);
  if (status === 202) {
    await kv.setIfAbsent(`${key}:accepted`, 'true');
    run.pending.delete(ref);
  } else if (status === 410 || status === 429) {
    // 此两种状态由标准入站在写事件之前明确返回。其他失败按未知处理。
    await kv.setIfAbsent(`${attempt}:result`, 'rejected');
    if (status === 410 || attempt.endsWith(`:${maxAttempts}`)) {
      await retireBatch(ref, batch);
      run.pending.delete(ref);
    }
  } else {
    await kv.setIfAbsent(`${attempt}:result`, 'unknown');
    if (attempt.endsWith(`:${maxAttempts}`)) {
      await retireBatch(ref, batch);
      run.pending.delete(ref);
    }
  }
}

export async function recoverPendingBatches(now: number, run: NotificationRun,
  prepare?: (ref: string, batch: DiscoveryBatch) => Promise<DiscoveryBatch>) {
  async function visit(day: string, expired: boolean, budget: { batches: number; slots: number }) {
    const prefix = `${daysIndex}:${day}:batches`;
    const cursorKey = `${prefix}:${expired ? 'expiry-cursor' : 'cursor'}`;
    let next = Number(await kv.get(cursorKey)) || 1;
    for (; run.canContinue() && budget.slots > 0 && budget.batches > 0; budget.slots -= 1, next += 1) {
      const ref = await kv.get(`${prefix}:${next}`);
      if (ref === null) {
        // 过期日也可能迟到补入原索引。从上一次的空槽位继续，永久保留可恢复入口。
        if (next > 1) await kv.set(cursorKey, String(expired ? next : 1));
        return true;
      }
      const key = batchKey(ref);
      if (await kv.get(`${key}:accepted`) || await kv.get(`${key}:settled`)) continue;
      const batch = await readNewBatch(ref);
      if (!batch) continue;
      budget.batches -= 1;
      try {
        const ready = prepare && !expired ? await prepare(ref, batch) : batch;
        await relayBatch(ref, ready, now, run);
        // 软停止可能正常返回；过期日不回绕，须保留尚未收尾的当前槽。
        if (expired && !await kv.get(`${key}:accepted`) && !await kv.get(`${key}:settled`)) break;
      }
      catch {
        run.pending.add(ref);
        // 过期游标只有在旧批次已落地终态后才前进，避免遗漏尚未派生的待补窗口。
        if (expired) break;
      }
    }
    await kv.set(cursorKey, String(next));
    return false;
  }

  const today = Math.floor(now / dayMs);
  const active = { batches: maxRecoveryBatches - 1, slots: maxRecoveryEntries / 2 };
  const beforeKey = `${daysIndex}:expiry-before`;
  const before = await kv.get(beforeKey);
  // 仍可能有效的批次至多涉及九个 UTC 日。直接定位，旧日期不能抢走全部待发预算。
  for (let offset = 0; run.canContinue() && offset <= 8 && active.batches > 0 && active.slots > 0; offset += 3) {
    const days = [0, 1, 2].map(index => String(today + offset + index));
    const firstSlots = await Promise.all(days.map(day => kv.get(`${daysIndex}:${day}:batches:1`)));
    for (const [index, day] of days.entries()) {
      if (firstSlots[index] !== null && active.batches > 0 && active.slots > 0) await visit(day, false, active);
    }
  }
  if (!run.canContinue()) return;
  const expiry = { batches: 1 + active.batches,
    slots: maxRecoveryEntries - (maxRecoveryEntries / 2 - active.slots) };
  const page = await pageIndex(daysIndex, Number(before) || undefined);
  for (const day of page.entries) {
    if (!run.canContinue()) return;
    if (day !== null && Number(day) < today && !await visit(day, true, expiry)) return;
  }
  const nextBefore = page.nextBefore ?? 0;
  if (nextBefore !== (Number(before) || 0)) await kv.set(beforeKey, String(nextBefore));
}

export async function receiveDiscoveredMinutes(body: string) {
  const noOp = { type: 'no-op' as const };
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { return noOp; }
  if (!payload || typeof payload !== 'object' || Object.keys(payload).length !== 1 || !('discoveryRef' in payload)) return noOp;
  const ref = payload.discoveryRef;
  if (typeof ref !== 'string' || !refPattern.test(ref)) return noOp;
  const key = batchKey(ref);
  const [batch, candidates, binding, decision, released, attempted] = await Promise.all([
    readNewBatch(ref), readJson<Candidate[]>(`${key}:final`), readJson<NotificationRoute>(`${key}:binding`),
    kv.get(decisionKey(ref)), kv.get(retirementKey(ref)), kv.get(`${key}:attempt:1`),
  ]);
  if (!batch || !candidates?.length || !binding || !attempted || released || decision === 'cancelled'
    || await discoveryRef(batch.member, batch.occurrenceKey) !== ref) return noOp;
  let hasVisible = false;
  for (const candidate of candidates) {
    if (await isVisible(candidate, batch)) { hasVisible = true; break; }
  }
  if (!hasVisible) return noOp;
  const allowed = await recheckScheduledUserConnection({ scanRef: batch.scanRef, expectedActivationId: binding.activationId });
  if (!allowed.allowed || allowed.workspaceMemberId !== batch.member) return noOp;
  if (await kv.get(retirementKey(ref))) return noOp;
  await kv.setIfAbsent(decisionKey(ref), 'issued');
  if (await kv.get(decisionKey(ref)) !== 'issued') return noOp;
  const attachmentIds = [];
  for (const candidate of candidates) {
    if (!await isVisible(candidate, batch)) continue;
    const file = batch.items.find(item => item.source === candidate.item.source)?.file;
    if (!file) throw new Error('feishu_discovery_material_pending');
    attachmentIds.push(file.fileId);
  }
  if (!attachmentIds.length) return noOp;
  return { type: 'outcome', id: 'discovered', eventKey: ref, data: {
    recipientMemberId: allowed.workspaceMemberId,
    contextRefs: JSON.stringify({ attachment_ids: attachmentIds }),
    starterMessage: '请先读取本轮会议附件，使用现有查询查找相关客户或商机；有多份资料时先询问处理哪份。向我确认目标后关联同一原件，关联后从目标记录的附件列表读取同一原件，再预览会议纪要并取得提交授权。',
  } } as const;
}
