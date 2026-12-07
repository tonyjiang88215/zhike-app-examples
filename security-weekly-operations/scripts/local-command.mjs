import { spawnSync } from 'node:child_process';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const app = resolve(import.meta.dirname, '..');
const phase = process.argv[2];
const sdkCli = resolve(app, 'node_modules/@77-zhike/app-sdk/src/bin.js');
const commands = {
  build: [sdkCli, 'build'],
  validate: [sdkCli, 'validate'],
};
const args = commands[phase];
if (!Array.isArray(args)) throw new Error('仅支持本地 build 或 validate');

const bindingPath = resolve(app, '.zhike/project.json');
const localBinding = JSON.stringify({
  schemaVersion: 1,
  appId: '00000000000000000000000001',
  organizationId: '00000000000000000000000002',
  appSlug: 'security-weekly-operations',
  platformEnvironment: 'https://local-build.invalid',
}) + '\n';

let temporary = false;
try {
  await mkdir(resolve(app, '.zhike'), { recursive: true });
  try {
    // SDK 本地编译要求绑定文件。这里只提供离线占位，请求无法到达真实 Developer Console。
    await writeFile(bindingPath, localBinding, { flag: 'wx' });
    temporary = true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const result = spawnSync(process.execPath, args, { cwd: app, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (temporary && await readFile(bindingPath, 'utf8').catch(() => null) === localBinding) {
    await unlink(bindingPath);
  }
}
