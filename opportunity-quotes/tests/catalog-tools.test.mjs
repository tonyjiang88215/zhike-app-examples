import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test('目录AI收到可纠正的校验结果，未知基础设施错误仍向上抛出', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'catalog-tool-'));
  try {
    const outfile = resolve(dir, 'tool.mjs');
    await build({ entryPoints: ['src/app/agents/catalog-assistant/catalog-prepare.tools.ts'], bundle: true, outfile, format: 'esm', platform: 'node', plugins: [{ name: 'storage-boundary', setup(builder) {
      builder.onResolve({ filter: /catalog-storage\.server\.js$/ }, () => ({ path: 'storage', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `export default async request => { if(request.payload.requestKey === 'network') throw new Error('unavailable'); return {catalogError:'数量必须使用十进制字符串'}; };`, loader: 'js' }));
    } }] });
    const { default: tool } = await import(pathToFileURL(outfile).href);
    const result = await tool.execute({ requestKey: 'validation', sourceDescription: '合成输入', changesJson: '[]' });
    assert.deepEqual(JSON.parse(result.data.join('')), { catalogError: '数量必须使用十进制字符串' });
    await assert.rejects(tool.execute({ requestKey: 'network', sourceDescription: '合成输入', changesJson: '[]' }), /unavailable/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
