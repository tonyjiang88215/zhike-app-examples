import { definePage } from '@77-zhike/app-sdk/client';
import { ProjectPerspectivePage } from '../../cockpit/ProjectView.js';

// 保持自然文档流高度，由页面宿主负责桌面与移动端纵向滚动。
export default definePage({
  name: '项目经营看板',
  Page: ProjectPerspectivePage,
  icon: 'layout-dashboard',
  order: 1,
  variant: 'full',
  showHeader: false,
  showInNavigation: true,
});
