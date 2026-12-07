import { defineTool, getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getDashboardAccess } from '../../../server/dashboard/access.js';
import { buildCrossDomainDiagnosis } from '../../../server/dashboard/diagnosis.js';
import { loadLiveWeeklySnapshot } from '../../../server/dashboard/erp-snapshot.js';
import { loadFollowupsForDepartments } from '../../../server/dashboard/followups.js';
import type { DiagnosisQuery } from '../../../shared/assessment.js';

async function loadScopedFollowups(scope: string, departments: string[]) {
  const targets = scope === '全公司' ? departments : departments.includes(scope) ? [scope] : [];
  const stores = await loadFollowupsForDepartments(targets, getSetting, 4);
  return Object.values(stores).flatMap(s => s.records);
}

export default defineTool({
  key: 'read-cross-domain-diagnosis',
  name: '读取跨板块共振诊断事实',
  description: '一次读取当前范围（全公司/指定部门/单项目）在人员配置、保安证、超龄、考勤、督导复现、项目动态、客户未收余额与真实人工跟进等 7 个维度的确定性交叉诊断包。做经营深度体检、周会评估或跨板块综合分析前必须先调用本工具；返回的 validEntities 是后续生成评估报告唯一允许引用的真实实体白名单。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      scope: { type: 'string', minLength: 1, maxLength: 100 },
      week: { type: 'string', enum: ['current', 'prior'] },
      weekStart: { type: 'string', maxLength: 20 },
      project: { type: 'string', maxLength: 200 },
      focus: { type: 'string', enum: ['comprehensive', 'finance', 'compliance', 'operations'] },
    },
    required: ['scope', 'week'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { type: 'string', const: 'cross-domain-diagnosis-v1' },
      scope: { type: 'string', maxLength: 100 },
      week: { type: 'string', enum: ['current', 'prior'] },
      project: { type: 'string', maxLength: 200 },
      focus: { type: 'string', enum: ['comprehensive', 'finance', 'compliance', 'operations'] },
      mode: { type: 'string', enum: ['owner', 'department', 'project'] },
      validEntities: {
        type: 'object',
        additionalProperties: false,
        properties: {
          departments: { type: 'array', maxItems: 32, items: { type: 'string', maxLength: 100 } },
          projects: { type: 'array', maxItems: 300, items: { type: 'string', maxLength: 200 } },
          accounts: { type: 'array', maxItems: 64, items: { type: 'string', maxLength: 200 } },
        },
        required: ['departments', 'projects', 'accounts'],
      },
      kpis: {
        type: 'array',
        maxItems: 6,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', maxLength: 100 },
            value: { type: 'string', maxLength: 100 },
            note: { type: 'string', maxLength: 200 },
            tone: { type: 'string', enum: ['neutral', 'warn', 'danger', 'good'] },
          },
          required: ['label', 'value', 'note', 'tone'],
        },
      },
      resonanceRows: {
        type: 'array',
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entity: { type: 'string', maxLength: 200 },
            department: { type: 'string', maxLength: 100 },
            riskDims: { type: 'integer', minimum: 0, maximum: 7 },
            cells: {
              type: 'array',
              maxItems: 7,
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  dim: { type: 'string', maxLength: 40 },
                  level: { type: 'string', enum: ['high', 'warn', 'ok', 'na'] },
                  label: { type: 'string', maxLength: 80 },
                },
                required: ['dim', 'level', 'label'],
              },
            },
            followupStatus: { type: 'string', enum: ['tracked', 'untracked', 'na'] },
            summary: { type: 'string', maxLength: 400 },
          },
          required: ['entity', 'department', 'riskDims', 'cells', 'followupStatus', 'summary'],
        },
      },
      accountExposures: {
        type: 'array',
        maxItems: 8,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            account: { type: 'string', maxLength: 200 },
            department: { type: 'string', maxLength: 100 },
            projects: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 200 } },
            outstandingWan: { type: 'number', minimum: 0 },
            outstandingLabel: { type: 'string', maxLength: 80 },
            agingNote: { type: 'string', maxLength: 240 },
            serviceSignals: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 200 } },
            basisDate: { type: 'string', maxLength: 100 },
          },
          required: ['account', 'department', 'projects', 'outstandingWan', 'outstandingLabel', 'agingNote', 'serviceSignals', 'basisDate'],
        },
      },
      redlines: {
        type: 'array',
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', enum: ['repeat', 'dynamics', 'temporary', 'compliance'] },
            department: { type: 'string', maxLength: 100 },
            entity: { type: 'string', maxLength: 200 },
            severity: { type: 'string', enum: ['high', 'warn'] },
            title: { type: 'string', maxLength: 200 },
            detail: { type: 'string', maxLength: 400 },
            period: { type: 'string', maxLength: 120 },
          },
          required: ['kind', 'department', 'entity', 'severity', 'title', 'detail', 'period'],
        },
      },
      followupSummary: {
        type: 'object',
        additionalProperties: false,
        properties: {
          totalRecords: { type: 'integer', minimum: 0 },
          trackedEntities: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 200 } },
          untrackedHighRisk: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 200 } },
          note: { type: 'string', maxLength: 300 },
        },
        required: ['totalRecords', 'trackedEntities', 'untrackedHighRisk', 'note'],
      },
      dataCoverage: {
        type: 'array',
        maxItems: 8,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            module: { type: 'string', maxLength: 100 },
            period: { type: 'string', maxLength: 160 },
            status: { type: 'string', enum: ['available', 'partial', 'unavailable'] },
            note: { type: 'string', maxLength: 240 },
          },
          required: ['module', 'period', 'status', 'note'],
        },
      },
      notes: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 400 } },
    },
    required: ['type', 'scope', 'week', 'project', 'focus', 'mode', 'validEntities', 'kpis', 'resonanceRows', 'accountExposures', 'redlines', 'followupSummary', 'dataCoverage', 'notes'],
  },
  clientResult: 'output',
  async execute(input: DiagnosisQuery) {
    getCurrentUser();
    const live = await loadLiveWeeklySnapshot({ weekStart: input.weekStart });
    const access = getDashboardAccess(live.departments.map(d => d.name).filter(Boolean));
    // 先通过权限校验，再异步加载对应范围的真实跟进记录
    buildCrossDomainDiagnosis(input, access, [], live);
    const followups = await loadScopedFollowups(input.scope, access.departments);
    return buildCrossDomainDiagnosis(input, access, followups, live);
  },
});
