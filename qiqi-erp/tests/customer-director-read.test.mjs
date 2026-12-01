import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const dependencies = { 'workbench.js': 'readOperatingWorkbench', 'operating-projects.js': 'readOperatingProjects', 'relationships.js': 'readOperatingRelationships', 'director-records.js': 'readDirectorRecords' };
const result = await build({ entryPoints: ['src/server/customer-operations/director-customer.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'controlled-sources', setup(plugin) {
  plugin.onResolve({ filter: /\.\/(workbench|operating-projects|relationships|director-records)\.js$/ }, args => ({ path: args.path.slice(2), namespace: 'source' }));
  plugin.onLoad({ filter: /.*/, namespace: 'source' }, args => ({ contents: `export const ${dependencies[args.path]} = (...args) => globalThis.directorReadTest('${args.path}', ...args);` }));
} }] });
const { readDirectorCustomer } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
afterEach(() => { delete globalThis.directorReadTest; });
const values = () => ({ 'workbench.js': { items: [{ id: 'a1', name: '当前客户' }] }, 'operating-projects.js': { status: 'not-configured' }, 'relationships.js': { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' }, 'director-records.js': { items: [], nextCursor: null, nativeFields: {}, unrecognized: 0 } });
test('CO-DIR-003 单次SF内部四来源并行，同客户身份且完整返回后才交付', async () => {
  const data = values(), calls = [], releases = [];
  globalThis.directorReadTest = async (name, input) => { calls.push({ name, input }); await new Promise(resolve => releases.push(resolve)); return data[name]; };
  const pending = readDirectorCustomer({ recordId: 'a1' });
  assert.equal(calls.length, 4); assert.ok(calls.every(c => c.input === 'a1' || c.input.recordId === 'a1'));
  for (const release of releases) release();
  const page = await pending; assert.equal(page.status, 'ready'); assert.equal(page.customer.id, 'a1'); assert.deepEqual(page.history, data['director-records.js']);
});
test('CO-DIR-003 失权、错客户和未知输入拒绝；不返回部分历史作为完整依据', async () => {
  const data = values(); globalThis.directorReadTest = async name => data[name];
  for (const input of [null, [], { recordId: 'a1', customer: 'a2' }, { recordId: '' }]) await assert.rejects(readDirectorCustomer(input));
  data['workbench.js'].items[0].id = 'a2'; await assert.rejects(readDirectorCustomer({ recordId: 'a1' }), /mismatch/);
  globalThis.directorReadTest = async name => { if (name === 'director-records.js') throw new Error('permission_denied'); return data[name]; };
  await assert.rejects(readDirectorCustomer({ recordId: 'a1' }), /permission_denied/);
});
test('CO-DIR-003 合并响应超预算只提示独立读取，不截断管理历史', async () => {
  const data = values(); data['director-records.js'].items.push({ data: '核'.repeat(70000) });
  globalThis.directorReadTest = async name => data[name];
  assert.deepEqual(await readDirectorCustomer({ recordId: 'a1' }), { status: 'separate-required' });
});
