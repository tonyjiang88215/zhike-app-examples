import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/real-build.js';

test('erx-operations 通过真实 App 编译器构建并满足纯 ERX 零依赖与零 CRM 契约', async () => {
  const appRoot = resolve('.');
  const pkg = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies, undefined, '企企 OpenAPI 已收归 app-sdk，应用不应保留本地或第三方 dependencies');

  const tempRoot = await mkdtemp(join(tmpdir(), 'erx-operations-build-'));

  try {
    await cp(appRoot, tempRoot, { recursive: true, verbatimSymlinks: true });
    await mkdir(join(tempRoot, '.zhike'), { recursive: true });
    await writeFile(
      join(tempRoot, '.zhike', 'project.json'),
      JSON.stringify({
        schemaVersion: 1,
        appId: '01J00000000000000000000077',
        appSlug: 'erx-operations',
        organizationId: '01J00000000000000000000001',
        platformEnvironment: 'https://zhike.77hub.com',
      }),
    );

    const result = await buildAppBundle({ projectDirectory: tempRoot });
    const manifest = result.manifest;

    assert.equal(manifest.schemaVersion, 'zhike.app-manifest.v1');

    const pages = manifest.frontendExtensions
      .filter(ext => ext.type === 'page')
      .map(ext => ({
        key: ext.key,
        showInNavigation: ext.showInNavigation ?? true,
        order: ext.order ?? null,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
    assert.deepEqual(pages, [
      { key: 'operating-report', showInNavigation: false, order: null },
      { key: 'operating-workbench', showInNavigation: true, order: 10 },
      { key: 'project-workbench', showInNavigation: true, order: 20 },
    ]);

    assert.equal(
      manifest.frontendExtensions.some(ext => ext.type === 'settings'),
      false,
      '纯 ERX 示例应用保持零配置开箱即用，不暴露无业务价值的 settings 扩展',
    );
    const crmRecordExts = manifest.frontendExtensions.filter(
      ext => ext.type.startsWith('record-') || Array.isArray(ext.objects),
    );
    assert.deepEqual(crmRecordExts, [], '纯 ERX 应用不得注册任何绑定 CRM 对象的记录扩展槽位');

    assert.equal(manifest.agents.length, 3);
    assert.equal(manifest.actions.length, 4);
    assert.equal(
      manifest.serverFunctions.some(fn => fn.key.includes('customer-business-cache')),
      false,
      '不应保留 7 天客户缓存管理 Server Function',
    );
    for (const action of manifest.actions) {
      assert.deepEqual(
        action.aiExposure?.subjectTypes ?? [],
        [],
        `Action ${action.key} 在纯 ERX 下必须使用 workspace 级空 subjectTypes`,
      );
    }

    const clientArtifact = result.artifacts.find(item => item.kind === 'client');
    assert.ok(clientArtifact, '应生成 client.js 产物');
    const clientSource = clientArtifact.bytes.toString('utf8');
    assert.ok(
      !clientSource.includes('ZHIKE_CURRENT_USER_TOKEN'),
      '客户端产物不得泄漏 ZHIKE_CURRENT_USER_TOKEN',
    );
    assert.ok(
      !clientSource.includes('/integrations/token-exchange'),
      '客户端产物不得直接包含服务端换票端点',
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
