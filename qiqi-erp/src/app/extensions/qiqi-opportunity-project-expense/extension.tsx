import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { ProjectExpenseWidget } from '../../project-cost-ui.js';
export default defineFrontendExtension({ key: 'qiqi-opportunity-project-expense', type: 'record-widget',
  label: '报销成本', objects: ['opportunities'], Widget: ProjectExpenseWidget });
