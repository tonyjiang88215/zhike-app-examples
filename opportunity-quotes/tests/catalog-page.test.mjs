import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRendererEnvironment } from '../../../integration-app-runtime/src/client-ui/renderer.js';
const runtimeRequire = createRequire(new URL('../../../integration-app-runtime/package.json', import.meta.url));
const React = runtimeRequire('react');
const directory = await mkdtemp(resolve(tmpdir(), 'catalog-page-hook-'));
let useCatalogPage;
try {
  const outfile = resolve(directory, 'hook.mjs');
  await build({ entryPoints: ['src/app/useCatalogPage.ts'], bundle: true, format: 'esm', platform: 'node', outfile,
    plugins: [{ name: 'public-rpc-fixture', setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: runtimeRequire.resolve('react'), external: true }));
      builder.onResolve({ filter: /catalogRpc\.js$/ }, () => ({ path: 'rpc', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const catalogRpc=(...args)=>globalThis.__catalogPageRpcFixture(...args);' }));
    } }] });
  ({ useCatalogPage } = await import(pathToFileURL(outfile).href));
} finally { await rm(directory, { recursive: true, force: true }); }
function setup(t, request) {
  globalThis.__catalogPageRpcFixture = request;
  const renderer = createRendererEnvironment(() => {}); let current;
  function Probe() { current = useCatalogPage(); return React.createElement('span', null, current.page.number); }
  renderer.mount('catalog', React.createElement(Probe));
  t.after(() => { renderer.unmount('catalog'); delete globalThis.__catalogPageRpcFixture; });
  const begin = (...args) => { let promise; renderer.flush(() => { promise = current.read(...args); }); return promise.finally(async () => { await new Promise(setImmediate); renderer.update('catalog', React.createElement(Probe)); }); };
  return { get current() { return current; }, begin };
}
const page = (id, cursor = null) => ({ items: [{ recordId: id }], nextCursor: cursor });
test('服务器页只使用已取得游标，换查询范围重置，失败保留原页和游标', async t => {
  const calls = []; let failing = false;
  const f = setup(t, async (action, args) => { assert.equal(action, 'page'); calls.push(args); if (failing) throw Error('network'); return page(args.cursor ? 'second' : 'first', args.cursor ? null : 'cursor-2'); });
  await f.begin('接口', 'active'); const firstKey = f.current.page.key;
  await f.begin('接口', 'active', 2); assert.equal(calls.at(-1).cursor, 'cursor-2'); assert.equal(f.current.page.number, 2);
  failing = true; await assert.rejects(f.begin('新条件', 'disabled'), /network/);
  assert.equal(f.current.page.query, '接口'); assert.equal(f.current.page.number, 2);
  failing = false; await f.begin('接口', 'active', 1); assert.equal(f.current.page.key, firstKey);
  await f.begin('新条件', 'disabled'); assert.notEqual(f.current.page.key, firstKey); assert.equal(calls.at(-1).cursor, undefined);
  await assert.rejects(f.begin('另一条件', 'active', 2), /尚未读取/);
});
test('旧查询迟到不能覆盖较新的范围，也不能污染下一页游标', async t => {
  const pending = [];
  const f = setup(t, (_action, args) => new Promise(resolve => pending.push({ args, resolve })));
  const old = f.begin('旧范围'), fresh = f.begin('新范围');
  pending[1].resolve(page('new', 'new-cursor')); await fresh;
  pending[0].resolve(page('old', 'old-cursor')); await old;
  assert.equal(f.current.page.query, '新范围'); assert.equal(f.current.page.items[0].recordId, 'new');
  const next = f.begin('新范围', 'active', 2); assert.equal(pending[2].args.cursor, 'new-cursor');
  pending[2].resolve(page('new-next')); await next; assert.equal(f.current.page.number, 2);
});
