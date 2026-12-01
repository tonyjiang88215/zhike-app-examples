import { defineTool, getCurrentUser } from '@77-zhike/app-sdk/server';
import { buildDeptDiagnosis, type DeptDiagnosisInput } from '../../../shared/diagnosis.js';

export default defineTool({
  key: 'read-department-diagnosis',
  name: '读取本部门权限隔离诊断依据',
  description: '按当前选定部门（sales/supply/service/warehouse/finance）读取企企ERP同源（含U8已同步单据）的部门专属指标、跨项目WBS卡点与业务台账，严格隔离其他部门敏感财务数据。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      dept: { type: 'string', enum: ['sales', 'supply', 'service', 'warehouse', 'finance'] },
      focus: { type: 'string', enum: ['overview', 'bottlenecks', 'efficiency'] },
    },
    required: ['dept'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { type: 'string', const: 'lanzuo-dept-diagnosis-v1' },
      dept: { type: 'string', enum: ['sales', 'supply', 'service', 'warehouse', 'finance'] },
      deptName: { type: 'string', maxLength: 100 },
      roleScope: { type: 'string', maxLength: 160 },
      dataSourceNote: { type: 'string', maxLength: 300 },
      validEntities: { type: 'array', maxItems: 80, items: { type: 'string', maxLength: 160 } },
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
          },
          required: ['label', 'value', 'note'],
        },
      },
      crossProjectBottlenecks: {
        type: 'array',
        maxItems: 8,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            projectId: { type: 'string', maxLength: 40 },
            projectName: { type: 'string', maxLength: 200 },
            wbs: { type: 'string', maxLength: 120 },
            owner: { type: 'string', maxLength: 120 },
            gap: { type: 'string', maxLength: 300 },
            delay: { type: 'string', maxLength: 60 },
            impact: { type: 'string', maxLength: 200 },
          },
          required: ['projectId', 'projectName', 'wbs', 'owner', 'gap', 'delay', 'impact'],
        },
      },
      structuralInsights: {
        type: 'array',
        maxItems: 6,
        items: { type: 'string', maxLength: 500 },
      },
      ledgerHighlights: {
        type: 'array',
        maxItems: 10,
        items: { type: 'string', maxLength: 400 },
      },
    },
    required: ['type', 'dept', 'deptName', 'roleScope', 'dataSourceNote', 'validEntities', 'kpis', 'crossProjectBottlenecks', 'structuralInsights', 'ledgerHighlights'],
  },
  clientResult: 'output',
  execute(input: DeptDiagnosisInput) {
    getCurrentUser();
    return buildDeptDiagnosis(input);
  },
});
