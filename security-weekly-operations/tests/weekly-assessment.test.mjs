import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { assertAgentManifest, assertAgentSchema } from '../node_modules/@77-zhike/app-sdk/src/toolchain/agents/manifest.js';

const mockFollowupStore = new Map();

async function compile(entry) {
  const compiled = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [{
      name: 'sdk-server-fixture',
      setup(p) {
        p.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
        p.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `
            export const defineAgent = d => d;
            export const defineTool = d => d;
            export const getCurrentUser = () => ({ workspaceMemberId: 'poc-member' });
            export const getSetting = async key => ({ value: globalThis.__mockFollowups?.get(key) ?? null, revision: 1 });
            export const getQiqiErpSession = async () => ({ externalTenantId: 'DEMO_TENANT_0001', externalUserId: 'test-user', apiOrigin: 'https://ai-gateway.77hub.com', graphql: async () => ({}) });
            export const kv = { get: async () => globalThis.__mockAssessmentSnapshotJson ?? null, set: async () => {}, setIfAbsent: async () => true, delete: async () => {} };
          `,
        }));
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
}

globalThis.__mockFollowups = mockFollowupStore;

const { buildCrossDomainDiagnosis, buildExecutiveAssessment } = await compile('src/server/dashboard/diagnosis.ts');
const { isCrossDomainDiagnosis, isExecutiveAssessment, assessmentPrompt } = await compile('src/shared/assessment.ts');
const { default: agentDef } = await compile('src/app/agents/weekly-analyst/agent.ts');
const { default: readEvidenceTool } = await compile('src/app/agents/weekly-analyst/read-weekly-evidence.tools.ts');
const { default: createBriefTool } = await compile('src/app/agents/weekly-analyst/create-weekly-brief.tools.ts');
const { default: readDiagnosisTool } = await compile('src/app/agents/weekly-analyst/read-cross-domain-diagnosis.tools.ts');
const { default: createAssessmentTool } = await compile('src/app/agents/weekly-analyst/create-executive-assessment.tools.ts');
const snapshot = JSON.parse(await readFile('src/server/dashboard/snapshot.json', 'utf8'));
globalThis.__mockAssessmentSnapshotJson = JSON.stringify(snapshot);

const ownerAccess = {
  role: 'owner',
  department: '管理二部',
  departments: ['管理一部', '管理二部', '管理三部', '管理四部', '管理六部', '管理七部', '特保队'],
};

function sampleReasoning(diagnosis) {
  const firstRow = diagnosis.resonanceRows[0];
  const entity = firstRow?.entity ?? diagnosis.scope;
  const dept = firstRow?.department ?? diagnosis.scope;
  return {
    scope: diagnosis.scope,
    week: diagnosis.week,
    ...(diagnosis.project ? { project: diagnosis.project } : {}),
    focus: diagnosis.focus,
    executiveVerdict: `本期 ${diagnosis.scope} 存在跨维风险叠加，建议周一经营复盘会优先核对 ${entity} 的多维联动与跟进闭环。`,
    priorityFindings: [{
      entity,
      department: dept,
      severity: 'high',
      headline: `${entity} 多维指标同期触发关注`,
      rationale: `系统核定 ${entity} 触发 ${firstRow?.riskDims ?? 0} 个风险维度，需结合现场台账核实是否存在管理松动。`,
      boundary: '多维同期异常仅代表关注优先级，原因与责任归属须结合原单核实。',
    }],
    meetingAgenda: [{
      target: entity,
      topic: '多维风险核对',
      question: `请 ${dept} 说明 ${entity} 本期多维异常的真实原因及下周整改节点。`,
      evidenceToCheck: '原始排班考勤表、保安证花名册与督导整改回执',
    }],
    actionRecommendations: [
      {
        horizon: 'this_week',
        target: entity,
        action: `核查 ${entity} 现场人员配置与关键合规台账，补录人工跟进计划。`,
        expectedOutcome: '周三前提交核查回执并在看板补录跟进状态',
      },
      {
        horizon: 'preventive',
        target: diagnosis.validEntities.departments[0] ?? entity,
        action: '建立跨周同项复现预警机制，防止同类问题连续两周出现。',
        expectedOutcome: '下周督导复现项清零',
      },
    ],
  };
}

