import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { projectDashboard } from '../src/server/dashboard/projection.js';
import { createPresentation } from '../src/app/weekly-dashboard/presentation.js';

const kvStore = new Map();
let erpGraphqlHandler = async () => ({});

globalThis.__erpTestRuntime = {
  kvStore,
  getGraphql: () => erpGraphqlHandler,
};

async function compileModule(entry) {
  const output = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    plugins: [{
      name: 'erp-sdk-fixture',
      setup(p) {
        p.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
        p.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `
            export const getCurrentUser = () => ({ workspaceMemberId: 'member-1' });
            export const getQiqiErpSession = async () => ({
              externalTenantId: 'DEMO_TENANT_0001',
              externalUserId: 'erp-user-1',
              apiOrigin: 'https://ai-gateway.77hub.com',
              graphql: (...args) => globalThis.__erpTestRuntime.getGraphql()(...args),
            });
            export const kv = {
              get: async key => globalThis.__erpTestRuntime.kvStore.get(key) ?? null,
              set: async (key, val) => { globalThis.__erpTestRuntime.kvStore.set(key, val); },
              setIfAbsent: async () => true,
              delete: async key => { globalThis.__erpTestRuntime.kvStore.delete(key); },
            };
          `,
        }));
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
}

const { buildWeeklySnapshotFromErp, loadLiveWeeklySnapshot } = await compileModule('src/server/dashboard/erp-snapshot.ts');
const { buildWeeklyEvidence } = await compileModule('src/server/dashboard/analysis.ts');
const { buildCrossDomainDiagnosis } = await compileModule('src/server/dashboard/diagnosis.ts');

