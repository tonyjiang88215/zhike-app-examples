import { ZHIKE_OPEN_API_BASE } from '../../src/server/platform-endpoints.ts';
const call = (name, args) => globalThis.qiqiRuntimeTest[name](...args);
export const kv = {get: key=>call('get',[key]),set:(...args)=>call('set',args),delete:key=>call('delete',[key])};
export const getWorkspaceConnection = () => ({
  id: 'connection-1', generation: 'generation-1', type: 'oauth2', value: 'test-token',
});
export const getCurrentUser = () => {
  if (globalThis.qiqiRuntimeTest?.machineExecution) throw new Error('current_user_unavailable');
  return { workspaceMemberId: 'member-1', displayName: '测试成员',
    primaryEmailAddress: 'member@example.com', avatarUrl: null };
};
export const defineWorkflowBlock = value => value;
export const defineWorkflowBlockActivate = (_block, handler) => handler;
export const defineWorkflowBlockTrigger = (_block, handler) => handler;
export const defineWorkflowBlockDeactivate = (_block, handler) => handler;
export const defineWorkflowBlockExecute = (_block, handler) => handler;
export const getSetting = (...args)=>globalThis.qiqiRuntimeTest?.getSetting ? call('getSetting',args) : Promise.resolve({value:null,revision:0});
export const setSetting = (...args)=>call('setSetting',args);
export const ZHIKE_API_TOKEN = 'test-zhike-token';
export const createLinkSet = (...args)=>call('createLinkSet',args);
export const createLink = (...args)=>call('createLink',args);
export const lookupLink = (...args)=>call('lookupLink',args);
export const listLinkSets = (...args)=>call('listLinkSets',args);
export const createWebhookHandler = (...args)=>call('createWebhookHandler',args);
export const requireWorkspaceAdmin = (...args)=>call('requireWorkspaceAdmin',args);
export const listWebhookHandlers = (...args)=>call('listWebhookHandlers',args);
export const deleteWebhookHandler = (...args)=>call('deleteWebhookHandler',args);

export async function routeOpenApi(url, init = {}) {
  const parsed = new URL(String(url));
  const basePath = new URL(ZHIKE_OPEN_API_BASE).pathname;
  if (parsed.pathname.startsWith(basePath + '/')) parsed.pathname = '/v1' + parsed.pathname.slice(basePath.length);
  if (!parsed.pathname.startsWith('/v1/link-sets')) return null;
  const parts = parsed.pathname.split('/').filter(Boolean).slice(1);
  try {
    if (parts.length === 1 && parts[0] === 'link-sets') {
      const query = Object.fromEntries(parsed.searchParams);
      if (init.method === 'POST') return Response.json(await call('createLinkSet', [JSON.parse(init.body), {
        idempotencyKey: new Headers(init.headers).get('idempotency-key') ?? undefined,
      }]));
      return Response.json(await call('listLinkSets', [query]));
    }
    const setId = decodeURIComponent(parts[1] ?? '');
    if (parts[2] === 'lookup') {
      const query = parsed.searchParams.has('localId')
        ? { localId: parsed.searchParams.get('localId') }
        : { externalId: parsed.searchParams.get('externalId') };
      return Response.json(await call('lookupLink', [setId, query]));
    }
    if (parts[2] === 'links' && parts.length === 3 && init.method === 'POST') {
      return Response.json(await call('createLink', [setId, JSON.parse(init.body), {
        idempotencyKey: new Headers(init.headers).get('idempotency-key') ?? undefined,
      }]));
    }
  } catch (error) {
    if (error && typeof error === 'object' && Number.isInteger(error.status)) {
      return Response.json({ code: error.code ?? 'open_api_request_failed' }, { status: error.status });
    }
    throw error;
  }
  throw new Error(`unhandled_test_open_api_route:${parsed.pathname}`);
}

export const ZHIKE_CURRENT_USER_TOKEN = 'test-current-user-token';
export {
  compileQiqiErpSelection,
  createQiqiErpClient,
  queryQiqiErpList,
  summarizeQiqiErpError,
} from '../../../../TruthLoop/developer-tools/packages/app-sdk/src/server/qiqi-erp.js';
export { defineTool } from '../../../../TruthLoop/developer-tools/packages/app-sdk/src/server/agents/index.js';
