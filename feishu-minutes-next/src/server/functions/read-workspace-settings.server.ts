import { getSetting, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';
import { installationRequest } from '../crm.js';
import { feishuOpenIdPattern } from '../feishu.js';
import { listMemberLinks, listWorkspaceMembers } from '../member-links.js';
import { connectionPageLocationKey, personalConnectionPage, type ConnectionPageLocation } from '../connection-page.js';
import { readWorkspaceSetting } from '../workspace-connection.js';

export default async function readWorkspaceSettings(input: { connectionPageLocation?: ConnectionPageLocation }) {
  await requireWorkspaceAdmin();
  if (input.connectionPageLocation) {
    const { appId, workspaceId, productOrigin } = input.connectionPageLocation;
    personalConnectionPage({ appId, workspaceId, productOrigin }, 'web');
    const stored = await getSetting(connectionPageLocationKey);
    const location = stored.value as ConnectionPageLocation | null;
    if (location?.appId !== appId || location.workspaceId !== workspaceId || location.productOrigin !== productOrigin) {
      const current = await installationRequest<{ workspaceId: string }>('/self');
      if (current.workspaceId !== workspaceId) throw new Error('feishu_authorization_entry_invalid');
      await setSetting(connectionPageLocationKey, { appId, workspaceId, productOrigin }, { expectedRevision: stored.revision });
    }
  }
  const { identity } = await readWorkspaceSetting();
  if (!identity) return { configured: false, members: [] };
  const [members, links] = await Promise.all([listWorkspaceMembers(), listMemberLinks(identity.tenantKey)]);
  const linked = new Map(links.filter(link => feishuOpenIdPattern.test(link.externalId)).map(link => [link.localId, link.externalId]));
  return {
    configured: true,
    members: members.map(({ id, displayName }) => ({ id, displayName, openId: linked.get(id) ?? null })),
  };
}
