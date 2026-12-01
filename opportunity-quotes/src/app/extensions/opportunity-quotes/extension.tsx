import { defineFrontendExtension, type RecordComponentProps } from '@77-zhike/app-sdk/client';
import { OpportunityQuotesTab } from '../../OpportunityQuotesTab.js';
function OpportunityQuotes({ recordId }: RecordComponentProps) { return <OpportunityQuotesTab key={recordId} opportunityId={recordId} />; }
export default defineFrontendExtension({ key: 'opportunity-quotes', type: 'record-tab', label: '报价单', objects: ['opportunities'], Tab: OpportunityQuotes });
