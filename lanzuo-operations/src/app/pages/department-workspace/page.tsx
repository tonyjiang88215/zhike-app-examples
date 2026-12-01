import { definePage } from '@77-zhike/app-sdk/client';
import { DepartmentPerspectivePage } from '../../cockpit/DepartmentView.js';

// 保持自然文档流高度，支持各部门角色切换与跨项目穿透。
export default definePage({
  name: '部门经营工作台',
  Page: DepartmentPerspectivePage,
  icon: 'clipboard-list',
  order: 2,
  variant: 'full',
  showHeader: false,
  showInNavigation: true,
});
