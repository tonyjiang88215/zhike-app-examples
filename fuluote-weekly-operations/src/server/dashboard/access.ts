import type { DashboardAccess } from '../../shared/dashboard.js';
import access from './access.json';

export function getDashboardAccess(): DashboardAccess {
  // PoC 沿用宿主的租户及应用访问权限，所有访问成员均可演示公司和部门视角。
  return { role: 'owner', department: '管理二部', departments: [...access.departments] };
}

export function requireDepartment(access: DashboardAccess, department: string) {
  if (!access.departments.includes(department)) throw new Error('所选部门不存在，请重新选择。');
}
