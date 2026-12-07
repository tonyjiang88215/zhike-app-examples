import { getWorkspaceConnection, kv } from '@77-zhike/app-sdk/server';
import { connectionContext } from './erp-context.js';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const TYPE = 'ZhikeReceiptWorkflow';
const EVENTS = ['BHL4G361P930101', 'BHL4G361P930102'];
const key = (activationId: string) => `qiqi:receipt-workflow:v1:${activationId}`;
type State = {
  activationId: string; receiptId: string; tenant: string; callbackUrl: string; verifyToken: string;
  connectionId: string; connectionGeneration: string | number; status: 'pending' | 'active' | 'revoked';
  subscriptionId?: string;
};
const identity = (activationId: string) => ({ externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
  externalObjectType: TYPE, externalObjectId: activationId });
const deliveryHeaders = (state: State) => ({ 'Tenant-Id': state.tenant, 'X-Zhike-Activation-Id': state.activationId });
export function workflowId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('receipt_workflow_id_invalid');
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('receipt_subscription_data_invalid');
  return value as Record<string, unknown>;
}
async function read(activationId: string): Promise<State | null> {
  const saved = await kv.get(key(activationId));
  if (saved === null) return null;
  const state = object(JSON.parse(saved));
  for (const name of ['activationId', 'receiptId', 'tenant', 'callbackUrl', 'verifyToken', 'connectionId']) {
    if (typeof state[name] !== 'string' || !state[name]) throw new Error('receipt_subscription_state_invalid');
  }
  if (state.activationId !== activationId || !['pending', 'active', 'revoked'].includes(String(state.status))) {
    throw new Error('receipt_subscription_state_invalid');
  }
  return state as State;
}
async function save(state: State) { await kv.set(key(state.activationId), JSON.stringify(state)); }
async function find(state: State): Promise<Record<string, unknown> | null> {
  const expected = identity(state.activationId);
  const workspaceErp = getWorkspaceErp();
  const { list: rows } = await queryErpList(workspaceErp, {
    objectType: 'WebHookDef',
    criteriaStr: 'externalSystemCode = :externalSystemCode and externalObjectType = :externalObjectType and externalObjectId = :externalObjectId',
    variables: expected,
    fields: ['id', 'callbackUrl', 'verifyToken', 'encryptKey', 'headers', ...Object.keys(expected)],
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('receipt_subscription_ambiguous');
  if (!rows.length) return null;
  const row = object(rows[0]); workflowId(row.id);
  const headers = typeof row.headers === 'string' ? object(JSON.parse(row.headers)) : object(row.headers);
  if (Object.entries(expected).some(([name, value]) => row[name] !== value)
    || row.callbackUrl !== state.callbackUrl || row.verifyToken !== state.verifyToken
    || (row.encryptKey != null && row.encryptKey !== '')
    || JSON.stringify(Object.entries(headers).sort()) !== JSON.stringify(Object.entries(deliveryHeaders(state)).sort())) {
    throw new Error('receipt_subscription_scope_mismatch');
  }
  if (state.subscriptionId && row.id !== state.subscriptionId) throw new Error('receipt_subscription_scope_mismatch');
  // 企企支持子表条件过滤，但 WebHookDef 不支持投影事件子表；逐项读回事件是否存在。
  const rowId = row.id;
  for (const event of EVENTS) {
    const response: { list: Record<string, unknown>[]; total: number } = await queryErpList<Record<string, unknown>>(workspaceErp, {
      objectType: 'WebHookDef',
      criteriaStr: 'id = :rowId and webHookDefEvents.eventDefId = :eventDefId',
      variables: { rowId, eventDefId: event },
      fields: ['id'],
      firstResult: 0,
      maxResult: 2,
      includeTotal: false,
    });
    const matches: Record<string, unknown>[] = response.list;
    if (!Array.isArray(matches) || matches.length !== 1 || object(matches[0]).id !== rowId) {
      throw new Error('receipt_subscription_scope_mismatch');
    }
  }
  return row;
}

export async function activateReceipt(input: { receiptId: string; activationId: string; triggerCallbackUrl: string }) {
  workflowId(input.receiptId); workflowId(input.activationId);
  const callback = new URL(input.triggerCallbackUrl);
  if (callback.protocol !== 'https:' || callback.username || callback.password || callback.hash) {
    throw new Error('receipt_subscription_https_required');
  }
  const connection = getWorkspaceConnection();
  const tenant = (await connectionContext()).externalTenantId; workflowId(tenant);
  let state = await read(input.activationId);
  if (state && (state.status === 'revoked' || state.receiptId !== input.receiptId || state.tenant !== tenant
    || state.callbackUrl !== input.triggerCallbackUrl || state.connectionId !== connection.id
    || state.connectionGeneration !== connection.generation)) throw new Error('receipt_subscription_scope_mismatch');
  state ??= { activationId: input.activationId, receiptId: input.receiptId, tenant,
    callbackUrl: input.triggerCallbackUrl, verifyToken: crypto.randomUUID(), connectionId: connection.id,
    connectionGeneration: connection.generation, status: 'pending' };
  // 先持久化稳定凭据；创建成功但回包丢失时按同一身份找回。
  await save(state);
  let row = await find(state);
  if (!row) {
    try {
      const created = await getWorkspaceErp().createObject<{ id?: unknown }>('WebHookDef', {
        data: {
          ...identity(state.activationId),
          callbackUrl: state.callbackUrl,
          verifyToken: state.verifyToken,
          headers: deliveryHeaders(state),
          encryptKey: '',
          etcdKey: '',
          jsfName: '',
          webHookDefEvents: EVENTS.map(eventDefId => ({ eventDefId })),
        },
        saveAsDraft: false,
        ignoreWarning: true,
      });
      workflowId(created?.id); state.subscriptionId = created.id;
    } catch {
      row = await find(state);
      if (!row) throw new Error('receipt_subscription_create_failed');
      state.subscriptionId = row.id as string;
    }
    // 创建回包不是订阅配置的证据，读取并确认。
    row = await find(state);
    if (!row) throw new Error('receipt_subscription_readback_missing');
  }
  state.subscriptionId = row.id as string; state.status = 'active'; await save(state);
  return { subscriptionRef: state.subscriptionId };
}

export async function deactivateReceipt(input: { activationId: string; subscriptionRef: string | null }) {
  workflowId(input.activationId);
  const state = await read(input.activationId);
  if (!state) {
    // 已清理后的重试：只确认本 activation 的外部身份不存在，绝不删除未持有凭据的行。
    const expected = identity(input.activationId);
    const { list: rows } = await queryErpList(getWorkspaceErp(), {
      objectType: 'WebHookDef',
      criteriaStr: 'externalSystemCode = :externalSystemCode and externalObjectType = :externalObjectType and externalObjectId = :externalObjectId',
      variables: expected,
      fields: ['id'],
      firstResult: 0,
      maxResult: 2,
      includeTotal: false,
    });
    if (!Array.isArray(rows) || rows.length !== 0) throw new Error('receipt_subscription_state_missing');
    return;
  }
  if (input.subscriptionRef !== null && state.subscriptionId !== input.subscriptionRef) {
    throw new Error('receipt_subscription_scope_mismatch');
  }
  const connection = getWorkspaceConnection();
  if (connection.id !== state.connectionId || connection.generation !== state.connectionGeneration
    || (await connectionContext()).externalTenantId !== state.tenant) throw new Error('receipt_subscription_scope_mismatch');
  state.status = 'revoked'; await save(state);
  const row = await find(state);
  if (row) await getWorkspaceErp().deleteObject('WebHookDef', String(row.id));
  if (await find(state)) throw new Error('receipt_subscription_delete_incomplete');
  await kv.delete(key(input.activationId));
}

/** 卸载的受控生命周期仍可使用 Connection/KV；只清理本 Installation 持有状态的行。 */
export async function cleanupReceiptWorkflows() {
  const activations: string[] = [];
  const workspaceErp = getWorkspaceErp();
  let offset = 0;
  for (;;) {
    const { list: rows, total: count } = await queryErpList(workspaceErp, {
      objectType: 'WebHookDef',
      criteriaStr: 'externalSystemCode = :externalSystemCode and externalObjectType = :externalObjectType',
      variables: { externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE, externalObjectType: TYPE },
      fields: ['id', 'externalObjectId'],
      firstResult: offset,
      maxResult: 50,
    });
    if (!Array.isArray(rows) || rows.length > 50 || !Number.isSafeInteger(count) || count < 0 || count > 500
      || offset + rows.length > count || rows.length === 0 && offset < count) throw new Error('receipt_subscription_list_invalid');
    for (const candidate of rows) {
      const item = object(candidate); workflowId(item.externalObjectId);
      if (await read(item.externalObjectId)) activations.push(item.externalObjectId);
    }
    offset += rows.length;
    if (offset >= count) break;
  }
  // 先收集再删除，避免删除导致分页移位漏清理。
  for (const activationId of activations) {
    const state = await read(activationId);
    if (state) await deactivateReceipt({ activationId, subscriptionRef: state.subscriptionId ?? null });
  }
}

export async function receiptSignature(state: Pick<State, 'callbackUrl' | 'tenant' | 'activationId' | 'verifyToken'>, body: string) {
  const headers = Object.fromEntries(Object.entries(deliveryHeaders(state as State)).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(
    state.callbackUrl + JSON.stringify(headers) + body + state.verifyToken));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
function equal(actual: string | undefined, expected: string) {
  if (!actual || actual.length !== expected.length) return false;
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
export async function receiveReceipt(input: { receiptId: string; body: string; headers: Readonly<Record<string, string>> }) {
  const activationId = input.headers['x-zhike-activation-id'];
  if (!activationId || !ID.test(activationId)) return { type: 'error', code: 'invalid_signature', retryable: false } as const;
  const state = await read(activationId);
  if (!state || state.status !== 'active' || state.receiptId !== input.receiptId
    || input.headers['tenant-id'] !== state.tenant || !equal(input.headers.signature, await receiptSignature(state, input.body))) {
    return { type: 'error', code: 'invalid_signature', retryable: false } as const;
  }
  const connection = getWorkspaceConnection();
  if (connection.id !== state.connectionId || connection.generation !== state.connectionGeneration
    || (await connectionContext()).externalTenantId !== state.tenant) throw new Error('receipt_connection_scope_mismatch');
  let event: Record<string, unknown>;
  try { event = object(JSON.parse(input.body)); } catch { throw new Error('receipt_event_invalid'); }
  if (event.tenantId !== state.tenant) throw new Error('receipt_event_tenant_mismatch');
  if (event.objectName !== 'Receipt' || event.objectId !== input.receiptId
    || !['create', 'update'].includes(String(event.operation)) || event.billStatus !== 'BillStatus.effective') {
    return { type: 'no-op' } as const;
  }
  return { type: 'outcome', id: 'effective', eventKey: `${state.tenant}:Receipt:${input.receiptId}:first-effective`,
    data: { receiptId: input.receiptId, externalTenantId: state.tenant } } as const;
}
