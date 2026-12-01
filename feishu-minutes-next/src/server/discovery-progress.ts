import { kv } from '@77-zhike/app-sdk/server';
import { hash } from './crm.js';
import { appendDiscoveryIndex } from './discovery-index.js';
import { pageIndex } from './reservations.js';

export const dayMs = 86_400_000;
// 沿现有妙记列表使用一周内的历史范围。分段边缘以整秒作为供应商查询的最小跨度。
const retentionMs = 7 * dayMs;
const minimumWindowMs = 1_000;
const recentHistoryPages = 4;
const maxRepairSlots = 8;
const occurrenceIndex = 'feishu-discovery-progress:occurrences';
const initialWindowKey = 'feishu-discovery-progress:initial-window';

export type Window = { start: number; end: number };
export type SearchWindow = Window & { kind: 'main' | 'overlap' | 'repair'; repairRef?: string };
type History = {
  window: SearchWindow; state: 'covered' | 'gap' | 'split'; checkedAt: number;
  // 已逐段作出覆盖或缺口判定的边界。连续覆盖仍在最早已知缺口前。
  accountedThrough?: number;
};
type Repair = { ref: string; window: SearchWindow };
export type Occurrence = Window & { key: string; ref: string; resumeAfterMemberId: string | null; base: number };
export type MemberAttempt = { key: string; window: SearchWindow | null; coverage: 'complete' | 'pending' | 'gap' };

function progressKey(member: string) { return `feishu-discovery-progress:member:${member}`; }

async function readJson<T>(key: string) {
  const value = await kv.get(key);
  return value ? JSON.parse(value) as T : null;
}

async function indexValues(prefix: string) {
  const values: string[] = [];
  let before: number | undefined;
  for (let index = 0; index < 2; index += 1) {
    const page = await pageIndex(prefix, before);
    values.push(...page.entries.filter((entry): entry is string => entry !== null));
    if (page.nextBefore === null) break;
    before = page.nextBefore;
  }
  return values;
}

async function latestOccurrence(current: Occurrence, entries: (string | null)[]) {
  let latest: Occurrence | null = null;
  // 历史数量随运行累积，逐条读取以保持 KV 请求并发有界。
  for (const ref of entries) {
    const candidate = ref === null ? null : await readJson<Occurrence>(`${occurrenceIndex}:${ref}:facts`);
    if (candidate && candidate.end < current.end && (!latest || latest.end < candidate.end)) latest = candidate;
  }
  return latest;
}

function isAfter(member: string, other: string, start: string | null) {
  if (start && (member <= start) !== (other <= start)) return member <= start;
  return member > other;
}

export async function readOrInitOccurrence(key: string, startIso: string, endIso: string) {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!key || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    throw new Error('feishu_discovery_window_invalid');
  }
  const first = await kv.setIfAbsent(initialWindowKey, String(start)) ? String(start) : await kv.get(initialWindowKey);
  if (first === null || !Number.isFinite(Number(first))) throw new Error('feishu_discovery_window_invalid');
  const ref = await hash(key);
  const entryKey = `${occurrenceIndex}:${ref}:facts`;
  const next: Occurrence = { key, ref, start, end, resumeAfterMemberId: null, base: Number(first) };
  let stored = await readJson<Occurrence>(entryKey);
  let tail: Awaited<ReturnType<typeof pageIndex>> | undefined;
  if (!stored) {
    tail = await pageIndex(occurrenceIndex);
    const previous = await latestOccurrence(next, tail.entries);
    if (previous) {
      const members = await indexValues(`${occurrenceIndex}:${previous.ref}:attempts`);
      next.resumeAfterMemberId = members.reduce<string | null>((last, member) =>
        !last || isAfter(member, last, previous.resumeAfterMemberId) ? member : last, null) ?? previous.resumeAfterMemberId;
    }
    stored = await kv.setIfAbsent(entryKey, JSON.stringify(next)) ? next : await readJson<Occurrence>(entryKey);
  }
  if (!stored || stored.key !== key || stored.start !== start || stored.end !== end) {
    throw new Error('feishu_discovery_window_invalid');
  }
  await appendDiscoveryIndex(occurrenceIndex, ref, tail);
  return stored;
}

function firstUncovered(window: Window, occupied: Window[]): Window | null {
  let start = window.start;
  if (start >= window.end) return null;
  for (const segment of [...occupied].sort((left, right) => left.start - right.start)) {
    if (segment.end <= start) continue;
    if (segment.start > start) return { start, end: Math.min(segment.start, window.end) };
    start = Math.max(start, segment.end);
    if (start >= window.end) return null;
  }
  return start < window.end ? { start, end: window.end } : null;
}

