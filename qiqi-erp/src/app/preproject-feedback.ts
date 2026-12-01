const MESSAGES: Record<string, string> = {
  preproject_disabled: '管理员尚未启用企企预立项。',
  preproject_config_invalid: '预立项配置不完整，请管理员核对单据类型、业务类型、项目分类、属性与负责部门。',
  preproject_config_revision_invalid: '预立项配置版本无效，请重新读取后再保存。',
  preproject_customer_missing: '商机尚未关联客户。',
  preproject_customer_mapping_missing: '商机关联的客户尚未与企企客户对应。',
  preproject_customer_not_visible: '当前企企账号无权查看商机关联的客户，无法创建预立项。',
  preproject_customer_query_invalid: '企企客户回读结果异常，已停止创建预立项。',
  preproject_owner_missing: '商机尚未指定负责人。',
  personnel_mapping_not_configured: '商机负责人尚未与企企人员对应。',
  qiqi_personal_identity_ineligible: '当前用户绑定的企企人员不可登录或已停用。',
  qiqi_workspace_id_token_unavailable: '企企连接不是有效的 OIDC 管理员连接，请管理员重新连接。',
  qiqi_workspace_admin_session_invalid: '企企管理员会话已失效，请管理员重新连接。',
  qiqi_personal_token_exchange_forbidden: '企企管理员没有代授权权限。',
  qiqi_personal_identity_not_found: '绑定的企企人员不存在或不属于当前租户。',
  qiqi_personal_token_exchange_unavailable: '企企个人授权服务暂时不可用。',
  qiqi_personal_token_exchange_failed: '企企个人授权失败，请检查连接和人员映射。',
  qiqi_personal_token_response_invalid: '企企个人授权返回无效。',
  qiqi_personal_token_invalid: '企企个人授权返回无效，请重新授权。',
  qiqi_personal_identity_mismatch: '企企个人授权身份与人员映射不一致。',
  qiqi_user_code_request_invalid: '企企免登录请求无效，请检查人员映射。',
  qiqi_user_code_exchange_forbidden: '企企管理员连接没有代换免登录 code 的权限，请管理员重新连接。',
  qiqi_user_code_identity_not_found: '已映射的企企人员不存在或不属于当前租户，请修复人员映射。',
  qiqi_user_code_exchange_unavailable: '企企免登录服务暂时不可用，请稍后重试。',
  qiqi_user_code_exchange_failed: '企企免登录 code 换取失败，请检查连接和人员映射。',
  qiqi_user_code_response_invalid: '企企免登录服务返回了无效 code，请联系管理员。',
  preproject_outcome_unknown: '企企写入结果尚未确认。请先在企企核对，不要重复提交。',
  preproject_readback_mismatch: '企企回读的项目不是预期草稿或身份不一致，已停止关联。',
  preproject_link_mismatch: '商机与企企项目的对应关系不一致，请管理员核对。',
  runtime_function_caller_unavailable: '当前无法校验操作者身份，预立项不可用。',
};

export function preprojectFeedback(error: unknown) {
  const value = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : {};
  const code = [value.code, value.message].find(candidate => typeof candidate === 'string'
    && Object.prototype.hasOwnProperty.call(MESSAGES, candidate)) as string | undefined;
  return (code ? MESSAGES[code] : undefined) ?? '预立项暂时不可用，请检查企企连接、权限和字段配置后重试。';
}
