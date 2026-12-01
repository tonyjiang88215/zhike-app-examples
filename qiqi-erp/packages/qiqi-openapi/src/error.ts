const SENSITIVE_PAIR = /((?:"?(?:verify_?token|encrypt_?key|access_?token|refresh_?token|id_?token|api_?key|app_?secret|authorization|password|secret|credential|signature)"?\s*[:=]\s*"?))([^",;\s}]+)/gi;
const SAMPLE_LIMIT = 400;
const TEXT_LIMIT = 800;

/** 仅保留足以定位企企业务错误的去敏摘要，不返回原始响应或凭据。 */
export function summarizeErpError(value: unknown, credential: string): unknown {
  const clean = (text: string) => {
    const withoutCredential = credential ? text.split(credential).join('[redacted]') : text;
    return withoutCredential
      .replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
      .replace(/Bearer\s+[^\s"',;]+/gi, 'Bearer [redacted]')
      .replace(SENSITIVE_PAIR, '$1[redacted]')
      .slice(0, TEXT_LIMIT);
  };
  const summarize = (item: unknown): unknown => {
    if (typeof item === 'string') return clean(item);
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { kind: item === null ? 'null' : typeof item };
    const result: Record<string, string | number> = {};
    for (const key of ['code', 'errorCode', 'message', 'msg', 'errorMessage', 'description', 'field', 'fieldName']) {
      const itemValue = (item as Record<string, unknown>)[key];
      if (typeof itemValue === 'string') result[key] = clean(itemValue);
      else if (typeof itemValue === 'number') result[key] = itemValue;
    }
    if (Object.keys(result).length) return result;
    return { kind: 'unrecognized_error', keys: Object.keys(item).slice(0, 12),
      sample: clean(JSON.stringify(item) ?? '').slice(0, SAMPLE_LIMIT) };
  };
  return Array.isArray(value) ? value.slice(0, 5).map(summarize) : summarize(value);
}
