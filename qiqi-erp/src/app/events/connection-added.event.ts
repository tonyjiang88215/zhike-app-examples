import type { ConnectionAddedParams } from '@77-zhike/app-sdk/server';
import { createDirectory } from '../../server/erp/directory.js';
import { describeEnvironment } from '../../server/erp/environment.js';

export default async function connectionAdded({ connection }: ConnectionAddedParams) {
  // 第一条日志：自证当前产物配置的是哪套环境（排查"改了代码行为没变"用）。
  console.warn('qiqi_directory_environment', describeEnvironment());
  const directory = createDirectory({ getToken: () => connection.value });
  const context = await directory.getContext();
  // 只取少量目录样本用于联调，不下载全部档案，也不持久化候选凭据。
  const [people, departments] = await Promise.all([
    directory.listPeople({ limit: 3 }),
    directory.listDepartments({ limit: 3 }),
  ]);
  console.warn('qiqi_directory_connection_checked', {
    environmentKey: context.environmentKey,
    externalTenantName: context.externalTenantName,
    peopleTotal: people.total,
    departmentsTotal: departments.total,
  });
  // 每条独立输出 JSON，避免日志器的对象深度限制折叠关联字段；不记录原始响应。
  for (const { id, code, name, department } of people.items.slice(0, 3)) {
    console.warn('qiqi_directory_person_sample', JSON.stringify({ id, code, name, department }));
  }
  for (const { id, code, name, parent } of departments.items.slice(0, 3)) {
    console.warn('qiqi_directory_department_sample', JSON.stringify({ id, code, name, parent }));
  }
}
