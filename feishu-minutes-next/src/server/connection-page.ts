const allowedHosts = new Set([
  'dev-crm.77hub.com', 'test-crm.77hub.com', 'crm.77hub.com',
  'dev-app-clm.77hub.com', 'test-app-clm.77hub.com', 'app-clm.77hub.com',
]);

export type ConnectionPageLocation = { appId: string; workspaceId: string; productOrigin: string };
export const connectionPageLocationKey = 'feishu-authorization-location';

export function personalConnectionPage({ appId, workspaceId, productOrigin }: ConnectionPageLocation, surface: 'web' | 'h5') {
  const origin = new URL(productOrigin);
  const publicId = /^[0-9A-HJKMNP-TV-Z]{26}$/;
  if (origin.protocol !== 'https:' || origin.origin !== productOrigin || origin.port || !allowedHosts.has(origin.hostname)
    || !publicId.test(appId) || !publicId.test(workspaceId)) {
    throw new Error('feishu_authorization_entry_invalid');
  }
  const page = new URL(`/${surface}/settings/apps/${appId}`, origin);
  page.search = new URLSearchParams({ scope: 'user', workspace: workspaceId }).toString();
  return page.href;
}
