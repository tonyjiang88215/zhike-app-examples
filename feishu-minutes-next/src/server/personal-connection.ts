import { getCurrentUser, getUserConnection } from '@77-zhike/app-sdk/server';
import { readIdentity } from './feishu.js';
import { findMemberLink } from './member-links.js';
import { readWorkspaceSetting } from './workspace-connection.js';

export async function readPersonalFeishuConnection() {
  const member = getCurrentUser().workspaceMemberId;
  const connection = getUserConnection();
  if (connection.ownedBy.id !== member) throw new Error('user_connection_unavailable');
  const [identity, { identity: workspace }] = await Promise.all([
    readIdentity(connection.accessToken),
    readWorkspaceSetting(),
  ]);
  if (workspace) {
    if (identity.tenantKey !== workspace.tenantKey) throw new Error('feishu_workspace_changed');
    if (await findMemberLink(member, identity.tenantKey) !== identity.openId) {
      throw new Error('feishu_member_link_required');
    }
  }
  return { member, connection, identity, workspace };
}
