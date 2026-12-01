import { buildAppBundle } from '@77-zhike/app-sdk/toolchain';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function buildFixture() {
  const root = await mkdtemp(resolve(tmpdir(), 'delivery-bundle-'));
  try {
    await cp('src', resolve(root, 'src'), { recursive: true });
    await cp('package.json', resolve(root, 'package.json'));
    await cp('tsconfig.json', resolve(root, 'tsconfig.json'));
    await symlink(resolve('node_modules'), resolve(root, 'node_modules'), 'dir');
    await mkdir(resolve(root, '.zhike'));
    // 仅临时离线构建身份，不创建真实 App 或租户绑定。
    await writeFile(resolve(root, '.zhike/project.json'), JSON.stringify({ schemaVersion: 1, platformEnvironment: 'http://127.0.0.1:8300', appId: '01M10M2VTTXY1TZGCEP9FAVJN2', organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'presales-delivery-fixture' }));
    const bundle = await buildAppBundle({ projectDirectory: root });
    const modules = {};
    for (const artifact of bundle.artifacts.filter(artifact => artifact.kind !== 'manifest')) {
      const path = resolve(root, `${artifact.kind}.mjs`);
      await writeFile(path, artifact.bytes);
      modules[artifact.kind] = await import(pathToFileURL(path).href);
    }
    return { bundle, modules, dispose: () => rm(root, { recursive: true, force: true }) };
  } catch (error) { await rm(root, { recursive: true, force: true }); throw error; }
}
