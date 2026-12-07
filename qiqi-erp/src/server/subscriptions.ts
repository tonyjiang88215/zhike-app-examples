import { kv } from '@77-zhike/app-sdk/server';
import { connectionContext } from './erp-context.js';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE, type ErpExternalIdentity } from './erp/external-identity.js';
import { OpenApiDataError, zhike } from './zhike-api.js';
export const ERP_STATE = 'qiqi:customer-subscription:v1';
export const SYNC_ENABLED = 'sync:enabled';
type State = { tenant: string; callbackUrl: string; verifyToken: string; subscriptionId?: string; deleteSubscribed?: boolean };
export const ZHIKE_SUBSCRIPTIONS = [
  ['record.created', 'accounts'],
  ['record.updated', 'accounts'],
  ['record.created', 'contacts'],
  ['record.updated', 'contacts'],
  ['record.deleted', 'contacts'],
] as const;
type PlatformSubscription = {
  eventType?: unknown;
  filter?: { field?: unknown; operator?: unknown; value?: unknown } | null;
};
type PlatformWebhook = { id: string; targetUrl?: unknown; subscriptions: PlatformSubscription[] };
export type SyncStatus = {
  state: 'enabled' | 'disabled' | 'degraded';
  enabled: boolean;
  message: string;
};

/**
 * 企企侧的 Webhook 订阅（WebHookDef）统一走 AI Gateway `/erx/api/v1` 标准对象与 GraphQL 查询，
 * 鉴权沿用 Connection 的 OAuth token（不再使用 `Tenant-Id` 头，也不再需要单独的 baseapp 主机）。
 *
 * 对象字段沿用它原来的模型：`callbackUrl`、`verifyToken`、`encryptKey`、子表 `webHookDefEvents[].eventDefId`。
 * 事件定义沿用原值：create=…101、update=…102、delete=…103。
 * 子表按"新增合并"，重复追加同一事件会命中唯一约束 —— 见 `appendWebhookDefEvent` 的幂等处理。
 *
 * **`headers` 是必需字段，不能省。** 它决定 ERP 推送时附带哪些 HTTP 头；入站回调
 * （`server/erp-webhook.ts`）要求 `Tenant-Id` 头等于当前租户，并且把
 * `JSON.stringify({'Tenant-Id': tenant})` 一起算进 SHA-1 签名。少了它，推送会被判
 * `erp_webhook_tenant_invalid` / `erp_webhook_signature_invalid`。
 *
 * **三个外部身份字段（`externalSystemCode` / `externalObjectType` / `externalObjectId`）也是必填。**
 * 企企开发确认：WebHookDef 不是映射关系，取值固定即可，但 ERP 对
 * **`(externalObjectType, externalObjectId)` 有唯一约束** —— 见 `webhookDefIdentity()`：
 * `externalObjectId` = `工作区 ID + 用途`，这样既能区分工作区、也能在同一工作区下并存多个不同用途的 webhook。
 */
const WEBHOOK_DEF = 'WebHookDef';
const EVENT_CREATE = 'BHL4G361P930101';
const EVENT_UPDATE = 'BHL4G361P930102';
const EVENT_DELETE = 'BHL4G361P930103';
const DEF_FIELDS = ['id', 'callbackUrl', 'verifyToken', 'encryptKey', 'headers',
  'externalSystemCode', 'externalObjectType', 'externalObjectId'];
type WebhookDefRow = {
  id: string; callbackUrl?: unknown; verifyToken?: unknown; encryptKey?: unknown; headers?: unknown;
  externalSystemCode?: unknown; externalObjectType?: unknown; externalObjectId?: unknown;
};

/** 入站回调按这个头识别租户，必须与 `erp-webhook.ts` 的期望完全一致。 */
export function deliveryHeaders(tenant: string) {
  return { 'Tenant-Id': tenant };
}

