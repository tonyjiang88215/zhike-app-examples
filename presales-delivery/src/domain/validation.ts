export class UserError extends Error {}
export function check(condition: unknown, message: string): asserts condition { if (!condition) throw new UserError(message); }
export function object(value: unknown, keys?: readonly string[]): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), '输入格式不正确。');
  const result = value as Record<string, unknown>;
  check(!keys || Object.keys(result).every(k => keys.includes(k)), '输入包含不支持的字段。');
  check(Object.keys(result).every(k => !['__proto__','constructor','prototype'].includes(k)), '输入字段不合法。');
  return result;
}
export function text(value: unknown, label: string, max = 2000): string {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `${label}不能为空且不能超过 ${max} 字。`);
  return value.trim();
}
export function id(value: unknown): string {
  const v = text(value, '标识', 100); check(/^[A-Za-z0-9_-]+$/.test(v), '标识格式不正确。'); return v;
}
export function integer(value: unknown, label: string, min = 0, max = 1000000000): number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max, `${label}必须是 ${min} 至 ${max} 之间的整数。`); return value;
}
export function list(value: unknown, max = 100): unknown[] { check(Array.isArray(value) && value.length <= max, `条目最多 ${max} 项。`); return value; }
export function oneOf<T extends string>(value: unknown, choices: readonly T[]): T { check(typeof value === 'string' && choices.includes(value as T), '选项不合法。'); return value as T; }
export function date(value: unknown): string {
  const v = text(value, '日期', 10), d = new Date(`${v}T00:00:00Z`);
  check(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10) === v, '日期不合法。'); return v;
}
export function bytes(value: string): number { return new TextEncoder().encode(value).byteLength; }
export function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
export function decimalHundredths(value:string,label='金额'):number {
  check(/^\d+(?:\.\d{1,2})?$/.test(value.trim()),`${label}请填写非负数，最多两位小数。`);
  const [whole,decimal='']=value.trim().split('.'),result=Number(whole)*100+Number(decimal.padEnd(2,'0'));
  return integer(result,label,0,1000000000);
}
