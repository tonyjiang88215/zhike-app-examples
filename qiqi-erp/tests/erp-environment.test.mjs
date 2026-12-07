import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  ERP_API_ORIGIN,
  ERP_ENVIRONMENT_KEY,
  ERP_IDENTITY_URL,
  ERP_WEB_ORIGIN,
} from '../src/server/erp/environment.ts';

const SRC = 'src';
const CONTRACT_FILE = 'src/server/erp/environment.ts';
// src/ 里唯二允许出现绝对主机名的文件（企企侧 + 智客侧）。换环境/换域名时只改这两个。
const CONTRACT_FILES = [CONTRACT_FILE, 'src/server/platform-endpoints.ts'];
const ABSOLUTE_HOST = /https?:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

function sourceFiles(directory, found = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) sourceFiles(path, found);
    else if (/\.tsx?$/.test(entry.name)) found.push(path);
  }
  return found;
}

function contractRelative(file) {
  return relative(SRC, file);
}

test('任何绝对主机名都只能出现在两个契约文件里，代码里不得再写死', () => {
  // 这条守卫替代"人工 grep 有没有改全"：换环境/换域名时漏改任何一个字面量都会在这里失败。
  // 覆盖企企侧（e7link.com）与智客侧（77hub.com），两者都由契约文件统一管理。
  const offenders = sourceFiles(SRC)
    .filter(file => !CONTRACT_FILES.includes(file))
    .flatMap(file => (readFileSync(file, 'utf8').match(ABSOLUTE_HOST) ?? []).map(host => `${relative(SRC, file)}: ${host}`));
  assert.deepEqual(offenders, [], `这些文件仍写死了绝对主机名，应改为从契约文件 import：\n${offenders.join('\n')}`);
});

test('WebHookDef 不再走 baseapp：代码里不得再出现 baseapp 主机或旧的订阅管理常量', () => {
  // 2026-09-16 企企把 WebHookDef 从 baseapp 服务迁到 OpenAPI 标准对象接口（objectType: 'WebHookDef'）。
  // 只匹配"真的在用"（主机名或常量名），允许注释里保留迁移历史；契约文件自身记录历史，跳过。
  const offenders = sourceFiles(SRC)
    .filter(file => relative(SRC, file) !== relative(SRC, CONTRACT_FILE))
    .filter(file => /baseapp\.|ERP_WEBHOOK_MANAGEMENT_URL/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, [], `这些文件仍引用 baseapp 主机 / ERP_WEBHOOK_MANAGEMENT_URL：\n${offenders.join('\n')}`);
});

test('诊断日志只能用 warn/error：log/info 在 webhook 与生命周期链路里查不到', () => {
  // 平台只落库 warn 与 error。此前 32 处诊断都用 console.log，导致
  // （a）dev 实时流断开后什么都看不到；（b）webhook / lifecycle 链路的日志两条通道都取不到 ——
  // 客户同步失败就是因为这个"看不见"而多绕了几轮。
  const offenders = sourceFiles(SRC)
    .flatMap(file => (readFileSync(file, 'utf8').match(/console\.(log|info)\s*\(/g) ?? [])
      .map(() => relative(SRC, file)));
  assert.deepEqual(offenders, [], `这些文件使用了不落库的日志级别，请改用 console.warn / console.error：\n${offenders.join('\n')}`);
});

test('四个常量描述同一个联调环境，且彼此一致', () => {
  const environment = ERP_ENVIRONMENT_KEY;
  assert.match(environment, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  // 主机名构词规则：<env>-<service>.e7link.com，即 environment key 就是主机前缀。
  if (environment === 'configure-before-install') {
    for (const address of [ERP_API_ORIGIN, ERP_IDENTITY_URL, ERP_WEB_ORIGIN]) {
      assert.equal(new URL(address).hostname.endsWith('.invalid'), true);
    }
  } else if (environment === 'production') {
    assert.equal(ERP_API_ORIGIN, 'https://ai-gateway.77hub.com');
    assert.equal(ERP_IDENTITY_URL, 'https://idps.77hub.com/idps/userinfo');
    assert.equal(ERP_WEB_ORIGIN, 'https://app2.77hub.com');
  } else {
    assert.equal(ERP_API_ORIGIN, `https://${environment}-openapi.e7link.com`);
    assert.equal(ERP_IDENTITY_URL, `https://${environment}-idps.e7link.com/idps/userinfo`);
  }
});

test('地址一律 https：平台出口层只对 https 无条件放行', () => {
  // 改成 http:// 会被平台出口层以 403 runtime_egress_origin_denied 拦掉，
  // 因为 http origin 需要宿主部署的白名单（App 自己声明不了）。见 environment.ts 顶部注释。
  for (const [name, value] of Object.entries({ ERP_API_ORIGIN, ERP_IDENTITY_URL, ERP_WEB_ORIGIN })) {
    assert.equal(new URL(value).protocol, 'https:', `${name} 必须是 https`);
  }
});

test('模板默认不指向真实环境；标准源联调地址必须与环境键一致', () => {
  if (ERP_ENVIRONMENT_KEY === 'configure-before-install') {
    assert.equal(new URL(ERP_API_ORIGIN).hostname.endsWith('.invalid'), true);
    return;
  }
  if (ERP_ENVIRONMENT_KEY === 'production') {
    assert.equal(ERP_API_ORIGIN, 'https://ai-gateway.77hub.com');
    assert.equal(ERP_IDENTITY_URL, 'https://idps.77hub.com/idps/userinfo');
  } else {
    assert.equal(ERP_API_ORIGIN, `https://${ERP_ENVIRONMENT_KEY}-openapi.e7link.com`);
    assert.equal(ERP_IDENTITY_URL, `https://${ERP_ENVIRONMENT_KEY}-idps.e7link.com/idps/userinfo`);
  }
});