/**
 * 订阅用途。**一个用途 = 一个外部身份 = 一条 WebHookDef**，所以再加订阅时新增用途，不要复用。
 *
 * ⚠️ 用途一旦上线就**不要改名**：它参与组成 `externalObjectId`，改名等于换身份，
 * 旧订阅会变成孤儿（定位按外部身份走，找不到它就再建一条）。
 */
const WEBHOOK_PURPOSE = 'customer-sync';
const WORKSPACE_ID = /^[A-Za-z0-9]{1,48}$/;
const PURPOSE = /^[a-z][a-z0-9-]{0,30}$/;

/**
 * 订阅配置的固定外部身份。
 *
 * `externalObjectId` 取 **`工作区 ID + 用途`**，而不是全局常量、也不是裸的工作区 ID：
 * - 不用全局常量：两个智客工作区连到同一个 ERP 租户时会撞 `(externalObjectType, externalObjectId)` 唯一约束；
 * - 不用裸工作区 ID：同一工作区内**想建第二个 webhook**（不同用途）时也会撞。
 *
 * 组合值对同一次安装恒定（卸载重装不变），并天然按"工作区 × 用途"隔离。
 */
export function webhookDefIdentity(workspaceId: unknown, purpose: string = WEBHOOK_PURPOSE): ErpExternalIdentity {
  if (typeof workspaceId !== 'string' || !WORKSPACE_ID.test(workspaceId)) throw new Error('webhook_workspace_id_invalid');
  if (typeof purpose !== 'string' || !PURPOSE.test(purpose)) throw new Error('webhook_purpose_invalid');
  const externalObjectId = `${workspaceId}-${purpose}`;
  if (externalObjectId.length > 64) throw new Error('webhook_external_object_id_too_long');
  return { externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE, externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.webhook,
    externalObjectId };
}

const filterForCallbackUrl = (callbackUrl: string) => ({
  criteriaStr: 'callbackUrl = :callbackUrl',
  variables: { callbackUrl },
});
const filterForIdentity = (identity: ErpExternalIdentity) => ({
  criteriaStr: 'externalSystemCode = :externalSystemCode and externalObjectType = :externalObjectType and externalObjectId = :externalObjectId',
  variables: {
    externalSystemCode: identity.externalSystemCode,
    externalObjectType: identity.externalObjectType,
    externalObjectId: identity.externalObjectId,
  },
});

/** 只接受同时符合外部身份的行；用于"这确实是我们那条订阅"的判定。 */
function matchesIdentity(row: WebhookDefRow, identity: ErpExternalIdentity) {
  return row.externalSystemCode === identity.externalSystemCode
    && row.externalObjectType === identity.externalObjectType
    && row.externalObjectId === identity.externalObjectId;
}

