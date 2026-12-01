import type { ConnectionAddedParams } from '@77-zhike/app-sdk/server';
import { readIdentity } from '../../server/feishu.js';
import { bindMember } from '../../server/member-links.js';
import { readWorkspaceSetting } from '../../server/workspace-connection.js';

export default async function connectionAdded({ connection }: ConnectionAddedParams) {
  if (!('ownedBy' in connection)) return;
  const identity = await readIdentity(connection.accessToken);
  const { identity: workspace } = await readWorkspaceSetting();
  if (workspace && workspace.tenantKey !== identity.tenantKey) throw new Error('feishu_workspace_changed');
  await bindMember(connection.ownedBy.id, identity);
}