function createMockGraphqlClient({ failAttendance = false } = {}) {
  const calls = [];
  const graphql = async (payload, options) => {
    assert.equal(typeof payload.query, 'string');
    assert(payload.variables && typeof payload.variables === 'object', '必须通过 variables 传参');
    assert.equal(options?.timeoutMs, 30_000, '单次 GraphQL 聚合超时应显式透传为 30000ms');
    // 校验所有变量声明均为 Object!（零改写透传契约）
    assert(!/\$[A-Za-z0-9_]+:\s*Object(?!\!)/.test(payload.query), '所有 bindVars 变量应声明为 Object!');
    // L3 安全契约校验：criteriaStr 严禁单引号字面量
    for (const m of payload.query.matchAll(/criteriaStr:\s*"([^"]*)"/g)) {
      assert(!m[1].includes("'"), `criteriaStr 不允许出现单引号字面量: ${m[1]}`);
    }
    calls.push({ payload, options });

    if (payload.query.includes('userByStatus:')) {
      // 模拟 @77-zhike/app-sdk/server callV1 解包单层信封后的直接 data 返回
      return {
        userByStatus: [
            { status: '在职', cnt: 11269 },
            { status: '待离职', cnt: 192 },
            { status: '待入职', cnt: 19 },
          ],
          activeByDept: [
            { dept: '管理一部', cnt: 516 },
            { dept: '管理二部', cnt: 761 },
            { dept: null, cnt: 8304 },
          ],
          pendingExitByDept: [{ dept: '管理二部', cnt: 12 }],
          securityCertByDept: [
            { dept: '管理一部', cnt: 420 },
            { dept: '管理二部', cnt: 650 },
          ],
          currHiresByDept: [{ dept: '管理二部', cnt: 9 }],
          currExitsByDept: [{ dept: '管理二部', cnt: 4 }],
          priorHiresByDept: [{ dept: '管理二部', cnt: 6 }],
          priorExitsByDept: [{ dept: '管理二部', cnt: 5 }],
          idCardExpiring: { cnt: 70 },
          contractExpiring: { cnt: 18 },
          projectScaleByDept: [
            { dept: '管理二部', catParent: '0001', status: '进行中', scale: '中型', cnt: 47, reqSum: 740, fireReqSum: 147 },
            { dept: '管理一部', catParent: '0001', status: '进行中', scale: '小型', cnt: 40, reqSum: 500, fireReqSum: 105 },
            { dept: '外勤一部', catParent: '0002', status: '进行中', scale: '小型', cnt: 7, reqSum: 0, fireReqSum: 0 },
            { dept: '外勤一部', catParent: '0002', status: '已完工', scale: '小型', cnt: 62, reqSum: 0, fireReqSum: 0 },
          ],
          projectAddedCurr: [{ dept: '管理二部', catParent: '0001', cnt: 1 }],
          projectClosedCurr: [],
          projectDynamics: [
            {
              id: 'd1',
              businessDate: '2026-11-24',
              csDepartment: { name: '管理二部' },
              csProject: { name: '示例商务大厦-130' },
              csContent: '白班普通岗增加 1 人',
            },
          ],
          inspectionsByDept: [{ dept: '管理二部', cnt: 12 }],
          inspectionItems: [
            {
              pts: 2,
              desc: '台账登记不完整',
              hdr: {
                dt: '2026-11-24',
                p: { n: '示例商务大厦-130', d: { n: '管理二部' } },
              },
              kf: { n: '台账规范', t: { n: '一般违纪' } },
            },
          ],
          ackCountCurr: { cnt: 5 },
      };
    }

    if (payload.query.includes('activeLongProjects:')) {
      assert.equal(payload.variables.activeProjectStatus, '进行中');
      return {
        activeLongProjects: [
          {
            c: '1001',
            n: '示例商务大厦-130',
            d: { n: '管理二部' },
            req: 20,
            con: 20,
            age: 50,
          },
        ],
      };
    }

    if (payload.query.includes('expiringContracts:')) {
      assert(payload.query.includes('csProject.csDepartment.name'), '排班管理部应走 csProject.csDepartment 关联路径');
      return {
        expiringContracts: { cnt: 123, totalAmount: 5000000 },
        revByDept: [
          { dept: '管理二部', cnt: 27, totalAmount: 9906200 },
          { dept: '管理一部', cnt: 34, totalAmount: 7814400 },
        ],
        revByCustomer: [
          { customer: '示例物业服务有限公司-001', dept: '管理二部', cnt: 23, totalAmount: 7104500, latestDate: '2026-11-20' },
          { customer: '历史老客户', dept: '管理一部', cnt: 4, totalAmount: 1200000, latestDate: '2026-08-10' },
        ],
        revAge1to30: { cnt: 5, totalAmount: 140100 },
        revAge31to60: { cnt: 2, totalAmount: 300000 },
        revAge61Plus: { cnt: 54, totalAmount: 17280500 },
        receiptSummary: { cnt: 120, totalAmount: 15000000, balanceAmount: 200000 },
        scheduleCurrByDept: [{ dept: '管理二部', cnt: 45 }],
        schedulePriorByDept: [{ dept: '管理二部', cnt: 42 }],
      };
    }

    if (payload.query.includes('shiftAttendanceCurr:')) {
      if (failAttendance) {
        const err = new Error('runtime_capability_timed_out');
        err.code = 'runtime_capability_timed_out';
        throw err;
      }
      return {
        shiftAttendanceCurr: [{ shift: '白班普通岗12小时', expected: 1200, actual: 1180 }],
        deptAttendanceCurr: [{ dept: '管理二部', expected: 1200, actual: 1180 }],
        deptAttendancePrior: [{ dept: '管理二部', expected: 1150, actual: 1120 }],
      };
    }

    throw new Error(`unexpected graphql query: ${payload.query.slice(0, 80)}`);
  };
  return { graphql, calls };
}

