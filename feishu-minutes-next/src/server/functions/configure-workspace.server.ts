import { kv, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';
import type { EventVerificationConfig } from '../event-protocol.js';
import { feishuAppIdPattern } from '../feishu.js';
import { eventConfigurationKey } from '../meeting-events.js';
import { connectFeishuWorkspace, readWorkspaceSetting, workspaceSettingKey } from '../workspace-connection.js';

export default async function configureWorkspace(input: { appId?: string }) {
  await requireWorkspaceAdmin();
  const { identity, revision } = await readWorkspaceSetting();
  if (input.appId === undefined) return { appId: identity?.appId ?? '' };
  const appId = input.appId.trim();
  if (!feishuAppIdPattern.test(appId)) throw new Error('feishu_workspace_invalid');
  const storedEvent = await kv.get(eventConfigurationKey);
  const eventConfig: EventVerificationConfig | null = storedEvent ? JSON.parse(storedEvent) : null;
  const eventIdentity = eventConfig ? { appId: eventConfig.appId, tenantKey: eventConfig.tenantKey } : undefined;
  const knownIdentity = identity ?? (eventIdentity?.appId === appId ? eventIdentity : undefined);
  const verified = await connectFeishuWorkspace(appId, knownIdentity);
  if (!identity) {
    if (eventIdentity && verified.tenantKey !== eventIdentity.tenantKey) throw new Error('feishu_workspace_changed');
    await setSetting(workspaceSettingKey, { appId, tenantKey: verified.tenantKey }, { expectedRevision: revision });
  }
  return { appId };
}
