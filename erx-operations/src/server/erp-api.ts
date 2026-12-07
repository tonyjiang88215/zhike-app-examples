import {
  getQiqiErpSession,
  type QiqiErpClient,
} from '@77-zhike/app-sdk/server';

export type CurrentUserErpRequest = QiqiErpClient;

export type CurrentUserErpSession = QiqiErpClient & {
  /** 已核验的企企外部企业 ID。 */
  externalTenantId: string;
  /** 已核验的企企外部人员 ID。 */
  externalUserId: string;
  /** 与令牌受众一致的企企 Gateway HTTPS 根地址。 */
  apiOrigin: string;
  /** 绑定当前成员短期个人令牌的企企 `/erx/api/v1` 客户端。 */
  erp: CurrentUserErpRequest;
};

function wrapClientWithLogging(client: QiqiErpClient): QiqiErpClient {
  const wrapped: Record<string, unknown> = {};
  for (const [operation, fn] of Object.entries(client) as Array<[string, (...args: unknown[]) => Promise<unknown>]>) {
    if (typeof fn !== 'function') continue;
    wrapped[operation] = async (...args: unknown[]) => {
      const started = Date.now();
      const firstArg = args[0];
      const objectType = typeof firstArg === 'string' && operation !== 'metaReport' && operation !== 'queryReport' && operation !== 'getAsyncTask'
        ? firstArg
        : 'gateway';
      console.warn('qiqi_erp_request_started', { operation, objectType });
      try {
        const result = await fn(...args);
        console.warn('qiqi_erp_request_completed', {
          operation,
          objectType,
          elapsedMs: Date.now() - started,
        });
        return result;
      } catch (error) {
        const failure = error as { message?: unknown; status?: unknown; erpCode?: unknown; erpDetails?: unknown };
        console.error('qiqi_erp_request_failed', {
          operation,
          elapsedMs: Date.now() - started,
          code: typeof failure.message === 'string' && /^[a-z0-9_]{1,100}$/.test(failure.message)
            ? failure.message
            : 'qiqi_transport_error',
          status: typeof failure.status === 'number' ? failure.status : undefined,
          erpCode: typeof failure.erpCode === 'string' ? failure.erpCode : undefined,
          details: failure.erpDetails,
        });
        throw error;
      }
    };
  }
  return Object.freeze(wrapped as unknown as QiqiErpClient);
}

/** 获取当前登录成员的企企 ERP `/erx/api/v1` 短期个人会话（由平台 SDK 自动合并并发换票，绝不在 KV 或模块内存常驻令牌）。 */
export async function getCurrentUserErpSession(): Promise<CurrentUserErpSession> {
  const session = await getQiqiErpSession();
  const loggedClient = wrapClientWithLogging(session);
  return {
    ...loggedClient,
    externalTenantId: session.externalTenantId,
    externalUserId: session.externalUserId,
    apiOrigin: session.apiOrigin,
    erp: loggedClient,
  };
}

/** 创建绑定当前成员短期个人令牌的企企 `/erx/api/v1` 客户端。 */
export async function createCurrentUserErp(): Promise<CurrentUserErpRequest> {
  return (await getCurrentUserErpSession()).erp;
}