test('4 批 /erx/api/v1/graphql 参数化聚合组装全量真实数据、生成近 3 个月 13 周选项并彻底清零前端 mock', async () => {
  const { graphql, calls } = createMockGraphqlClient();
  const snap = await buildWeeklySnapshotFromErp({
    externalTenantId: 'DEMO_TENANT_0001',
    externalUserId: 'erp-user-1',
    apiOrigin: 'https://ai-gateway.77hub.com',
    graphql,
  }, new Date('2026-12-04T13:00:00+08:00'), '2026-11-23');

  assert.equal(calls.length, 4, '应恰好发出 4 批 /erx/api/v1/graphql 请求');
  assert.equal(snap.erpMeta.mode, 'live-graphql');
  assert.equal(snap.erpMeta.asOf, '2026-12-04');
  assert.equal(snap.erpMeta.selectedWeekStart, '2026-11-23');
  assert.equal(snap.erpMeta.weekOptions.length, 13);
  assert.equal(snap.erpMeta.weekOptions[0].value, '2026-11-30');
  assert.equal(snap.erpMeta.loadedSources.length, 4);
  assert.equal(snap.erpMeta.unavailableSources.length, 0);

  // 真实聚合指标验证
  assert.equal(snap.erpMeta.liveSummary.activeHeadcount, 1277); // 516 + 761
  assert.equal(snap.erpMeta.liveSummary.requiredHeadcount, 1240); // 740 + 500
  assert.equal(snap.erpMeta.liveSummary.securityCertCount, 1070); // 420 + 650
  assert.equal(snap.erpMeta.liveSummary.currHires, 9);
  assert.equal(snap.erpMeta.liveSummary.currExits, 4);
  assert.equal(snap.review.projectManagement.longTotals[0], 87);
  assert.equal(snap.review.projectManagement.temporaryTotals[0], 7);
  assert.equal(snap.financeArchive.company.balance, 1_772_060_000); // (9906200 + 7814400) * 100
  assert.deepEqual(snap.demo.temporary, []);

  // 全量 4 页签渲染：无 NaN/undefined、无旧 mock 硬编码、含 13 周真实下拉选项
  const access = { role: 'owner', department: '管理二部', departments: snap.departments.map(d => d.name) };
  const ownerProjected = projectDashboard(snap, access);
  for (const tab of ['people', 'long', 'temporary', 'finance']) {
    const p = createPresentation(ownerProjected, {
      isOwner: true, isVisitingOwner: false, scope: '全公司', departments: access.departments,
      week: 'current', tab, longView: 'overview', inspectionView: 'projects', inspectionSearch: '',
      selectedSignal: null, selectedProject: null,
    });
    assert.equal(typeof p.main, 'string');
    assert(!/\bNaN\b|\bundefined\b/.test(p.main), `tab ${tab} rendered NaN/undefined`);
    assert(!p.main.includes('2,685'), `tab ${tab} still contains hardcoded mock 2,685`);
    assert(!p.main.includes('示例·临时值守任务'), `tab ${tab} still contains fallback demo row`);
    assert(p.header.heading.includes('value="2026-11-30"'), 'header 应包含本周真实选项');
    assert(p.header.heading.includes('value="2026-11-23" selected'), 'header 应选中传入的 weekStart');
  }

  const evidence = buildWeeklyEvidence({ scope: '全公司', week: 'current', section: 'overview' }, access, [], snap);
  assert.equal(evidence.source, '企企 ERP 网关 (/erx/api/v1) 实时');
  const diag = buildCrossDomainDiagnosis({ scope: '全公司', week: 'current' }, access, [], snap);
  assert.equal(diag.type, 'cross-domain-diagnosis-v1');
});

test('考勤大表批次超时独立隔离，不影响其余 3 批实时数据', async () => {
  const { graphql } = createMockGraphqlClient({ failAttendance: true });
  const snap = await buildWeeklySnapshotFromErp({
    externalTenantId: 'DEMO_TENANT_0001',
    externalUserId: 'erp-user-1',
    apiOrigin: 'https://ai-gateway.77hub.com',
    graphql,
  }, new Date('2026-12-04T13:00:00+08:00'));

  assert.equal(snap.erpMeta.loadedSources.length, 3);
  assert.equal(snap.erpMeta.unavailableSources.length, 1);
  assert(snap.erpMeta.unavailableSources[0].source.includes('CsAttendanceDetail'));
  assert.equal(snap.review.projectManagement.longTotals[0], 87);
});

test('loadLiveWeeklySnapshot 按 weekStart 隔离 KV 缓存并支持 forceRefresh', async () => {
  kvStore.clear();
  const mock = createMockGraphqlClient();
  erpGraphqlHandler = mock.graphql;

  await loadLiveWeeklySnapshot({ weekStart: '2026-11-23' });
  assert.equal(mock.calls.length, 4);

  await loadLiveWeeklySnapshot({ weekStart: '2026-11-23' });
  assert.equal(mock.calls.length, 4, '同一周次应命中 KV 缓存');

  await loadLiveWeeklySnapshot({ weekStart: '2026-11-16' });
  assert.equal(mock.calls.length, 8, '切换周次应独立查询 ERP');

  await loadLiveWeeklySnapshot({ weekStart: '2026-11-16', forceRefresh: true });
  assert.equal(mock.calls.length, 12, 'forceRefresh 应强制重查');
});

