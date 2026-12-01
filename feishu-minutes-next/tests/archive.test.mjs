import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/index.js';
import { serializeProjectBinding } from '../../../developer-tools/packages/app-sdk/src/project-binding.js';

test('客户和商机归档与预约需本人确认，保留完整转写、原对象和防重复写入证据', async t => {
  const root = await mkdtemp(join(tmpdir(), 'feishu-archive-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../src', import.meta.url), join(root, 'src'), { recursive: true });
  const projectPackage = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await writeFile(join(root, 'package.json'), JSON.stringify(projectPackage));
  await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'junction');
  await mkdir(join(root, '.zhike'));
  await writeFile(join(root, '.zhike/project.json'), serializeProjectBinding({
    schemaVersion: 1, platformEnvironment: 'http://127.0.0.1:8300',
    appId: '01M10M2VTTXY1TZGCEP9FAVJN2', organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'feishu-archive-test',
  }));
  const built = await buildAppBundle({ projectDirectory: root });
  const discoveryStep = built.manifest.workflowSteps.find(({ key }) => key === 'discover-owned-minutes');
  const discoveryTrigger = built.manifest.workflowTriggers.find(({ key }) => key === 'feishu-minutes-discovered');
  assert.equal(discoveryStep?.scheduledUserConnection, true);
  assert.equal(discoveryTrigger?.userConnectionRecheckFor, 'steps/discover-owned-minutes');
  assert.ok(!('scheduledRead' in discoveryStep) && !('personalRead' in discoveryStep));
  const values = new Map();
  const appSettings = new Map();
  const links = new Map();
  const runtime = `export const ZHIKE_CURRENT_USER_TOKEN = 'fixture-crm';
    export const ZHIKE_API_TOKEN = 'fixture-installation';
    export const getCurrentUser = () => ({workspaceMemberId:globalThis.__feishuMember});
    export const getUserConnection = () => {
      if (globalThis.__feishuPersonalTemporarilyUnavailable) throw Error('user_connection_temporarily_unavailable');
      if (globalThis.__feishuPersonalMissing) throw Error('user_connection_authorization_required');
      if (globalThis.__feishuWorkspaceMode) throw Error('unexpected-personal-connection');
      return {id:'connection-'+globalThis.__feishuMember,generation:'1',accessToken:'fixture-feishu',
        ownedBy:{id:globalThis.__feishuMember,type:'user'}};
    };
    export const getWorkspaceConnection = () => ({id:'workspace',generation:'1',type:'secret',value:'fixture-app-secret'});
    export const getSetting = async key => globalThis.__feishuSettings.get(key) ?? {key, value:null, revision:0};
    export const setSetting = async (key, value, {expectedRevision}) => {
      if ((globalThis.__feishuSettings.get(key)?.revision ?? 0) !== expectedRevision) throw Error('revision-conflict');
      const setting = {key, value, revision: expectedRevision + 1};
      globalThis.__feishuSettings.set(key, setting);
      return setting;
    };
    export const getConnectionLifecycleParams = () => globalThis.__feishuLifecycle;
    export const listScheduledUserConnections = () => { throw Error('unexpected-discovery-list'); };
    export const requestWithUserConnection = listScheduledUserConnections;
    export const recheckScheduledUserConnection = listScheduledUserConnections;
    export const defineWorkflowBlock = definition => definition;
    export const defineWorkflowBlockActivate = (_, handler) => handler;
    export const defineWorkflowBlockTrigger = (_, handler) => handler;
    export const defineWorkflowBlockExecute = (_, handler) => handler;
    export const defineWorkflowBlockDeactivate = (_, handler) => handler;
    export const requireWorkspaceAdmin = async () => { if (globalThis.__feishuMember !== 'member-a') throw Error('forbidden'); };
    export const createWebhookHandler = async () => ({ url: 'https://test.invalid/feishu-events' });
    export const kv = globalThis.__feishuKv;`;
  globalThis.__feishuMember = 'member-a';
  globalThis.__feishuSettings = appSettings;
  let failArchiveFactWrite = false;
  let failCrmSourceWrite = false;
  globalThis.__feishuKv = {
    get: async key => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); },
    delete: async key => { values.delete(key); },
    setIfAbsent: async (key, value) => {
      if (failCrmSourceWrite && key.startsWith('feishu-discovery-crm-source:')) {
        failCrmSourceWrite = false;
        throw Error('fixture_kv_unavailable');
      }
      if (failArchiveFactWrite && /^feishu-archive-completed:[a-f0-9]{64}$/.test(key)) {
        failArchiveFactWrite = false;
        throw Error('fixture_kv_unavailable');
      }
      if (values.has(key)) return false;
      values.set(key, value);
      return true;
    },
  };
  t.after(() => {
    delete globalThis.__feishuMember;
    delete globalThis.__feishuKv;
    delete globalThis.__feishuSettings;
    delete globalThis.__feishuWorkspaceMode;
    delete globalThis.__feishuPersonalMissing;
    delete globalThis.__feishuPersonalTemporarilyUnavailable;
    delete globalThis.__feishuLifecycle;
  });
  const runtimeUrl = `data:text/javascript;base64,${Buffer.from(runtime).toString('base64')}`;
  const server = built.artifacts.find(({ kind }) => kind === 'server').bytes.toString('utf8')
    .replaceAll('@77-zhike/app-sdk/server', runtimeUrl);
  const { dispatchServerInvocation } = await import(`data:text/javascript;base64,${Buffer.from(server).toString('base64')}`);
  const source = 'm'.repeat(24);
  const untimedSource = 'u'.repeat(24);
  const recordedSource = 'r'.repeat(24);
  const workspaceSource = 'w'.repeat(24);
  const accountSource = 'a'.repeat(24);
  const normalizedSource = 'n'.repeat(24);
  const transcript = '2026-11-05 10:00:01 CST|10分钟 20秒\n关键词:\n' + '00:01 讨论交付范围\n'.repeat(1300) + '\n';
  const untimedTranscript = '没有可靠录制页眉的测试转写。\n';
  const shortTranscript = '2026-11-05 10:00:01 CST|10分钟 20秒\n\n关键词:\n\n\n郭俊 00:01:14.274 \n请准备验收清单。';
  const formattedShortTranscript = '2026-11-05 10:00:01 CST|10分钟 20秒\n\n转写正文：\n郭俊（00:01:14.274）：请准备验收清单。';
  const target = { object: 'opportunities', recordId: 'opportunity-1', source };
  let activity;
  let file;
  let untimedFile;
  let workspaceFile;
  let normalizedFile;
  let accountActivity;
  let accountActivityWrites = 0;
  let accountActivityUnavailable = false;
  let accountWriteDenied = false;
  const accountUploads = [];
  const accountFiles = new Map();
  let activityWrites = 0;
  const callbackUrl = 'https://automation.test.invalid/api/workflow-trigger-callbacks/test-activation/fixture-proof';
  const workspaceCallbackUrl = callbackUrl.replace('test-activation', 'test-workspace');
  const archiveCallbackUrl = callbackUrl.replace('test-activation', 'test-archived');
  const callbackBodies = [];
  const workspaceCallbackBodies = [];
  const archiveCallbackBodies = [];
  let workspaceCallbackPaused = false;
  let oldCallbackRevoked = false;
  let fileAttempts = 0;
  let reserveAttempts = 0;
  let cancellations = 0;
  let runningArchiveStep = false;
  let recordingTranscriptReads = 0;
  const workspaceReads = [];
  let accountTranscriptReads = 0;
  let linkSet = false;
  const invitations = [];
  let invitationFails = true;
  const directoryUserIds = ['ou_member-a', 'ou_candidate', ...Array.from({ length: 18 }, (_, index) => `ou_added-${index}`)];
  const directoryBatches = [];
  let singleDirectoryReads = 0;
  let tenantTokenRequests = 0;
  let tenantQueries = 0;
  let tenantQueryDenied = false;
  let tenantTokenDenied = false;
  let tenantTokenApp = 'cli_fixture';
  let providerTenantKey = 'enterprise';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === archiveCallbackUrl) {
      archiveCallbackBodies.push(init.body);
      return new Response(null, { status: archiveCallbackBodies.length === 1 ? 503 : 202 });
    }
    if (url === workspaceCallbackUrl) {
      workspaceCallbackBodies.push(init.body);
      if (workspaceCallbackPaused) return new Response(null, { status: 410 });
      return new Response(null, { status: workspaceCallbackBodies.length === 1 ? 503 : 202 });
    }
    if (url === callbackUrl) {
      if (init.body === '{}') return new Response(null, { status: oldCallbackRevoked ? 410 : 202 });
      callbackBodies.push(init.body);
      return new Response(null, { status: callbackBodies.length === 1 ? 503 : 202 });
    }
    const { pathname: path, searchParams } = new URL(url);
    if (path.endsWith('/tenant_access_token/internal')) {
      assert.deepEqual(JSON.parse(init.body), { app_id: tenantTokenApp, app_secret: 'fixture-app-secret' });
      tenantTokenRequests++;
      if (tenantTokenDenied) return Response.json({ code: 1 });
      return Response.json({ code: 0, tenant_access_token: 'fixture-workspace-token' });
    }
    if (path.endsWith('/tenant/v2/tenant/query')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      tenantQueries++;
      if (tenantQueryDenied) return new Response(null, { status: 400 });
      return Response.json({ code: 0, data: { tenant: { tenant_key: providerTenantKey } } });
    }
    if (path.endsWith('/im/v1/messages')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      assert.equal(searchParams.get('receive_id_type'), 'open_id');
      invitations.push(JSON.parse(init.body));
      return invitationFails ? Response.json({ code: 230027 }) : Response.json({ code: 0, data: { message_id: 'om_invite' } });
    }
    if (path.endsWith('/users/batch_get_id')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      assert.equal(searchParams.get('user_id_type'), 'open_id');
      assert.deepEqual(JSON.parse(init.body), { mobiles: ['13800138000', '13900139000'],
        emails: [], include_resigned: false });
      return Response.json({ code: 0, data: { user_list: [
        { user_id: 'ou_member-a', mobile: '13800138000', status: { is_activated: true } },
        { user_id: 'ou_member-a', email: 'test@example.invalid', status: { is_activated: true } },
        { user_id: 'ou_other-a', mobile: '13900139000', status: { is_activated: true } },
        { user_id: 'ou_other-b', email: 'other@example.invalid', status: { is_activated: true } },
      ] } });
    }
    if (path.endsWith('/contact/v3/scopes')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      return Response.json({ code: 0, data: searchParams.get('page_token') === 'scope-page-2'
        ? { user_ids: ['ou_later'] }
        : { user_ids: directoryUserIds, department_ids: ['od_parent'], has_more: true, page_token: 'scope-page-2' } });
    }
    if (path.endsWith('/departments/od_parent/children')) {
      return Response.json({ code: 0, data: { items: [{ open_department_id: 'od_child' }] } });
    }
    if (path.endsWith('/users/find_by_department')) {
      return Response.json({ code: 0, data: { items: searchParams.get('department_id') === 'od_child'
        ? [{ open_id: 'ou_child_member', name: '子部门成员' }] : [] } });
    }
    const directoryUser = openId => ({ open_id: openId,
      name: openId === 'ou_candidate' ? '新飞书账号' : '飞书测试成员' });
    if (path.endsWith('/contact/v3/users/batch')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      assert.equal(searchParams.get('user_id_type'), 'open_id');
      const ids = searchParams.getAll('user_ids');
      assert.ok(ids.length > 0 && ids.length <= 50);
      directoryBatches.push(ids);
      return Response.json({ code: 0, data: { items: ids.toReversed().map(directoryUser) } });
    }
    if (path.startsWith('/open-apis/contact/v3/users/')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
      singleDirectoryReads++;
      return Response.json({ code: 0, data: { user: directoryUser(path.split('/').at(-1)) } });
    }
    if (path === '/v1/members') {
      assert.equal(init.headers.authorization, 'Bearer fixture-installation');
      assert.equal(searchParams.get('status'), 'active');
      return Response.json({ items: [{ id: 'member-a', displayName: '测试成员', mobile: '+86 13800138000',
        primaryEmailAddress: ' Test@example.invalid ' }, { id: 'member-b', displayName: '未绑定成员' },
      { id: 'member-c', displayName: '待核对成员', mobile: '13900139000', primaryEmailAddress: 'other@example.invalid' }] });
    }
    if (path === '/v1/self') {
      assert.equal(init.headers.authorization, 'Bearer fixture-installation');
      return Response.json({ workspaceId: '01M10M2VTTXY1TZGCEP9FAVJN3' });
    }
    if (path.startsWith('/v1/link-sets')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-installation');
      const set = { id: 'fixture-set', externalTenantId: 'enterprise' };
      if (path === '/v1/link-sets') {
        if (init.method === 'GET') return Response.json({ items: linkSet ? [set] : [] });
        linkSet = true;
        return Response.json(set);
      }
      if (path.endsWith('/lookup')) {
        const local = searchParams.get('localId');
        const external = searchParams.get('externalId');
        const link = [...links.values()].find(row => local ? row.localId === local : row.externalId === external);
        return link ? Response.json(link) : new Response(null, { status: 404 });
      }
      if (init.method === 'GET') return Response.json({ items: [...links.values()] });
      if (path.endsWith('/links/link-b') && init.method === 'PATCH') {
        assert.equal(init.headers['if-match'], '"1"');
        const { externalId } = JSON.parse(init.body);
        if ([...links.values()].some(link => link.externalId === externalId)) return new Response(null, { status: 409 });
        const link = { ...links.get('member-b'), externalId, revision: 2 };
        links.set('member-b', link);
        return Response.json(link);
      }
      const link = JSON.parse(init.body);
      links.set(link.localId, link);
      return Response.json(link);
    }
    if (path.endsWith('/user_info')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      return Response.json({ code: 0, data: { open_id: `ou_${globalThis.__feishuMember}`, tenant_key: 'enterprise' } });
    }
    if (path.includes(`/minutes/${recordedSource}`)) {
      if (path.endsWith('/transcript')) {
        recordingTranscriptReads++;
        return new Response(transcript);
      }
      return Response.json({ code: 0, data: { minute: { token: recordedSource, title: '后台归档验证' } } });
    }
    if (path.includes(`/minutes/${workspaceSource}`)) {
      if (init.headers.authorization === 'Bearer fixture-feishu') {
        if (path.endsWith('/transcript')) return new Response(transcript);
        return Response.json({ code: 0, data: { minute: { token: workspaceSource, title: '应用身份归档', owner_id: 'ou_member-a' } } });
      }
      workspaceReads.push(path);
      assert.fail('后台 Step 无法以安装身份读取本人的会议原文');
    }
    if (path.endsWith('/minutes/search')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      assert.deepEqual(JSON.parse(init.body).filter.owner_ids, ['ou_member-a']);
      return Response.json({ code: 0, data: { items: [{ token: accountSource, display_info: '客户回访' }] } });
    }
    if (path.includes(`/minutes/${accountSource}`)) {
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      if (path.endsWith('/transcript')) {
        accountTranscriptReads++;
        return new Response(transcript);
      }
      return Response.json({ code: 0, data: { minute: { token: accountSource, title: '客户回访' } } });
    }
    if (path.includes(`/minutes/${normalizedSource}`)) {
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      return path.endsWith('/transcript') ? new Response(shortTranscript)
        : Response.json({ code: 0, data: { minute: { token: normalizedSource, title: '单句测试' } } });
    }
    if (path.endsWith('/transcript')) return new Response(path.includes(`/${untimedSource}/`) ? untimedTranscript : transcript);
    if (path.endsWith(`/minutes/${untimedSource}`)) return Response.json({ code: 0, data: { minute: { token: untimedSource, title: '待核时间' } } });
    if (path.endsWith(`/minutes/${source}`)) return Response.json({ code: 0, data: {
      minute: { token: source, title: '飞书沟通', owner_id: 'ou_member-a' },
    } });
    if (path === '/open-apis/vc/v1/reserves/apply') {
      reserveAttempts++;
      assert.equal(init.method, 'POST');
      const payload = JSON.parse(init.body);
      if (payload.meeting_settings.topic === '客户回访') {
        assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
        assert.equal(payload.owner_id, 'ou_member-a');
        return Response.json({ code: 0, data: { reserve: {
          id: '54326', meeting_no: '123456784', url: 'https://vc.feishu.cn/j/123456784',
        } } });
      }
      if (payload.meeting_settings.topic === '另一场应用预约') {
        assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
        assert.equal(payload.owner_id, 'ou_member-a');
        assert.equal(payload.meeting_settings.assign_host_list, undefined);
        assert.equal(payload.meeting_settings.auto_record, true);
        return Response.json({ code: 0, data: { reserve: {
          id: '54325', meeting_no: '123456783', url: 'https://vc.feishu.cn/j/123456783',
        } } });
      }
      if (payload.meeting_settings.topic === '应用身份预约') {
        assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
        assert.equal(payload.owner_id, 'ou_member-a');
        assert.equal(payload.meeting_settings.auto_record, true);
        return Response.json({ code: 0, data: { reserve: {
          id: '54324', meeting_no: '123456782', url: 'https://vc.feishu.cn/j/123456782',
        } } });
      }
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      assert.equal(payload.owner_id, undefined);
      assert.equal(payload.meeting_settings.auto_record, true);
      if (payload.meeting_settings.topic === '结果未知') return new Response(null, { status: 503 });
      if (payload.meeting_settings.topic === '取消测试') return Response.json({
        code: 0, data: { reserve: { id: '54322', meeting_no: '123456780', url: 'https://vc.feishu.cn/j/123456780' } },
      });
      return Response.json({ code: 0, data: { reserve: { id: '54321', meeting_no: '123456789', url: 'https://vc.feishu.cn/j/123456789' } } });
    }
    if (path === '/open-apis/vc/v1/reserves/54322') {
      assert.equal(init.method, 'DELETE');
      assert.equal(init.headers.authorization, 'Bearer fixture-feishu');
      cancellations++;
      if (cancellations === 1) return new Response(null, { status: 503 });
      return Response.json({ code: 0 });
    }
    if (runningArchiveStep) {
      assert.fail(`后台归档未获对象写入复核时不应访问 CRM: ${path}`);
    }
    if (init.method === 'POST') {
      assert.equal(init.headers.authorization, 'Bearer fixture-installation');
      assert.equal(init.headers['x-zhike-current-user-authorization'], undefined);
      assert.equal(init.redirect, 'manual');
    }
    else if (path.includes('/files/') || path.startsWith('/v1/activities/')) {
      assert.ok(['Bearer fixture-installation', 'Bearer fixture-crm'].includes(init.headers.authorization));
    } else assert.equal(init.headers.authorization, 'Bearer fixture-crm');
    if (path.endsWith('/records/forbidden-record')) return new Response(null, { status: 403 });
    if (path.endsWith('/records/missing-record')) return new Response(null, { status: 404 });
    if (path.endsWith('/records/opportunity-1')) return Response.json({ objectSlug: 'opportunities', recordId: 'opportunity-1',
      displayLabel: '商机', values: { account_id: 'account-1' } });
    if (path.endsWith('/records/account-1')) return Response.json({ objectSlug: 'accounts', recordId: 'account-1', displayLabel: '客户', values: {} });
    if (path === '/v1/activities') {
      assert.ok(init.headers['idempotency-key']);
      const { activityType, startsAt, endsAt, relatedRecords, summary } = JSON.parse(init.body);
      assert.equal(activityType, 'meeting');
      assert.equal(startsAt, '2026-11-05T02:00:01.000Z');
      assert.equal(endsAt, '2026-11-05T02:10:21.000Z');
      if (summary === '客户回访') {
        assert.deepEqual(relatedRecords, [{ objectSlug: 'accounts', recordId: 'account-1' }]);
        if (accountWriteDenied) return new Response(null, { status: 403 });
        if (accountActivityUnavailable) return new Response(null, { status: 503 });
        accountActivityWrites++;
        accountActivity = { id: { activityId: 'activity-account' }, relatedRecords };
        return Response.json(accountActivity);
      }
      activityWrites++;
      assert.deepEqual(relatedRecords, [{ objectSlug: 'accounts', recordId: 'account-1' }, { objectSlug: 'opportunities', recordId: 'opportunity-1' }]);
      activity = { id: { activityId: 'activity-1' }, relatedRecords };
      return Response.json(activity);
    }
    if (path === '/v1/activities/activity-1') return Response.json(activity);
    if (path === '/v1/activities/activity-account') return Response.json(accountActivity);
    if (path === '/v1/objects/accounts/records/account-1/files') {
      assert.equal(init.method, 'POST');
      const key = init.headers['idempotency-key'];
      assert.ok(key);
      const upload = init.body.get('file');
      const bytes = Buffer.from(await upload.arrayBuffer());
      assert.deepEqual(bytes, Buffer.from('\ufeff' + transcript, 'utf8'));
      accountUploads.push(key);
      if (accountFiles.has(key)) return Response.json(accountFiles.get(key));
      accountFiles.set(key, { fileId: 'file-account', objectSlug: 'accounts', recordId: 'account-1',
        mimeType: 'text/plain', name: upload.name, sizeBytes: bytes.length });
      // 服务端已保存，调用方收不到成功响应，下次按相同 Key 恢复回执。
      return new Response(null, { status: 503 });
    }
    if (path === '/v1/objects/accounts/records/account-1/files/file-account') {
      assert.equal(init.method, 'GET');
      return Response.json(accountFiles.values().next().value);
    }
    if (path === '/v1/objects/opportunities/records/opportunity-1/files') {
      fileAttempts++;
      assert.ok(init.headers['idempotency-key']);
      const upload = init.body.get('file');
      const text = await upload.text();
      if (text === formattedShortTranscript) {
        normalizedFile = { fileId: 'file-normalized', objectSlug: 'opportunities', recordId: 'opportunity-1',
          mimeType: 'text/plain', name: upload.name, sizeBytes: upload.size };
        return Response.json(normalizedFile);
      }
      if (text === untimedTranscript) {
        untimedFile = { fileId: 'file-2', objectSlug: 'opportunities', recordId: 'opportunity-1', mimeType: 'text/plain', sizeBytes: upload.size };
        return Response.json(untimedFile);
      }
      assert.equal(text, transcript);
      if (fileAttempts === 4) {
        workspaceFile = { fileId: 'file-3', objectSlug: 'opportunities', recordId: 'opportunity-1',
          mimeType: 'text/plain', name: upload.name, sizeBytes: upload.size };
        return Response.json(workspaceFile);
      }
      // App 当前不能写入原商机附件时，不能先创建 Activity。
      if (fileAttempts === 1) return new Response(null, { status: 403 });
      // 同一 Files 请求允许超过原先的 10 秒上限。
      if (fileAttempts === 2) await delay(12_000, undefined, { signal: init.signal });
      file = { fileId: 'file-1', objectSlug: 'opportunities', recordId: 'opportunity-1', mimeType: 'text/plain', name: upload.name, sizeBytes: upload.size };
      return Response.json(file);
    }
    if (path.endsWith('/files/file-2')) return Response.json(untimedFile);
    if (path.endsWith('/files/file-3')) return Response.json(workspaceFile);
    if (path.endsWith('/files/file-normalized')) return Response.json(normalizedFile);
    assert.equal(path, '/v1/objects/opportunities/records/opportunity-1/files/file-1');
    return Response.json(file);
  });
  const meetingRecord = (object, recordId) => dispatchServerInvocation({
    kind: 'server_function', entryKey: 'server/functions/get-meeting-record', args: [{ object, recordId }],
  });
  assert.deepEqual(await meetingRecord('opportunities', 'opportunity-1'),
    { kind: 'record', name: '商机', accountName: '客户' });
  assert.deepEqual(await meetingRecord('accounts', 'account-1'),
    { kind: 'record', name: '客户', accountName: '客户' });
  for (const recordId of ['forbidden-record', 'missing-record']) {
    assert.deepEqual(await meetingRecord('opportunities', recordId), { kind: 'unavailable' });
  }

  const invoke = input => dispatchServerInvocation({ kind: 'server_function', entryKey: 'server/functions/import-minute', args: [input] });
  globalThis.__feishuPersonalMissing = true;
  await assert.rejects(() => invoke({ ...target, action: 'preview' }), /user_connection_authorization_required/);
  globalThis.__feishuPersonalMissing = false;
  const preview = await invoke({ ...target, action: 'preview' });
  assert.equal(preview.preview.length, 12000);
  assert.deepEqual(preview.recordingTime, { startsAt: '2026-11-05T02:00:01.000Z', endsAt: '2026-11-05T02:10:21.000Z' });

  const digest = input => createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const occurrenceKey = 'historical-scheduled-occurrence';
  const discoveryRef = digest(['member-a', occurrenceKey]);
  const candidateRef = digest(['member-a', source]);
  const historyKey = `feishu-discovery-batch:${discoveryRef}`;
  values.set(historyKey, JSON.stringify({ member: 'member-a', occurrenceKey, scanRef: 'expired-historical-proof' }));
  values.set(`${historyKey}:final`, JSON.stringify([{ ref: candidateRef, batchRef: discoveryRef, item: { source } }]));
  const historyList = () => dispatchServerInvocation({ kind: 'server_function', entryKey: 'server/functions/discovered-minutes',
    args: [{ action: 'list', discoveryRef }] });
  await assert.rejects(historyList, /batch_unavailable/);
  values.set(`${historyKey}:accepted`, 'true');
  await assert.rejects(historyList, /batch_unavailable/, '仅入站受理未签发通知');
  values.set(`${historyKey}:delivery-decision`, 'cancelled');
  await assert.rejects(historyList, /batch_unavailable/, '已取消的旧批次未签发通知');
  values.delete(`${historyKey}:accepted`);
  values.set(`${historyKey}:delivery-decision`, 'issued');
  assert.deepEqual((await historyList()).items, [{ ref: candidateRef, title: '飞书沟通', startedAt: null, duration: null }]);
  const historyTarget = { object: target.object, recordId: target.recordId, discoveryRef, candidateRef };
  const historyPreview = await invoke({ ...historyTarget, action: 'preview' });
  assert.equal(historyPreview.preview, preview.preview);
  globalThis.__feishuMember = 'member-b';
  await assert.rejects(historyList, /batch_unavailable/);
  globalThis.__feishuMember = 'member-a';

  const save = { ...target, action: 'save', confirmation: preview.confirmation, confirmed: true };
  await assert.rejects(() => invoke({ ...save, confirmed: false }), /archive_confirmation_required/);
  await assert.rejects(() => invoke({ ...save, recordId: 'forbidden-record' }), /crm_request_failed/);
  assert.equal(activityWrites, 0);
  await assert.rejects(() => invoke(save), /crm_request_failed/);
  assert.deepEqual([activityWrites, fileAttempts], [0, 1]);
  assert.equal((await invoke(save)).fileId, 'file-1');
  assert.equal((await invoke(save)).fileId, 'file-1');
  assert.equal((await invoke({ ...historyTarget, action: 'save', confirmation: historyPreview.confirmation, confirmed: true })).fileId, 'file-1');
  assert.deepEqual((await historyList()).items, []);
  const priorClient = { ...save, summary: '交付沟通', startsAt: '2026-11-05T10:00', endsAt: '2026-11-05T10:10' };
  assert.equal((await invoke(priorClient)).fileId, 'file-1');
  const sourceKey = `feishu-minute:${digest(['enterprise', source])}`;
  const newClaim = values.get(sourceKey);
  const { version, mode, payload, ...legacyClaim } = JSON.parse(newClaim);
  assert.equal(version, 3);
  assert.equal(mode, 'interactive');
  assert.equal(payload.fileEncoding, 'utf8-bom');
  for (const writer of [undefined, 'installation', 'managed']) {
    values.set(sourceKey, JSON.stringify({ ...legacyClaim, writer }));
    assert.equal((await invoke(save)).fileId, 'file-1', '旧成功回执只回查原文件');
    values.delete(`${sourceKey}:file`);
    await assert.rejects(() => invoke(save), /archive_reconciliation_required/, '旧请求丢回包时不换主体重新写入');
    values.set(`${sourceKey}:file`, 'file-1');
  }
  values.set(sourceKey, newClaim);
  globalThis.__feishuMember = 'member-b';
  const other = await invoke({ ...target, action: 'preview' });
  assert.equal((await invoke({ ...save, confirmation: other.confirmation })).fileId, 'file-1', '完整结果按当前访问权限回查原件');
  assert.deepEqual([activityWrites, fileAttempts], [1, 2]);
  assert.deepEqual([...values.values()].filter(value => /^(activity|file)-1$/.test(value)).sort(), ['activity-1', 'file-1']);

  globalThis.__feishuMember = 'member-a';
  const untimedTarget = { ...target, source: untimedSource };
  const untimedPreview = await invoke({ ...untimedTarget, action: 'preview' });
  assert.equal(untimedPreview.recordingTime, null);
  const untimedSave = { ...untimedTarget, action: 'save', confirmation: untimedPreview.confirmation, confirmed: true };
  const untimedSaved = await invoke(untimedSave);
  assert.deepEqual([untimedSaved.fileId, untimedSaved.activityId], ['file-2', null]);
  assert.deepEqual(await invoke(untimedSave), untimedSaved);
  assert.deepEqual([activityWrites, fileAttempts], [1, 3]);
  const reserve = input => dispatchServerInvocation({ kind: 'server_function', entryKey: 'server/functions/reserve-meeting', args: [input] });
  const meeting = { object: target.object, recordId: target.recordId, topic: '交付沟通', endsAt: new Date(Date.now() + 3600_000).toISOString() };
  const booking = { ...meeting, action: 'reserve', confirmed: true };
  await assert.rejects(() => reserve({ ...booking, confirmed: false }), /meeting_confirmation_required/);
  assert.equal(reserveAttempts, 0);
  assert.deepEqual(await reserve(booking), {
    kind: 'reserved', targetName: '商机', meetingNo: '123456789', url: 'https://vc.feishu.cn/j/123456789',
  });
  assert.equal((await reserve(booking)).meetingNo, '123456789');
  assert.equal(reserveAttempts, 1);
  assert.deepEqual([activityWrites, fileAttempts], [1, 3]);
  const [reservationKey, binding] = [...values].find(([key]) => key.startsWith('feishu-reservation:'));
  const { createdAt, ...reservationBinding } = JSON.parse(binding);
  assert.deepEqual(reservationBinding, { member: 'member-a', openId: 'ou_member-a', tenantKey: 'enterprise', ...meeting, accountId: 'account-1', recordName: '商机', reserveId: '54321', meetingNo: '123456789', url: 'https://vc.feishu.cn/j/123456789', managed: true });
  const unknown = { ...meeting, topic: '结果未知' };
  const unknownBooking = { ...unknown, action: 'reserve', confirmed: true };
  await assert.rejects(() => reserve(unknownBooking), /feishu_request_failed/);
  await assert.rejects(() => reserve(unknownBooking), /reservation_unknown/);
  assert.equal(reserveAttempts, 2);
  assert.equal((await reserve({ ...booking, topic: '取消测试' })).meetingNo, '123456780');
  const record = { object: target.object, recordId: target.recordId };
  const list = () => reserve({ ...record, action: 'list' });
  const cancel = { ...record, action: 'cancel', reserveId: '54322' };
  const scheduled = (await list()).items;
  assert.deepEqual(scheduled.map(item => item.reserveId), ['54322', '54321']);
  assert.equal(scheduled[1].createdAt, createdAt);
  await assert.rejects(() => reserve({ ...cancel, object: 'accounts', recordId: 'account-1' }), /reservation_unavailable/);
  globalThis.__feishuMember = 'member-b';
  assert.deepEqual((await list()).items, []);
  await assert.rejects(() => reserve(cancel), /reservation_unavailable/);
  assert.equal(cancellations, 0);
  globalThis.__feishuMember = 'member-a';
  await assert.rejects(() => reserve(cancel), /feishu_request_failed/);
  assert.equal((await list()).items[0].status, 'scheduled');
  assert.deepEqual(await reserve(cancel), { kind: 'cancelled' });
  assert.deepEqual(await reserve(cancel), { kind: 'cancelled' });
  assert.equal(cancellations, 2);
  assert.equal((await list()).items[0].status, 'cancelled');
  await assert.rejects(() => reserve({ ...booking, topic: '取消测试' }), /reservation_cancelled/);
  assert.equal(reserveAttempts, 3);
  const legacyKey = 'feishu-reservation:' + createHash('sha256').update(JSON.stringify(['enterprise', '54323'])).digest('hex');
  const legacyNumberKey = 'feishu-reservation-number:' + createHash('sha256').update(
    JSON.stringify(['enterprise', 'ou_member-a', '123456781']),
  ).digest('hex');
  values.set(legacyKey, JSON.stringify({ ...reservationBinding, managed: undefined, recordName: undefined, reserveId: '54323', meetingNo: '123456781' }));
  values.set(legacyNumberKey, legacyKey);
  const findLegacy = { ...record, action: 'find', meetingNo: '123 456 781' };
  await assert.rejects(() => reserve({ ...findLegacy, object: 'accounts', recordId: 'account-1' }), /reservation_unavailable/);
  assert.deepEqual(await reserve(findLegacy), { kind: 'found' });
  const legacy = (await list()).items[0];
  assert.equal(legacy.status, 'history');
  assert.equal(legacy.createdAt, null);
  await assert.rejects(() => reserve({ ...cancel, reserveId: '54323' }), /reservation_not_cancellable/);

  const settings = { appId: 'cli_fixture', verificationToken: 'fixture-verification-token' };
  const invokeSettings = (name, input) => dispatchServerInvocation({ kind: 'server_function',
    entryKey: `server/functions/${name}`, args: [input] });
  const setup = input => dispatchServerInvocation({ kind: 'server_function', entryKey: 'server/functions/setup-meeting-events', args: [input] });
  globalThis.__feishuMember = 'member-b';
  await assert.rejects(() => setup(settings), /forbidden/);
  globalThis.__feishuMember = 'member-a';
  await assert.rejects(() => setup(settings), /feishu_workspace_required/);
  await invokeSettings('configure-workspace', { appId: 'cli_fixture' });
  assert.equal(tenantQueries, 1);
  assert.deepEqual(await setup(settings), { url: 'https://test.invalid/feishu-events' });
  const tokenRequestsBeforeRecovery = tenantTokenRequests;
  const historicalEventConfig = values.get('feishu-meeting-event-configuration');
  await assert.rejects(() => invokeSettings('configure-workspace', { appId: 'cli_other' }), /feishu_workspace_changed/);
  assert.equal(tenantTokenRequests, tokenRequestsBeforeRecovery);
  appSettings.delete('feishu-workspace');
  tenantTokenApp = 'cli_other';
  providerTenantKey = 'other-enterprise';
  await assert.rejects(() => invokeSettings('configure-workspace', { appId: 'cli_other' }), /feishu_workspace_changed/);
  assert.equal(tenantTokenRequests, tokenRequestsBeforeRecovery + 1);
  assert.equal(tenantQueries, 2);
  assert.equal(appSettings.has('feishu-workspace'), false);
  assert.equal(values.get('feishu-meeting-event-configuration'), historicalEventConfig);
  providerTenantKey = 'enterprise';
  assert.deepEqual(await invokeSettings('configure-workspace', { appId: 'cli_other' }), { appId: 'cli_other' });
  assert.deepEqual(appSettings.get('feishu-workspace').value, { appId: 'cli_other', tenantKey: 'enterprise' });
  assert.equal(tenantTokenRequests, tokenRequestsBeforeRecovery + 2);
  assert.equal(tenantQueries, 3);
  assert.equal(values.get('feishu-meeting-event-configuration'), historicalEventConfig);
  await assert.rejects(() => invokeSettings('configure-workspace', { appId: 'cli_fixture' }), /feishu_workspace_changed/);
  assert.equal(tenantTokenRequests, tokenRequestsBeforeRecovery + 2);

  appSettings.delete('feishu-workspace');
  tenantQueryDenied = true;
  tenantTokenApp = 'cli_fixture';
  tenantTokenDenied = true;
  await assert.rejects(() => invokeSettings('configure-workspace', { appId: 'cli_fixture' }), /feishu_request_failed/);
  assert.equal(appSettings.has('feishu-workspace'), false);
  tenantTokenDenied = false;
  assert.deepEqual(await invokeSettings('configure-workspace', { appId: 'cli_fixture' }), { appId: 'cli_fixture' });
  assert.deepEqual(appSettings.get('feishu-workspace').value, { appId: 'cli_fixture', tenantKey: 'enterprise' });
  assert.deepEqual(await setup(settings), { url: 'https://test.invalid/feishu-events' });
  assert.equal(tenantTokenRequests, tokenRequestsBeforeRecovery + 5);
  assert.equal(tenantQueries, 3);
  const send = (body, headers) => dispatchServerInvocation({ kind: 'webhook_handler', entryKey: 'feishu-events', context: {},
    webRequest: { method: 'POST', url: 'https://test.invalid/feishu-events', headers, body: JSON.stringify(body) } });
  const trigger = (phase, params) => dispatchServerInvocation({
    kind: 'workflow_trigger', entryKey: `triggers/feishu-recording-ready/${phase}`, params,
  });
  const archiveTrigger = (phase, params) => dispatchServerInvocation({
    kind: 'workflow_trigger', entryKey: `triggers/feishu-archive-completed/${phase}`, params,
  });
  await archiveTrigger('activate', { activationId: 'test-archived', triggerCallbackUrl: archiveCallbackUrl });
  await assert.rejects(() => trigger('activate', { activationId: 'test-activation', triggerCallbackUrl: 'http://localhost:8100/other' }), /callback_invalid/);
  assert.deepEqual(await trigger('activate', { activationId: 'test-activation', triggerCallbackUrl: callbackUrl }), { subscriptionRef: 'test-activation' });
  assert.deepEqual(JSON.parse((await send({ type: 'url_verification', token: settings.verificationToken, challenge: 'fixture' })).body), { challenge: 'fixture' });
  const event = { schema: '2.0', header: { app_id: settings.appId, tenant_key: 'enterprise', token: settings.verificationToken,
    event_id: 'fixture-1', event_type: 'vc.meeting.meeting_started_v1' }, event: { meeting: { id: '9999', meeting_no: '123456789',
    meeting_source: 4, owner: { id: { open_id: 'ou_member-a' } }, start_time: String(Math.floor(createdAt / 1000)) } } };
  const facts = () => [...values].filter(([key]) => key.startsWith('feishu-meeting-event:')).map(([, value]) => JSON.parse(value));
  assert.equal((await send({ ...event, header: { ...event.header, tenant_key: 'other-enterprise' } })).status, 401);
  assert.equal((await send({ ...event, event: { meeting: { ...event.event.meeting, owner: { id: { open_id: 'ou_member-b' } } } } })).status, 200);
  assert.equal((await send({ ...event, event: { meeting: { ...event.event.meeting, meeting_source: 0 } } })).status, 200);
  assert.deepEqual(facts(), []);
  const readyBeforeStart = { ...event, header: { ...event.header, event_id: 'fixture-early', event_type: 'vc.meeting.recording_ready_v1' },
    event: { meeting: { ...event.event.meeting, meeting_source: 0, start_time: undefined }, url: `https://meetings.feishu.cn/minutes/${recordedSource}` } };
  const otherInstance = { ...readyBeforeStart, header: { ...readyBeforeStart.header, event_id: 'fixture-other-instance' },
    event: { ...readyBeforeStart.event, meeting: { ...readyBeforeStart.event.meeting, id: '8888' } } };
  assert.equal((await send(readyBeforeStart)).status, 200);
  assert.equal((await send(otherInstance)).status, 200);
  assert.deepEqual(facts().map(fact => [fact.meetingId, fact.reserveId]), [['9999', null], ['8888', null]]);
  assert.equal((await send(event)).status, 200);
  assert.equal((await send(event)).status, 200);
  assert.equal((await send({ ...event, event: { meeting: { ...event.event.meeting, id: '8888' } } })).status, 200);
  assert.deepEqual(facts().slice(2), [{ reserveId: '54321', meetingId: '9999', type: 'vc.meeting.meeting_started_v1', startedAt: Math.floor(createdAt / 1000) * 1000, endedAt: null }]);
  const instanceKey = id => `feishu-meeting-instance:${createHash('sha256').update(JSON.stringify(['enterprise', id])).digest('hex')}`;
  assert.ok(values.get(instanceKey('9999'))?.startsWith('feishu-reservation:'));
  assert.equal(values.get(`${instanceKey('9999')}:source`), recordedSource);
  assert.equal(values.has(instanceKey('8888')), false);
  assert.equal(callbackBodies.length, 0);

  const ended = { ...event, header: { ...event.header, event_id: 'fixture-ended', event_type: 'vc.meeting.meeting_ended_v1' },
    event: { meeting: { ...event.event.meeting, end_time: String(Math.floor(createdAt / 1000) + 60) } } };
  failCrmSourceWrite = true;
  assert.equal((await send(ended)).status, 503, 'CRM 来源排除标记未保存时不能确认事件成功');
  assert.equal(values.has(`feishu-discovery-crm-source:${createHash('sha256').update(recordedSource).digest('hex')}`), false);
  assert.equal(values.has('feishu-recording-archive-pending:1'), false);
  assert.equal(callbackBodies.length, 0);
  assert.equal((await send(ended)).status, 503);
  assert.equal(values.get(`feishu-discovery-crm-source:${createHash('sha256').update(recordedSource).digest('hex')}`), 'true');
  assert.equal((await send(ended)).status, 200);
  assert.equal((await send(ended)).status, 200);
  assert.equal(callbackBodies.length, 2, '标准 Trigger 只在事件转发失败时重试');
  const recordingRef = instanceKey('9999').split(':')[1];
  assert.deepEqual(await trigger('onEvent', { body: JSON.stringify({ recordingRef: 'f'.repeat(64) }) }), { type: 'no-op' });
  const runArchive = async config => {
    runningArchiveStep = true;
    try {
      return await dispatchServerInvocation({ kind: 'workflow_step', entryKey: 'steps/archive-feishu-recording', config });
    } finally {
      runningArchiveStep = false;
    }
  };
  await assert.rejects(() => runArchive({ recordingRef: 'f'.repeat(64) }), /feishu_recording_unavailable/);
  assert.deepEqual(await runArchive({ recordingRef }), { outcome: 'pending_archive', data: { reason: 'organizer_import_required' } });
  assert.equal(recordingTranscriptReads, 0);
  const replacement = { activationId: 'test-replacement', triggerCallbackUrl: callbackUrl.replace('test-activation', 'test-replacement'), config: {} };
  await assert.rejects(() => trigger('activate', replacement), /feishu_recording_workflow_already_active/);
  oldCallbackRevoked = true;
  assert.deepEqual(await trigger('activate', replacement), { subscriptionRef: 'test-replacement' });
  assert.deepEqual(await trigger('activate', replacement), { subscriptionRef: 'test-replacement' });
  await trigger('deactivate', { activationId: 'test-activation' });
  await trigger('deactivate', { activationId: 'test-replacement' });

  const encryptKey = 'fixture-encryption-key';
  await setup({ ...settings, encryptKey });
  assert.equal((await send(event)).status, 401);
  const ready = { ...event, header: { ...event.header, event_id: 'fixture-2', event_type: 'vc.meeting.recording_ready_v1' },
    event: { meeting: event.event.meeting, url: `https://meetings.feishu.cn/minutes/${recordedSource}` } };
  const iv = Buffer.alloc(16, 1);
  const cipher = createCipheriv('aes-256-cbc', createHash('sha256').update(encryptKey).digest(), iv);
  const encrypted = { encrypt: Buffer.concat([iv, cipher.update(JSON.stringify(ready)), cipher.final()]).toString('base64') };
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = 'fixture-nonce';
  const headers = { 'x-lark-request-timestamp': timestamp, 'x-lark-request-nonce': nonce,
    'x-lark-signature': createHash('sha256').update(timestamp + nonce + encryptKey + JSON.stringify(encrypted)).digest('hex') };
  assert.equal((await send(encrypted, { ...headers, 'x-lark-signature': 'invalid' })).status, 401);
  assert.equal((await send(encrypted, headers)).status, 200);
  assert.equal(facts().length, 5);
  assert.equal(facts().at(-1).source, recordedSource);
  assert.deepEqual([activityWrites, fileAttempts], [1, 3]);

  const workspaceBooking = { ...booking, topic: '应用身份预约' };
  await assert.rejects(() => reserve(workspaceBooking), /feishu_member_link_required/);
  globalThis.__feishuMember = 'member-b';
  await assert.rejects(() => invokeSettings('bind-members', { action: 'preview' }), /forbidden/);
  globalThis.__feishuMember = 'member-a';
  const matchPreview = await invokeSettings('bind-members', { action: 'preview' });
  assert.deepEqual(matchPreview.rows.map(row => [row.memberId, row.status]),
    [['member-a', 'ready'], ['member-b', 'missing'], ['member-c', 'ready']]);
  const selection = { action: 'bind', rows: [
    { memberId: 'member-a', openId: 'ou_member-a' }, { memberId: 'member-b', openId: 'ou_member-a' },
  ] };
  assert.deepEqual(await invokeSettings('bind-members', selection),
    { kind: 'applied', applied: ['member-a'], unchanged: [], rejected: ['member-b'] });
  assert.deepEqual(await invokeSettings('bind-members', selection),
    { kind: 'applied', applied: [], unchanged: ['member-a'], rejected: ['member-b'] });
  const historicalFinal = values.get(`${historyKey}:final`);
  const recordedCandidate = digest(['member-a', recordedSource]);
  values.set(`${historyKey}:final`, JSON.stringify([{ ref: recordedCandidate, item: { source: recordedSource } }]));
  await assert.rejects(() => dispatchServerInvocation({ kind: 'server_function', entryKey: 'server/functions/discovered-minutes',
    args: [{ action: 'preview', discoveryRef, candidateRef: recordedCandidate }] }), /batch_unavailable/,
  '同事件恢复标记后，原生发现入口不能再交付这场 CRM 预约来源');
  values.set(`${historyKey}:final`, historicalFinal);
  globalThis.__feishuPersonalMissing = true;
  await assert.rejects(() => reserve(workspaceBooking), /user_connection_authorization_required/);
  await assert.rejects(() => invoke({ ...target, action: 'preview' }), /user_connection_authorization_required/);
  assert.equal(reserveAttempts, 3);
  globalThis.__feishuPersonalMissing = false;
  const acceptedBooking = await reserve(workspaceBooking);
  assert.equal(acceptedBooking.meetingNo, '123456782');
  const workspaceKey = 'feishu-reservation:' + createHash('sha256').update(JSON.stringify(['enterprise', '54324'])).digest('hex');
  const workspaceReservation = JSON.parse(values.get(workspaceKey));
  assert.equal(workspaceReservation.workspaceAppId, 'cli_fixture');
  assert.equal(workspaceReservation.recordingOwner, undefined);
  assert.deepEqual(await reserve(workspaceBooking), acceptedBooking);
  await assert.rejects(() => reserve({ ...cancel, reserveId: '54321' }), /reservation_not_cancellable/);
  await setup(settings);
  assert.deepEqual(await trigger('activate', { activationId: 'test-workspace', triggerCallbackUrl: workspaceCallbackUrl, config: {} }),
    { subscriptionRef: 'test-workspace' });
  const workspaceStartedAt = Math.floor(workspaceReservation.createdAt / 1000);
  const workspaceMeeting = { ...event.event.meeting, id: '7777', meeting_no: '123456782', start_time: String(workspaceStartedAt) };
  assert.equal((await send({ ...event, header: { ...event.header, event_id: 'workspace-start' },
    event: { meeting: workspaceMeeting } })).status, 200);
  assert.equal((await send({ ...ended, header: { ...ended.header, event_id: 'workspace-end' },
    event: { meeting: { ...workspaceMeeting, end_time: String(workspaceStartedAt + 60) } } })).status, 200);
  assert.deepEqual(workspaceCallbackBodies, [], '结束后须等录制就绪再归档');
  const workspaceReady = { ...ready, header: { ...ready.header, event_id: 'workspace-ready' },
    event: { meeting: { ...workspaceMeeting, meeting_source: 0 }, url: `https://meetings.feishu.cn/minutes/${workspaceSource}` } };
  const lateOccurrence = 'historical-before-recording-event';
  const lateDiscoveryRef = digest(['member-a', lateOccurrence]);
  const lateCandidateRef = digest(['member-a', workspaceSource]);
  const lateBatch = `feishu-discovery-batch:${lateDiscoveryRef}`;
  values.set(lateBatch, JSON.stringify({ member: 'member-a', occurrenceKey: lateOccurrence }));
  values.set(`${lateBatch}:final`, JSON.stringify([{ ref: lateCandidateRef, item: { source: workspaceSource } }]));
  values.set(`${lateBatch}:delivery-decision`, 'issued');
  const lateTarget = { ...record, discoveryRef: lateDiscoveryRef, candidateRef: lateCandidateRef };
  const listLateHistory = () => invokeSettings('discovered-minutes', { action: 'list', discoveryRef: lateDiscoveryRef });
  assert.equal((await listLateHistory()).items.length, 1);
  const latePreview = await invoke({ ...lateTarget, action: 'preview' });
  const writesBeforeRecording = [activityWrites, fileAttempts];
  assert.equal((await send(workspaceReady)).status, 503);
  const recordedSourceMarker = `feishu-discovery-crm-source:${createHash('sha256').update(workspaceSource).digest('hex')}`;
  assert.equal(values.get(recordedSourceMarker), 'true');
  assert.deepEqual((await listLateHistory()).items, []);
  await assert.rejects(() => invokeSettings('discovered-minutes', { action: 'preview', discoveryRef: lateDiscoveryRef,
    candidateRef: lateCandidateRef }), /batch_unavailable/);
  await assert.rejects(() => invoke({ ...lateTarget, action: 'save', confirmation: latePreview.confirmation, confirmed: true }),
    /batch_unavailable/);
  assert.deepEqual([activityWrites, fileAttempts], writesBeforeRecording);
  assert.equal((await send(workspaceReady)).status, 200);
  assert.equal((await send(workspaceReady)).status, 200);
  const workspaceInstance = instanceKey('7777');
  assert.equal(values.get(workspaceInstance), workspaceKey);
  const workspaceRef = workspaceInstance.split(':')[1];
  const recordMinutes = input => invokeSettings('record-minutes', { ...record, ...input });
  assert.deepEqual(workspaceCallbackBodies.map(JSON.parse), [{ recordingRef: workspaceRef }, { recordingRef: workspaceRef }]);
  const applicationTrigger = await trigger('onEvent', { body: workspaceCallbackBodies[0] });
  assert.deepEqual(applicationTrigger, { type: 'outcome', id: 'recording_ready', eventKey: `${workspaceRef}:54324`,
    data: { recordingRef: workspaceRef } });
  globalThis.__feishuWorkspaceMode = true;
  assert.deepEqual(await runArchive(applicationTrigger.data), {
    outcome: 'pending_archive', data: { reason: 'organizer_import_required' },
  });
  assert.deepEqual(workspaceReads, []);
  assert.deepEqual([activityWrites, fileAttempts], [1, 3]);

  globalThis.__feishuWorkspaceMode = false;
  assert.deepEqual(await recordMinutes({ action: 'use', ref: workspaceRef }), { kind: 'pending' });
  const sameSource = { ...record, recordingRef: workspaceRef };
  await assert.rejects(() => invoke({ ...sameSource, object: 'accounts', recordId: 'account-1', action: 'preview' }),
    /feishu_recording_unavailable/);
  await assert.rejects(() => invoke({ ...sameSource, source: workspaceSource, action: 'preview' }), /invalid_target/);
  const ownPreview = await invoke({ ...sameSource, action: 'preview' });
  assert.deepEqual(archiveCallbackBodies, [], '预览和待归档流程不能发送成功通知');
  await assert.rejects(() => recordMinutes({ action: 'notify', ref: workspaceRef }), /feishu_recording_unavailable/);
  const ownSave = { ...sameSource, action: 'save', confirmation: ownPreview.confirmation, confirmed: true };
  failArchiveFactWrite = true;
  const savedRecording = await invoke(ownSave);
  assert.equal(savedRecording.fileId, 'file-3');
  assert.equal(savedRecording.notificationPending, true);
  assert.deepEqual(archiveCallbackBodies, []);
  assert.equal((await recordMinutes({ action: 'use', ref: workspaceRef })).notificationPending, true);
  assert.deepEqual(await archiveTrigger('onEvent', { body: JSON.stringify({ archiveRef: '0'.repeat(64) }) }), { type: 'no-op' });
  links.set('member-b', { id: 'link-b', revision: 1, localId: 'member-b', externalId: 'ou_member-b' });
  globalThis.__feishuMember = 'member-b';
  await assert.rejects(() => recordMinutes({ action: 'notify', ref: workspaceRef }), /feishu_recording_unavailable/);
  globalThis.__feishuMember = 'member-a';
  const transcriptReadsBeforeRetry = workspaceReads.length;
  assert.deepEqual(await recordMinutes({ action: 'notify', ref: workspaceRef }), { kind: 'notification', accepted: false });
  assert.equal((await recordMinutes({ action: 'use', ref: workspaceRef })).notificationPending, true);
  assert.deepEqual(await recordMinutes({ action: 'notify', ref: workspaceRef }), { kind: 'notification', accepted: true });
  assert.equal((await recordMinutes({ action: 'use', ref: workspaceRef })).notificationPending, undefined);
  assert.equal(workspaceReads.length, transcriptReadsBeforeRetry, '重试通知不再向飞书读取转写');
  assert.deepEqual(await recordMinutes({ action: 'notify', ref: workspaceRef }), { kind: 'notification', accepted: true });
  assert.deepEqual(archiveCallbackBodies, [archiveCallbackBodies[0], archiveCallbackBodies[0]]);
  const { archiveRef } = JSON.parse(archiveCallbackBodies[0]);
  assert.deepEqual(await archiveTrigger('onEvent', { body: archiveCallbackBodies[0] }), {
    type: 'outcome', id: 'archived', eventKey: archiveRef,
    data: { recipientMemberId: 'member-a', objectType: record.object, objectId: record.recordId, attachmentId: 'file-3',
      contextRefs: JSON.stringify({ object_type: record.object, object_id: record.recordId, attachment_id: 'file-3' }),
      starterMessage: '请读取原对象的完整会议附件，先预览纪要；得到我的明确授权后再提交正式分析。' },
  });
  const { notificationPending, ...completedRecording } = savedRecording;
  assert.deepEqual(await invoke(ownSave), completedRecording);
  assert.deepEqual([activityWrites, fileAttempts], [2, 4]);

  appSettings.set('feishu-recording-owner', { value: 'member-b', revision: 1 });
  const noConsent = { ...booking, topic: '另一场应用预约' };
  assert.equal((await reserve(noConsent)).meetingNo, '123456783');
  const noConsentKey = 'feishu-reservation:' + createHash('sha256').update(JSON.stringify(['enterprise', '54325'])).digest('hex');
  const noConsentReservation = JSON.parse(values.get(noConsentKey));
  assert.equal(noConsentReservation.recordingOwner, undefined);
  const noConsentStart = Math.floor(noConsentReservation.createdAt / 1000);
  const noConsentMeeting = { ...workspaceMeeting, id: '6666', meeting_no: '123456783', start_time: String(noConsentStart) };
  assert.equal((await send({ ...event, header: { ...event.header, event_id: 'no-consent-start' }, event: { meeting: noConsentMeeting } })).status, 200);
  assert.equal((await send({ ...ended, header: { ...ended.header, event_id: 'no-consent-end' },
    event: { meeting: { ...noConsentMeeting, end_time: String(noConsentStart + 60) } } })).status, 200);
  assert.equal((await send({ ...ready, header: { ...ready.header, event_id: 'no-consent-ready' },
    event: { meeting: { ...noConsentMeeting, meeting_source: 0 }, url: `https://meetings.feishu.cn/minutes/${recordedSource}` } })).status, 200);
  assert.equal(values.get(instanceKey('6666')), noConsentKey);
  assert.equal(workspaceCallbackBodies.length, 3, '已发布的标准 Trigger 可继续接收录制就绪');
  const legacyIndex = `feishu-recording-list:${createHash('sha256')
    .update(JSON.stringify([record.object, record.recordId])).digest('hex')}`;
  values.set(`${legacyIndex}:1`, recordingRef);
  const pendingList = await recordMinutes({ action: 'list' });
  assert.equal(pendingList.nextBefore, 'legacy');
  const legacyList = await recordMinutes({ action: 'list', before: pendingList.nextBefore });
  assert.deepEqual(legacyList.items.map(item => item.ref), [recordingRef]);
  assert.equal(legacyList.nextBefore, null);
  const noConsentRef = instanceKey('6666').split(':')[1];
  assert.ok(pendingList.items.some(item => item.ref === noConsentRef && !item.archived));
  assert.deepEqual(await recordMinutes({ action: 'use', ref: noConsentRef }), { kind: 'pending' });
  assert.equal((await recordMinutes({ action: 'use', ref: workspaceRef })).fileId, savedRecording.fileId);
  assert.equal((await recordMinutes({ object: 'accounts', recordId: 'account-1', action: 'list' })).items.length, 0);
  globalThis.__feishuMember = 'member-b';
  assert.equal((await recordMinutes({ action: 'list' })).items.length, 0);
  await assert.rejects(() => recordMinutes({ action: 'use', ref: workspaceRef }), /feishu_recording_unavailable/);
  await assert.rejects(() => invokeSettings('read-workspace-settings', {}), /forbidden/);
  globalThis.__feishuMember = 'member-a';

  const connectionPageLocation = { productOrigin: 'https://dev-crm.77hub.com', appId: '01M10M2VTTXY1TZGCEP9FAVJN2', workspaceId: '01M10M2VTTXY1TZGCEP9FAVJN3' };
  await assert.rejects(() => invokeSettings('read-workspace-settings', {
    connectionPageLocation: { ...connectionPageLocation, productOrigin: 'https://example.invalid' },
  }), /feishu_authorization_entry_invalid/);
  await assert.rejects(() => invokeSettings('read-workspace-settings', {
    connectionPageLocation: { ...connectionPageLocation, workspaceId: '01M10M2VTTXY1TZGCEP9FAVJN4' },
  }), /feishu_authorization_entry_invalid/);
  assert.equal(appSettings.has('feishu-authorization-location'), false);
  assert.equal((await invokeSettings('read-workspace-settings', { connectionPageLocation })).configured, true);
  const personal = send => invokeSettings('connect-personal-minutes', { ...record, send });
  globalThis.__feishuPersonalTemporarilyUnavailable = true;
  const beforeTemporaryFailure = [tenantTokenRequests, invitations.length];
  await assert.rejects(() => personal(false), { message: 'user_connection_temporarily_unavailable' });
  await assert.rejects(() => personal(true), { message: 'user_connection_temporarily_unavailable' });
  assert.deepEqual([tenantTokenRequests, invitations.length], beforeTemporaryFailure);
  globalThis.__feishuPersonalTemporarilyUnavailable = false;
  globalThis.__feishuPersonalMissing = true;
  globalThis.__feishuMember = 'member-c';
  const waiting = await personal(false);
  assert.equal(waiting.kind, 'waiting');
  assert.equal(waiting.canSend, false, '没有可信收件人仍可打开标准连接页');
  assert.equal(invitations.length, 0);
  globalThis.__feishuMember = 'member-a';
  await assert.rejects(() => personal(true), /feishu_request_failed/);
  assert.deepEqual(await personal(false), { kind: 'waiting', links: waiting.links, canSend: true });
  invitationFails = false;
  assert.deepEqual(await personal(true), { kind: 'sent', links: waiting.links, canSend: true });
  assert.equal(invitations.length, 2);
  assert.equal(invitations.at(-1).receive_id, 'ou_member-a');
  assert.equal(invitations[0].uuid, invitations[1].uuid);
  const page = new URL(JSON.parse(invitations.at(-1).content).elements[1].actions[0].url);
  assert.equal(page.href, waiting.links.url);
  assert.equal(page.origin, connectionPageLocation.productOrigin);
  assert.equal(page.pathname, `/web/settings/apps/${connectionPageLocation.appId}`);
  assert.equal(new URL(waiting.links.mobileUrl).pathname, `/h5/settings/apps/${connectionPageLocation.appId}`);
  assert.deepEqual([...page.searchParams.keys()].sort(), ['scope', 'workspace']);
  assert.equal(page.searchParams.get('workspace'), connectionPageLocation.workspaceId);
  assert.equal(page.hash, '');
  assert.equal(appSettings.has('feishu-personal-invites'), false);
  globalThis.__feishuPersonalMissing = false;
  assert.deepEqual(await personal(false), { kind: 'connected' });
  const beforeDirectory = directoryBatches.length;
  const beforeSingleReads = singleDirectoryReads;
  const directory = await invokeSettings('bind-members', { action: 'directory', memberId: 'member-b', query: '' });
  assert.deepEqual(directory.items.map(({ openId, occupied }) => [openId, occupied]),
    directoryUserIds.map(openId => [openId, openId === 'ou_member-a']));
  assert.deepEqual(directoryBatches.slice(beforeDirectory), [directoryUserIds]);
  assert.equal(singleDirectoryReads, beforeSingleReads);
  const more = await invokeSettings('bind-members', { action: 'directory', memberId: 'member-b', query: '子部门', cursor: directory.next });
  assert.deepEqual(more.items.map(({ openId }) => openId), ['ou_child_member'], '部门名未获授权时仍可浏览人员');
  const later = await invokeSettings('bind-members', { action: 'directory', memberId: 'member-b', query: '', cursor: more.next });
  assert.deepEqual(later.items.map(({ openId }) => openId), ['ou_later']);
  assert.equal(later.next, null);
  const names = await invokeSettings('bind-members', { action: 'names' });
  assert.equal(names.names['ou_member-a'], '飞书测试成员');
  await assert.rejects(() => invokeSettings('bind-members', { action: 'save', memberId: 'member-b', openId: 'ou_member-a',
    expectedOpenId: 'ou_member-b' }), /feishu_member_link_conflict/);
  assert.deepEqual(await invokeSettings('bind-members', { action: 'save', memberId: 'member-b', openId: 'ou_candidate',
    expectedOpenId: 'ou_member-b' }), { kind: 'saved' });
  assert.equal((await invokeSettings('read-workspace-settings', {})).members.find(row => row.id === 'member-b').openId, 'ou_candidate');
  assert.equal(JSON.parse(values.get(noConsentKey)).openId, 'ou_member-a', '换绑不会改动此前预约的发起人');

  const accountTarget = { object: 'accounts', recordId: 'account-1' };
  const accountBooking = await reserve({ ...booking, ...accountTarget, topic: '客户回访' });
  assert.equal(accountBooking.meetingNo, '123456784');
  const accountStart = Math.floor(Date.now() / 1000);
  const accountMeeting = { ...workspaceMeeting, id: '5555', meeting_no: accountBooking.meetingNo,
    start_time: String(accountStart) };
  const beforeAccountCallbacks = workspaceCallbackBodies.length;
  assert.equal((await send({ ...event, header: { ...event.header, event_id: 'account-start' },
    event: { meeting: accountMeeting } })).status, 200);
  assert.equal((await send({ ...ended, header: { ...ended.header, event_id: 'account-end' },
    event: { meeting: { ...accountMeeting, end_time: String(accountStart + 60) } } })).status, 200);
  const accountReady = { ...ready, header: { ...ready.header, event_id: 'account-ready' },
    event: { meeting: { ...accountMeeting, meeting_source: 0 }, url: `https://meetings.feishu.cn/minutes/${accountSource}` } };
  workspaceCallbackPaused = true;
  assert.equal((await send(accountReady)).status, 200);
  const accountRecording = input => recordMinutes({ ...accountTarget, ...input });
  const pendingAccount = (await accountRecording({ action: 'list' })).items;
  assert.equal(pendingAccount.length, 1);
  assert.equal(pendingAccount[0].archived, false);
  workspaceCallbackPaused = false;
  assert.equal((await send(accountReady)).status, 200);
  assert.equal((await send(accountReady)).status, 200);
  assert.equal(workspaceCallbackBodies.length, beforeAccountCallbacks + 2);
  const accountTrigger = await trigger('onEvent', { body: workspaceCallbackBodies.at(-1) });
  const accountRef = accountTrigger.data.recordingRef;
  assert.deepEqual(accountTrigger, { type: 'outcome', id: 'recording_ready', eventKey: `${accountRef}:54326`,
    data: { recordingRef: accountRef } });
  globalThis.__feishuWorkspaceMode = true;
  assert.deepEqual(await runArchive(accountTrigger.data), {
    outcome: 'pending_archive', data: { reason: 'organizer_import_required' },
  });
  globalThis.__feishuWorkspaceMode = false;
  assert.deepEqual([accountTranscriptReads, accountActivityWrites, accountFiles.size], [0, 0, 0]);
  assert.deepEqual((await accountRecording({ action: 'list' })).items, [{ ref: accountRef, title: '客户回访',
    startedAt: new Date(accountStart * 1000).toISOString(), archived: false, needsReview: false }]);
  await assert.rejects(() => recordMinutes({ action: 'use', ref: accountRef }), /feishu_recording_unavailable/);
  globalThis.__feishuPersonalMissing = true;
  await assert.rejects(() => accountRecording({ action: 'use', ref: accountRef }), /user_connection_authorization_required/);
  globalThis.__feishuPersonalMissing = false;
  assert.deepEqual(await accountRecording({ action: 'use', ref: accountRef }), { kind: 'pending' });
  const personalMinutes = await invokeSettings('search-minutes', { ...accountTarget, query: '' });
  assert.deepEqual(personalMinutes.items, [{ source: accountSource, label: '客户回访' }]);
  const accountImport = { ...accountTarget, source: personalMinutes.items[0].source };
  const accountPreview = await invoke({ ...accountImport, action: 'preview' });
  const accountSave = { ...accountImport, action: 'save', confirmation: accountPreview.confirmation, confirmed: true };
  await assert.rejects(() => invoke(accountSave), /crm_request_failed/);
  assert.deepEqual(await accountRecording({ action: 'use', ref: accountRef }), { kind: 'pending' });
  accountActivityUnavailable = true;
  await assert.rejects(() => invoke(accountSave), /crm_request_failed/);
  assert.deepEqual(await accountRecording({ action: 'use', ref: accountRef }), { kind: 'pending' });
  accountActivityUnavailable = false;
  accountWriteDenied = true;
  await assert.rejects(() => invoke(accountSave), /crm_request_failed/);
  assert.equal(accountActivityWrites, 0, 'App 写权限失效后，补活动仍由原 OpenAPI 拒绝');
  accountWriteDenied = false;
  const accountSaved = await invoke(accountSave);
  assert.deepEqual([accountSaved.fileId, accountSaved.activityId], ['file-account', 'activity-account']);
  assert.deepEqual(await invoke(accountSave), accountSaved);
  assert.deepEqual([accountActivityWrites, accountUploads.length, accountFiles.size], [1, 2, 1]);
  assert.equal(new Set(accountUploads).size, 1);
  assert.equal((await accountRecording({ action: 'list' })).items[0].archived, true);
  assert.equal((await accountRecording({ action: 'use', ref: accountRef })).fileId, accountSaved.fileId);
  assert.equal((await accountRecording({ action: 'use', ref: accountRef })).notificationPending, undefined);
  assert.deepEqual(await accountRecording({ action: 'notify', ref: accountRef }), { kind: 'notification', accepted: false });
  const bookedAccount = { ...accountTarget, recordingRef: accountRef };
  const bookedAccountPreview = await invoke({ ...bookedAccount, action: 'preview' });
  assert.deepEqual(await invoke({ ...bookedAccount, action: 'save', confirmed: true,
    confirmation: bookedAccountPreview.confirmation }), accountSaved);
  assert.deepEqual(await accountRecording({ action: 'notify', ref: accountRef }), { kind: 'notification', accepted: false });
  assert.equal(archiveCallbackBodies.length, 2, '主动导入的旧附件不能被补发为预约归档通知');

  await t.test('手动确认导入也整理单句转写，确认前零上传，重放只回查原文件', async () => {
    const input = { object: 'opportunities', recordId: 'opportunity-1', source: normalizedSource };
    const beforeUploads = fileAttempts; const beforeActivities = activityWrites;
    const preview = await invoke({ ...input, action: 'preview' });
    assert.equal(preview.preview, shortTranscript);
    await assert.rejects(() => invoke({ ...input, action: 'save', confirmed: false, confirmation: preview.confirmation }), /archive_confirmation_required/);
    assert.equal(fileAttempts, beforeUploads);
    const save = { ...input, action: 'save', confirmed: true, confirmation: preview.confirmation };
    const saved = await invoke(save);
    assert.equal(saved.fileId, 'file-normalized');
    assert.equal(normalizedFile.sizeBytes, Buffer.byteLength('\ufeff' + formattedShortTranscript));
    assert.equal(fileAttempts, beforeUploads + 1); assert.equal(activityWrites, beforeActivities + 1);
    assert.deepEqual(await invoke(save), saved);
    assert.equal(fileAttempts, beforeUploads + 1); assert.equal(activityWrites, beforeActivities + 1);
  });
});
