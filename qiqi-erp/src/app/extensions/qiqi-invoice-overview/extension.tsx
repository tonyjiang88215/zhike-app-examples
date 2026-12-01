import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { InvoiceOverviewWidget } from '../../customer-business-widgets.js';

export default defineFrontendExtension({
  key: 'qiqi-invoice-overview',
  type: 'record-widget',
  label: '开票进度',
  objects: ['accounts'],
  Widget: InvoiceOverviewWidget,
});
