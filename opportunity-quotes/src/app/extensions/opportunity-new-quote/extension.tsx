import { defineFrontendExtension, navigate, Destinations } from '@77-zhike/app-sdk/client';
export default defineFrontendExtension({ key: 'opportunity-new-quote', type: 'record-action', label: '新建报价', icon: 'file-plus', objects: ['opportunities'],
  onTrigger({ recordId }) { return navigate(Destinations.appPage('quotation', { params: { opportunityId: recordId, intent: 'new' } })); },
});
