export class DocumentValidationError extends Error {}
/** 企业抬头为管理配置；空字符串表示未配置，不推断法定名称或开票信息。 */
export type CompanyProfile = { schemaVersion: 1; name: string; address: string; phone: string; email: string }
export type CompanyState = { company: CompanyProfile; revision: number }
export type CustomerHeader = { accountId: string; name: string; websites: string[] }
/** 来源仅由服务端公开 CRM API / SDK 校验；前端只用于确认可见内容未变化。 */
export type DocumentContext = { company: CompanyProfile; companyRevision: number; customer: CustomerHeader | null; preparedBy: { name: string; email: string } }
export type QuoteDocument = { number: string; issuedAt: string; context: DocumentContext }
export const emptyCompany = (): CompanyProfile => ({ schemaVersion: 1, name: '', address: '', phone: '', email: '' });
function shape(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new DocumentValidationError('报价抬头格式不正确。');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new DocumentValidationError('报价抬头文本超出范围。');
  return value;
}
export function validateCompany(value: unknown): CompanyProfile {
  const v = shape(value, ['schemaVersion', 'name', 'address', 'phone', 'email']);
  if (v.schemaVersion !== 1) throw new DocumentValidationError('企业抬头版本不兼容。');
  const result: CompanyProfile = { schemaVersion: 1, name: text(v.name, 200), address: text(v.address, 500), phone: text(v.phone, 100), email: text(v.email, 200) };
  if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) throw new DocumentValidationError('请填写有效的企业邮箱。');
  return result;
}
export function validateDocumentContext(value: unknown): DocumentContext {
  const v = shape(value, ['company', 'companyRevision', 'customer', 'preparedBy']);
  if (!Number.isSafeInteger(v.companyRevision) || Number(v.companyRevision) < 0) throw new DocumentValidationError('企业抬头修订号不合法。');
  let customer: CustomerHeader | null = null;
  if (v.customer !== null) {
    const c = shape(v.customer, ['accountId', 'name', 'websites']);
    const accountId = text(c.accountId, 100), name = text(c.name, 500);
    if (!/^[A-Za-z0-9_-]+$/.test(accountId) || !name.trim() || !Array.isArray(c.websites) || c.websites.length > 10) throw new DocumentValidationError('客户抬头格式不正确。');
    customer = { accountId, name, websites: c.websites.map(value => text(value, 500)) };
  }
  const by = shape(v.preparedBy, ['name', 'email']);
  return { company: validateCompany(v.company), companyRevision: Number(v.companyRevision), customer, preparedBy: { name: text(by.name, 200), email: text(by.email, 200) } };
}
export function validateDocument(value: unknown): QuoteDocument {
  const v = shape(value, ['number', 'issuedAt', 'context']);
  const number = text(v.number, 50), issuedAt = text(v.issuedAt, 30);
  if (!/^Q-[0-9A-F-]{36}$/.test(number) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(issuedAt) || !Number.isFinite(Date.parse(issuedAt))) throw new DocumentValidationError('报价文书身份不合法。');
  return { number, issuedAt, context: validateDocumentContext(v.context) };
}