async function listWebhookDefs(filter: { criteriaStr: string; variables: Record<string, unknown> }): Promise<WebhookDefRow[]> {
  const { list: rows } = await queryErpList<WebhookDefRow>(getWorkspaceErp(), {
    objectType: WEBHOOK_DEF,
    criteriaStr: filter.criteriaStr,
    variables: filter.variables,
    fields: DEF_FIELDS,
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.some(row => typeof (row as { id?: unknown } | undefined)?.id !== 'string')) {
    throw new Error('erp_subscription_list_invalid');
  }
  return rows;
}

async function createWebhookDef(callbackUrl: string, verifyToken: string, tenant: string, identity: ErpExternalIdentity) {
  const result = await getWorkspaceErp().createObject<{ id?: unknown }>(WEBHOOK_DEF, {
    data: {
      callbackUrl,
      verifyToken,
      headers: deliveryHeaders(tenant),
      ...identity,
      etcdKey: '',
      jsfName: '',
      webHookDefEvents: [{ eventDefId: EVENT_CREATE }, { eventDefId: EVENT_UPDATE }],
    },
    saveAsDraft: false,
    ignoreWarning: true,
  });
  if (typeof result?.id !== 'string' || !result.id) throw new Error('erp_subscription_create_invalid');
  return result.id;
}

/** 子表唯一约束 = 该事件已存在（成功回包丢失后重试会走到这里），按幂等成功处理。 */
function isDuplicateWebhookEvent(error: unknown) {
  const item = error as { erpCode?: unknown; subCode?: unknown; erpDetails?: unknown };
  if (item?.erpCode === '0104' || item?.subCode === '0104' || item?.subCode === 'UNIQUE_KEY_EXISTS') return true;
  return JSON.stringify(item?.erpDetails ?? '').includes('WebHookDefEvent.XAK1');
}

async function appendWebhookDefEvent(id: string, eventDefId: string) {
  try {
    await getWorkspaceErp().patchObject(WEBHOOK_DEF, id, {
      data: { webHookDefEvents: [{ eventDefId, editFlag: 'add' }] },
      ignoreWarning: true,
    });
  } catch (error) {
    if (!isDuplicateWebhookEvent(error)) throw error;
  }
}

async function deleteWebhookDef(id: string) {
  try {
    await getWorkspaceErp().deleteObject(WEBHOOK_DEF, id);
    return true;
  } catch (error) {
    const item = error as { message?: unknown; status?: unknown; erpCode?: unknown; erpDetails?: unknown };
    const details = JSON.stringify(item?.erpDetails ?? '');
    // 关闭同步必须幂等：列表与删除之间记录可能已被管理员或另一连接清理。
    if (
      item?.message === 'qiqi_not_found'
      || item?.status === 404
      || (item?.erpCode === '0100' && details.includes('WebHookDef not found'))
    ) {
      return false;
    }
    throw error;
  }
}

/**
 * 这里只校验可信宿主返回值的形状，避免把损坏的地址写入 ERP。
 * HTTPS/loopback 安全策略由 Sandbox 外的 Runtime/Runner 决定，不能依赖这段 App 代码作为门禁。
 */
export function runtimeCallbackUrl(value: unknown) {
  if (typeof value !== 'string' || !value || /\s/.test(value)) throw new Error('webhook_handler_url_invalid');
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('webhook_handler_url_invalid'); }
  const loopbackHttp = parsed.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if ((parsed.protocol !== 'https:' && !loopbackHttp) || parsed.username || parsed.password || parsed.search || parsed.hash
    || !/^\/runtime\/webhooks\/[A-Za-z0-9_-]+$/.test(parsed.pathname)) throw new Error('webhook_handler_url_invalid');
  return parsed.origin + parsed.pathname;
}
export async function readErpSubscription(): Promise<State | null> {
  return JSON.parse(await kv.get(ERP_STATE) ?? 'null');
}

function matchesPlatformSubscription(subscription: PlatformSubscription, field: 'id.objectId' | 'id.objectSlug' = 'id.objectSlug') {
  return ZHIKE_SUBSCRIPTIONS.some(([eventType, objectSlug]) => subscription.eventType === eventType
    && subscription.filter?.field === field && subscription.filter.operator === 'equals'
    && subscription.filter.value === objectSlug);
}

function validatesWebhook(value: unknown): value is PlatformWebhook {
  const item = value as { id?: unknown; subscriptions?: unknown } | null;
  return typeof item?.id === 'string' && Array.isArray(item.subscriptions);
}

function hasExactSubscription(item: PlatformWebhook, eventType: string, objectSlug: string) {
  return item.subscriptions.length === 1 && item.subscriptions.some(subscription =>
    subscription.eventType === eventType && subscription.filter?.field === 'id.objectSlug'
      && subscription.filter.operator === 'equals' && subscription.filter.value === objectSlug);
}

