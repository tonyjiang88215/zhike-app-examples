/** 平台连接层的四个具体原因 → 各自的可操作文案。 */
const CONNECTION_MESSAGES: Record<string, string> = {
  connection_not_configured: 'App 的企企连接尚未在 Developer Console 配置，请联系管理员。',
  connection_not_connected: '企企连接尚未建立，请先在 Settings 完成连接。',
  connection_credential_unavailable: '企企连接的凭据当前不可用（可能已被回收），请重新连接一次。',
  connection_temporarily_unavailable: '企企连接暂时不可用，请稍后重试。',
};

/** Server Function 公开错误携带 code，不保证保留上游 HTTP status。 */
export type MappingResource = 'member' | 'team' | 'customer';

export function mappingFeedback(error: unknown, resource?: MappingResource): { message: string; outcomeUnknown: boolean } {
  const e = error && typeof error === 'object' ? error as { status?: number; code?: string; message?: string } : {};
  // 连接层失败发生在任何写入之前，因此都是确定性失败，重试安全。
  for (const [code, message] of Object.entries(CONNECTION_MESSAGES)) {
    if (e.code === code || e.message?.includes(code)) return { message: `${message}（${code}）`, outcomeUnknown: false };
  }
  if (e.status === 412 || e.code === 'precondition_failed') return {
    message: '这条绑定已被修改，请关闭编辑并重新读取后再操作。', outcomeUnknown: false,
  };
  if (e.status === 409 || e.code === 'link_conflict' || e.code === 'link_set_conflict') return {
    message: '其中一侧已有绑定，请检查列表，不会覆盖已有关系。', outcomeUnknown: false,
  };
  if (e.code === 'mapping_rule_changed' || e.message?.includes('mapping_rule_changed')) return {
    message: resource === 'team' ? '部门或匹配结果已变化，请重新预览后再选择。'
      : '人员或匹配结果已变化，请重新预览后再选择。', outcomeUnknown: false,
  };
  if (e.code === 'mapping_connection_changed' || e.message?.includes('mapping_connection_changed')) return {
    message: '企企连接已变化，请重新读取后再选择。', outcomeUnknown: false,
  };
  if (e.code === 'mapping_directory_changed' || e.message?.includes('mapping_directory_changed')
    || e.code === 'mapping_invalid_cursor' || e.message?.includes('mapping_invalid_cursor')) return {
    message: `${resource === 'team' ? '部门' : '人员'}目录在读取期间发生变化，请重新预览。`, outcomeUnknown: false,
  };
  if (e.code === 'mapping_directory_too_large' || e.message?.includes('mapping_directory_too_large')) return {
    message: `${resource === 'team' ? '部门' : '人员'}目录超出本次快捷匹配上限，请改用手工映射。`, outcomeUnknown: false,
  };
  if ((resource === 'member' || resource === 'team') && (e.code === 'qiqi_transport_error' || e.message?.includes('qiqi_transport_error')
    || e.code === 'qiqi_timeout' || e.message?.includes('qiqi_timeout'))) return {
    message: `企企${resource === 'team' ? '部门' : '人员'}目录暂时无法读取，请稍后重新预览；尚未建立映射。`, outcomeUnknown: false,
  };
  if (e.status === 403 || e.code === 'insufficient_scope') return {
    message: resource === 'member'
      ? '当前 App 缺少成员目录读取权限（members.read），请在 Developer Console 补全权限后重新安装或授权。'
      : resource === 'team'
        ? '当前 App 缺少团队目录读取权限（teams.read），请在 Developer Console 补全权限后重新安装或授权。'
        : resource === 'customer'
          ? '当前 App 缺少客户记录或数据映射权限，请检查 object_configuration.read、records.read 与 links.read/create/update/delete。'
          : '当前 App 权限不足，请检查成员、团队、客户记录和数据映射授权。',
    outcomeUnknown: false,
  };
  if (e.code === 'qiqi_invalid_search_characters' || e.message?.includes('qiqi_invalid_search_characters')) return {
    message: '请输入名称或编码；暂不支持百分号、下划线、反斜杠或控制字符。', outcomeUnknown: false,
  };
  const code = typeof e.code === 'string' && /^[a-z0-9_]{1,100}$/i.test(e.code) ? `（${e.code}）` : '';
  return { message: `未取得成功结果${code}，请重新读取核对；系统不会自动重试写入。`, outcomeUnknown: true };
}
