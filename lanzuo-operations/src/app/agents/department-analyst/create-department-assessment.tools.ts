import { defineTool, getCurrentUser } from '@77-zhike/app-sdk/server';
import { buildDeptAssessment } from '../../../shared/assessment-builder.js';
import type { DeptAssessmentInput } from '../../../shared/assessment-types.js';

export default defineTool({
  key: 'create-department-assessment',
  name: '生成部门负责人专属参谋报告',
  description:
    '先调用 read-department-diagnosis(dept) 后调用本工具。按五大职能部门各自完全不同的工作职责与分析目标，生成该部门总监/主管专属的诊断参谋报告。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      dept: { type: 'string', enum: ['sales', 'supply', 'service', 'warehouse', 'finance'] },
      focus: { type: 'string', enum: ['overview', 'bottlenecks', 'efficiency'] },
      verdictHeadline: { type: 'string', minLength: 8, maxLength: 140 },
      verdictSummary: { type: 'string', minLength: 16, maxLength: 320 },
      findings: {
        type: 'array',
        minItems: 2,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entity: { type: 'string', minLength: 2, maxLength: 120 },
            tag: { type: 'string', minLength: 2, maxLength: 40 },
            severity: { type: 'string', enum: ['high', 'opportunity', 'warn'] },
            headline: { type: 'string', minLength: 6, maxLength: 120 },
            analysis: { type: 'string', minLength: 12, maxLength: 280 },
            recommendation: { type: 'string', minLength: 6, maxLength: 160 },
          },
          required: ['entity', 'tag', 'severity', 'headline', 'analysis', 'recommendation'],
        },
      },
      decisions: {
        type: 'array',
        minItems: 2,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            priority: { type: 'string', enum: ['immediate', 'mechanism'] },
            owner: { type: 'string', minLength: 2, maxLength: 120 },
            decision: { type: 'string', minLength: 6, maxLength: 160 },
            erpDoc: { type: 'string', minLength: 2, maxLength: 100 },
            expectedEffect: { type: 'string', minLength: 2, maxLength: 100 },
          },
          required: ['priority', 'owner', 'decision', 'erpDoc', 'expectedEffect'],
        },
      },
    },
    required: ['dept', 'verdictHeadline', 'verdictSummary', 'findings', 'decisions'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { type: 'string', const: 'lanzuo-executive-assessment-v5' },
      title: { type: 'string', maxLength: 180 },
      mode: { type: 'string', enum: ['portfolio', 'single_project', 'department'] },
      accent: { type: 'string', enum: ['indigo', 'teal', 'violet', 'emerald', 'amber', 'sky', 'rose'] },
      roleBadge: { type: 'string', maxLength: 120 },
      analysisGoal: { type: 'string', maxLength: 200 },
      verdictLabel: { type: 'string', maxLength: 80 },
      verdictHeadline: { type: 'string', maxLength: 140 },
      verdictSummary: { type: 'string', maxLength: 320 },
      roiTitle: { type: 'string', maxLength: 100 },
      impactPills: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', maxLength: 80 },
            value: { type: 'string', maxLength: 80 },
            tone: { type: 'string', enum: ['indigo', 'teal', 'coral'] },
          },
          required: ['label', 'value', 'tone'],
        },
      },
      findingsSectionTitle: { type: 'string', maxLength: 140 },
      rxLabel: { type: 'string', maxLength: 60 },
      findings: {
        type: 'array',
        minItems: 2,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entity: { type: 'string', maxLength: 120 },
            tag: { type: 'string', maxLength: 40 },
            severity: { type: 'string', enum: ['high', 'opportunity', 'warn'] },
            headline: { type: 'string', maxLength: 120 },
            analysis: { type: 'string', maxLength: 280 },
            recommendation: { type: 'string', maxLength: 160 },
            evidencePills: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 100 } },
          },
          required: ['entity', 'tag', 'severity', 'headline', 'analysis', 'recommendation', 'evidencePills'],
        },
      },
      signatureBlock: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['vs_tradeoff', 'benchmark_contrast', 'ledger_reconcile'] },
          title: { type: 'string', maxLength: 160 },
          subtitle: { type: 'string', maxLength: 220 },
          leftTag: { type: 'string', maxLength: 80 },
          leftTitle: { type: 'string', maxLength: 140 },
          leftMetric: { type: 'string', maxLength: 140 },
          leftNote: { type: 'string', maxLength: 200 },
          rightTag: { type: 'string', maxLength: 80 },
          rightTitle: { type: 'string', maxLength: 140 },
          rightMetric: { type: 'string', maxLength: 140 },
          rightNote: { type: 'string', maxLength: 200 },
          reconcileItems: {
            type: 'array',
            maxItems: 8,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                stepLabel: { type: 'string', maxLength: 100 },
                amountText: { type: 'string', maxLength: 80 },
                detail: { type: 'string', maxLength: 200 },
                tone: { type: 'string', enum: ['indigo', 'teal', 'coral', 'amber'] },
              },
              required: ['stepLabel', 'amountText', 'detail', 'tone'],
            },
          },
        },
        required: [
          'kind', 'title', 'subtitle', 'leftTag', 'leftTitle', 'leftMetric', 'leftNote',
          'rightTag', 'rightTitle', 'rightMetric', 'rightNote', 'reconcileItems',
        ],
      },
      decisionSectionTitle: { type: 'string', maxLength: 140 },
      decisions: {
        type: 'array',
        minItems: 2,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            priority: { type: 'string', enum: ['immediate', 'mechanism'] },
            owner: { type: 'string', maxLength: 120 },
            decision: { type: 'string', maxLength: 160 },
            erpDoc: { type: 'string', maxLength: 100 },
            expectedEffect: { type: 'string', maxLength: 100 },
          },
          required: ['priority', 'owner', 'decision', 'erpDoc', 'expectedEffect'],
        },
      },
    },
    required: [
      'type', 'title', 'mode', 'accent', 'roleBadge', 'analysisGoal', 'verdictLabel',
      'verdictHeadline', 'verdictSummary', 'roiTitle', 'impactPills', 'findingsSectionTitle',
      'rxLabel', 'findings', 'signatureBlock', 'decisionSectionTitle', 'decisions',
    ],
  },
  clientResult: 'output',
  execute(input: DeptAssessmentInput) {
    getCurrentUser();
    return buildDeptAssessment(input);
  },
});