async function createOrRecoverPlatformWebhook(items: PlatformWebhook[], callbackUrl: string,
  eventType: string, objectSlug: string) {
  try {
    const created = await zhike('/webhooks', {method: 'POST', body: JSON.stringify({targetUrl: callbackUrl,
      subscriptions: [{eventType, filter: {field: 'id.objectSlug', operator: 'equals', value: objectSlug}}]})}) as {
        webhook?: { id?: unknown; targetUrl?: unknown; subscriptions?: unknown }; secret?: unknown;
      };
    if (typeof created.webhook?.id !== 'string' || !created.webhook.id
      || typeof created.secret !== 'string' || !created.secret) {
      throw new Error('sync_webhook_create_invalid');
    }
    await kv.set(`webhook:${created.webhook.id}`, JSON.stringify({webhookId: created.webhook.id, secret: created.secret}));
    // 旧版 OpenAPI 的创建响应只包含 ID；创建已成功时，用本次请求的确定字段补成本轮内存视图。
    // 下次读取仍以平台列表为准，不把该投影作为持久化真相源。
    items.push(validatesWebhook(created.webhook) ? created.webhook : {
      id: created.webhook.id,
      targetUrl: callbackUrl,
      subscriptions: [{eventType, filter: {field: 'id.objectSlug', operator: 'equals', value: objectSlug}}],
    });
    return;
  } catch (error) {
    const duplicate = error instanceof OpenApiDataError && error.code === 'duplicate_webhook'
      ? error.existingWebhookId : null;
    const existing = duplicate ? items.find(item => item.id === duplicate) : undefined;
    // OpenAPI 只在同一 Installation 的完整订阅集合重试时返回 existingWebhookId；
    // 再与当前 Client 可见列表、精确 Subscription 和本 Installation 保存的 Secret 求交后才复用。
    if (!existing || !hasExactSubscription(existing, eventType, objectSlug)
      || !await kv.get(`webhook:${existing.id}`)) throw error;
  }
}

async function listPlatformWebhooks() {
  const result = await zhike('/webhooks') as { items?: unknown };
  if (!Array.isArray(result?.items) || !result.items.every(validatesWebhook)) {
    throw new Error('sync_webhook_list_invalid');
  }
  return result.items;
}

/**
 * 只根据本 App 已落库的订阅状态与平台 Webhook 回读判断，不用一次状态刷新触发任何写入。
 * ERP 端的实时投递可继续通过“自检回调”验证。
 */
export async function readSyncStatus(): Promise<SyncStatus> {
  const enabled = await kv.get(SYNC_ENABLED) === 'true';
  const state = await readErpSubscription();
  const storedCallbackUrl = await kv.get('sync:callback-url');
  let callbackUrl: string | null = null;
  if (storedCallbackUrl) {
    try { callbackUrl = runtimeCallbackUrl(storedCallbackUrl); }
    catch { return { state: 'degraded', enabled: false, message: '同步回调地址无效，需要重新安装 App。' }; }
  }
  if (!callbackUrl && !state) {
    return { state: 'disabled', enabled: false, message: '客户与联系人同步当前未启用。' };
  }
  const webhooks: PlatformWebhook[] = [];
  for (const item of await listPlatformWebhooks()) {
    // OpenAPI 会隐藏 Runtime Endpoint Key，不能用回显的 targetUrl 与完整回调地址比较。
    // 列表已经按当前 Client 隔离，再以精确订阅和本 Installation 持有的签名 Secret 确认归属。
    if (item.subscriptions.some(subscription => matchesPlatformSubscription(subscription))
      && await kv.get(`webhook:${item.id}`)) webhooks.push(item);
  }
  const subscribed = ZHIKE_SUBSCRIPTIONS.filter(([eventType, objectSlug]) => webhooks.some(item => item.subscriptions.some(
    subscription => subscription.eventType === eventType && subscription.filter?.field === 'id.objectSlug'
      && subscription.filter.operator === 'equals' && subscription.filter.value === objectSlug)));
  const complete = Boolean(state && callbackUrl && state.callbackUrl === callbackUrl
    && subscribed.length === ZHIKE_SUBSCRIPTIONS.length);
  if (complete && enabled) {
    return { state: 'enabled', enabled: true, message: '客户与联系人双向同步已启用。' };
  }
  if (!state && webhooks.length === 0 && !enabled) {
    return { state: 'disabled', enabled: false, message: '客户与联系人同步当前未启用。' };
  }
  return { state: 'degraded', enabled: false, message: '同步配置不完整，请修复或关闭后重新启用。' };
}

