import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { QuoteWorkbench } from '../../QuoteWorkbench.js';
function TemplatesPage({ params }: PageProps) { return <QuoteWorkbench key={JSON.stringify(params)} page="templates" savedSourceId={params.savedSourceId} opportunityId={params.opportunityId} />; }
export default definePage({ name: '报价模板库', order: 30, variant: 'full', showInNavigation: false, showHeader: false, Page: TemplatesPage });
