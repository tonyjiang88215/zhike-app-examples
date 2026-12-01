import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['src/app/qiqi-record-link-ui.tsx'], bundle: true,
  jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } },
  write: false, platform: 'node', format: 'esm', plugins: [{ name: 'navigation-ports', setup(builder) {
    builder.onResolve({ filter: /^(react|@77-zhike\/app-sdk\/(client|ui))$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    builder.onResolve({ filter: /create-qiqi-record-url\.server$/ }, () => ({ path: 'url', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents:
      args.path === 'react' ? 'export default {};' : args.path.endsWith('/ui')
        ? 'export const Button = () => null, Stack = () => null, TextBlock = () => null;'
        : args.path === 'url' ? 'export default input => globalThis.qiqiNavigationTest.create(input);'
          : 'export const confirm = input => globalThis.qiqiNavigationTest.confirm(input); export const openExternalUrl = url => globalThis.qiqiNavigationTest.open(url);' }));
  } }] });
const { openQiqiRecord } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const input = { objectType: 'Reimburse', objectId: 'document-1', billTypeId: 'type-1', label: 'EX001' };

test('报销单先等待 code，随后直接使用返回 URL 打开新页签', async () => {
  const events = [];
  let complete;
  const url = 'https://erp.example/cluster/app?code=fresh-code&objectType=Reimburse#/';
  globalThis.qiqiNavigationTest = {
    create: args => { events.push(['create', args]); return new Promise(resolve => { complete = resolve; }); },
    confirm: async () => { throw new Error('不应要求二次确认'); },
    open: async target => { events.push(['open', target]); },
  };
  try {
    const pending = openQiqiRecord(input);
    assert.deepEqual(events, [['create', { objectType: 'Reimburse', objectId: 'document-1', billTypeId: 'type-1' }]]);
    complete({ url }); await pending;
    assert.equal(events.length, 2);
    assert.deepEqual(events[1], ['open', url]);
  } finally { delete globalThis.qiqiNavigationTest; }
});

test('项目直接导航；code 失败不打开页面或回退管理员链接', async () => {
  let opened = 0;
  globalThis.qiqiNavigationTest = { create: async () => ({ url: 'https://erp.example' }),
    confirm: async () => { throw new Error('不应要求二次确认'); }, open: async () => { opened++; } };
  try {
    await openQiqiRecord({ ...input, objectType: 'Project' });
    assert.equal(opened, 1);
    globalThis.qiqiNavigationTest.create = async () => { throw new Error('qiqi_login_code_failed'); };
    await assert.rejects(openQiqiRecord(input), /qiqi_login_code_failed/);
    assert.equal(opened, 1);
  } finally { delete globalThis.qiqiNavigationTest; }
});
