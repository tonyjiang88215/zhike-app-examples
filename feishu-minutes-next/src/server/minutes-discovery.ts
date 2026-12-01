import {
  kv, listScheduledUserConnections, recheckScheduledUserConnection, requestWithUserConnection,
} from '@77-zhike/app-sdk/server';
import { discoveryRef, readNewBatch, recoverPendingBatches, relayBatch, saveBatch } from './discovery-outbox.js';
import { prepareDiscoveryFile } from './discovery-material.js';
import { isCrmRecordingSource } from './recording-workflow.js';
import { dayMs, openMemberAttempt, readOrInitOccurrence, recordMemberResult, type Occurrence } from './discovery-progress.js';
import { readFeishuResponse, readIdentityWithRequest, searchMinutesWithRequest, type FeishuRequest } from './feishu.js';
import { findMemberLink, memberLinkLookup } from './member-links.js';
import { readWorkspaceSetting } from './workspace-connection.js';

type MemberPage = Awaited<ReturnType<typeof listScheduledUserConnections>>;
type Member = MemberPage['members'][number];
type Coverage = 'complete' | 'pending' | 'gap';
const maxOutbound = 32;
const maxSearches = 12;
const maxMembers = 16;
const maxSearchPagesPerMember = 6;
// App 提前停止起新请求，给持久进度留余量；已发请求仍由 Runner 的硬截止控制。
const maxRunMs = 15_000;

function createRun() {
  const startedAt = Date.now();
  return {
    outbound: 0,
    searches: 0,
    pending: new Set<string>(),
    canContinue() { return Date.now() - startedAt < maxRunMs; },
    chargeOutbound() {
      if (!this.canContinue() || this.outbound >= maxOutbound) return false;
      this.outbound += 1;
      return true;
    },
  };
}

function combineCoverage(left: Coverage, right: Coverage): Coverage {
  if (left === 'gap' || right === 'gap') return 'gap';
  return left === 'pending' || right === 'pending' ? 'pending' : 'complete';
}

function sendFeishu(memberRef: string, run: ReturnType<typeof createRun>, capture = false): FeishuRequest {
  return async (path, body) => {
    if (!run.chargeOutbound()) throw new Error('feishu_discovery_outbound_budget');
    const { response, scanRef } = await requestWithUserConnection(memberRef, {
      path: `/open-apis${path}`,
      method: body === undefined ? 'GET' : 'POST',
      ...(capture ? { captureScanRef: true as const } : {}),
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body),
      }),
    });
    return { text: await readFeishuResponse(response), scanRef };
  };
}

async function prepareBatch(ref: string, batch: NonNullable<Awaited<ReturnType<typeof readNewBatch>>>,
  member: Member, run: ReturnType<typeof createRun>, linkedOpenId: string) {
  if (batch.items.every(item => item.file)) return batch;
  const send = sendFeishu(member.memberRef, run);
  const identity = await readIdentityWithRequest(send);
  if (identity.tenantKey !== batch.tenantKey || identity.openId !== linkedOpenId) throw new Error('feishu_member_link_mismatch');
  const items = [];
  for (const item of batch.items) {
    if (await isCrmRecordingSource(item.source)) continue;
    const file = item.file ?? await prepareDiscoveryFile(member.workspaceMemberId, item.source, send, identity.openId,
      () => run.chargeOutbound());
    items.push({ ...item, file });
  }
  const ready = { ...batch, items };
  await kv.set(`feishu-discovery-batch:${ref}:material-ready`, JSON.stringify(ready));
  return ready;
}

async function scanMember(
  member: Member, occurrence: Occurrence, tenantKey: string | undefined, run: ReturnType<typeof createRun>,
  lookup: Promise<Awaited<ReturnType<typeof memberLinkLookup>> | null>,
) {
  const memberId = member.workspaceMemberId;
  const attempt = await openMemberAttempt(occurrence, memberId);
  console.log('feishu_discovery_window', {
    coverage: attempt.coverage, window: attempt.window,
  });
  if (!attempt.window) return { count: 0, coverage: attempt.coverage };
  const window = attempt.window;
  const completeKey = `${attempt.key}:complete`;
  const completed = await kv.get(completeKey) as Coverage | null;
  if (completed) return { count: 0, coverage: completed };

  const ref = await discoveryRef(memberId, occurrence.key);
  let batch = await readNewBatch(ref);
  if (!batch) {
    if (!tenantKey) throw new Error('feishu_workspace_required');
    const [identity, linkedOpenId] = await Promise.all([
      readIdentityWithRequest(sendFeishu(member.memberRef, run)),
      lookup.then(read => read ? read(memberId) : findMemberLink(memberId, tenantKey)),
    ]);
    if (identity.tenantKey !== tenantKey || linkedOpenId !== identity.openId) {
      throw new Error('feishu_member_link_mismatch');
    }
    const items = new Map<string, { source: string; startedAt?: string; duration?: string }>();
    const seenPages = new Set<string>();
    let pageToken: string | undefined;
    let firstSearchScanRef: string | null = null;
    for (let index = 0; index < maxSearchPagesPerMember; index += 1) {
      if (!run.canContinue() || run.searches >= maxSearches || run.outbound >= maxOutbound) {
        return { count: 0, coverage: attempt.coverage };
      }
      run.searches += 1;
      const page = await searchMinutesWithRequest(sendFeishu(member.memberRef, run, index === 0), identity.openId, {
        createdFrom: window.start, createdThrough: window.end - 1, pageToken,
      });
      if (index === 0) firstSearchScanRef = page.scanRef;
      if (!firstSearchScanRef || (page.nextPage && seenPages.has(page.nextPage))) throw new Error('feishu_discovery_page_invalid');
      for (const { source, startedAt, duration } of page.items) items.set(source, { source, startedAt, duration });
      if (page.nextPage === null) break;
      seenPages.add(page.nextPage);
      pageToken = page.nextPage;
      if (index === maxSearchPagesPerMember - 1) {
        const coverage = await recordMemberResult(occurrence, memberId, window, 'split');
        await kv.setIfAbsent(completeKey, coverage);
        return { count: 0, coverage: combineCoverage(attempt.coverage, coverage) };
      }
    }
    if (!firstSearchScanRef) throw new Error('feishu_discovery_page_invalid');
    if (items.size) {
      const result = await recheckScheduledUserConnection({ scanRef: firstSearchScanRef });
      if (!result.allowed || result.workspaceMemberId !== memberId) throw new Error('feishu_discovery_connection_changed');
      batch = { member: memberId, occurrenceKey: occurrence.key, tenantKey, scanRef: firstSearchScanRef,
        expiresAt: occurrence.end + 8 * dayMs, window, items: [...items.values()] };
    }
  }
  let count = 0;
  if (batch) {
    const result = await saveBatch(ref, batch);
    if (!result) return { count: 0, coverage: attempt.coverage };
    batch = result.batch;
    count = result.count;
    try {
      if (count) {
        const linkedOpenId = await lookup.then(read => read ? read(memberId) : findMemberLink(memberId, batch!.tenantKey));
        batch = await prepareBatch(ref, batch, member, run, linkedOpenId ?? '');
      }
    } catch { run.pending.add(ref); }
  }
  const resultCoverage = await recordMemberResult(occurrence, memberId, batch?.window ?? window, 'covered');
  const coverage = attempt.coverage === 'gap' ? 'gap' : resultCoverage;
  const completedFirst = await kv.setIfAbsent(completeKey, coverage);
  if (batch) {
    try { await relayBatch(ref, batch, Date.now(), run); } catch { run.pending.add(ref); }
  }
  return { count: completedFirst ? count : 0, coverage };
}