async function readHistory(occurrence: Occurrence, member: string) {
  const prefix = `${progressKey(member)}:history`;
  const records: History[] = [];
  let before: number | undefined;
  for (let index = 0; index < recentHistoryPages; index += 1) {
    const page = await pageIndex(prefix, before);
    for (const ref of page.entries) {
      const entry = ref === null ? null : await readJson<History>(ref);
      if (entry !== null && entry.checkedAt <= occurrence.end) records.push(entry);
    }
    if (page.nextBefore === null) break;
    before = page.nextBefore;
  }
  return records;
}

function limitedWindow(window: SearchWindow, history: History[]) {
  const split = history.filter(fact => fact.state === 'split' && sameKind(fact.window, window)
    && fact.window.start <= window.start && window.start < fact.window.end)
    .reduce((size, fact) => Math.min(size, Math.max(minimumWindowMs, Math.floor((fact.window.end - fact.window.start) / 2))), Infinity);
  return { ...window, end: Math.min(window.end, window.start + split) };
}

function sameKind(left: SearchWindow, right: SearchWindow) {
  return left.kind === right.kind && left.repairRef === right.repairRef;
}

async function saveHistory(member: string, signature: string, fact: History) {
  const prefix = `${progressKey(member)}:history`;
  const key = `${prefix}:${signature}`;
  if (fact.state === 'gap') await kv.setIfAbsent(`${progressKey(member)}:gap`, JSON.stringify(fact.window));
  // 读端忽略尚未写完的记录，重投复用同一个索引位置。
  await appendDiscoveryIndex(prefix, key);
  await kv.setIfAbsent(key, JSON.stringify(fact));
}

export async function receiveRepair(member: string, batchRef: string, window: Window) {
  const prefix = `${progressKey(member)}:repairs`;
  const key = `${prefix}:${batchRef}`;
  await appendDiscoveryIndex(prefix, key);
  await kv.setIfAbsent(key, JSON.stringify({ ref: batchRef, window: { ...window, kind: 'repair', repairRef: batchRef } } satisfies Repair));
}

function mainAccounting(occurrence: Occurrence, history: History[]) {
  const main = history.filter(fact => fact.window.kind === 'main' && fact.state !== 'split');
  const accountedThrough = Math.max(occurrence.base, ...history.map(fact => fact.accountedThrough ?? occurrence.base));
  return [{ start: occurrence.base, end: accountedThrough }, ...main.map(fact => fact.window)];
}

async function selectRepair(occurrence: Occurrence, member: string, lowerBound: number, history: History[]) {
  const prefix = `${progressKey(member)}:repairs`;
  const cursorKey = `${prefix}:cursor`;
  let slot = Number(await kv.get(cursorKey)) || 1;
  for (let index = 0; index < maxRepairSlots; index += 1, slot += 1) {
    const key = await kv.get(`${prefix}:${slot}`);
    if (!key) return null;
    const repair = await readJson<Repair>(key);
    if (!repair) return null; // retire 在待补事实落盘前保留原索引，不能跳过该位置。
    const resolved = `${key}:resolved`;
    if (!await kv.get(resolved)) {
      const known = history.filter(fact => fact.state !== 'split' && fact.window.repairRef === repair.ref).map(fact => fact.window);
      const expiredEnd = Math.min(lowerBound, repair.window.end);
      let expired = firstUncovered({ start: repair.window.start, end: expiredEnd }, known);
      while (expired) {
        await saveHistory(member, await hash(`repair-gap:${repair.ref}:${expired.start}:${expired.end}`),
          { window: { ...repair.window, ...expired }, state: 'gap', checkedAt: occurrence.end });
        expired = firstUncovered({ start: expired.end, end: expiredEnd }, known);
      }
      const live = { ...repair.window, start: Math.max(lowerBound, repair.window.start), end: Math.min(occurrence.end, repair.window.end) };
      const missing = firstUncovered(live, known);
      if (missing) return limitedWindow({ ...live, ...missing }, history);
      if (repair.window.end > occurrence.end) return null;
      await kv.setIfAbsent(resolved, 'true');
    }
    await kv.set(cursorKey, String(slot + 1));
  }
  return null;
}