test('部分批次失败不写入长期 KV 缓存，且实时模式下客户账期与管理二部财务口径不混淆', async () => {
  kvStore.clear();
  const failMock = createMockGraphqlClient({ failAttendance: true });
  erpGraphqlHandler = failMock.graphql;
  await loadLiveWeeklySnapshot({ weekStart: '2026-11-23' });
  assert.equal(kvStore.size, 0, '部分批次失败时不应写入 KV 缓存');

  const okMock = createMockGraphqlClient();
  erpGraphqlHandler = okMock.graphql;
  const snap = await loadLiveWeeklySnapshot({ weekStart: '2026-11-23' });
  assert.equal(kvStore.size, 1, '全部 4 批成功时应写入 KV 缓存');

  const recentRec = snap.verified.finance.records.find(r => r.customer === '示例物业服务有限公司-001');
  const oldRec = snap.verified.finance.records.find(r => r.customer === '历史老客户');
  assert.equal(recentRec.expectedReceiptAgeBand, '1–30天');
  assert.equal(oldRec.expectedReceiptAgeBand, '61天及以上');

  // 管理二部实时财务页应显示管理二部自己的 990.62 万元，而不是全公司 1,772.06 万元或旧硬编码 16/98
  const b2Pres = createPresentation(snap, {
    isOwner: false, isVisitingOwner: true, scope: '管理二部', departments: ['管理二部', '管理一部'],
    week: 'current', tab: 'finance', longView: 'overview', inspectionView: 'projects',
    inspectionSearch: '', selectedSignal: null, selectedProject: null,
  });
  assert(b2Pres.main.includes('990.62'), '管理二部财务页应展示本组收入确认 990.62 万元');
  assert(!b2Pres.main.includes('1,772.06'), '管理二部财务页不应误用全公司金额');
  assert(!b2Pres.main.includes('逐笔记录'), '实时模式不应出现管理二部旧 PoC 硬编码 98 条逐笔记录');
  assert(!b2Pres.main.includes('11/19'), '实时模式不应出现固化 11/19 日期');
  assert(!b2Pres.main.includes('11/9–15'), '实时模式不应出现固化 11/9–15 日期');

  // AI 工具带 weekStart 不报非法字段，且 validEntities.projects 严格 <= 300
  const access = { role: 'owner', department: '管理二部', departments: ['管理二部', '管理一部'] };
  const ev = buildWeeklyEvidence({ scope: '管理二部', week: 'current', weekStart: '2026-11-23', section: 'overview' }, access, [], snap);
  assert.equal(ev.type, 'weekly-evidence-v1');
  assert(!ev.period.includes('11-22') && !ev.period.includes('11-09'), '实时模式 overview 不应含旧固化日期');

  const moveEv = buildWeeklyEvidence({ scope: '管理二部', week: 'current', weekStart: '2026-11-23', section: 'movement' }, access, [], snap);
  assert.equal(moveEv.rows.length, 1, '部门视角 movement 应只返回本部门行');
  assert.equal(moveEv.rows[0][0], '管理二部');
  assert(moveEv.period.includes('2026-11-23 至 2026-11-29'));

  const inspEv = buildWeeklyEvidence({ scope: '管理二部', week: 'current', weekStart: '2026-11-23', section: 'inspections' }, access, [], snap);
  assert.equal(inspEv.rows.length, 1, '2026-11-24 的督导记录不应被旧 2026-11-15 截止日过滤');

  const finEv = buildWeeklyEvidence({ scope: '管理二部', week: 'current', weekStart: '2026-11-23', section: 'finance' }, access, [], snap);
  assert(finEv.metrics.some(m => m.value.includes('710.45')), '部门视角 finance 应只汇总本部门客户金额');

  const diagWithWeek = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current', weekStart: '2026-11-23' }, access, [], snap);
  assert.equal(diagWithWeek.type, 'cross-domain-diagnosis-v1');
  assert(diagWithWeek.validEntities.projects.length <= 300);
  assert(!JSON.stringify(diagWithWeek.dataCoverage).includes('11/19'), '实时诊断 dataCoverage 不应含固化 11/19');
});
