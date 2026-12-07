import type { DashboardAccess } from '../../shared/dashboard.js';
import access from './access.json';

export function getDashboardAccess(liveDepartments?: string[]): DashboardAccess {
  const departments = liveDepartments && liveDepartments.length > 0
    ? [...liveDepartments]
    : [...access.departments];
  const department = departments.includes('管理二部') ? '管理二部' : (departments[0] ?? '管理二部');
  // 沿用宿主的租户及应用访问权限，所有访问成员均可查看公司和部门视角。
  return { role: 'owner', department, departments };
}

export function requireDepartment(access: DashboardAccess, department: string) {
  if (!access.departments.includes(department)) throw new Error('所选部门不存在，请重新选择。');
}
