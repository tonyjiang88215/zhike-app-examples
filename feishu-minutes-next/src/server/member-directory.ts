import { readChildDepartments, readDepartmentUsers, readDirectoryScope, readDirectoryUsers } from './feishu.js';

export type DirectoryCursor = { scope?: string; departments?: { id: string; name: string; scanChildren?: boolean }[]; users?: string; children?: string; descendants?: boolean };

async function readPage(accessToken: string, cursor?: DirectoryCursor) {
  const [department, ...remaining] = cursor?.departments ?? [];
  if (!department) {
    const scope = await readDirectoryScope(accessToken, cursor?.scope);
    const users = await readDirectoryUsers(accessToken, scope.users);
    const next: DirectoryCursor | null = scope.departments.length || scope.next
      ? { ...(scope.next ? { scope: scope.next } : {}), departments: scope.departments.map(id => ({ id, name: '', scanChildren: true })) } : null;
    return { items: users.map(user => ({ ...user, department: '' })), next };
  }

  if (cursor?.descendants) {
    const children = await readChildDepartments(accessToken, department.id, cursor.children);
    const next: DirectoryCursor | null = children.next || remaining.length || children.items.length || cursor.scope
      ? { ...(cursor.scope ? { scope: cursor.scope } : {}), departments: children.next ? [department, ...remaining, ...children.items] : [...remaining, ...children.items],
        ...(children.next ? { children: children.next, descendants: true } : {}) } : null;
    return { items: [], next };
  }

  const users = await readDepartmentUsers(accessToken, department.id, cursor?.users);
  const next: DirectoryCursor = { ...(cursor?.scope ? { scope: cursor.scope } : {}), departments: [department, ...remaining],
    ...(users.next ? { users: users.next } : { descendants: department.scanChildren === true }) };
  if (!users.next && !department.scanChildren) next.departments = remaining;
  return { items: users.items.map(item => ({ ...item, department: department.name })),
    next: next.departments?.length || next.scope ? next : null };
}

export async function directoryPage(accessToken: string, cursor?: DirectoryCursor) {
  let page = await readPage(accessToken, cursor);
  // 部门目录游标是内部浏览状态，不要求用户为跳过空页反复点击。
  for (let count = 0; count < 2 && page.next && !page.items.length; count++) {
    page = await readPage(accessToken, page.next);
  }
  return page;
}
