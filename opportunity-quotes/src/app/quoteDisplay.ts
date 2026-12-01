import type { QuoteInput } from '../domain/quote.js';

/** 单价是币种主单位的十进制原文；只做展示分组，保留合法的四位小数精度。 */
export function formatUnitPrice(value: string, currency: QuoteInput['currency']): string {
  if (!/^\d{1,8}(?:\.\d{1,4})?$/.test(value)) return value;
  const [whole = '', fraction = ''] = value.split('.');
  return `${currency === 'CNY' ? '¥' : '$'}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction.padEnd(2, '0')}`;
}
