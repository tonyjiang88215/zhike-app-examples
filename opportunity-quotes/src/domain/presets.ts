import type { QuoteInput } from './quote.js';

export const presetLabels = { equipment: '设备产品', distribution: '分销批发', project: '项目服务', recurring: '周期服务' } as const;
export type Preset = keyof typeof presetLabels;
export const presetDescriptions: Record<Preset, string> = {
  equipment: '产品与配套费用，可选安装、运输及选配项目。',
  distribution: '批量采购，支持起订量、整单档价与分段累进。',
  project: '人天与固定费用，按交付节点安排付款。',
  recurring: '按月计价，区分合同全期费用与一次性接入费用。',
};
/** 类型仅提供计价和付款起点，标的、价格与客户承诺由用户确认。 */
export function newQuote(preset: Preset, now = new Date()): QuoteInput {
  const today = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const validUntil = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const payments = preset === 'distribution' ? [{ name: '下单预付', percent: '30' }, { name: '发货前付清', percent: '70' }]
    : preset === 'project' ? [{ name: '项目启动', percent: '30' }, { name: '试运行确认', percent: '40' }, { name: '最终验收', percent: '30' }]
    : preset === 'recurring' ? [{ name: '合同生效，预付全期费用', percent: '100' }]
    : [{ name: '合同生效', percent: '30' }, { name: '到货 / 试运行', percent: '60' }, { name: '最终验收', percent: '10' }];
  return { mode: preset, ...(preset === 'project' ? { projectItems: [] } : {}), ...(preset === 'recurring' ? { serviceContract: { start: today, billing: 'monthly' as const, quota: '', overage: '超出本次约定额度或服务范围的工作，双方书面确认费用后实施。', renewal: '合同到期前双方协商续约；续约价格与范围另行确认。' } } : {}), title: `${presetLabels[preset]}报价`, currency: 'CNY', validUntil, tax: preset === 'project' || preset === 'recurring' ? '6' : '13', months: '12', volumeMode: 'all', lines: [], delivery: '', warranty: '', note: '', internalNote: '', payments };
}
