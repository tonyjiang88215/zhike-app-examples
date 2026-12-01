import { getCurrentUser, getSetting, getUserConnection } from '@77-zhike/app-sdk/server';
import { requiresPersonalConnection } from '../../personal-connection-errors.js';
import { hash, loadTarget, type Target } from '../crm.js';
import { feishuOpenIdPattern, sendConnectionCard } from '../feishu.js';
import { findMemberLink } from '../member-links.js';
import { connectionPageLocationKey, personalConnectionPage, type ConnectionPageLocation } from '../connection-page.js';
import { getFeishuWorkspace, readWorkspaceSetting } from '../workspace-connection.js';

type PageLinks = { url: string; mobileUrl: string };
type Result = { kind: 'connected' } | { kind: 'waiting' | 'sent'; links: PageLinks | null; canSend: boolean };

export default async function connectPersonalMinutes(input: Target & { send: boolean }): Promise<Result> {
  await loadTarget(input);
  const member = getCurrentUser().workspaceMemberId;
  try {
    if (getUserConnection().ownedBy.id !== member) throw new Error('user_connection_unavailable');
    return { kind: 'connected' };
  } catch (error) {
    if (!(error instanceof Error) || !requiresPersonalConnection(error.message)) throw error;
  }

  const [location, { identity }] = await Promise.all([getSetting(connectionPageLocationKey), readWorkspaceSetting()]);
  let links: PageLinks | null = null;
  if (location.value) {
    try {
      const page = location.value as ConnectionPageLocation;
      links = { url: personalConnectionPage(page, 'web'), mobileUrl: personalConnectionPage(page, 'h5') };
    }
    catch { /* 历史站点配置失效时仍提示标准连接入口。 */ }
  }
  if (!links || !identity) return { kind: 'waiting', links, canSend: false };
  const openId = await findMemberLink(member, identity.tenantKey).catch(() => null);
  if (!openId || !feishuOpenIdPattern.test(openId)) return { kind: 'waiting', links, canSend: false };
  if (input.send !== true) return { kind: 'waiting', links, canSend: true };

  const workspace = await getFeishuWorkspace();
  if (!workspace || workspace.appId !== identity.appId || workspace.tenantKey !== identity.tenantKey) {
    return { kind: 'waiting', links, canSend: false };
  }
  const slot = Math.floor(Date.now() / (30 * 60_000));
  const key = await hash(JSON.stringify([member, openId, links.url, slot]));
  await sendConnectionCard(workspace.accessToken, openId, links.url, key.slice(0, 48));
  return { kind: 'sent', links, canSend: true };
}