test('AI 深度评估双工具 Schema 与 weekly-analyst Agent Manifest 均通过 SDK 强校验', () => {
  assertAgentSchema(readDiagnosisTool.inputSchema);
  assertAgentSchema(readDiagnosisTool.outputSchema);
  assertAgentSchema(createAssessmentTool.inputSchema);
  assertAgentSchema(createAssessmentTool.outputSchema);
  const promptBytes = Buffer.byteLength(agentDef.systemPrompt, 'utf8');
  assert(promptBytes <= 16384, `systemPrompt 超出 16KB 预算: ${promptBytes}`);
  assertAgentManifest({
    key: 'weekly-analyst',
    name: agentDef.name,
    systemPrompt: agentDef.systemPrompt,
    tools: [readEvidenceTool, createBriefTool, readDiagnosisTool, createAssessmentTool].map(t => ({
      artifact: 'server',
      key: t.key,
      entry: `agent-tool/weekly-analyst/${t.key}`,
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      outputSchema: t.outputSchema,
      clientResult: t.clientResult,
    })),
  });
});

test('支持老板全司 / 管理二部 / 非管理二部 / 单项目 360° 体检及双周切换，payload 严控在 48KB 内', async () => {
  mockFollowupStore.clear();
  for (const query of [
    { scope: '全公司', week: 'current' },
    { scope: '全公司', week: 'prior' },
    { scope: '管理二部', week: 'current' },
    { scope: '管理二部', week: 'prior' },
    { scope: '管理一部', week: 'current' },
    { scope: '管理二部', week: 'current', project: '示例智慧园区-264' },
    { scope: '管理二部', week: 'current', project: '示例创新基地-053' },
  ]) {
    const diagnosis = await readDiagnosisTool.execute(query);
    assert(isCrossDomainDiagnosis(diagnosis), `diagnosis 合同校验失败: ${JSON.stringify(query)}`);
    assert(Buffer.byteLength(JSON.stringify(diagnosis), 'utf8') < 48000);

    const report = await createAssessmentTool.execute(sampleReasoning(diagnosis));
    assert(isExecutiveAssessment(report), `assessment 合同校验失败: ${JSON.stringify(query)}`);
    assert(Buffer.byteLength(JSON.stringify(report), 'utf8') < 48000);
  }

  // 验证管理二部客户敞口按真实 ERP customer 字段聚合
  const m2 = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, ownerAccess);
  assert.equal(m2.mode, 'department');
  assert(m2.accountExposures.some(a => a.account.includes('示例智慧园区-264')));
  assert(m2.accountExposures.length >= 2, '应聚合出管理二部多家客户敞口');

  // 验证非管理二部诚实标注未采集，不编造假数据
  const m1 = buildCrossDomainDiagnosis({ scope: '管理一部', week: 'current' }, ownerAccess);
  assert.equal(m1.dataCoverage.find(c => c.module.includes('保安证'))?.status, 'unavailable');
});

test('非硬编码验证：底层快照变动与真实人工跟进写入会实时驱动共振矩阵、KPI、敞口与闭环状态变化', () => {
  const baseline = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, ownerAccess, []);
  const targetRow = baseline.resonanceRows[0];
  assert(targetRow, '管理二部应存在共振行');
  assert.equal(targetRow.followupStatus, 'untracked');
  assert(baseline.followupSummary.untrackedHighRisk.includes(targetRow.entity));

  // 1) 写入真实人工跟进，应实时切换为 tracked 并移出 untrackedHighRisk
  const realFollowups = [{
    id: 'real-1',
    department: '管理二部',
    project: targetRow.entity,
    topic: '跨维整改',
    owner: '张经理',
    status: '跟进中',
    note: '已约谈项目队长核对配置与证照',
    updatedAt: '2026-11-16',
  }];
  const withFollowup = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, ownerAccess, realFollowups);
  const updatedRow = withFollowup.resonanceRows.find(r => r.entity === targetRow.entity);
  assert.equal(updatedRow?.followupStatus, 'tracked');
  assert(withFollowup.followupSummary.trackedEntities.includes(targetRow.entity));
  assert(!withFollowup.followupSummary.untrackedHighRisk.includes(targetRow.entity));

  // 2) 写入带「演示/示例」字样的演示跟进，应被自动忽略
  const demoFollowups = [{
    id: 'demo-1',
    department: '管理二部',
    project: targetRow.entity,
    topic: '演示交办',
    owner: '示例',
    status: '待办',
    note: '演示数据不计入',
    updatedAt: '2026-11-16',
  }];
  const withDemo = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, ownerAccess, demoFollowups);
  assert.equal(withDemo.followupSummary.totalRecords, 0);
  assert.equal(withDemo.resonanceRows.find(r => r.entity === targetRow.entity)?.followupStatus, 'untracked');

  // 3) 变更源快照中的财务未收金额，KPI 和客户敞口必须实时随之改变
  const mutated = structuredClone(snapshot);
  const topCustRec = mutated.verified.finance.records.find(r => r.customer.includes('示例智慧园区-264'));
  assert(topCustRec);
  const deltaFen = 200_000_000; // +200 万元
  topCustRec.outstandingAmountFen += deltaFen;
  const afterMutate = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, ownerAccess, [], mutated);
  const baseTop = baseline.accountExposures.find(a => a.account.includes('示例智慧园区-264'));
  const nextTop = afterMutate.accountExposures.find(a => a.account.includes('示例智慧园区-264'));
  assert.equal(Number((nextTop.outstandingWan - baseTop.outstandingWan).toFixed(2)), 200);
  assert.notEqual(afterMutate.kpis[2].value, baseline.kpis[2].value);
});

