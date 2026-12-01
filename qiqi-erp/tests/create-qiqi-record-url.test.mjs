import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundled = await build({
  entryPoints: ['src/server/functions/create-qiqi-record-url.server.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  plugins: [{
    name: 'qiqi-login-code-fixture',
    setup(builder) {
      builder.onResolve({ filter: /erp-api\.js$/ }, () => ({
        path: 'erp-api',
        namespace: 'qiqi-login-code-fixture',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'qiqi-login-code-fixture' }, () => ({
        contents: `export const getQiqiLoginCodeForCurrentUser = async () => {
          if (globalThis.qiqiRecordUrlFailure) throw new Error(globalThis.qiqiRecordUrlFailure);
          return { code: 'one-time-code', clusterId: 'release-db-aws-1' };
        };`,
      }));
    },
  }],
});

const { default: createQiqiRecordUrl } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
);

test('合同、项目及报销单的最终免登录 URL 都携带一次性 code 和单据类型', async () => {
  const contract = new URL((await createQiqiRecordUrl({
    objectType: 'ArContract',
    objectId: 'contract-1',
    billTypeId: 'contract-type-1',
  })).url);
  const project = new URL((await createQiqiRecordUrl({
    objectType: 'Project',
    objectId: 'project-1',
    billTypeId: 'project-type-1',
  })).url);

  const reimbursement = new URL((await createQiqiRecordUrl({ objectType: 'Reimburse',
    objectId: 'reimbursement-1', billTypeId: 'reimbursement-type-1' })).url);
  for (const url of [contract, project, reimbursement]) {
    assert.equal(url.pathname, '/release-db-aws-1/app');
    assert.equal(url.searchParams.get('code'), 'one-time-code');
    assert.equal(url.searchParams.get('lang'), 'zh-CN');
    assert.equal(url.hash, '#/');
  }
  assert.equal(contract.searchParams.get('objectType'), 'ArContract');
  assert.equal(project.searchParams.get('objectType'), 'Project');
  assert.equal(reimbursement.searchParams.get('objectType'), 'Reimburse');
  assert.equal(reimbursement.searchParams.get('objectId'), 'reimbursement-1');
  assert.equal(reimbursement.searchParams.get('billTypeId'), 'reimbursement-type-1');
});

test('报销单跳转拒绝非法对象/单据身份，个人授权失败不生成管理员链接', async () => {
  await assert.rejects(createQiqiRecordUrl({ objectType: 'User', objectId: 'user-1', billTypeId: null }), /qiqi_record_object_unsupported/);
  await assert.rejects(createQiqiRecordUrl({ objectType: 'Reimburse', objectId: '../doc', billTypeId: null }), /qiqi_record_identity_invalid/);
  await assert.rejects(createQiqiRecordUrl({ objectType: 'Reimburse', objectId: 'doc-1', billTypeId: '../type' }), /qiqi_record_identity_invalid/);
  globalThis.qiqiRecordUrlFailure = 'personnel_mapping_not_configured';
  try {
    await assert.rejects(createQiqiRecordUrl({ objectType: 'Reimburse', objectId: 'doc-1', billTypeId: null }), /personnel_mapping_not_configured/);
  } finally { delete globalThis.qiqiRecordUrlFailure; }
});
