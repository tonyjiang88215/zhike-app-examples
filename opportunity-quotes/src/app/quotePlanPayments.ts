import { billingSchedule, createDraftSnapshot, formatMoney, type QuoteInput } from '../domain/quote.js';

/** 与客户件一致：周期合同以实际分期为准，不展示旧比例字段。 */
export function describePlanPayments(input: QuoteInput): string {
  if (!input.serviceContract) return input.payments.map(payment => `${payment.name} ${payment.percent}%`).join('；');
  try {
    return billingSchedule(createDraftSnapshot(input)).map((period, index) => `第${index + 1}期 · ${period.start} 至 ${period.end} · ${formatMoney(period.amount, input.currency)}${period.once !== '0' ? '（含一次性费用）' : ''}`).join('\n');
  } catch { return '周期付款安排待修正'; }
}
