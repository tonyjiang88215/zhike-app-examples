/**
 * 客户同步（`setupSubscriptions`）的失败文案。
 *
 * 两条约束：
 * 1. **只按固定错误码映射**，不回显任意异常正文 —— 沿用 `mapping-feedback` 的约定，
 *    避免把凭据或堆栈带到界面上。
 * 2. 认不出的码也要**原样显示出来**。早期这里对所有失败都只显示一句
 *    "配置未完成，请检查连接、App 读写权限和人员映射后重试"，把真实原因吞掉了，
 *    排查只能靠翻服务端日志。
 */
const MESSAGES: Record<string, string> = {
  customer_sync_config_required: '请先选择企企客户分类，再启用客户同步。',
  customer_sync_config_invalid: '客户同步配置格式无效，请重新选择客户分类。',
  customer_sync_config_revision_invalid: '客户同步配置版本无效，请重新读取后再保存。',
  customer_category_query_invalid: '客户分类查询条件无效，请重新选择。',
  customer_category_response_invalid: '企企返回的客户分类数据格式异常，请稍后重试。',
  sync_record_scopes_missing: '当前 App 缺少记录读写权限（records.read/create/update/delete），请在 Developer Console 补全权限后重新授权连接。',
  sync_webhook_scopes_missing: '当前 App 缺少 Webhook 管理权限（webhooks.read/create/delete），请在 Developer Console 补全权限后重新安装或授权。',
  sync_webhook_list_invalid: '智客返回的 Webhook 列表格式异常，暂时无法确认同步状态。',
  sync_webhook_mixed_subscriptions: '同步 Webhook 中混有其他用途的订阅，为避免误删，需要先在 Developer Console 拆分后再关闭。',
  webhook_callback_not_initialized: '尚未取得回调地址，请重新连接企企 ERP 以完成初始化。',
  legacy_webhook_mixed_subscriptions: '存在历史订阅与新订阅混用，需要先在智客侧清理这些 webhook。',
  webhook_secret_missing: '已有订阅缺少签名密钥，需卸载后重新安装以重建。',
  duplicate_webhook: '已有相同同步订阅，但当前 App 无法安全确认其归属，请重新读取或关闭后再启用。',
  erp_subscription_identity_changed: '企企租户或回调地址已变更，与已保存的订阅不一致。',
  erp_subscription_ambiguous: '企企侧查到多条同回调地址的订阅，需要人工清理。',
  erp_subscription_identity_conflict: '同一回调地址已存在不属于本 App 的订阅，需先在企企侧清理，否则会造成重复推送。',
  webhook_workspace_id_invalid: '无法取得工作区标识，请卸载后重新安装 App 再试。',
  erp_subscription_create_invalid: '企企创建订阅返回异常，未拿到订阅 ID。',
  erp_subscription_list_invalid: '企企查询订阅返回异常。',
  erp_subscription_delete_unconfirmed: '企企侧删除后回查仍然存在，未确认清理完成。',
  erp_subscription_readback_invalid: '企企回读的订阅与本次写入不一致（密钥或加密字段不符）。',
  qiqi_object_access_denied: '当前企企 OAuth Client 无权访问 WebHookDef，请在企企开放平台开通该对象的查询、新增、修改和删除权限。',
  qiqi_business_failed: '企企拒绝了这次请求，业务校验未通过。',
  qiqi_envelope_invalid: '企企返回的信封格式异常。',
  qiqi_connection_unavailable: '企企连接不可用，请先在 Settings 重新建立连接。',
  connection_not_configured: 'App 的企企连接尚未在 Developer Console 配置，请联系管理员。',
  connection_credential_unavailable: '企企连接的凭据当前不可用（可能已被回收），请重新连接一次。',
  connection_temporarily_unavailable: '企企连接暂时不可用，请稍后重试。',
  qiqi_timeout: '调用企企超时，请稍后重试。',
  qiqi_transport_error: '无法连通企企接口（网络或平台出口限制）。',
  connection_not_connected: '企企连接尚未建立，请先在 Settings 完成连接。',
};
const CODE = /^[a-z0-9_-]{1,100}$/i;

export function syncFeedback(error: unknown): { message: string; code: string } {
  const e = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown; erpCode?: unknown } : {};
  const haystack = [e.code, e.message].filter((value): value is string => typeof value === 'string').join(' ');
  const known = Object.keys(MESSAGES).find(key => haystack.includes(key))
    ?? haystack.match(/qiqi_http_\d{3}/)?.[0];
  const carried = known ?? (typeof e.code === 'string' && CODE.test(e.code) ? e.code : '');
  // ERP 自己的业务码是服务端用白名单正则筛过的，可以直接展示，用于和企企侧对账。
  const erpCode = typeof e.erpCode === 'string' && CODE.test(e.erpCode) && e.erpCode !== 'unknown' ? e.erpCode : '';
  const detail = [carried, erpCode].filter(Boolean).join(' / ');
  if (carried && MESSAGES[carried]) return { message: `${MESSAGES[carried]}（${detail}）`, code: carried };
  if (detail) return { message: `配置未完成（${detail}），请重新读取核对后重试。`, code: carried };
  return { message: '配置未完成，且未取得错误码；请重试一次，或到 Developer Console 的 App 日志中查询。', code: '' };
}
