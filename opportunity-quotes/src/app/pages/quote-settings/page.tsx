import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { QuoteWorkbench } from '../../QuoteWorkbench.js';
function QuoteSettingsPage({ params }: PageProps) { return <QuoteWorkbench key={JSON.stringify(params)} page="quote-settings" savedSourceId={params.savedSourceId} opportunityId={params.opportunityId} />; }
export default definePage({ name: '报价设置', order: 50, variant: 'full', showInNavigation: false, showHeader: false, Page: QuoteSettingsPage });
