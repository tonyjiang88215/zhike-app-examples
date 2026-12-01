import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/index.js';
import { serializeProjectBinding } from '../../../developer-tools/packages/app-sdk/src/project-binding.js';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const prefix = 'feishu-recording-archive-pending';
const source = 'm'.repeat(24);
const callback = 'https://automation.test.invalid/api/workflow-trigger-callbacks/archive-plan/fixture-proof';
const transcript = '2026-11-19 10:00:00 CST|1分钟 10秒\n00:01 郭俊\n' + '讨论客户交付范围与下一步计划。\n'.repeat(850);
const sparseTranscript = '2026-11-20 13:11:17 CST|2分钟 6秒\n\n关键词:\n\n\n郭俊 00:01:14.274 \n销售准备资料，项目同事整理验收清单。以上多为虚构测试内容。';
const formattedSparseTranscript = '2026-11-20 13:11:17 CST|2分钟 6秒\n\n转写正文：\n郭俊（00:01:14.274）：销售准备资料，项目同事整理验收清单。以上多为虚构测试内容。';

test('自动归档使用原预约、定时成员引用、App 写入和独立通知补偿', async t => {
  const root = await mkdtemp(join(tmpdir(), 'feishu-auto-archive-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../src', import.meta.url), join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'src/server/functions/archive-fixture.server.ts'),
    "import { archiveMinute } from '../archive-minute.js'; export default async function archiveFixture(input: Parameters<typeof archiveMinute>[0]) { const {claimedRecordingRef,...result}=await archiveMinute(input); return result; }");
  await writeFile(join(root, 'package.json'), await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'junction');
  await mkdir(join(root, '.zhike'));
  await writeFile(join(root, '.zhike/project.json'), serializeProjectBinding({
    schemaVersion: 1, platformEnvironment: 'http://127.0.0.1:8300',
    appId: '01M10M2VTTXY1TZGCEP9FAVJN2', organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'feishu-auto-archive-test',
  }));
  const built = await buildAppBundle({ projectDirectory: root });
  assert.equal(built.manifest.workflowSteps.find(item => item.key === 'archive-ready-recordings').scheduledUserConnection, true);
  const values = new Map();
  const files = new Map();
  const activities = new Map();
  const posted = [];
  const lists = [];
  const requests = [];
  const writes = [];
  let members;
  let exportedTranscript = transcript;
  let memberListFails;
  let ownerLink;
  let workspaceTenant;
  let callbackStatus;
  let dropUpload;
  let uploadInProgress;
  let failActivity;
  let pageCost;
  let now;
  const actualNow = Date.now;
  const actualFetch = globalThis.fetch;
  const stub = {
    kv: {
      get: async key => values.get(key) ?? null,
      set: async (key, value) => values.set(key, value),
      delete: async key => values.delete(key),
      setIfAbsent: async (key, value) => {
        if (values.has(key)) return false;
        values.set(key, value);
        return true;
      },
    },
    list: async (input = {}) => {
      lists.push(input);
      if (memberListFails) throw Error('fixture_member_list_unavailable');
      now += pageCost;
      const first = input.cursor ? Number(input.cursor) : input.afterWorkspaceMemberId
        ? members.findIndex(id => id > input.afterWorkspaceMemberId) : 0;
      const start = first < 0 ? members.length : first;
      const end = Math.min(start + 5, members.length);
      return { occurrenceKey: 'current', windowStart: new Date(now - 86400000).toISOString(), windowEnd: new Date(now).toISOString(),
        members: members.slice(start, end).map(workspaceMemberId => ({ workspaceMemberId, memberRef: `current/${workspaceMemberId}` })),
        nextCursor: end < members.length ? String(end) : null };
    },
    request: async (ref, input) => {
      assert.equal(ref, 'current/member-owner', '只领取原录制归属人的引用，不使用发起人或其他成员');
      requests.push(input.path);
      assert.equal(input.method, 'GET');
      assert.equal(input.captureScanRef, undefined);
      const path = new URL(input.path, 'https://open.feishu.cn').pathname;
      const body = path.endsWith('/user_info') ? { code: 0, data: { open_id: 'ou_owner', tenant_key: workspaceTenant } }
        : path.endsWith('/transcript') ? null : { code: 0, data: { minute: { token: source, title: '客户交付沟通', owner_id: 'ou_owner' } } };
      return { response: body ? Response.json(body) : new Response(exportedTranscript), scanRef: null };
    },
  };
  globalThis.__feishuAutomaticArchive = stub;
  Date.now = () => now;
  t.after(() => { delete globalThis.__feishuAutomaticArchive; globalThis.fetch = actualFetch; Date.now = actualNow; });
  globalThis.fetch = async (raw, init) => {
    const url = new URL(raw);
    if (url.pathname.startsWith('/api/workflow-trigger-callbacks/')) {
      posted.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(null, { status: callbackStatus });
    }
    assert.equal(url.origin, 'https://api-clm.77hub.com');
    assert.equal(init.headers.authorization, 'Bearer fixture-installation', '后台资源读写统一沿安装身份');
    const path = url.pathname;
    if (path === '/v1/link-sets') return Response.json({ items: [{ id: 'members', externalTenantId: 'enterprise' }] });
    if (path === '/v1/link-sets/members/lookup') {
      assert.equal(url.searchParams.get('localId'), 'member-owner');
      return Response.json({ localId: 'member-owner', externalId: ownerLink });
    }
    if (path === '/v1/objects/opportunities/records/deal') return Response.json({ objectSlug: 'opportunities', recordId: 'deal', displayLabel: '测试商机', values: { account_id: 'customer' } });
    if (path === '/v1/objects/accounts/records/customer') return Response.json({ objectSlug: 'accounts', recordId: 'customer', displayLabel: '测试客户', values: {} });
    const key = init.headers['idempotency-key'];
    if (path === '/v1/objects/opportunities/records/deal/files') {
      assert.equal(init.method, 'POST');
      writes.push({ kind: 'file', key });
      if (uploadInProgress) { uploadInProgress = false; return Response.json({ error: { code: 'idempotency_in_progress' } }, { status: 409 }); }
      const upload = init.body.get('file');
      const bytes = Buffer.from(await upload.arrayBuffer());
      if (!files.has(key)) files.set(key, { fileId: 'original-file', objectSlug: 'opportunities', recordId: 'deal',
        name: upload.name, mimeType: 'text/plain', sizeBytes: bytes.length, bytes });
      assert.deepEqual(files.get(key).bytes, bytes, '同阶段键必须重放完全相同的字节');
      if (dropUpload) { dropUpload = false; return new Response(null, { status: 503 }); }
      return Response.json(files.get(key));
    }
    if (path === '/v1/objects/opportunities/records/deal/files/original-file') return Response.json([...files.values()][0]);
    if (path === '/v1/activities') {
      assert.equal(init.method, 'POST');
      writes.push({ kind: 'activity', key });
      if (failActivity) { failActivity = false; return new Response(null, { status: 503 }); }
      const payload = JSON.parse(init.body);
      assert.equal(payload.activityType, 'meeting');
      assert.deepEqual(payload.relatedRecords, [{ objectSlug: 'accounts', recordId: 'customer' }, { objectSlug: 'opportunities', recordId: 'deal' }]);
      if (!activities.has(key)) activities.set(key, { id: { activityId: 'original-activity' }, relatedRecords: payload.relatedRecords });
      return Response.json(activities.get(key));
    }
    if (path === '/v1/activities/original-activity') return Response.json([...activities.values()][0]);
    throw Error(`unexpected-fixture-path:${path}`);
  };
  const runtime = `const stub=globalThis.__feishuAutomaticArchive;
    export const ZHIKE_API_TOKEN='fixture-installation'; export const ZHIKE_CURRENT_USER_TOKEN=undefined;
    export const kv=stub.kv; export const listScheduledUserConnections=stub.list; export const requestWithUserConnection=stub.request;
    export const getSetting=async key=>({key,value:{appId:'cli_fixture',tenantKey:'enterprise'},revision:1});
    export const getCurrentUser=()=>{throw Error('unexpected-interactive-credential')};
    export const getUserConnection=getCurrentUser; export const getWorkspaceConnection=getCurrentUser;
    export const getConnectionLifecycleParams=getCurrentUser; export const setSetting=getCurrentUser;
    export const requireWorkspaceAdmin=getCurrentUser; export const createWebhookHandler=getCurrentUser;
    export const recheckScheduledUserConnection=getCurrentUser;
    export const defineWorkflowBlock=x=>x;
    export const defineWorkflowBlockActivate=(_,x)=>x; export const defineWorkflowBlockExecute=(_,x)=>x;
    export const defineWorkflowBlockTrigger=(_,x)=>x; export const defineWorkflowBlockDeactivate=(_,x)=>x;`;
  const dataUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const code = built.artifacts.find(item => item.kind === 'server').bytes.toString('utf8').replaceAll('@77-zhike/app-sdk/server', dataUrl(runtime));
  const { dispatchServerInvocation: dispatch } = await import(dataUrl(code));
  const scan = async () => (await dispatch({ kind: 'workflow_step', entryKey: 'steps/archive-ready-recordings', config: {} })).data;
  const sourceKey = `feishu-minute:${digest(['enterprise', source])}`;
  const ref = digest(['enterprise', 'meeting-instance']);
  const instanceKey = `feishu-meeting-instance:${ref}`;
  const reservationKey = 'feishu-reservation:original';
  const claimKey = `feishu-recording-archive:${ref}`;
  const reset = () => {
    values.clear(); files.clear(); activities.clear(); posted.length = lists.length = requests.length = writes.length = 0;
    exportedTranscript = transcript;
    members = ['member-initiator', 'member-owner']; memberListFails = false; ownerLink = 'ou_owner'; workspaceTenant = 'enterprise';
    callbackStatus = 202; dropUpload = uploadInProgress = failActivity = false; pageCost = 0; now = Date.UTC(2026, 10, 19, 2);
    values.set(reservationKey, JSON.stringify({ member: 'member-initiator', openId: 'ou_initiator', tenantKey: 'enterprise',
      object: 'opportunities', recordId: 'deal', accountId: 'customer', reserveId: '12345', meetingNo: '123456789',
      topic: '客户沟通', endsAt: new Date(now).toISOString(), createdAt: now - 60000, workspaceAppId: 'cli_fixture',
      recordingOwner: { memberId: 'member-owner', openId: 'ou_owner' } }));
    values.set(instanceKey, reservationKey);
    values.set(`${instanceKey}:ended`, JSON.stringify({ reserveId: '12345', startedAt: now - 70000, endedAt: now }));
    values.set(`${instanceKey}:source`, source);
    values.set(`${prefix}:1`, ref);
    values.set('feishu-archive-completed:route', JSON.stringify({ activationId: 'archive-plan', callbackUrl: callback }));
  };
  const received = async () => dispatch({ kind: 'workflow_trigger', entryKey: 'triggers/feishu-archive-completed/onEvent', params: { body: JSON.stringify(posted.at(-1).body) } });

  await t.test('事件登记待办后读取完整正文，归档通知仍给原发起人', async () => {
    reset(); values.delete(`${prefix}:1`);
    await dispatch({ kind: 'workflow_step', entryKey: 'steps/archive-feishu-recording', config: { recordingRef: ref } });
    assert.equal(values.get(`${prefix}:1`), ref);
    assert.deepEqual(await scan(), { archivedCount: 1, pendingCount: 0, notificationPendingCount: 0 });
    assert.equal(files.size, 1); assert.equal(activities.size, 1);
    assert.deepEqual([...files.values()][0].bytes, Buffer.from('\ufeff' + transcript));
    assert.equal(JSON.parse(values.get(sourceKey)).mode, 'reservation-auto');
    assert.equal(JSON.parse(values.get(sourceKey)).payload.contentHash, createHash('sha256').update(transcript).digest('hex'));
    const event = await received();
    assert.equal(event.data.recipientMemberId, 'member-initiator');
    assert.equal(event.data.attachmentId, 'original-file');
    assert.equal(event.data.objectId, 'deal');
    await scan();
    assert.equal(posted.length, 1); assert.equal(writes.length, 2);
  });

  await t.test('Link 或企业不匹配时不写附件，不改写原预约', async () => {
    for (const change of [() => { ownerLink = 'ou_other'; }, () => { workspaceTenant = 'other'; }]) {
      reset(); change(); const before = values.get(reservationKey);
      await scan(); assert.equal(writes.length, 0); assert.equal(posted.length, 0);
      assert.equal(values.has(sourceKey), false);
      assert.equal(values.get(reservationKey), before);
      assert.equal(values.get(`${claimKey}:reason`), 'feishu_member_link_mismatch');
    }
  });

  await t.test('无有效个人连接时保留来源，补连接后原计划可以继续', async () => {
    reset(); members = ['member-initiator'];
    await scan(); assert.equal(writes.length, 0); assert.equal(values.has(sourceKey), false);
    members.push('member-owner'); await scan();
    assert.equal(files.size, 1); assert.equal(posted.length, 1);
  });

  await t.test('文件丢回包沿原键和BOM字节恢复，不创建第二份附件', async () => {
    reset(); dropUpload = true;
    await scan(); assert.equal(files.size, 1); assert.equal(activities.size, 0); assert.equal(posted.length, 0);
    await scan();
    assert.equal(files.size, 1); assert.equal(activities.size, 1); assert.equal(posted.length, 1);
    assert.deepEqual(writes.filter(item => item.kind === 'file').map(item => item.key), [sourceKey + ':file', sourceKey + ':file']);
  });

  await t.test('新归档整理真实单发言样本，丢回包仍恢复同一完整附件并只通知发起人一次', async () => {
    reset(); exportedTranscript = sparseTranscript; dropUpload = true;
    await scan();
    assert.equal(files.size, 1);
    assert.deepEqual([...files.values()][0].bytes, Buffer.from('\ufeff' + formattedSparseTranscript));
    const claim = JSON.parse(values.get(sourceKey));
    assert.equal(claim.payload.contentHash, createHash('sha256').update(formattedSparseTranscript).digest('hex'));
    assert.equal(claim.payload.fileBytes, Buffer.byteLength('\ufeff' + formattedSparseTranscript));
    await scan();
    assert.equal(files.size, 1); assert.equal(activities.size, 1); assert.equal(posted.length, 1);
    const event = await received();
    assert.equal(event.data.recipientMemberId, 'member-initiator');
    assert.equal(event.data.attachmentId, 'original-file');
    assert.equal(event.data.objectId, 'deal');
  });

  await t.test('历史V3在途上传不因新增整理改变原正文、摘要或幂等键', async () => {
    reset(); exportedTranscript = sparseTranscript;
    const reservation = JSON.parse(values.get(reservationKey));
    const startsAt = new Date(now - 70000).toISOString(); const endsAt = new Date(now).toISOString();
    const intent = digest([reservation.member, reservation.object, reservation.recordId, reservation.accountId,
      sourceKey, '客户交付沟通', startsAt, endsAt, sparseTranscript]);
    const claim = JSON.stringify({ version: 3, mode: 'reservation-auto', member: reservation.member, intent,
      createdAt: now, requiresActivity: true, recordingRef: ref, payload: {
        object: 'opportunities', recordId: 'deal', accountId: 'customer', summary: '客户交付沟通', startsAt, endsAt,
        contentHash: createHash('sha256').update(sparseTranscript).digest('hex'),
        fileBytes: Buffer.byteLength('\ufeff' + sparseTranscript), fileEncoding: 'utf8-bom',
      } });
    values.set(sourceKey, claim); dropUpload = true;
    await scan(); await scan();
    assert.deepEqual([...files.values()][0].bytes, Buffer.from('\ufeff' + sparseTranscript));
    assert.equal(values.get(sourceKey), claim);
    assert.equal(files.size, 1); assert.equal(posted.length, 1);
    assert.deepEqual(writes.filter(item => item.kind === 'file').map(item => item.key), [sourceKey + ':file', sourceKey + ':file']);
    members = []; const previousWrites = writes.length;
    await scan();
    assert.equal(writes.length, previousWrites); assert.equal(posted.length, 1);
  });

  await t.test('原文件阶段正在处理时保留原认领，下一轮沿原键继续', async () => {
    reset(); uploadInProgress = true;
    await scan();
    const originalClaim = values.get(sourceKey);
    assert.equal(values.get(`${claimKey}:reason`), 'idempotency_in_progress');
    assert.equal(files.size, 0); assert.equal(posted.length, 0);
    await scan();
    assert.equal(values.get(sourceKey), originalClaim);
    assert.deepEqual(writes.filter(item => item.kind === 'file').map(item => item.key), [sourceKey + ':file', sourceKey + ':file']);
    assert.equal(files.size, 1); assert.equal(posted.length, 1);
  });

  await t.test('原件已完成后断开连接，仍能按冻结活动补齐并通知', async () => {
    reset(); failActivity = true;
    await scan(); assert.equal(files.size, 1); assert.equal(activities.size, 0);
    members = []; lists.length = requests.length = 0;
    await scan();
    assert.equal(activities.size, 1); assert.equal(posted.length, 1);
    assert.equal(lists.length, 0); assert.equal(requests.length, 0);
    assert.equal(writes.filter(item => item.kind === 'file').length, 1);
  });

  await t.test('通知失败后独立重投原订阅，不因断开连接或后到源冲突丢失', async () => {
    reset(); callbackStatus = 503;
    assert.equal((await scan()).notificationPendingCount, 1);
    members = []; callbackStatus = 202; lists.length = requests.length = 0;
    values.set(`${instanceKey}:source:conflict`, 'true');
    for (let index = 2; index <= 5; index += 1) values.set(`${prefix}:${index}`, digest(['later-pending', index]));
    await scan();
    assert.equal(lists.length, 0); assert.equal(requests.length, 0);
    assert.deepEqual(posted[1], posted[0]);
    assert.equal(values.get(`${claimKey}:notified`), 'true');
    assert.equal(files.size, 1); assert.equal(activities.size, 1);
  });

  await t.test('通知结果未知后旧订阅失效，不向新订阅重复发送同一归档', async () => {
    reset(); callbackStatus = 503;
    await scan();
    values.set('feishu-archive-completed:route:revoked:archive-plan', 'true');
    values.set('feishu-archive-completed:route:successor:archive-plan', JSON.stringify({
      activationId: 'next-plan', callbackUrl: callback.replace('archive-plan', 'next-plan'),
    }));
    members = []; callbackStatus = 202;
    assert.equal((await scan()).notificationPendingCount, 1);
    assert.equal(posted.length, 1); assert.equal(values.has(`${claimKey}:notified`), false);
  });

  await t.test('名单整体失败不钉住当前页，其他页已归档事实仍能补通知', async () => {
    reset(); callbackStatus = 503; await scan();
    for (let slot = 2; slot <= 13; slot += 1) {
      const pending = digest(['pending-page', slot]);
      values.set(`${prefix}:${slot}`, pending);
      values.set(`feishu-meeting-instance:${pending}`, reservationKey);
      values.set(`feishu-meeting-instance:${pending}:ended`, values.get(`${instanceKey}:ended`));
      values.set(`feishu-meeting-instance:${pending}:source`, 'n'.repeat(24));
    }
    memberListFails = true; callbackStatus = 202;
    for (let run = 0; run < 4; run += 1) await scan();
    assert.equal(posted.length, 2);
    assert.deepEqual(posted[1], posted[0]);
    assert.equal(values.get(`${claimKey}:notified`), 'true');
    assert.equal(values.get(`${prefix}:13`), digest(['pending-page', 13]), '全局待办保留，恢复后继续轮转');
    assert.equal(values.get(`feishu-recording-archive:${digest(['pending-page', 13])}:reason`), 'fixture_member_list_unavailable');
  });

  await t.test('同一来源已绑定另一原预约时，不改写目标或给当前预约另发成功通知', async () => {
    reset(); callbackStatus = 503;
    await scan();
    values.delete(`${claimKey}:complete`);
    const claim = JSON.parse(values.get(sourceKey));
    values.set(sourceKey, JSON.stringify({ ...claim, recordingRef: 'f'.repeat(64) }));
    const oldWrites = writes.length;
    await scan();
    assert.equal(writes.length, oldWrites); assert.equal(posted.length, 1);
    assert.equal(values.get(`${claimKey}:reason`), 'archive_conflict');
  });

  await t.test('未知旧写入超出六天窗口不发POST，也不更换来源键', async () => {
    reset(); dropUpload = true;
    await scan(); const old = values.get(sourceKey); now += 7 * 86400000;
    const oldWrites = writes.length; const oldReads = requests.length;
    await scan();
    assert.equal(values.get(sourceKey), old); assert.equal(writes.length, oldWrites);
    assert.equal(requests.length, oldReads); assert.equal(posted.length, 0);
    assert.equal(values.get(`${claimKey}:reason`), 'archive_reconciliation_required');
  });

  await t.test('部分人工认领不被自动入口补写，完整人工原件可以复用', async () => {
    reset(); failActivity = true; await scan();
    const original = JSON.parse(values.get(sourceKey));
    values.set(sourceKey, JSON.stringify({ ...original, mode: 'interactive' }));
    const oldWrites = writes.length; await scan();
    assert.equal(writes.length, oldWrites); assert.equal(posted.length, 0);
    values.set(`${sourceKey}:activity`, 'original-activity');
    activities.set(sourceKey + ':activity', { id: { activityId: 'original-activity' }, relatedRecords: [
      { objectSlug: 'accounts', recordId: 'customer' }, { objectSlug: 'opportunities', recordId: 'deal' },
    ] });
    members = []; await scan();
    assert.equal(posted.length, 1); assert.equal(writes.length, oldWrites);
  });

  await t.test('历史V2未知上传保持原plain字节和阶段键', async () => {
    reset();
    const reservation = JSON.parse(values.get(reservationKey));
    const startsAt = new Date(now - 70000).toISOString(); const endsAt = new Date(now).toISOString();
    const intent = digest([reservation.member, reservation.object, reservation.recordId, reservation.accountId,
      sourceKey, '客户交付沟通', startsAt, endsAt, transcript]);
    values.set(sourceKey, JSON.stringify({ version: 2, member: reservation.member, intent, createdAt: now, requiresActivity: true, recordingRef: ref }));
    // V2 是旧本人交互模式，不能由新自动入口代为恢复。
    await scan(); assert.equal(writes.length, 0); assert.equal(values.get(`${claimKey}:reason`), 'archive_conflict');
    await dispatch({ kind: 'server_function', entryKey: 'server/functions/archive-fixture', args: [{
      object: 'opportunities', recordId: 'deal', accountId: 'customer', member: reservation.member,
      sourceKey, recordingRef: ref, intent, summary: '客户交付沟通', startsAt, endsAt, transcript,
    }] });
    assert.deepEqual([...files.values()][0].bytes, Buffer.from(transcript));
    assert.equal(writes[0].key, sourceKey + ':file');
    assert.equal(JSON.parse(values.get(sourceKey)).version, 2);
  });

  await t.test('大名单跨轮续扫，不保存 memberRef，也不会永远漏掉末尾成员', async () => {
    reset();
    members = Array.from({ length: 170 }, (_, i) => `member-${String(i).padStart(3, '0')}`).concat('member-owner');
    await scan(); assert.equal(files.size, 0); assert.equal(lists.length, 16);
    const cursor = JSON.parse(values.get(prefix + ':cursor'));
    assert.equal(cursor.afterMemberId, 'member-079'); assert.equal(JSON.stringify(cursor).includes('current/'), false);
    await scan(); assert.equal(files.size, 0);
    await scan(); assert.equal(files.size, 1); assert.equal(posted.length, 1);
  });
});
