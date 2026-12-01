import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { buildFixture } from '../tests/helpers/bundle.mjs';

const output = resolve('.preview');
await mkdir(output, { recursive: true });
const fixture = await buildFixture();
try {
  await writeFile(resolve(output, 'client.mjs'), fixture.bundle.artifacts.find(item => item.kind === 'client').bytes);
  const options = { bundle: true, format: 'esm', platform: 'browser', nodePaths: [resolve('node_modules')], define: { 'process.env.NODE_ENV': '"production"' }, minify: true };
  await build({ ...options, entryPoints: ['scripts/preview-worker.js'], outfile: resolve(output, 'worker.js'), alias: { 'quote-client': resolve(output, 'client.mjs') } });
  await build({ ...options, entryPoints: ['scripts/preview-host.tsx'], outfile: resolve(output, 'host.js'), jsx: 'automatic', jsxImportSource: 'react', tsconfigRaw: { compilerOptions: { jsx: 'react-jsx', jsxImportSource: 'react' } }, alias: { react: resolve('node_modules/react'), 'react-dom': resolve('node_modules/react-dom'), '@zhike/integration-app-runtime-reference/client-ui': resolve('../../integration-app-runtime/src/client-ui/index.js') } });
  await cp('../../front/packages/theme/themes/savior.css', resolve(output, 'theme.css'));
  await writeFile(resolve(output, 'index.html'), '<!doctype html><html lang="zh-CN" data-theme="savior"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>报价 App · 本地 Bundle 验证</title><link rel="stylesheet" href="/theme.css"><style>body{margin:0;background:var(--background);color:var(--foreground);font:14px/1.6 var(--font-sans)}</style></head><body><div id="preview"></div><script type="module" src="/host.js"></script></body></html>');
  console.log(`实际 SDK Bundle ${fixture.bundle.size} bytes；页面 + Worker Guest + 宿主 NativeDOMAdapter。离线预览未连接平台；保存需在真实安装的 App 中执行。`);
} finally { await fixture.dispose(); }
if (!process.argv.includes('--build-only')) {
const members = new Map([['/', ['index.html', 'text/html']], ['/theme.css', ['theme.css', 'text/css']], ['/host.js', ['host.js', 'text/javascript']], ['/worker.js', ['worker.js', 'text/javascript']]]);
const server = createServer(async (request, response) => {
  const member = members.get(request.url?.split('?')[0]);
  if (!member) { response.writeHead(404); response.end('Not found'); return; }
  try { const bytes = await readFile(resolve(output, member[0])); response.writeHead(200, { 'Content-Type': `${member[1]}; charset=utf-8`, 'Cache-Control': 'no-store' }); response.end(bytes); }
  catch { response.writeHead(500); response.end('Preview unavailable'); }
});
server.listen(8775, '127.0.0.1', () => console.log('预览入口：http://127.0.0.1:8775/'));
}
