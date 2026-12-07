import { build } from 'esbuild';
import { resolve } from 'node:path';
import { parseGraphqlListQuery } from './graphql-mock.mjs';
export function wrapFixtureClient(fn) {
  return {
    async graphql(body) {
      const args = parseGraphqlListQuery(body);
      const res = await fn('/erx/api/v1/graphql', args);
      if (res && res.rows !== undefined) return res;
      return { rows: res?.data?.list ?? [], total: { count: res?.data?.page?.count ?? res?.data?.list?.length ?? 0 } };
    },
  };
}
export async function projectService(entry = 'src/server/project-workbench/read.ts') {
const graphqlMockPath = JSON.stringify(resolve('tests/helpers/graphql-mock.mjs'));
const runtimeSdkPath = JSON.stringify(resolve('tests/helpers/runtime-sdk.mjs'));
const built = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'current-user-port', setup(plugin) {
  plugin.onResolve({ filter: /erp-api\.js$/ }, () => ({ path: 'erp', namespace: 'port' }));
  plugin.onResolve({ filter: /^@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'sdk-port' }));
  plugin.onLoad({ filter: /.*/, namespace: 'sdk-port' }, () => ({ resolveDir: process.cwd(), contents: `export { compileQiqiErpSelection, queryQiqiErpList } from ${runtimeSdkPath}; export const defineTool=value=>value; export const getCurrentUser=()=>({workspaceMemberId:'m1'}),getWorkspaceConnection=()=>({id:'c1',generation:'g1'}),getSetting=async()=>({value:null}),kv={get:async k=>globalThis.projectReadTest.cache.get(k)??null,set:async(k,v)=>globalThis.projectReadTest.cache.set(k,v)};` }));
  plugin.onLoad({ filter: /.*/, namespace: 'port' }, () => ({ resolveDir: process.cwd(), contents: `
    import { parseGraphqlListQuery } from ${graphqlMockPath};
    function wrapClient(fn) {
      return {
        async graphql(body) {
          const query = parseGraphqlListQuery(body);
          const response = await fn('/erx/api/v1/graphql', { ...query, page: true });
          if (response && response.rows !== undefined) return response;
          const list = response?.data?.list ?? [];
          const count = response?.data?.page?.count ?? list.length;
          return { rows: list, total: { count } };
        },
        async queryReport(id, options) {
          return fn('/erx/api/v1/reports/' + encodeURIComponent(id) + '/query', { id, ...options });
        },
      };
    }
    export async function createCurrentUserErp(){ globalThis.projectReadTest.identities++; if(globalThis.projectReadTest.denied)throw new Error('permission_denied'); return wrapClient((...args)=>globalThis.projectReadTest.request(...args)); }
    export async function createWorkspaceMemberErp(){return {erp:await createCurrentUserErp(),externalTenantId:'t1',mapping:{linkId:'l1',revision:1,externalId:'u1'}};}
  ` }));
} }] });
return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
}
export const stage = { id: 's1', projectId: 'p1', name: '诊断', statusId: 'TaskStatus.doing', planEndDate: '2026-10-15', mustSubmitDeliverable: true, subDeliverablesCount: 0, planHours: 24, workingHoursEffective: 28 };
export const project = { id: 'p1', code: 'P1', name: '项目甲', customerId: 'c1', customer: { id: 'c1', name: '客户甲' }, ownerUserId: 'u1', ownerUser: { id: 'u1', name: '负责人甲' }, projectStageId: 's1', billStatus: 'BillStatus.effective', convRateD2h: 8, stagesCount: 1, stages: [stage] };
export const task = { id: 't1', projectId: 'p1', projectStageId: 's1', name: '编写诊断', statusId: 'TaskStatus.doing', workingHoursEffective: 28, assignmentsCount: 1, assignments: [{ id: 'a1', taskId: 't1', scheduledDuration: 3, userId: 'u1', user: { id: 'u1', name: '负责人甲' } }] };
export function fixture(overrides = {}) {
  const root = structuredClone(project), calls = [];
  const port = globalThis.projectReadTest = { cache: new Map(), identities: 0, denied: false, async request(path, query) {
    calls.push({ path, ...query });
    if (overrides.request) return overrides.request(path, query, root);
    let list = [];
    if (query.objectType === 'Project') {
      if (query.fields.some(f => f.fieldName === 'progress')) list = [{ id: 'p1', progressCount: 1, progress: [{ id: 'r1', projectId: 'p1', projectStageId: 's1', businessDate: '2026-10-14', description: '客户提出补充范围，尚未确认。' }] }];
      else if (query.fields.some(f => f.fieldName === 'deliverables')) list = [{ id: 'p1', deliverablesCount: 0, deliverables: [] }];
      else list = overrides.hidden ? [] : [root];
    }
    if (query.objectType === 'ProjectSchedule') list = [{ id: 'sch1', projectId: 'p1', billStatus: 'BillStatus.effective', tasksCount: 1, tasks: [structuredClone(task)] }];
    if (query.objectType === 'WorkTask' && overrides.foreignTask) list = [{ ...task, billStatus: 'BillStatus.effective', projectId: 'p2' }];
    if (overrides.mutate) list = overrides.mutate(query, list);
    return { data: { list, page: { count: list.length } } };
  } };
  return { root, calls, port };
}