export async function discoverOwnedMinutes() {
  const run = createRun();
  const first = await listScheduledUserConnections();
  const settings = readWorkspaceSetting();
  const lookup = settings.then(({ identity }) =>
    identity && first.members.length ? memberLinkLookup(identity.tenantKey) : null).catch(() => null);
  const [occurrence, { identity }] = await Promise.all([
    readOrInitOccurrence(first.occurrenceKey, first.windowStart, first.windowEnd),
    settings,
  ]);
  const waiting = new Map<string, NonNullable<Awaited<ReturnType<typeof readNewBatch>>>>();
  await recoverPendingBatches(Date.now(), run, async (ref, batch) => {
    if (batch.items.every(item => item.file)) return batch;
    const member = first.members.find(value => value.workspaceMemberId === batch.member);
    if (!member) { waiting.set(ref, batch); return batch; }
    const linked = await findMemberLink(batch.member, batch.tenantKey);
    return prepareBatch(ref, batch, member, run, linked ?? '');
  });
  const start = occurrence.resumeAfterMemberId;
  let discoveredCount = 0;
  let coverage: Coverage = 'complete';
  function finish() { return { discoveredCount, pendingNotificationCount: run.pending.size, coverage }; }
  if (!run.canContinue()) {
    coverage = 'pending';
    return finish();
  }
  let page = first;
  if (start) {
    page = first.nextCursor
      ? await listScheduledUserConnections({ afterWorkspaceMemberId: start })
      : { ...first, members: first.members.filter(member => member.workspaceMemberId > start) };
  }
  let wrapping = false;
  const seenCursors = new Set<string>();
  const scannedMembers = new Set<string>();

  for (;;) {
    if (page.occurrenceKey !== first.occurrenceKey || page.windowStart !== first.windowStart || page.windowEnd !== first.windowEnd) {
      throw new Error('feishu_discovery_occurrence_changed');
    }
    for (const member of page.members) {
      if (wrapping && start !== null && member.workspaceMemberId > start) return finish();
      if (scannedMembers.has(member.workspaceMemberId)) throw new Error('feishu_discovery_members_invalid');
      if (!run.canContinue() || scannedMembers.size >= maxMembers || run.searches >= maxSearches || run.outbound >= maxOutbound) {
        coverage = combineCoverage(coverage, 'pending');
        return finish();
      }
      scannedMembers.add(member.workspaceMemberId);
      try {
        for (const [ref, batch] of waiting) {
          if (batch.member !== member.workspaceMemberId) continue;
          try {
            const linked = await findMemberLink(batch.member, batch.tenantKey);
            const ready = await prepareBatch(ref, batch, member, run, linked ?? '');
            await relayBatch(ref, ready, Date.now(), run);
            waiting.delete(ref);
          } catch { run.pending.add(ref); }
        }
        const result = await scanMember(member, occurrence, identity?.tenantKey, run, lookup);
        discoveredCount += result.count;
        coverage = combineCoverage(coverage, result.coverage);
      } catch (error) {
        const code = error instanceof Error && /^[a-z][a-z0-9_]{0,95}$/.test(error.message)
          ? error.message : 'feishu_discovery_member_failed';
        console.warn('feishu_discovery_member_pending', code);
        coverage = combineCoverage(coverage, 'pending');
      }
    }
    if (page.nextCursor) {
      if (!run.canContinue()) {
        coverage = combineCoverage(coverage, 'pending');
        return finish();
      }
      if (seenCursors.has(page.nextCursor)) throw new Error('feishu_discovery_members_invalid');
      seenCursors.add(page.nextCursor);
      page = await listScheduledUserConnections({ cursor: page.nextCursor });
    } else if (start && !wrapping) {
      wrapping = true;
      seenCursors.clear();
      page = first;
    } else {
      return finish();
    }
  }
}
