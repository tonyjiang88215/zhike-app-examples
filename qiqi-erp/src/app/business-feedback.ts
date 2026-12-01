const MESSAGES: Record<string, string> = {
  business_view_object_unsupported: '该经营视图当前只支持客户对象。',
  record_id_invalid: '当前客户记录 ID 无效，无法读取经营摘要。',
  account_read_failed: '当前客户不可读取，请检查记录权限。',
  connection_not_configured: 'App 的企企连接尚未配置，请联系管理员。',
  connection_not_connected: '企企连接尚未建立，请先在设置中完成连接。',
  connection_credential_unavailable: '企企连接凭据当前不可用，请重新连接。',
  connection_temporarily_unavailable: '企企连接暂时不可用，请稍后重试。',
  personnel_mapping_not_configured: '当前工作空间尚未建立企企人员映射。请联系工作空间管理员，前往「设置 → Apps → 企企 ERP → 设置 → 人员映射」完成配置。',
  personnel_mapping_missing: '当前智客账号尚未绑定企企人员。请联系工作空间管理员，前往「设置 → Apps → 企企 ERP → 设置 → 人员映射」完成绑定后重试。',
  qiqi_personal_identity_ineligible: '已绑定的企企人员不可登录或已停用，请联系管理员修复映射。',
  qiqi_workspace_id_token_unavailable: '企企连接不是有效的 OIDC 管理员连接，请管理员重新连接。',
  qiqi_workspace_admin_session_invalid: '企企管理员会话已失效，请管理员重新连接。',
  qiqi_personal_token_exchange_forbidden: '企企管理员没有代授权权限，请检查企企管理员身份。',
  qiqi_personal_identity_not_found: '绑定的企企人员不存在或不属于当前租户，请修复人员映射。',
  qiqi_personal_token_exchange_unavailable: '企企个人授权服务暂时不可用，请稍后重试。',
  qiqi_personal_token_exchange_failed: '企企个人授权失败，请检查连接和人员映射。',
  qiqi_personal_token_response_invalid: '企企个人授权返回无效，请联系管理员。',
  qiqi_personal_token_invalid: '企企个人授权返回无效，请重新授权。',
  qiqi_personal_identity_mismatch: '企企个人授权身份与人员映射不一致，已停止读取。',
  qiqi_user_code_request_invalid: '企企免登录请求无效，请检查人员映射。',
  qiqi_user_code_exchange_forbidden: '企企管理员连接没有代换免登录 code 的权限，请管理员重新连接。',
  qiqi_user_code_identity_not_found: '已映射的企企人员不存在或不属于当前租户，请修复人员映射。',
  qiqi_user_code_exchange_unavailable: '企企免登录服务暂时不可用，请稍后重试。',
  qiqi_user_code_exchange_failed: '企企免登录 code 换取失败，请检查连接和人员映射。',
  qiqi_user_code_response_invalid: '企企免登录服务返回了无效 code，请联系管理员。',
  customer_mapping_set_missing: '当前租户尚未建立智客—企企客户映射集合，请先完成客户同步配置。',
  customer_mapping_missing: '当前客户尚未关联企企客户，请先完成客户同步。',
  customer_mapping_empty: '客户映射集合中暂无客户，请先同步至少一个客户。',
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
