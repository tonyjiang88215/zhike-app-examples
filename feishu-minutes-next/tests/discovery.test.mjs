import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/index.js';
import { serializeProjectBinding } from '../../../developer-tools/packages/app-sdk/src/project-binding.js';

const day = 86_400_000;
const appId = '01M10M2VTTXY1TZGCEP9FAVJN2';
const digest = value => createHash('sha256').update(value).digest('hex');
const batchRef = (member, occurrence) => digest(JSON.stringify([member, occurrence]));
const source = 'a'.repeat(24);
const anotherSource = 'b'.repeat(24);
const callback = activation => `https://automation.test.invalid/api/workflow-trigger-callbacks/${activation}/fixture-proof`;
const json = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

test('定时发现使用标准 Step、Trigger 和安装 KV，逐轮扫描成员及处理同一通知', async t => {
  const root = await mkdtemp(join(tmpdir(), 'feishu-discovery-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../src', import.meta.url), join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'package.json'), await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'junction');
  await mkdir(join(root, '.zhike'));
  await writeFile(join(root, '.zhike/project.json'), serializeProjectBinding({
    schemaVersion: 1, platformEnvironment: 'http://127.0.0.1:8300', appId,
    organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'feishu-discovery-test',
  }));
  const built = await buildAppBundle({ projectDirectory: root });
  const values = new Map();
  let members;
  let getSearch;
  let tenantAvailable;
  let now;
  let plan;
  let callbackStatus;
  let callbackPost;
  let actualActivation;
  let canDeliver;
  let kvSetIfAbsent;
  let kvGet;
  let listCost;
  let uploadPost;
  const uploads = [];
  const lists = [];
  const searches = [];
  const posted = [];
  const stub = {
    kv: {
      get: async key => {
        if (kvGet) await kvGet(key);
        return values.get(key) ?? null;
      },
      set: async (key, value) => values.set(key, value),
      delete: async key => values.delete(key),
      setIfAbsent: async (key, value) => {
        if (kvSetIfAbsent) await kvSetIfAbsent(key);
        if (values.has(key)) return false;
        values.set(key, value);
        return true;
      },
    },
    list: async (input = {}) => {
      lists.push(input);
      now += listCost;
      const start = input.cursor ? Number(input.cursor.slice(2)) : input.afterWorkspaceMemberId
        ? members.findIndex(id => id > input.afterWorkspaceMemberId) : 0;
      const end = start < 0 ? members.length : Math.min(start + 5, members.length);
      const selected = start < 0 ? [] : members.slice(start, end);
      return { ...plan, nextCursor: end < members.length ? `p-${end}` : null,
        members: selected.map(workspaceMemberId => ({ workspaceMemberId, memberRef: `${plan.occurrenceKey}/${workspaceMemberId}` })) };
    },
    request: async (ref, input) => {
      const [occurrence, member] = ref.split('/');
      assert.equal(occurrence, plan.occurrenceKey);
      const url = new URL(input.path, 'https://open.feishu.cn');
      if (url.pathname === '/open-apis/authen/v1/user_info') {
        assert.equal(input.method, 'GET');
        assert.equal(input.captureScanRef, undefined);
        return { response: json({ code: 0, data: { open_id: `ou_${member}`, tenant_key: 'tenant' } }), scanRef: null };
      }
      const minuteMatch = /^\/open-apis\/minutes\/v1\/minutes\/([a-z0-9]{24})(\/transcript)?$/.exec(url.pathname);
      if (minuteMatch) return { response: minuteMatch[2]
        ? new Response('2026-02-02 09:00:00 CST | 1分钟\n郭俊 00:00:01.000\n完整会议转写。')
        : json({ code: 0, data: { minute: { token: minuteMatch[1], title: '发现会议', owner_id: `ou_${member}` } } }), scanRef: null };
      assert.equal(url.pathname, '/open-apis/minutes/v1/minutes/search');
      assert.equal(input.method, 'POST');
      assert.equal(input.headers['content-type'], 'application/json; charset=utf-8');
      const filters = JSON.parse(input.body).filter;
      assert.deepEqual(filters.owner_ids, [`ou_${member}`]);
      const page = url.searchParams.get('page_token');
      assert.equal(input.captureScanRef, page === null ? true : undefined);
      const entry = { member, page, ...filters.create_time };
      searches.push(entry);
      return { response: json({ code: 0, data: getSearch(entry) }), scanRef: input.captureScanRef ? `scan/${member}` : null };
    },
    recheck: async ({ scanRef, expectedActivationId }) => {
      const workspaceMemberId = scanRef.split('/')[1];
      return canDeliver() && members.includes(workspaceMemberId) && (!expectedActivationId || expectedActivationId === actualActivation)
        ? { allowed: true, workspaceMemberId, appId }
        : { allowed: false };
    },
    setting: async key => ({ key, value: tenantAvailable ? { appId: 'cli_fixture', tenantKey: 'tenant' } : null, revision: 1 }),
  };
  const actualFetch = globalThis.fetch;
  const actualDateNow = Date.now;
  globalThis.__feishuNewDiscovery = stub;
  globalThis.fetch = async (rawUrl, init) => {
    const url = new URL(rawUrl);
    if (url.pathname.startsWith('/api/workflow-trigger-callbacks/')) {
      const entry = { url: String(url), body: JSON.parse(init.body) };
      posted.push(entry);
      if (callbackPost) return callbackPost(entry);
      return callbackStatus === 202 ? new Response(null, { status: 202 })
        : new Response(JSON.stringify({ code: callbackStatus === 410 ? 'callback_inactive' : 'callback_rate_limited' }), { status: callbackStatus });
    }
    assert.equal(url.origin, 'https://api-clm.77hub.com');
    if (url.pathname === '/v1/files') {
      assert.equal(init.headers.authorization, 'Bearer fixture-installation');
      assert.ok(members.includes(url.searchParams.get('ownerMemberId')));
      assert.ok(init.body instanceof FormData);
      const file = init.body.get('file');
      assert.match(await file.text(), /完整会议转写/);
      const entry = { owner: url.searchParams.get('ownerMemberId'), key: init.headers['idempotency-key'], text: await file.text() };
      uploads.push(entry);
      if (uploadPost) await uploadPost(entry);
      return json({ fileId: digest(entry.key), name: file.name, mimeType: 'text/plain' });
    }
    if (url.pathname === '/v1/link-sets') return json({ items: [{ id: 'link-set', externalTenantId: 'tenant' }] });
    assert.equal(url.pathname, '/v1/link-sets/link-set/lookup');
    const member = url.searchParams.get('localId');
    return json({ localId: member, externalId: `ou_${member}` });
  };
  Date.now = () => now;
  t.after(() => { delete globalThis.__feishuNewDiscovery; globalThis.fetch = actualFetch; Date.now = actualDateNow; });
  const runtime = `const stub = globalThis.__feishuNewDiscovery;
    export const ZHIKE_CURRENT_USER_TOKEN = 'fixture-user';
    export const ZHIKE_API_TOKEN = 'fixture-installation';
    export const kv = stub.kv;
    export const listScheduledUserConnections = stub.list;
    export const requestWithUserConnection = stub.request;
    export const recheckScheduledUserConnection = stub.recheck;
    export const getSetting = stub.setting;
    export const getCurrentUser = () => { throw Error('unexpected-current-user'); };
    export const getUserConnection = getCurrentUser;
    export const getWorkspaceConnection = getCurrentUser;
    export const getConnectionLifecycleParams = getCurrentUser;
    export const setSetting = getCurrentUser;
    export const requireWorkspaceAdmin = getCurrentUser;
    export const createWebhookHandler = getCurrentUser;
    export const defineWorkflowBlock = definition => definition;
    export const defineWorkflowBlockActivate = (_, handler) => handler;
    export const defineWorkflowBlockTrigger = (_, handler) => handler;
    export const defineWorkflowBlockExecute = (_, handler) => handler;
    export const defineWorkflowBlockDeactivate = (_, handler) => handler;`;
  const dataUrl = script => `data:text/javascript;base64,${Buffer.from(script).toString('base64')}`;
  const server = built.artifacts.find(({ kind }) => kind === 'server').bytes.toString('utf8')
    .replaceAll('@77-zhike/app-sdk/server', dataUrl(runtime));
  const bundleUrl = dataUrl(server);
  const { dispatchServerInvocation } = await import(bundleUrl);
  const stepInvocation = { kind: 'workflow_step', entryKey: 'steps/discover-owned-minutes', config: {} };
  const empty = () => ({ items: [], has_more: false });
  function setPlan(occurrenceKey, end = now) {
    plan = { occurrenceKey, windowStart: new Date(end - day).toISOString(), windowEnd: new Date(end).toISOString() };
  }
  function reset(count = 1) {
    values.clear();
    lists.length = searches.length = posted.length = 0;
    members = Array.from({ length: count }, (_, index) => `member-${String(index + 1).padStart(2, '0')}`);
    tenantAvailable = true;
    getSearch = empty;
    callbackStatus = 202;
    callbackPost = undefined;
    actualActivation = 'first';
    canDeliver = () => true;
    kvSetIfAbsent = undefined;
    kvGet = undefined;
    listCost = 0;
    uploads.length = 0;
    uploadPost = undefined;
    now = Date.UTC(2026, 1, 2);
    setPlan('initial');
  }
  const scan = async () => (await dispatchServerInvocation(stepInvocation)).data;
  const serializedResponse = async response => ({
    status: response.status, headers: [...response.headers], body: (await response.text()) || null,
  });
  async function isolatedScan(stopBeforeKey) {
    const worker = new Worker(new URL('./fixtures/discovery-worker.mjs', import.meta.url), {
      workerData: { bundleUrl, now, invocation: stepInvocation },
    });
    try {
      return await new Promise((resolve, reject) => {
        let terminating = false;
        worker.on('error', reject);
        worker.on('exit', code => { if (!terminating) reject(new Error(`fixture_worker_exited:${code}`)); });
        worker.on('message', async ({ type, id, method, args, result, error }) => {
          if (type === 'finished') resolve({ terminated: false, data: result.data });
          if (type === 'failed') reject(new Error(error));
          if (type !== 'capability') return;
          if (method === 'kv.setIfAbsent' && args[0] === stopBeforeKey) {
            terminating = true;
            const exitCode = await worker.terminate();
            resolve({ terminated: true, exitCode });
            return;
          }
          try {
            let value;
            if (method.startsWith('kv.')) value = await stub.kv[method.slice(3)](...args);
            else if (method === 'request') {
              const { response, scanRef } = await stub.request(...args);
              value = { response: await serializedResponse(response), scanRef };
            } else if (method === 'fetch') {
              if (args[1]?.multipart) {
                const form = new FormData();
                for (const [name, part] of args[1].multipart) form.set(name, typeof part === 'string' ? part : new File([part.bytes], part.name, { type: part.type }));
                args[1].body = form;
                delete args[1].multipart;
              }
              value = await serializedResponse(await globalThis.fetch(...args));
            }
            else value = await stub[method](...args);
            worker.postMessage({ id, value });
          } catch (failure) { worker.postMessage({ id, error: failure.message }); }
        });
      });
    } finally { await worker.terminate(); }
  }
  const trigger = (phase, params) => dispatchServerInvocation({
    kind: 'workflow_trigger', entryKey: `triggers/feishu-minutes-discovered/${phase}`, params,
  });
  const activate = activationId => trigger('activate', { activationId, triggerCallbackUrl: callback(activationId), config: {} });
  const deactivate = activationId => trigger('deactivate', { activationId, config: {} });
  const receive = discoveryRef => trigger('onEvent', { body: JSON.stringify({ discoveryRef }), headers: {}, config: {} });

  await t.test('前 12 人耗尽搜索预算，次轮首查第 13 人，且查不到身份时名单仍有上限', async () => {
    reset(13);
    await activate('first');
    const anchor = members[11];
    const recipient = members[12];
    getSearch = ({ member }) => member === recipient ? { items: [{ token: source }], has_more: false } : empty();
    assert.equal((await scan()).coverage, 'pending');
    assert.equal(searches.length, 12);
    assert.equal(searches.at(-1).member, anchor);
    assert.equal(posted.length, 0);
    members = members.filter(member => member !== anchor);
    now += day;
    setPlan('next');
    searches.length = lists.length = 0;
    await scan();
    assert.deepEqual(lists[1], { afterWorkspaceMemberId: anchor });
    assert.equal(searches[0].member, recipient);
    assert.equal(searches[0].start_time, new Date(now - 2 * day).toISOString());
    assert.deepEqual(posted, [{ url: callback('first'), body: { discoveryRef: batchRef(recipient, 'next') } }]);
    const notice = await receive(posted[0].body.discoveryRef);
    assert.equal(notice.data.recipientMemberId, recipient);

    reset(20);
    tenantAvailable = false;
    assert.equal((await scan()).coverage, 'pending');
    assert.equal(searches.length, 0);
    now += day;
    setPlan('next');
    lists.length = 0;
    await scan();
    assert.deepEqual(lists[1], { afterWorkspaceMemberId: members[15] });
  });

  await t.test('首次名单耗时纳入软预算，未开始的成员留到下一轮', async () => {
    reset(6);
    await activate('first');
    listCost = 16_000;
    const initial = await scan();
    assert.equal(initial.coverage, 'pending');
    assert.equal(searches.length, 0);
    assert.equal(lists.length, 1);
    assert.equal(posted.length, 0);
    assert.equal([...values.keys()].some(key => key.endsWith(':attempts:1')), false);
    listCost = 0;
    uploads.length = 0;
    uploadPost = undefined;
    now += day;
    setPlan('after-list-delay');
    await scan();
    assert.equal(searches[0].member, members[0]);
  });

  await t.test('历史进度积累后，受限的 KV 并发仍能完成新原件上传和通知', async () => {
    reset();
    await activate('first');
    for (let index = 0; index < 10; index += 1) {
      now += 1_000;
      setPlan(`history-${index}`);
      await scan();
    }
    let reading = 0;
    let peak = 0;
    kvGet = async () => {
      reading += 1;
      peak = Math.max(peak, reading);
      try {
        if (reading > 6) throw Error('controlled_kv_connection_limit');
        await new Promise(resolve => setImmediate(resolve));
      } finally { reading -= 1; }
    };
    now += 1_000;
    setPlan('limited-kv');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    const result = await scan();
    assert.equal(result.discoveredCount, 1);
    assert.equal(result.pendingNotificationCount, 0);
    assert.ok(peak <= 6);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].owner, members[0]);
    assert.equal(posted.length, 1);
    const notice = await receive(posted[0].body.discoveryRef);
    assert.deepEqual(JSON.parse(notice.data.contextRefs).attachment_ids, [digest(uploads[0].key)]);
  });

  await t.test('搜索耗时触及软预算后不翻页或处理下一成员，原窗口不误报已覆盖', async () => {
    reset(2);
    await activate('first');
    const initialStart = plan.windowStart;
    getSearch = () => {
      now += 16_000;
      return { items: [{ token: source }], has_more: true, page_token: 'p2' };
    };
    assert.equal((await scan()).coverage, 'pending');
    assert.equal(searches.length, 1);
    assert.equal(posted.length, 0);
    assert.equal(values.has(`feishu-discovery-batch:${batchRef(members[0], 'initial')}`), false);
    assert.equal([...values.keys()].some(key => key.includes(`member:${members[0]}:history:`) && key.endsWith(':covered')), false);
    getSearch = empty;
    searches.length = 0;
    now += day;
    setPlan('after-search-delay');
    await scan();
    assert.equal(searches[0].member, members[1]);
    assert.equal(searches.find(entry => entry.member === members[0]).start_time, initialStart);
  });

  await t.test('后续成员页的旧上传失败不阻塞同一成员较新窗口的资料', async () => {
    reset(10);
    await activate('first');
    const member = members[6];
    const oldKey = `feishu-discovery-material:${batchRef(member, source)}:upload`;
    uploadPost = entry => { if (entry.key === oldKey) throw Error('controlled-old-upload-failure'); };
    getSearch = entry => ({ items: entry.member === member ? [{ token: source }] : [], has_more: false });
    await scan();
    assert.equal(posted.length, 0);
    now += day;
    setPlan('new-window');
    getSearch = entry => ({ items: entry.member === member ? [{ token: anotherSource }] : [], has_more: false });
    await scan();
    assert.equal(posted.length, 1);
    const notice = await receive(posted[0].body.discoveryRef);
    assert.deepEqual(JSON.parse(notice.data.contextRefs).attachment_ids,
      [digest(`feishu-discovery-material:${batchRef(member, anotherSource)}:upload`)]);
  });

  await t.test('候选定稿后才识别预约来源时，未上传的资料不会永久卡住通知批次', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    const ref = batchRef(members[0], 'initial');
    kvSetIfAbsent = key => {
      if (key === `feishu-discovery-batch:${ref}:final`) values.set(`feishu-discovery-crm-source:${digest(source)}`, 'true');
    };
    const result = await scan();
    assert.equal(result.pendingNotificationCount, 0);
    assert.equal(posted.length, 0);
    assert.equal(uploads.length, 0);
    assert.equal(values.get(`feishu-discovery-batch:${ref}:settled`), 'true');
  });

  await t.test('上传结果未知时使用原 Key 和同一正文补交，成员归属与 App 审计凭据保持', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    uploadPost = () => { throw Error('controlled-upload-response-lost'); };
    const first = await scan();
    assert.equal(first.pendingNotificationCount, 1);
    assert.equal(posted.length, 0);
    assert.equal(uploads.length, 1);
    uploadPost = undefined;
    getSearch = empty;
    now += day;
    setPlan('upload-retry');
    await scan();
    assert.equal(uploads.length, 2);
    assert.deepEqual(uploads[1], uploads[0]);
    assert.equal(uploads[0].owner, members[0]);
    assert.equal(posted.length, 1);
    const notice = await receive(posted[0].body.discoveryRef);
    assert.deepEqual(JSON.parse(notice.data.contextRefs).attachment_ids, [digest(uploads[0].key)]);
    now += day;
    setPlan('after-upload');
    await scan();
    assert.equal(uploads.length, 2);
  });

  await t.test('完整搜索后软预算耗尽只推迟通知，下轮沿原批次补交', async () => {
    reset();
    await activate('first');
    getSearch = () => {
      now += 16_000;
      return { items: [{ token: source }], has_more: false };
    };
    const ref = batchRef(members[0], 'initial');
    const initial = await scan();
    assert.equal(initial.discoveredCount, 1);
    assert.equal(initial.pendingNotificationCount, 1);
    assert.equal(posted.length, 0);
    assert.equal(values.has(`feishu-discovery-batch:${ref}:attempt:1`), false);
    getSearch = empty;
    now += day;
    setPlan('after-notification-delay');
    await scan();
    assert.deepEqual(posted, [{ url: callback('first'), body: { discoveryRef: ref } }]);
    assert.equal(await stub.kv.get(`feishu-discovery-batch:${ref}:accepted`), 'true');
  });

  await t.test('通知已登记但软预算随后耗尽，记录未发出并保留原批次', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    const ref = batchRef(members[0], 'initial');
    const key = `feishu-discovery-batch:${ref}`;
    kvSetIfAbsent = name => { if (name === `${key}:attempt:1`) now += 16_000; };
    assert.equal((await scan()).pendingNotificationCount, 1);
    assert.equal(posted.length, 0);
    assert.equal(await stub.kv.get(`${key}:attempt:1:result`), 'not_sent');
    assert.equal(await stub.kv.get(`${key}:accepted`), null);
    kvSetIfAbsent = undefined;
    getSearch = empty;
    now += day;
    setPlan('after-registered-delay');
    await scan();
    assert.deepEqual(posted, [{ url: callback('first'), body: { discoveryRef: ref } }]);
    assert.equal(await stub.kv.get(`${key}:accepted`), 'true');
  });

  await t.test('补交通知耗时后停止后续补偿，未访批次游标保留到下一轮', async () => {
    reset(2);
    await activate('first');
    getSearch = ({ member }) => ({ items: [{ token: member === members[0] ? source : anotherSource }], has_more: false });
    callbackPost = () => { throw Error('fixture-response-lost'); };
    await scan();
    assert.equal(posted.length, 2);
    posted.length = 0;
    getSearch = empty;
    now += day;
    setPlan('slow-recovery');
    callbackPost = () => {
      now += 16_000;
      return new Response(null, { status: 202 });
    };
    assert.equal((await scan()).coverage, 'pending');
    assert.equal(posted.length, 1);
    const delivered = posted[0].body.discoveryRef;
    const remaining = members.map(member => batchRef(member, 'initial')).find(ref => ref !== delivered);
    now += day;
    setPlan('remaining-recovery');
    callbackPost = undefined;
    await scan();
    assert.deepEqual(posted.map(entry => entry.body.discoveryRef), [delivered, remaining]);
    assert.equal(await stub.kv.get(`feishu-discovery-batch:${remaining}:accepted`), 'true');
  });

  await t.test('后续页含无效 token 时整段待补，其他成员照常提交', async () => {
    reset(2);
    await activate('first');
    getSearch = ({ member, page }) => member === members[0]
      ? (page ? { items: [{ token: 'invalid' }], has_more: false } : { items: [{ token: source }], has_more: true, page_token: 'p2' })
      : { items: [{ token: source }], has_more: false };
    const outcome = await scan();
    assert.equal(outcome.coverage, 'pending');
    assert.equal(outcome.discoveredCount, 1);
    assert.equal(values.has(`feishu-discovery-batch:${batchRef(members[0], 'initial')}`), false);
    assert.deepEqual(posted, [{ url: callback('first'), body: { discoveryRef: batchRef(members[1], 'initial') } }]);
  });

  await t.test('丢回包只沿原激活和批次重试，202 后停止；另一激活不能发出同批通知', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    callbackPost = () => { throw Error('fixture-response-lost'); };
    const ref = batchRef(members[0], 'initial');
    assert.equal((await scan()).pendingNotificationCount, 1);
    assert.equal(await stub.kv.get(`feishu-discovery-batch:${ref}:attempt:1:result`), 'unknown');
    now += day;
    setPlan('retry');
    callbackPost = undefined;
    await scan();
    assert.deepEqual(posted, Array.from({ length: 2 }, () => ({ url: callback('first'), body: { discoveryRef: ref } })));
    now += day;
    setPlan('past-accepted');
    await scan();
    assert.equal(posted.length, 2);
    actualActivation = 'another';
    assert.deepEqual(await receive(ref), { type: 'no-op' });
    actualActivation = 'first';
    const message = await receive(ref);
    assert.equal(message.eventKey, ref);
    assert.equal(message.data.recipientMemberId, members[0]);
    assert.equal(message.data.routePath, undefined);
    assert.ok(JSON.parse(message.data.contextRefs).attachment_ids.length > 0);
    await stub.kv.set(`feishu-discovery-crm-source:${digest(source)}`, 'true');
    assert.deepEqual(await receive(ref), { type: 'no-op' });
  });

  await t.test('过期旧桶超出单轮预算不阻塞新桶，晚到原索引仍能收尾', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    callbackPost = () => { throw Error('fixture-response-lost'); };
    await scan();
    const original = batchRef(members[0], 'initial');
    const bucketDay = String(Math.floor(now / day) - 1);
    const dayIndex = 'feishu-discovery-outbox:days';
    // 新旧日分开，看跨轮持久游标是否越过 25 条都已完成的旧批次。
    await stub.kv.set(`${dayIndex}:2`, bucketDay);
    const prefix = `${dayIndex}:${bucketDay}:batches`;
    for (let index = 1; index <= 25; index += 1) {
      const ref = digest(String(index));
      await stub.kv.set(`${prefix}:${index}`, ref);
      await stub.kv.set(`feishu-discovery-batch:${ref}:settled`, 'true');
    }
    callbackPost = undefined;
    now += day;
    setPlan('round-one');
    await scan();
    assert.deepEqual(posted.at(-1), { url: callback('first'), body: { discoveryRef: original } });
    assert.equal(posted.length, 2);
    now += day;
    setPlan('round-two');
    await scan();
    assert.equal(await stub.kv.get(`${prefix}:expiry-cursor`), '26');
    assert.equal(posted.length, 2);
    const delayed = digest('late-on-old-day');
    await stub.kv.set(`${prefix}:26`, delayed);
    await stub.kv.set(`feishu-discovery-batch:${delayed}:settled`, 'true');
    now += day;
    setPlan('round-three');
    await scan();
    assert.equal(await stub.kv.get(`${prefix}:expiry-cursor`), '27');
  });

  await t.test('过期批次读取耗尽软预算时保留当前槽，下一轮先派生待补再推进', async () => {
    reset();
    await activate('first');
    getSearch = () => {
      now += 16_000;
      return { items: [{ token: source }], has_more: false };
    };
    const initialEnd = Date.parse(plan.windowEnd);
    const ref = batchRef(members[0], 'initial');
    const key = `feishu-discovery-batch:${ref}`;
    assert.equal((await scan()).pendingNotificationCount, 1);
    assert.equal(posted.length, 0);
    const bucket = String(Math.floor((initialEnd + 8 * day) / day));
    const cursor = `feishu-discovery-outbox:days:${bucket}:batches:expiry-cursor`;
    getSearch = empty;
    now = initialEnd + 10 * day;
    setPlan('expired-read-delay');
    let delayed = false;
    kvGet = name => {
      if (name === key && !delayed) {
        delayed = true;
        now += 16_000;
      }
    };
    assert.equal((await scan()).coverage, 'pending');
    assert.equal(delayed, true);
    assert.equal(await stub.kv.get(cursor), '1');
    assert.equal(await stub.kv.get(`${key}:settled`), null);
    assert.equal(await stub.kv.get(`${key}:recoverable`), null);
    kvGet = undefined;
    now += day;
    setPlan('expired-read-resume');
    await scan();
    assert.equal(await stub.kv.get(cursor), '2');
    assert.equal(await stub.kv.get(`${key}:settled`), 'true');
    assert.ok(await stub.kv.get(`${key}:recoverable`));
    assert.ok(await stub.kv.get(`feishu-discovery-progress:member:${members[0]}:repairs:${ref}`));
    assert.equal(posted.length, 0);
  });

  await t.test('批次落盘后连接失效，不得认领候选或发消息', async () => {
    reset();
    await activate('first');
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    const ref = batchRef(members[0], 'initial');
    const key = `feishu-discovery-batch:${ref}`;
    canDeliver = () => !values.has(key);
    assert.deepEqual(await scan(), { discoveredCount: 0, pendingNotificationCount: 0, coverage: 'pending' });
    assert.equal(await stub.kv.get(`${key}:final`), null);
    assert.equal(await stub.kv.get(`feishu-discovery-candidate:${batchRef(members[0], source)}`), null);
    assert.ok(await stub.kv.get(`${key}:recoverable`));
    assert.equal(posted.length, 0);
  });

  await t.test('三次标准拒绝可及时补扫，其后明确缺口也不阻塞较新日期', async () => {
    reset();
    await activate('first');
    callbackStatus = 429;
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    await scan();
    const initial = batchRef(members[0], 'initial');
    for (const next of ['rate-two', 'rate-three']) {
      now += day;
      setPlan(next);
      await scan();
    }
    assert.equal(posted.filter(event => event.body.discoveryRef === initial).length, 3);
    assert.ok(await stub.kv.get(`feishu-discovery-batch:${initial}:recoverable`));
    assert.notEqual(await stub.kv.get(`feishu-discovery-candidate:${batchRef(members[0], source)}:after:${initial}`), null);

    reset();
    const baseline = now - day;
    tenantAvailable = false;
    await scan();
    tenantAvailable = true;
    now += 11 * day;
    setPlan('after-outage');
    assert.equal((await scan()).coverage, 'gap');
    assert.equal(searches[0].start_time, new Date(now - 7 * day).toISOString());
    assert.deepEqual(JSON.parse(await stub.kv.get(`feishu-discovery-progress:member:${members[0]}:gap`)),
      { start: baseline, end: now - 7 * day, kind: 'main' });
  });

  await t.test('强停已写退场终态的执行，下一次真实执行入口从持久索引恢复原窗', { timeout: 15_000 }, async () => {
    reset();
    const member = members[0];
    const original = batchRef(member, 'initial');
    const originalKey = `feishu-discovery-batch:${original}`;
    const repairKey = `feishu-discovery-progress:member:${member}:repairs:${original}`;
    const claimKey = `feishu-discovery-candidate:${batchRef(member, source)}`;
    const originalWindow = { start: now - day, end: now, kind: 'main' };
    const dayBucket = `feishu-discovery-outbox:days:${Math.floor(now / day) + 8}:batches`;
    await activate('first');
    callbackStatus = 410;
    getSearch = () => ({ items: [{ token: source }], has_more: false });
    assert.deepEqual(await isolatedScan(repairKey), { terminated: true, exitCode: 1 });
    assert.equal(await stub.kv.get(`${originalKey}:attempt:1:result`), 'rejected');
    assert.equal(await stub.kv.get(`${originalKey}:settled`), null);
    assert.deepEqual(JSON.parse(await stub.kv.get(`${originalKey}:recoverable`)), { member, window: originalWindow });
    assert.equal(await stub.kv.get(repairKey), null);
    assert.equal(await stub.kv.get(`${dayBucket}:1`), original);
    assert.equal(await stub.kv.get(claimKey), original);

    await deactivate('first');
    actualActivation = 'replacement';
    await activate(actualActivation);
    callbackStatus = 202;
    now += day;
    setPlan('restart');
    const restored = batchRef(member, 'restart');
    const restarted = await isolatedScan();
    assert.equal(restarted.terminated, false);
    assert.equal(restarted.data.discoveredCount, 1);
    assert.equal(searches.at(-1).start_time, new Date(originalWindow.start).toISOString());
    assert.equal(searches.at(-1).end_time, new Date(originalWindow.end - 1).toISOString());
    assert.equal(await stub.kv.get(`${originalKey}:settled`), 'true');
    assert.equal(await stub.kv.get(`${claimKey}:after:${original}`), restored);
    assert.equal(JSON.parse(await stub.kv.get(repairKey)).ref, original);
    const history = [...values.entries()].filter(([key]) => /:history:[a-f0-9]{64}:covered$/.test(key))
      .map(([, value]) => JSON.parse(value));
    assert.ok(history.some(({ window }) => window.kind === 'repair' && window.repairRef === original));
    assert.deepEqual(posted, [
      { url: callback('first'), body: { discoveryRef: original } },
      { url: callback('replacement'), body: { discoveryRef: restored } },
    ]);
    assert.deepEqual(await receive(original), { type: 'no-op' });
    assert.equal((await receive(restored)).data.recipientMemberId, member);
    assert.equal((await isolatedScan()).data.discoveredCount, 0);
    assert.equal(posted.length, 2);
  });

  await t.test('换激活时已受理或回包未知均保持原批次认领，不重扫发信', async () => {
    for (const loseResponse of [false, true]) {
      reset();
      await activate('first');
      if (loseResponse) callbackPost = () => { throw new Error('fixture_response_lost'); };
      getSearch = () => ({ items: [{ token: source }], has_more: false });
      const ref = batchRef(members[0], 'initial');
      await scan();
      await deactivate('first');
      actualActivation = 'replacement';
      await activate(actualActivation);
      now += day;
      setPlan('next');
      callbackPost = undefined;
      assert.equal((await scan()).discoveredCount, 0);
      assert.equal(await stub.kv.get(`feishu-discovery-batch:${ref}:recoverable`), null);
      assert.equal(await stub.kv.get(`feishu-discovery-candidate:${batchRef(members[0], source)}`), ref);
      assert.deepEqual(posted, [{ url: callback('first'), body: { discoveryRef: ref } }]);
    }
  });

  await t.test('75 个日期推进后迟到原执行不覆盖最新成员和进度，停机只标实际缺口', async () => {
    reset();
    const initialEnd = now;
    for (let index = 0; index < 75; index += 1) {
      now = initialEnd + index * day;
      setPlan(`round-${index}`);
      assert.notEqual((await scan()).coverage, 'gap');
    }
    const prefix = `feishu-discovery-progress:member:${members[0]}`;
    assert.equal(await stub.kv.get(`${prefix}:gap`), null);
    const mostRecentEnd = now;
    const lastSearches = searches.length;
    setPlan('round-10', initialEnd + 10 * day);
    assert.equal((await scan()).discoveredCount, 0);
    assert.equal(searches.length, lastSearches);
    now += 11 * day;
    setPlan('after-stop');
    assert.equal((await scan()).coverage, 'gap');
    assert.deepEqual(JSON.parse(await stub.kv.get(`${prefix}:gap`)),
      { start: mostRecentEnd, end: now - 7 * day, kind: 'main' });
    assert.equal(searches.at(-1).start_time, new Date(now - 7 * day).toISOString());
  });

  await t.test('主扫描跳过已知缺口和离散覆盖，实际查询之后的候选区间', async () => {
    reset();
    await activate('first');
    await scan();
    const member = members[0];
    const firstEnd = now;
    const gap = { start: firstEnd, end: firstEnd + 2_000, kind: 'main' };
    const covered = { start: gap.end, end: gap.end + 2_000, kind: 'main' };
    const history = `feishu-discovery-progress:member:${member}:history`;
    const gapKey = `${history}:fixture-gap`;
    const rangeKey = `${history}:fixture-covered`;
    await stub.kv.set(`${history}:2`, rangeKey);
    await stub.kv.set(`${history}:3`, gapKey);
    await stub.kv.set(rangeKey, JSON.stringify({ window: covered, state: 'covered', checkedAt: covered.end }));
    await stub.kv.set(gapKey, JSON.stringify({ window: gap, state: 'gap', checkedAt: covered.end + 1_000 }));
    await stub.kv.set(`feishu-discovery-progress:member:${member}:gap`, JSON.stringify(gap));
    now += day;
    setPlan('after-known-gap');
    getSearch = ({ start_time }) => ({ items: Date.parse(start_time) === covered.end ? [{ token: source }] : [], has_more: false });
    const outcome = await scan();
    assert.equal(searches.at(-1).start_time, new Date(covered.end).toISOString());
    assert.deepEqual(outcome, { discoveredCount: 1, pendingNotificationCount: 0, coverage: 'gap' });
    assert.deepEqual(JSON.parse(await stub.kv.get(gapKey)).window, gap);
    const newCoverage = JSON.parse(await stub.kv.get(`${history}:${digest('after-known-gap')}:covered`));
    assert.deepEqual(newCoverage.window, { start: covered.end, end: now, kind: 'main' });
    assert.equal((await receive(batchRef(member, 'after-known-gap'))).data.recipientMemberId, member);
  });

  await t.test('一场智客会议的来源迟到时，混合批次仍只提示本人能同步的其他来源', async () => {
    reset(2);
    await activate('first');
    getSearch = ({ member }) => ({ items: (member === members[0] ? [source] : [source, anotherSource]).map(token => ({ token })), has_more: false });
    await scan();
    assert.equal(posted.length, 2);
    await stub.kv.set(`feishu-discovery-crm-source:${digest(source)}`, 'true');
    assert.deepEqual(await receive(batchRef(members[0], 'initial')), { type: 'no-op' });
    const second = await receive(batchRef(members[1], 'initial'));
    assert.equal(second.data.recipientMemberId, members[1]);
    assert.equal(second.eventKey, batchRef(members[1], 'initial'));
    await stub.kv.set(`feishu-discovery-crm-source:${digest(anotherSource)}`, 'true');
    assert.deepEqual(await receive(batchRef(members[1], 'initial')), { type: 'no-op' });
  });
});