test('安全与防幻觉门禁：经理越权、捏造实体名与非法数值字段均被服务端强拒绝', () => {
  const managerAccess = { role: 'manager', department: '管理二部', departments: ['管理二部'] };
  assert.throws(() => buildCrossDomainDiagnosis({ scope: '全公司', week: 'current' }, managerAccess), /不能读取/);
  assert.throws(() => buildCrossDomainDiagnosis({ scope: '管理一部', week: 'current' }, managerAccess), /不能读取/);

  const diag = buildCrossDomainDiagnosis({ scope: '管理二部', week: 'current' }, managerAccess);
  const validInput = sampleReasoning(diag);

  // 伪造项目名必须拒绝
  const fakeEntity = structuredClone(validInput);
  fakeEntity.priorityFindings[0].entity = '不存在的伪造大厦';
  assert.throws(() => buildExecutiveAssessment(fakeEntity, managerAccess), /拒绝输出未核验实体/);

  // 伪造追问目标必须拒绝
  const fakeTarget = structuredClone(validInput);
  fakeTarget.meetingAgenda[0].target = '管理一部';
  assert.throws(() => buildExecutiveAssessment(fakeTarget, managerAccess), /拒绝输出未核验实体/);

  // 含伪造片段的多对象拼接必须拒绝；经理视角不得使用全司治理对象
  const mixedFake = structuredClone(validInput);
  mixedFake.actionRecommendations[0].target = '管理二部、不存在的伪造部门';
  assert.throws(() => buildExecutiveAssessment(mixedFake, managerAccess), /拒绝输出未核验实体/);
  const mgrGov = structuredClone(validInput);
  mgrGov.actionRecommendations[0].target = '品保部';
  assert.throws(() => buildExecutiveAssessment(mgrGov, managerAccess), /拒绝输出未核验实体/);

  // 合法的带角色/范围后缀与多白名单联合对象在对应权限内应平滑通过（适配真实 LLM 表达）
  const ownerDiag = buildCrossDomainDiagnosis({ scope: '全公司', week: 'current' }, ownerAccess);
  const ownerInput = sampleReasoning(ownerDiag);
  ownerInput.meetingAgenda[0].target = '管理二部经理';
  ownerInput.actionRecommendations[0].target = '管理二部、管理七部';
  ownerInput.actionRecommendations[1].target = '品保部、各业务部门';
  assert(isExecutiveAssessment(buildExecutiveAssessment(ownerInput, ownerAccess)));

  // 回归验证（管理一部场景）：双真实项目斜杠拼接与全体项目后缀均正常通过
  const m1Diag = buildCrossDomainDiagnosis({ scope: '管理一部', week: 'current' }, ownerAccess);
  const m1Input = sampleReasoning(m1Diag);
  m1Input.priorityFindings[0].entity = '示例科研园区-001/示例商务大厦-002';
  m1Input.actionRecommendations[0].target = '示例产业中心-003/示例科技广场-004';
  m1Input.actionRecommendations[1].target = '管理一部全体项目';
  assert(isExecutiveAssessment(buildExecutiveAssessment(m1Input, ownerAccess)));
  const m1MixedFake = structuredClone(m1Input);
  m1MixedFake.priorityFindings[0].entity = '示例科研园区-001/不存在的伪造项目';
  assert.throws(() => buildExecutiveAssessment(m1MixedFake, ownerAccess), /拒绝输出未核验实体/);

  // 注入未声明的数值字段必须拒绝
  assert.throws(() => buildExecutiveAssessment({ ...validInput, outstandingWan: 9999 }, managerAccess), /非法字段/);

  // Prompt 构造与范围同步
  assert.match(assessmentPrompt({ scope: '全公司', week: 'current', selectedProject: null }), /老板周会视角/);
  assert.match(assessmentPrompt({ scope: '管理二部', week: 'prior', selectedProject: null }), /管理二部.*上期/);
  assert.match(assessmentPrompt({ scope: '管理二部', week: 'current', selectedProject: '示例智慧园区-264' }), /示例智慧园区-264.*360°/);
});
