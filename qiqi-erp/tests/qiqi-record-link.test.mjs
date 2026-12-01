import assert from 'node:assert/strict';
import test from 'node:test';
import { qiqiContractDetailUrl, qiqiProjectDetailUrl } from '../src/app/qiqi-record-link.ts';
import { ERP_WEB_ORIGIN } from '../src/server/erp/environment.ts';

test('企企合同详情链接使用实际单据 ID 并交给 URLSearchParams 编码', () => {
  const url = new URL(qiqiContractDetailUrl({
    objectId: 'T0CS9C642UX000G',
    billTypeId: 'N3EGHL501QD0035',
    clusterId: 'release-db-aws-1',
  }));
  assert.equal(url.origin, ERP_WEB_ORIGIN);
  assert.equal(url.pathname, '/release-db-aws-1/app');
  assert.equal(url.searchParams.get('lang'), 'zh-CN');
  assert.equal(url.searchParams.get('objectType'), 'ArContract');
  assert.equal(url.searchParams.get('objectId'), 'T0CS9C642UX000G');
  assert.equal(url.searchParams.get('billTypeId'), 'N3EGHL501QD0035');
  assert.equal(url.searchParams.has('code'), false);
  assert.equal(url.hash, '#/');
});

test('企企单据链接携带点击时换取的一次性 code', () => {
  const url = new URL(qiqiContractDetailUrl({
    objectId: 'T0CS9C642UX000G', billTypeId: 'N3EGHL501QD0035', code: 'one-time-code',
    clusterId: 'release-db-aws-1',
  }));
  assert.equal(url.searchParams.get('code'), 'one-time-code');
});

test('企企项目详情链接保留项目单据类型', () => {
  const url = new URL(qiqiProjectDetailUrl({
    objectId: 'UDD3VE642AT0043',
    billTypeId: 'project-bill-type',
    clusterId: 'release-db-aws-1',
  }));
  assert.equal(url.origin, ERP_WEB_ORIGIN);
  assert.equal(url.searchParams.get('objectType'), 'Project');
  assert.equal(url.searchParams.get('objectId'), 'UDD3VE642AT0043');
  assert.equal(url.searchParams.get('billTypeId'), 'project-bill-type');
});

test('企企详情链接在无单据类型时仍保留对象定位参数', () => {
  const url = new URL(qiqiContractDetailUrl({
    objectId: 'contract-1', billTypeId: null, clusterId: 'release-db-aws-1',
  }));
  assert.equal(url.searchParams.get('objectType'), 'ArContract');
  assert.equal(url.searchParams.get('objectId'), 'contract-1');
  assert.equal(url.searchParams.has('billTypeId'), false);
});

test('企企详情链接拒绝非法 cluster_id，且域名始终来自 Apps 环境常量', () => {
  assert.throws(() => qiqiContractDetailUrl({
    objectId: 'contract-1', billTypeId: null, clusterId: '../other',
  }), /qiqi_cluster_identity_invalid/);
  const url = new URL(qiqiContractDetailUrl({
    objectId: 'contract-1', billTypeId: null, clusterId: 'tenant-cluster',
  }));
  assert.equal(url.origin, ERP_WEB_ORIGIN);
  assert.equal(url.pathname, '/tenant-cluster/app');
});
