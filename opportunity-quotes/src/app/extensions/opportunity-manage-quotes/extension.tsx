import { defineFrontendExtension, navigate, Destinations } from '@77-zhike/app-sdk/client';
export default defineFrontendExtension({ key: 'opportunity-manage-quotes', type: 'record-action', label: '管理报价', icon: 'file-text', objects: ['opportunities'],
  onTrigger({ recordId }) { return navigate(Destinations.appPage('quotation', { params: { opportunityId: recordId } })); },
});
