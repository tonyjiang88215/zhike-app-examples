const MESSAGES: Record<string, string> = {
  business_view_object_unsupported: '该经营视图当前只支持客户对象。',
  record_id_invalid: '当前客户记录 ID 无效，无法读取经营摘要。',
  account_read_failed: '当前客户不可读取，请检查记录权限。',
  personal_execution_required: '当前操作需要以已登录工作空间成员身份执行。',
  personal_token_binding_missing: '当前智客账号尚未开通企企智客访问授权，请联系企企管理员在企企管理后台为您开启智客使用权限。',
  personal_token_tenant_unlinked: '当前工作空间尚未绑定企企企业租户，请联系企业管理员核对开通状态。',
  personal_token_entitlement_denied: '当前工作空间的企企商业授权未生效或已到期，请联系企业管理员。',
  personal_token_member_inactive: '当前空间成员状态未激活，无法换取企企个人访问凭据。',
  personal_token_revoked: '您的企企访问授权状态已变更，请刷新页面后重试。',
  qiqi_idps_openapi_not_configured: '平台尚未完成企企 OpenAPI 换票凭据配置，请联系平台运维。',
  qiqi_idps_sso_not_configured: '平台尚未完成企企单据免登跳转凭据配置，请联系平台运维。',
  qiqi_idps_rejected: '企企身份服务拒绝签发当前成员访问令牌，请核对企企账号在职与登录权限。',
  qiqi_idps_launch_rejected: '企企身份服务拒绝签发单据免登跳转票据，请核对企企账号登录权限。',
  qiqi_idps_unreachable: '暂时无法连接企企身份服务，请稍后重试。',
  qiqi_personal_token_response_invalid: '企企个人授权返回无效，请联系管理员。',
  insufficient_scope: '当前应用尚未获批外部平台个人身份访问权限（integrations.token.exchange），请工作空间管理员在应用设置中审核更新权限。',
  customer_mapping_set_missing: '当前租户尚未建立智客—企企客户映射集合，请先在应用设置「客户映射」中完成关联。',
  customer_mapping_missing: '当前客户尚未关联企企客户，请先在应用设置「客户映射」中完成关联。',
  customer_mapping_empty: '客户映射集合中暂无客户，请先关联至少一个客户。',
  qiqi_customer_mapping_stale: '企企客户不存在或当前企企人员无权读取，请检查客户映射和企企数据权限。',
  qiqi_business_project_page_invalid: '企企项目分页不完整、读取期间发生变化或字段无法读取，请核对后重试。',
  qiqi_business_contract_page_invalid: '企企返回的合同分页不完整或读取期间发生变化，请重新读取。',
  qiqi_business_customer_scope_invalid: '企企返回了映射范围外的客户数据，已停止展示。',
  qiqi_business_multi_currency_unsupported: '当前范围包含多种合同币种，暂不能直接合并金额。',
  qiqi_business_project_limit_exceeded: '当前范围超过 500 个项目，请缩小客户范围后重试。',
  qiqi_business_contract_limit_exceeded: '当前客户超过 5000 份应收合同，请到企企核查或联系管理员。',
  qiqi_business_currency_unknown: '合同币种无法识别，暂不能安全汇总金额。',
  qiqi_timeout: '读取企企数据超时，请稍后重试。',
  qiqi_transport_error: '暂时无法连通企企接口。',
};

export function businessFeedback(error: unknown) {
  const item = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : {};
  const haystack = [item.code, item.message].filter((value): value is string => typeof value === 'string').join(' ');
  const code = Object.keys(MESSAGES).find(candidate => haystack.includes(candidate));
  if (code) return `${MESSAGES[code]}（${code}）`;
  const stableCode = [item.code, item.message].find((value): value is string =>
    typeof value === 'string' && /^[a-z0-9_]{1,100}$/.test(value));
  return stableCode
    ? `经营数据读取失败，请稍后重试或到 App 日志中查询。（${stableCode}）`
    : '经营数据读取失败，请稍后重试或到 App 日志中查询。';
}