export async function setupSubscriptions() {
  const context = await connectionContext();
  const self = await zhike('/self');
  if (!['records.read','records.create','records.update','records.delete'].every(scope => self.scopes.includes(scope))) throw new Error('sync_record_scopes_missing');
  if (!['webhooks.read','webhooks.create','webhooks.delete'].every(scope => self.scopes.includes(scope))) throw new Error('sync_webhook_scopes_missing');
  const identity = webhookDefIdentity(self.workspaceId);
  const storedCallbackUrl = await kv.get('sync:callback-url');
  if (!storedCallbackUrl) throw new Error('webhook_callback_not_initialized');
  let callbackUrl: string;
  try { callbackUrl = runtimeCallbackUrl(storedCallbackUrl); }
  catch { throw new Error('webhook_callback_not_initialized'); }
  const items = await listPlatformWebhooks();
  const activeItems: PlatformWebhook[] = [];
  for (const item of items) {
    const legacy = item.targetUrl === callbackUrl
      ? item.subscriptions.filter(subscription => matchesPlatformSubscription(subscription, 'id.objectId')) : [];
    if (!legacy.length) {
      activeItems.push(item);
      continue;
    }
    if (legacy.length !== item.subscriptions.length) throw new Error('legacy_webhook_mixed_subscriptions');
    await zhike(`/webhooks/${item.id}`, {method: 'DELETE'});
    await kv.delete(`webhook:${item.id}`);
  }
  for (const [eventType, objectSlug] of ZHIKE_SUBSCRIPTIONS) {
    const existing = activeItems.find(item => item.targetUrl === callbackUrl && item.subscriptions.some(subscription =>
      subscription.eventType === eventType && subscription.filter?.field === 'id.objectSlug'
      && subscription.filter.operator === 'equals' && subscription.filter.value === objectSlug));
    if (existing) {
      if (!await kv.get(`webhook:${existing.id}`)) throw new Error('webhook_secret_missing');
      continue;
    }
    await createOrRecoverPlatformWebhook(activeItems, callbackUrl, eventType, objectSlug);
  }
  let state = await readErpSubscription();
  if (state && (state.tenant !== context.externalTenantId || state.callbackUrl !== callbackUrl)) throw new Error('erp_subscription_identity_changed');
  if (!state) {
    state = {tenant: context.externalTenantId, callbackUrl, verifyToken: crypto.randomUUID()};
    await kv.set(ERP_STATE, JSON.stringify(state));
  }
  // 外部身份是 ERP 侧的唯一键，因此先按身份定位这一条订阅，再按回调地址确认没有遗留同址订阅。
  let rows = await listWebhookDefs(filterForIdentity(identity));
  if (rows.length > 1) throw new Error('erp_subscription_ambiguous');
  const owned = rows[0];
  if (owned && (owned.callbackUrl !== callbackUrl || owned.verifyToken !== state.verifyToken)) {
    // 卸载清理没跑成时 ERP 侧会残留旧订阅：它的回调地址或密钥已经不是我们的当前值，
    // 留着会造成投递到旧地址 / 验签必然失败，因此删掉重建。
    await deleteWebhookDef(owned.id);
    rows = [];
  }
  if (!rows.length) {
    const sameCallback = await listWebhookDefs(filterForCallbackUrl(callbackUrl));
    if (sameCallback.length > 1) throw new Error('erp_subscription_ambiguous');
    // 指向同一回调地址、但不是我们外部身份的行：再建一条会导致重复推送，交给人工清理。
    if (sameCallback.some(row => !matchesIdentity(row, identity))) throw new Error('erp_subscription_identity_conflict');
    await createWebhookDef(callbackUrl, state.verifyToken, context.externalTenantId, identity);
    rows = await listWebhookDefs(filterForIdentity(identity));
  }
  const row = rows[0];
  if (rows.length !== 1 || !row || row.callbackUrl !== callbackUrl || row.verifyToken !== state.verifyToken
    || row.encryptKey || !matchesIdentity(row, identity)) throw new Error('erp_subscription_readback_invalid');
  // 只记形状、不记值：用于确认 ERP 是否把 headers 落库并回显。
  // 若这里 includesTenant 为 false，推送会以 erp_webhook_tenant_invalid 被拒 —— 先观测再收紧成硬校验。
  console.warn('qiqi_subscription_headers_readback', { present: row.headers != null, kind: typeof row.headers,
    includesTenant: JSON.stringify(row.headers ?? null).includes(context.externalTenantId) });
  // ERP 子表按新增合并，重复传已有事件会触发唯一约束；只追加 DELETE（幂等）。
  if (!state.deleteSubscribed || state.subscriptionId !== row.id) {
    await appendWebhookDefEvent(row.id, EVENT_DELETE);
    state.deleteSubscribed = true;
  }
  state.subscriptionId = row.id;
  await kv.set(ERP_STATE, JSON.stringify(state));
  return { ready: true, message: '智客和企企的同步订阅已配置' };
}

