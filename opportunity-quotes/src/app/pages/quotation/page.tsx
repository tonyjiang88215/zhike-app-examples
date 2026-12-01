import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { QuoteWorkbench } from '../../QuoteWorkbench.js';
function QuotationPage({ params }: PageProps) {
  return <QuoteWorkbench key={JSON.stringify(params)} savedSourceId={params.savedSourceId} opportunityId={params.opportunityId} startNew={!params.intent || params.intent === 'new'} records={params.intent === 'records'} manual={params.intent === 'manual'} />;
}
export default definePage({ name: '报价搭档', order: 10, variant: 'full', showHeader: false, showInNavigation: true, Page: QuotationPage });
