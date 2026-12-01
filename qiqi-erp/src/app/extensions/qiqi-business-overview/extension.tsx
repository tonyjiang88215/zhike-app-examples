import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { ContractOverviewWidget } from '../../customer-business-widgets.js';

export default defineFrontendExtension({
  key: 'qiqi-business-overview',
  type: 'record-widget',
  label: '合同规模',
  objects: ['accounts'],
  Widget: ContractOverviewWidget,
});
