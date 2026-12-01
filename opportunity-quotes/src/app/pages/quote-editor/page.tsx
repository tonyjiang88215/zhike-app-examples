import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { QuoteWorkbench } from '../../QuoteWorkbench.js';
function EditorPage({ params }: PageProps) { return <QuoteWorkbench key={JSON.stringify(params)} page="quote-editor" planId={params.planId} confirmRecordReplacement={params.fromDocument === '1'} savedSourceId={params.savedSourceId} opportunityId={params.opportunityId} recordId={params.recordId} />; }
export default definePage({ name: '编辑报价', order: 60, variant: 'full', showInNavigation: false, showHeader: false, Page: EditorPage });
