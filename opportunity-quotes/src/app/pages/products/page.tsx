import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { CatalogWorkspace } from '../../CatalogWorkspace.js';
function ProductsPage({ params }: PageProps) { return <CatalogWorkspace key={JSON.stringify(params)} returnParams={params}/>; }
export default definePage({ name: '产品与服务', order: 40, variant: 'full', showInNavigation: false, showHeader: false, Page: ProductsPage });
