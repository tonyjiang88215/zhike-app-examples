import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { ProjectStatusWidget } from '../../project-cost-ui.js';
export default defineFrontendExtension({ key: 'qiqi-opportunity-project-status', type: 'record-widget',
  label: '立项状态', objects: ['opportunities'], Widget: ProjectStatusWidget });
