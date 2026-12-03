import {
  getQiqiErpSession,
  type QiqiErpPath,
  type QiqiErpRequest,
  type QiqiErpRequestOptions,
} from '@77-zhike/app-sdk/server';

export type CurrentUserErpRequest = QiqiErpRequest;

export type CurrentUserErpSession = {
  /** 已核验的企企外部企业 ID。 */
  externalTenantId: string;
  /** 已核验的企企外部人员 ID。 */
  externalUserId: string;
  /** 与令牌受众一致的企企 OpenAPI HTTPS 根地址。 */
  apiOrigin: string;
  /** 绑定当前成员短期个人令牌的企企 OpenAPI 调用器。 */
  erp: CurrentUserErpRequest;
};

/** 获取当前登录成员的企企 ERP 短期个人会话（由平台 SDK 自动合并并发换票，绝不在 KV 或模块内存常驻令牌）。 */
export async function getCurrentUserErpSession(): Promise<CurrentUserErpSession> {
  const session = await getQiqiErpSession();
  const loggedRequest: CurrentUserErpRequest = async <T = unknown>(
    path: QiqiErpPath,
    payload: object,
    options?: QiqiErpRequestOptions,
  ): Promise<T> => {
    const started = Date.now();
    const objectType = (payload as { objectType?: unknown }).objectType;
    console.warn('qiqi_erp_request_started', {
      path,
      objectType: typeof objectType === 'string' ? objectType : 'missing',
    });
    try {
      const result = await session.request<T>(path, payload, options);
      console.warn('qiqi_erp_request_completed', {
        path,
        objectType: typeof objectType === 'string' ? objectType : 'missing',
        elapsedMs: Date.now() - started,
      });
      return result;
    } catch (error) {
      const failure = error as { message?: unknown; status?: unknown; erpCode?: unknown; erpDetails?: unknown };
      console.error('qiqi_erp_request_failed', {
        path,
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
  return {
    externalTenantId: session.externalTenantId,
    externalUserId: session.externalUserId,
    apiOrigin: session.apiOrigin,
    erp: loggedRequest,
  };
}

/** 创建绑定当前成员短期个人令牌的企企 OpenAPI 请求器。 */
export async function createCurrentUserErp(): Promise<CurrentUserErpRequest> {
  return (await getCurrentUserErpSession()).erp;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function erp<T = any>(
  path: QiqiErpPath,
  payload: object,
  options?: QiqiErpRequestOptions,
): Promise<T> {
  return await (await createCurrentUserErp())<T>(path, payload, options);
}
