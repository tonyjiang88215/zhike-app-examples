import { createWebhookHandler, kv, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { type EventVerificationConfig } from '../event-protocol.js';
import { eventConfigurationKey } from '../meeting-events.js';
import { getFeishuWorkspace } from '../workspace-connection.js';

type Input = { appId: string; verificationToken: string; encryptKey?: string };

export default async function setup(input: Input): Promise<{ url: string }> {
  await requireWorkspaceAdmin();
  const appId = input.appId.trim();
  const verificationToken = input.verificationToken.trim();
  const encryptKey = input.encryptKey?.trim();
  if (!/^cli_[a-zA-Z0-9]{1,100}$/.test(appId) || verificationToken.length < 8 || verificationToken.length > 256
    || (encryptKey && encryptKey.length > 256)) throw new Error('feishu_event_configuration_invalid');
  const stored = await kv.get(eventConfigurationKey);
  const current: EventVerificationConfig | null = stored ? JSON.parse(stored) : null;
  if (current && current.appId !== appId) throw new Error('feishu_event_configuration_conflict');
  const workspace = await getFeishuWorkspace();
  if (!workspace) throw new Error('feishu_workspace_required');
  if (workspace.appId !== appId || (current && current.tenantKey !== workspace.tenantKey)) {
    throw new Error('feishu_event_configuration_conflict');
  }
  const { tenantKey } = workspace;
  const handler = await createWebhookHandler({ fileName: 'feishu-events' });
  const config: EventVerificationConfig = { appId, tenantKey, verificationToken, ...(encryptKey ? { encryptKey } : {}) };
  if (current) await kv.set(eventConfigurationKey, JSON.stringify(config));
  else if (!await kv.setIfAbsent(eventConfigurationKey, JSON.stringify(config))) throw new Error('feishu_event_configuration_conflict');
  return { url: handler.url };
}
