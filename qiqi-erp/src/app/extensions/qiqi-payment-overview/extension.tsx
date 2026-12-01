import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { PaymentOverviewWidget } from '../../customer-business-widgets.js';

export default defineFrontendExtension({
  key: 'qiqi-payment-overview',
  type: 'record-widget',
  label: '回款进度',
  objects: ['accounts'],
  Widget: PaymentOverviewWidget,
});
