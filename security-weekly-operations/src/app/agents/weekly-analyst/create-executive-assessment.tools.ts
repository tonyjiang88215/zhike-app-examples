import { defineTool, getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getDashboardAccess } from '../../../server/dashboard/access.js';
import { buildCrossDomainDiagnosis, buildExecutiveAssessment } from '../../../server/dashboard/diagnosis.js';
import { loadLiveWeeklySnapshot } from '../../../server/dashboard/erp-snapshot.js';
import { loadFollowupsForDepartments } from '../../../server/dashboard/followups.js';
import type { AssessmentInput } from '../../../shared/assessment.js';

async function loadScopedFollowups(scope: string, departments: string[]) {
  const targets = scope === '全公司' ? departments : departments.includes(scope) ? [scope] : [];
  const stores = await loadFollowupsForDepartments(targets, getSetting, 4);
  return Object.values(stores).flatMap(s => s.records);
}

export default defineTool({
  key: 'create-executive-assessment',
  name: '生成 AI 深度经营评估报告',
  description: '在先调用 read-cross-domain-diagnosis 读取真实跨维事实后调用本工具，生成可在 App 宽版窗口打开的深度经营评估报告。所有精确数字、7 维共振矩阵、客户未收敞口与红线均由服务端代码二次重算锁死；AI 仅传入经实体白名单校验的经营定调、核心研判、周会追问清单与行动建议。普通简短问答不调用。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      scope: { type: 'string', minLength: 1, maxLength: 100 },
      week: { type: 'string', enum: ['current', 'prior'] },
      weekStart: { type: 'string', maxLength: 20 },
      project: { type: 'string', maxLength: 200 },
      focus: { type: 'string', enum: ['comprehensive', 'finance', 'compliance', 'operations'] },
      executiveVerdict: { type: 'string', minLength: 10, maxLength: 260 },
      priorityFindings: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entity: { type: 'string', minLength: 1, maxLength: 120, description: '必须直接取自 read-cross-domain-diagnosis 返回的 validEntities（部门、项目或客户精确原名），尽量每条写单个精确名称。' },
            department: { type: 'string', minLength: 1, maxLength: 60 },
            severity: { type: 'string', enum: ['high', 'warn'] },
            headline: { type: 'string', minLength: 4, maxLength: 100 },
            rationale: { type: 'string', minLength: 10, maxLength: 360 },
            boundary: { type: 'string', minLength: 6, maxLength: 200 },
          },
          required: ['entity', 'department', 'severity', 'headline', 'rationale', 'boundary'],
        },
      },
      meetingAgenda: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            target: { type: 'string', minLength: 1, maxLength: 120, description: '直接填 validEntities 中的真实部门、项目或客户精确名称（如「管理二部」「示例商业大厦-001」）。' },
            topic: { type: 'string', minLength: 2, maxLength: 80 },
            question: { type: 'string', minLength: 6, maxLength: 240 },
            evidenceToCheck: { type: 'string', minLength: 4, maxLength: 180 },
          },
          required: ['target', 'topic', 'question', 'evidenceToCheck'],
        },
      },
      actionRecommendations: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            horizon: { type: 'string', enum: ['this_week', 'preventive'] },
            target: { type: 'string', minLength: 1, maxLength: 120, description: '直接填 validEntities 中的真实部门、项目或客户精确名称，不要捏造未出现的实体。' },
            action: { type: 'string', minLength: 6, maxLength: 220 },
            expectedOutcome: { type: 'string', minLength: 4, maxLength: 160 },
          },
          required: ['horizon', 'target', 'action', 'expectedOutcome'],
        },
      },
    },
    required: ['scope', 'week', 'executiveVerdict', 'priorityFindings', 'meetingAgenda', 'actionRecommendations'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { type: 'string', const: 'executive-assessment-v1' },
      title: { type: 'string', maxLength: 250 },
      scope: { type: 'string', maxLength: 100 },
      week: { type: 'string', enum: ['current', 'prior'] },
      project: { type: 'string', maxLength: 200 },
      focus: { type: 'string', enum: ['comprehensive', 'finance', 'compliance', 'operations'] },
      mode: { type: 'string', enum: ['owner', 'department', 'project'] },
      executiveVerdict: { type: 'string', maxLength: 260 },
      priorityFindings: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entity: { type: 'string', maxLength: 120 },
            department: { type: 'string', maxLength: 60 },
            severity: { type: 'string', enum: ['high', 'warn'] },
            headline: { type: 'string', maxLength: 100 },
            rationale: { type: 'string', maxLength: 360 },
            boundary: { type: 'string', maxLength: 200 },
          },
          required: ['entity', 'department', 'severity', 'headline', 'rationale', 'boundary'],
        },
      },
      meetingAgenda: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            target: { type: 'string', maxLength: 120 },
            topic: { type: 'string', maxLength: 80 },
            question: { type: 'string', maxLength: 240 },
            evidenceToCheck: { type: 'string', maxLength: 180 },
          },
          required: ['target', 'topic', 'question', 'evidenceToCheck'],
        },
      },
      actionRecommendations: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            horizon: { type: 'string', enum: ['this_week', 'preventive'] },
            target: { type: 'string', maxLength: 120 },
            action: { type: 'string', maxLength: 220 },
            expectedOutcome: { type: 'string', maxLength: 160 },
          },
          required: ['horizon', 'target', 'action', 'expectedOutcome'],
        },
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
    required: ['type', 'title', 'scope', 'week', 'project', 'focus', 'mode', 'executiveVerdict', 'priorityFindings', 'meetingAgenda', 'actionRecommendations', 'kpis', 'resonanceRows', 'accountExposures', 'redlines', 'followupSummary', 'dataCoverage', 'notes'],
  },
  clientResult: 'output',
  async execute(input: AssessmentInput) {
    getCurrentUser();
    const live = await loadLiveWeeklySnapshot({ weekStart: input.weekStart });
    const access = getDashboardAccess(live.departments.map(d => d.name).filter(Boolean));
    buildCrossDomainDiagnosis({ scope: input.scope, week: input.week, project: input.project, focus: input.focus }, access, [], live);
    const followups = await loadScopedFollowups(input.scope, access.departments);
    return buildExecutiveAssessment(input, access, followups, live);
  },
});
