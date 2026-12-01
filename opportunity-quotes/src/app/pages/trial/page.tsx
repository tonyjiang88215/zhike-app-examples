import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { QuoteWorkbench } from '../../QuoteWorkbench.js';
function TrialPage({ params }: PageProps) { return <QuoteWorkbench key={JSON.stringify(params)} page="trial" savedSourceId={params.savedSourceId} opportunityId={params.opportunityId} startNew={params.intent === 'new'} mode={params.mode} />; }
export default definePage({ name: '试算报价', order: 20, variant: 'full', showInNavigation: false, showHeader: false, Page: TrialPage });
