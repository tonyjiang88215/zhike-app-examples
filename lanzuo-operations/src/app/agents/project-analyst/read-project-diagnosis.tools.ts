import { defineTool, getCurrentUser } from '@77-zhike/app-sdk/server';
import { buildProjectDiagnosis, type ProjectDiagnosisInput } from '../../../shared/diagnosis.js';

export default defineTool({
  key: 'read-project-diagnosis',
  name: '读取项目经营跨维穿透依据',
  description: '读取企企ERP归集（含U8同步出入库单据与自定义技术表单）的项目经营交叉诊断事实。查看全盘组合时不传 projectId；查看单个项目时间线时传入精确 projectId（如 p1~p9）或项目名称。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      focus: { type: 'string', enum: ['comprehensive', 'cashflow', 'margin', 'asset'] },
      projectId: { type: 'string', maxLength: 120 },
    },
    required: [],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { type: 'string', const: 'lanzuo-project-diagnosis-v1' },
      mode: { type: 'string', enum: ['portfolio', 'single_project'] },
      scopeTitle: { type: 'string', maxLength: 200 },
      dataSourceNote: { type: 'string', maxLength: 300 },
      validEntities: { type: 'array', maxItems: 80, items: { type: 'string', maxLength: 160 } },
      summaryMetrics: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', maxLength: 100 },
            value: { type: 'string', maxLength: 200 },
          },
          required: ['label', 'value'],
        },
      },
      crossSignals: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            projectId: { type: 'string', maxLength: 40 },
            projectName: { type: 'string', maxLength: 200 },
            severity: { type: 'string', enum: ['high', 'warn', 'opportunity'] },
            headline: { type: 'string', maxLength: 300 },
            evidenceChain: { type: 'string', maxLength: 600 },
            ownerAction: { type: 'string', maxLength: 400 },
          },
          required: ['projectId', 'projectName', 'severity', 'headline', 'evidenceChain', 'ownerAction'],
        },
      },
      selectedProjectDetail: {
        type: 'object',
        additionalProperties: false,
        properties: {
          code: { type: 'string', maxLength: 80 },
          name: { type: 'string', maxLength: 200 },
          flow: { type: 'string', maxLength: 80 },
          stuckNode: { type: 'string', maxLength: 240 },
          marginBridgeNote: { type: 'string', maxLength: 240 },
          cashUnlockNote: { type: 'string', maxLength: 300 },
          wbsHighlights: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 500 } },
          budgetVariances: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 300 } },
        },
        required: ['code', 'name', 'flow', 'stuckNode', 'marginBridgeNote', 'cashUnlockNote', 'wbsHighlights', 'budgetVariances'],
      },
    },
    required: ['type', 'mode', 'scopeTitle', 'dataSourceNote', 'validEntities', 'summaryMetrics', 'crossSignals'],
  },
  clientResult: 'output',
  execute(input: ProjectDiagnosisInput) {
    getCurrentUser();
    return buildProjectDiagnosis(input);
  },
});
