import {
  getQiqiErpSession,
  type QiqiErpGraphqlPayload,
  type QiqiErpRequestOptions,
  type QiqiErpSession,
} from '@77-zhike/app-sdk/server';

export interface WeeklyErpSession {
  /** 已核验的企企外部企业 ID（用于租户级缓存隔离）。 */
  externalTenantId: string;
  /** 已核验的企企外部人员 ID（用于个人权限缓存隔离）。 */
  externalUserId: string;
  /** 企企 ai-gateway HTTPS 根地址。 */
  apiOrigin: string;
  /** 绑定当前成员短期个人令牌的企企 `/erx/api/v1/graphql` 执行器。 */
  graphql: QiqiErpSession['graphql'];
}

export type GraphqlBatchResult<T = Record<string, unknown>> =
  | { ok: true; data: T }
  | { ok: false; errorCode: string };

/** 以当前登录成员个人身份打开企企 ERP `/erx/api/v1` 会话（自动合并并发换票，不在任何存储持久化令牌）。 */
export async function openWeeklyErpSession(): Promise<WeeklyErpSession> {
  return getQiqiErpSession();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractErrorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const rec = error as {
      code?: unknown;
      message?: unknown;
      erpCode?: unknown;
      subCode?: unknown;
      requestId?: unknown;
      retryAfterSeconds?: unknown;
      erpDetails?: unknown;
      status?: unknown;
    };
    const base = typeof rec.code === 'string' && rec.code.trim()
      ? rec.code.trim()
      : (typeof rec.message === 'string' && rec.message.trim() ? rec.message.trim().slice(0, 80) : 'erp_request_failed');
    const parts = [base];
    if (typeof rec.status === 'number') parts.push(`http=${rec.status}`);
    if (typeof rec.erpCode === 'string' && rec.erpCode && rec.erpCode !== 'unknown') parts.push(`erp=${rec.erpCode}`);
    if (typeof rec.subCode === 'string' && rec.subCode) parts.push(`sub=${rec.subCode}`);
    if (typeof rec.retryAfterSeconds === 'number') parts.push(`retryAfter=${rec.retryAfterSeconds}s`);
    if (typeof rec.requestId === 'string' && rec.requestId) parts.push(`req=${rec.requestId}`);
    if (rec.erpDetails) {
      try {
        const detail = typeof rec.erpDetails === 'string' ? rec.erpDetails : JSON.stringify(rec.erpDetails);
        if (detail && detail !== '{}' && detail !== 'null') parts.push(detail.slice(0, 140));
      } catch {
        // ignore
      }
    }
    return parts.join(' | ');
  }
  return 'erp_request_failed';
}

/** 执行企企 ai-gateway `/erx/api/v1/graphql` 受控只读 GraphQL 批量/聚合查询（30s 单次超时）。 */
export async function executeErpGraphql<T = Record<string, unknown>>(
  session: Pick<WeeklyErpSession, 'graphql'>,
  payload: QiqiErpGraphqlPayload,
  options?: QiqiErpRequestOptions,
): Promise<GraphqlBatchResult<T>> {
  try {
    const response = await session.graphql<unknown>(payload, { timeoutMs: 30_000, ...options });
    const root = asRecord(response);
    const dataNode = asRecord(root?.data) ?? root;
    if (!dataNode) {
      return { ok: false, errorCode: 'qiqi_graphql_empty_data' };
    }
    return { ok: true, data: dataNode as T };
  } catch (error) {
    return { ok: false, errorCode: extractErrorCode(error) };
  }
}

/** 严格限制单次执行内的并发度，避免触发 Runner 的 `runtime_https_concurrency_limit`。 */
export async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit = 4,
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = nextIndex;
        nextIndex += 1;
        if (idx >= tasks.length) break;
        const task = tasks[idx];
        if (task) results[idx] = await task();
      }
    }),
  );
  return results;
}
