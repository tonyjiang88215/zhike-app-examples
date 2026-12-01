import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import test from 'node:test';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/index.js';
import { serializeProjectBinding } from '../../../developer-tools/packages/app-sdk/src/project-binding.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

test('未连接成员的真实预约表单符合公开 UI 合同，连接完成后仍保留原草稿', async t => {
  const root = await mkdtemp(join(tmpdir(), 'feishu-reservation-ui-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../src', import.meta.url), join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'package.json'), await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'junction');
  await mkdir(join(root, '.zhike'));
  await writeFile(join(root, '.zhike/project.json'), serializeProjectBinding({
    schemaVersion: 1, platformEnvironment: 'http://127.0.0.1:8300',
    appId: '01M10M2VTTXY1TZGCEP9FAVJN2', organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'feishu-ui-test',
  }));
  await writeFile(join(root, 'src/app/extensions/settings/extension.tsx'), `
    import React from 'react';
    import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
    import { ReservationForm } from '../../meeting-reservation';
    const draft = { topic: '未授权预约保留草稿', period: '60' as const, customEnd: '' };
    function Booking() { return <ReservationForm record={{ label: '客户', name: '测试客户', accountName: '测试客户' }}
      draft={draft} connectionRequired={true} onBack={() => {}} onConnect={() => {}}
      onUnconfirmed={() => {}} onReserve={async () => {}} />; }
    export default defineFrontendExtension({ key: 'settings', type: 'settings', component: Booking });
  `);
  const bundle = await buildAppBundle({ projectDirectory: root });
  const worker = new Worker(new URL('../../../integration-app-runtime/tests/support/owned-ui-worker.mjs', import.meta.url),
    { env: { ...process.env, NODE_ENV: 'production' } });
  t.after(() => worker.terminate());
  let tree = emptyTree();
  const messages = [];
  const waiters = new Set();
  let protocolError;
  worker.on('message', message => {
    messages.push(message);
    if (message.type === 'ui_patch') {
      try { tree = applyTreePatch(tree, message.patch); } catch (error) { protocolError = error; }
    }
    for (const check of waiters) check();
  });
  function wait(predicate) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { waiters.delete(check); reject(Error('reservation_ui_timeout')); }, 5000);
      function check() {
        const failure = protocolError ?? messages.find(item => item.type === 'error');
        if (failure || predicate()) {
          clearTimeout(timeout); waiters.delete(check);
          if (failure) reject(protocolError ?? Error(failure.error)); else resolve();
        }
      }
      waiters.add(check); check();
    });
  }
  worker.postMessage({ type: 'initialize', requestId: 'init', clientBytes: bundle.artifacts.find(item => item.kind === 'client').bytes });
  await wait(() => messages.some(item => item.type === 'done' && item.requestId === 'init'));
  worker.postMessage({ operation: 'mount', requestId: 'booking', viewId: 'booking', entryKey: 'settings' });
  await wait(() => Object.values(tree.nodes).some(node => node.type === 'UserConnectionButton'));
  // 沿现有双 View 夹具，等表单 effect 提交后读取最新回调，而非抢用首帧。
  await new Promise(resolve => setTimeout(resolve, 50));
  const button = Object.values(tree.nodes).find(node => node.type === 'UserConnectionButton');
  const formBefore = Object.values(tree.nodes).find(node => node.type === 'Form');
  worker.postMessage({ operation: 'event', requestId: 'connected', viewId: 'booking', callbackId: button.props.onConnected.callbackId });
  await wait(() => messages.some(item => item.type === 'event_result' && item.requestId === 'connected')
    && Object.values(tree.nodes).some(node => node.type === 'TextValue' && node.props.text === '创建飞书会议'));
  assert.equal(Object.values(tree.nodes).find(node => node.type === 'UserConnectionButton').props.disabled, true);
  const formAfter = Object.values(tree.nodes).find(node => node.type === 'Form');
  assert.equal(formAfter.id, formBefore.id);
  assert.equal(formAfter.props.formId, formBefore.props.formId);
  assert.equal(formAfter.props.initialValues.topic, '未授权预约保留草稿');
});