async function selectWindow(occurrence: Occurrence, member: string) {
  const lowerBound = Math.max(occurrence.base, occurrence.end - retentionMs);
  const history = await readHistory(occurrence, member);
  const completed = history.filter(fact => fact.state !== 'split');
  const mainHistory = completed.filter(fact => fact.window.kind === 'main');
  const accounted = mainAccounting(occurrence, completed);
  let expired = firstUncovered({ start: occurrence.base, end: lowerBound }, accounted);
  while (expired) {
    accounted.push(expired);
    const remaining = firstUncovered({ start: expired.end, end: lowerBound }, accounted);
    await saveHistory(member, await hash(`retention:${expired.start}:${expired.end}`),
      { window: { ...expired, kind: 'main' }, state: 'gap', checkedAt: occurrence.end, accountedThrough: remaining?.start ?? lowerBound });
    expired = remaining;
  }
  const main = firstUncovered({ start: lowerBound, end: occurrence.end }, accounted);
  const refreshes = mainHistory.filter(fact => fact.state === 'covered' && lowerBound < fact.window.end
    && fact.checkedAt < occurrence.end).sort((left, right) => left.checkedAt - right.checkedAt);
  let overlap: Window | null = null;
  for (const covered of refreshes) {
    const checked = completed.filter(fact => fact.window.kind === 'overlap' && fact.checkedAt >= covered.checkedAt);
    overlap = firstUncovered({ start: Math.max(lowerBound, covered.window.end - dayMs), end: covered.window.end },
      checked.map(fact => fact.window));
    if (overlap) break;
  }
  for (const split of history.filter(fact => fact.state === 'split' && fact.window.kind === 'overlap' && fact.window.start < lowerBound)) {
    const checked = completed.filter(fact => fact.window.kind === 'overlap' && fact.checkedAt >= split.checkedAt).map(fact => fact.window);
    const expiredEnd = Math.min(split.window.end, lowerBound);
    let missing = firstUncovered({ start: split.window.start, end: expiredEnd }, checked);
    while (missing) {
      await saveHistory(member, await hash(`overlap-gap:${missing.start}:${missing.end}`),
        { window: { ...missing, kind: 'overlap' }, state: 'gap', checkedAt: occurrence.end });
      missing = firstUncovered({ start: missing.end, end: expiredEnd }, checked);
    }
  }
  const latest = completed.sort((left, right) => right.checkedAt - left.checkedAt)[0];
  const repair = await selectRepair(occurrence, member, lowerBound, history);
  const containsGap = await kv.get(`${progressKey(member)}:gap`) !== null || completed.some(fact => fact.state === 'gap');
  if (repair) return { window: repair, coverage: containsGap ? 'gap' : 'pending' } as const;
  // 每名成员同一发生点只定稿一次。主扫描完成后的下一轮给重叠查询机会。
  const useOverlap = Boolean(overlap && (!main || (latest?.state === 'covered' && latest.window.kind === 'main')));
  const selected = useOverlap ? overlap : main ?? overlap;
  return {
    window: selected ? limitedWindow({ ...selected, kind: useOverlap || !main ? 'overlap' : 'main' }, history) : null,
    coverage: containsGap ? 'gap' : (main || overlap ? 'pending' : 'complete'),
  } as const;
}

export async function openMemberAttempt(occurrence: Occurrence, member: string): Promise<MemberAttempt> {
  const key = `${occurrenceIndex}:${occurrence.ref}:member:${member}`;
  await appendDiscoveryIndex(`${occurrenceIndex}:${occurrence.ref}:attempts`, member);
  let attempt = await readJson<MemberAttempt>(key);
  if (!attempt) {
    const next = { key, ...await selectWindow(occurrence, member) };
    attempt = await kv.setIfAbsent(key, JSON.stringify(next)) ? next : await readJson<MemberAttempt>(key);
  }
  if (!attempt) throw new Error('feishu_discovery_progress_unavailable');
  return attempt;
}

export async function recordMemberResult(occurrence: Occurrence, member: string, window: SearchWindow, result: 'covered' | 'split'):
Promise<MemberAttempt['coverage']> {
  const state = result === 'split' && window.end - window.start <= minimumWindowMs ? 'gap' : result;
  const fact: History = { window, state, checkedAt: occurrence.end };
  const accountedThrough = firstUncovered({ start: occurrence.base, end: occurrence.end },
    mainAccounting(occurrence, [...await readHistory(occurrence, member), fact]))?.start ?? occurrence.end;
  await saveHistory(member, `${occurrence.ref}:${state}`, { ...fact, accountedThrough });
  if (state === 'gap') return 'gap';
  if (state === 'split' || window.end < occurrence.end || window.kind !== 'main') return 'pending';
  return 'complete';
}
