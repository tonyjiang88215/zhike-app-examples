import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { CustomerBusinessView } from '../../customer-business-view.js';

export default defineFrontendExtension({
  key: 'qiqi-contract-payment-tab', type: 'record-tab', label: '客户经营',
  objects: ['accounts'], Tab: CustomerBusinessView,
});
