import { kv } from '@77-zhike/app-sdk/server';

export type NotificationRoute = { activationId: string; callbackUrl: string };
const prefix = 'feishu-minutes-discovered:route';
const activationPattern = /^[A-Za-z0-9_-]{1,26}$/;
const revokedKey = (activationId: string) => `${prefix}:revoked:${activationId}`;
const successorKey = (activationId: string) => `${prefix}:successor:${activationId}`;

export async function postDiscoveryNotification(url: string, discoveryRef?: string) {
  const response = await fetch(url, {
    // 回调经公网网关时，要留出平台持久化入站再返回受理结果的时间。
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(discoveryRef ? { discoveryRef } : {}),
  });
  if (response.status === 410 || response.status === 429) {
    const expected = response.status === 410 ? 'callback_inactive' : 'callback_rate_limited';
    const result = await response.json().catch(() => null);
    return result?.code === expected ? response.status : null;
  }
  await response.body?.cancel().catch(() => undefined);
  return response.status;
}

async function latest() {
  let stored = await kv.get(prefix);
  while (stored) {
    const route: NotificationRoute = JSON.parse(stored);
    stored = await kv.get(successorKey(route.activationId));
    if (!stored) return route;
  }
  return null;
}

export const discoveryNotificationRoute = {
  async activate(activationId: string, callbackUrl: string) {
    const url = new URL(callbackUrl);
    const path = /^\/api\/workflow-trigger-callbacks\/([A-Za-z0-9_-]{1,26})\/[A-Za-z0-9_.-]{1,256}$/.exec(url.pathname);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || path?.[1] !== activationId
      || await kv.get(revokedKey(activationId))) throw new Error('feishu_discovery_callback_invalid');
    const route = JSON.stringify({ activationId, callbackUrl });
    if (await kv.setIfAbsent(prefix, route)) return { subscriptionRef: activationId };
    const current = await latest();
    if (!current) throw new Error('feishu_discovery_callback_invalid');
    if (current.activationId === activationId) {
      if (current.callbackUrl !== callbackUrl) throw new Error('feishu_discovery_callback_invalid');
      return { subscriptionRef: activationId };
    }
    if (!await kv.get(revokedKey(current.activationId))) {
      const inactive = new URL(current.callbackUrl).origin === url.origin
        && await postDiscoveryNotification(current.callbackUrl).then(status => status === 410, () => false);
      if (!inactive) throw new Error('feishu_discovery_notification_already_active');
    }
    const successor = successorKey(current.activationId);
    if (!await kv.setIfAbsent(successor, route) && await kv.get(successor) !== route) {
      throw new Error('feishu_discovery_notification_already_active');
    }
    await kv.setIfAbsent(revokedKey(current.activationId), 'true');
    return { subscriptionRef: activationId };
  },
  async deactivate(activationId: string) {
    if (!activationPattern.test(activationId)) throw new Error('feishu_discovery_callback_invalid');
    await kv.setIfAbsent(revokedKey(activationId), 'true');
  },
  async current() {
    const route = await latest();
    return route && !await kv.get(revokedKey(route.activationId)) ? route : null;
  },
};
