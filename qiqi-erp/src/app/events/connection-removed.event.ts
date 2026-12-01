import { kv } from '@77-zhike/app-sdk/server';
import { SYNC_ENABLED } from '../../server/subscriptions.js';

export default async function connectionRemoved() {
  // Connection 已移除时先阻断历史推送；无法再调用 ERP 删除远端订阅，保留状态供管理员重连后修复。
  await kv.set(SYNC_ENABLED, 'false');
  // 客户、部门和人员对应关系也保留，不把一次断连扩散为业务配置丢失。
}
