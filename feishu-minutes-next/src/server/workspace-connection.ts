import { getSetting, getWorkspaceConnection } from '@77-zhike/app-sdk/server';
import { feishuAppIdPattern, feishuTenantKeyPattern, fetchTenantToken, readTenantKey } from './feishu.js';

export const workspaceSettingKey = 'feishu-workspace';
type WorkspaceIdentity = { appId: string; tenantKey: string };

export async function readWorkspaceSetting() {
  const setting = await getSetting(workspaceSettingKey);
  const value = setting.value;
  if (value === null) return { identity: null, revision: setting.revision };
  if (typeof value !== 'object' || Array.isArray(value) || typeof value.appId !== 'string'
    || !feishuAppIdPattern.test(value.appId) || typeof value.tenantKey !== 'string'
    || !feishuTenantKeyPattern.test(value.tenantKey)) throw new Error('feishu_workspace_invalid');
  return { identity: { appId: value.appId, tenantKey: value.tenantKey }, revision: setting.revision };
}

export async function connectFeishuWorkspace(appId: string, expected?: WorkspaceIdentity) {
  if (expected && expected.appId !== appId) throw new Error('feishu_workspace_changed');
  if (expected && (typeof expected.tenantKey !== 'string' || !feishuTenantKeyPattern.test(expected.tenantKey))) {
    throw new Error('feishu_workspace_invalid');
  }
  const connection = getWorkspaceConnection();
  if (connection.type !== 'secret') throw new Error('feishu_workspace_secret_required');
  const accessToken = await fetchTenantToken(appId, connection.value);
  // 飞书自建应用的租户由 App ID 固定，换票成功后可沿用已确认的归属。
  const tenantKey = expected?.tenantKey ?? await readTenantKey(accessToken);
  return { appId, tenantKey, accessToken };
}

export async function getFeishuWorkspace() {
  const { identity } = await readWorkspaceSetting();
  return identity && connectFeishuWorkspace(identity.appId, identity);
}
