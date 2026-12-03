import {
  createQiqiErpClient,
  createQiqiErpRuntime,
  summarizeQiqiErpError,
} from '../../../../developer-tools/packages/app-sdk/src/server/qiqi-erp.js';

const call = (name, args) => {
  const handler = globalThis.erxRuntimeTest?.[name];
  if (typeof handler !== 'function') {
    throw new Error(`missing_erx_runtime_mock:${name}`);
  }
  return handler(...args);
};

export const kv = {
  get: key => (globalThis.erxRuntimeTest?.get ? call('get', [key]) : Promise.resolve(null)),
  set: (...args) => (globalThis.erxRuntimeTest?.set ? call('set', args) : Promise.resolve()),
  delete: key => (globalThis.erxRuntimeTest?.delete ? call('delete', [key]) : Promise.resolve()),
};

export const getCurrentUser = () => {
  if (globalThis.erxRuntimeTest?.machineExecution) {
    throw new Error('current_user_unavailable');
  }
  return globalThis.erxRuntimeTest?.user ?? {
    workspaceMemberId: 'member-1',
    displayName: '测试成员',
    primaryEmailAddress: 'member@example.com',
    avatarUrl: null,
  };
};

export const getSetting = (...args) => (
  globalThis.erxRuntimeTest?.getSetting
    ? call('getSetting', args)
    : Promise.resolve({ value: null, revision: 0 })
);

export const setSetting = (...args) => call('setSetting', args);

export const requireWorkspaceAdmin = (...args) => (
  globalThis.erxRuntimeTest?.requireWorkspaceAdmin
    ? call('requireWorkspaceAdmin', args)
    : Promise.resolve()
);

const defaultRuntime = createQiqiErpRuntime({
  getUserToken: () => globalThis.erxRuntimeTest?.userToken ?? 'test-current-user-token',
  getCurrentUser,
  openApiBaseUrl: 'https://api-clm.77hub.com/v1',
});

export const getQiqiErpAccess = (...args) => (
  globalThis.erxRuntimeTest?.getQiqiErpAccess
    ? call('getQiqiErpAccess', args)
    : defaultRuntime.getQiqiErpAccess(...args)
);

export const createQiqiErpLaunchUrl = (...args) => (
  globalThis.erxRuntimeTest?.createQiqiErpLaunchUrl
    ? call('createQiqiErpLaunchUrl', args)
    : defaultRuntime.createQiqiErpLaunchUrl(...args)
);

export const getQiqiErpSession = async () => {
  const memberId = getCurrentUser()?.workspaceMemberId ?? '';
  if (!memberId) {
    const error = new Error('personal_execution_required');
    error.code = 'personal_execution_required';
    error.status = 403;
    throw error;
  }
  const access = await getQiqiErpAccess();
  const client = createQiqiErpClient({
    apiOrigin: access.apiOrigin,
    getAccessToken: () => access.accessToken,
  });
  return Object.freeze({
    externalTenantId: access.externalTenantId,
    externalUserId: access.externalUserId,
    apiOrigin: access.apiOrigin,
    request: client.request,
  });
};

export const requestQiqiErp = async (path, payload, options) => {
  const session = await getQiqiErpSession();
  return session.request(path, payload, options);
};

export { createQiqiErpClient, summarizeQiqiErpError };
export const ZHIKE_CURRENT_USER_TOKEN = 'test-current-user-token';
export { defineTool } from '../../../../developer-tools/packages/app-sdk/src/server/agents/index.js';