/**
 * 关闭同步只撤销订阅，不删除客户、部门、人员对应关系。先停止 ERP -> 智客，
 * 再停止智客 -> ERP；任一步失败都会保留可检测的 degraded 状态，便于管理员重试。
 */
export async function disableSubscriptions(): Promise<SyncStatus> {
  // 先封住历史/在途投递，再撤销外部订阅；清理失败也不得继续写客户。
  await kv.set(SYNC_ENABLED, 'false');
  const state = await readErpSubscription();
  const storedCallbackUrl = await kv.get('sync:callback-url');
  let callbackUrl: string | null = null;
  if (storedCallbackUrl) {
    try { callbackUrl = runtimeCallbackUrl(storedCallbackUrl); }
    catch { throw new Error('webhook_callback_not_initialized'); }
  }
  if (state) await removeErpSubscription();
  if (callbackUrl || state) {
    const webhooks = await listPlatformWebhooks();
    for (const item of webhooks) {
      // targetUrl 的敏感 path 会被平台隐藏；只撤销当前 Client 可见、精确命中本功能且
      // 本 Installation 仍持有签名 Secret 的订阅。
      if (!await kv.get(`webhook:${item.id}`)) continue;
      const owned = item.subscriptions.filter(subscription => matchesPlatformSubscription(subscription)
        || matchesPlatformSubscription(subscription, 'id.objectId'));
      if (!owned.length) continue;
      if (owned.length !== item.subscriptions.length) throw new Error('sync_webhook_mixed_subscriptions');
      await zhike(`/webhooks/${item.id}`, { method: 'DELETE' });
      await kv.delete(`webhook:${item.id}`);
    }
  }
  return { state: 'disabled', enabled: false, message: '客户与联系人同步已关闭；已有对应关系已保留。' };
}

export async function removeErpSubscription() {
  const state = await readErpSubscription();
  if (!state) return;
  const rows = await listWebhookDefs(filterForCallbackUrl(state.callbackUrl));
  if (rows.length > 1) throw new Error('erp_subscription_ambiguous');
  let deleteConfirmed = true;
  for (const row of rows) {
    if (row.verifyToken !== state.verifyToken) throw new Error('erp_subscription_identity_changed');
    deleteConfirmed = await deleteWebhookDef(row.id) && deleteConfirmed;
  }
  // 企企偶尔会在 list 中短暂回显已删除行，而 delete 明确返回 not found；此时以删除接口为准。
  if (deleteConfirmed && (await listWebhookDefs(filterForCallbackUrl(state.callbackUrl))).length) {
    throw new Error('erp_subscription_delete_unconfirmed');
  }
  await kv.delete(ERP_STATE);
}
