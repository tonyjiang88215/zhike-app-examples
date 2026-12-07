import { definePage } from '@77-zhike/app-sdk/client';
import { OwnerBoardPage } from '../../weekly-dashboard/Dashboard.js';

// 手机主栏按内容自然撑高，由页面宿主负责纵向滚动。
export default definePage({ name: '老板周经营看板', Page: OwnerBoardPage, icon: 'layout-dashboard', variant: 'full', showHeader: false, showInNavigation: true });
