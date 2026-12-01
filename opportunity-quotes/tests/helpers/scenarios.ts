import type { QuoteInput, QuoteLine } from '../../src/domain/quote.js';

export const presetLabels = { equipment: '设备产品', distribution: '分销批发', project: '项目服务', recurring: '周期服务' } as const;
export type Preset = keyof typeof presetLabels;
const item = (id: string, name: string, quantity: string, price: string, extra: Partial<QuoteLine> = {}): QuoteLine => ({ id, name, quantity, price, description: '', unit: '项', discount: '0', kind: 'once', included: true, ...extra });

/** 合成示例不代表目录价格或真实商机，切换模板不会保存业务记录。 */
export function presetQuote(preset: Preset, now = new Date()): QuoteInput {
  const today = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const validUntil = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const common = { currency: 'CNY' as const, validUntil, months: '12', volumeMode: 'all' as const, warranty: '按双方确认的范围提供交付支持，范围变更另行确认。', note: '以上报价包含所列产品与服务。现场实施需客户提供符合要求的场地、电源与网络条件。', internalNote: '', payments: [{ name: '合同生效', percent: '30' }, { name: '到货 / 试运行', percent: '60' }, { name: '最终验收', percent: '10' }] };
  if (preset === 'distribution') return { ...common, title: '批量采购方案', tax: '13', payments: [{ name: '下单预付', percent: '30' }, { name: '发货前付清', percent: '70' }], warranty: '到货后 7 日内核对数量、型号和质量，质量异常按双方约定退换。', note: '按本单所列规格供货，运费另行确认；两档数量价格按报价内约定方式计算。', delivery: '收到预付款后 7 个工作日内发货。', lines: [item('consumable', '工业耗材 A', '120', '200', { unit: '件', description: '同规格工业耗材，按确认数量一次发货。', kind: 'tier', tier: { minimum: '50', threshold: '100', abovePrice: '180' } })] };
  if (preset === 'project') return { ...common, title: '项目实施方案', tax: '6', payments: [{ name: '项目启动', percent: '30' }, { name: '试运行确认', percent: '40' }, { name: '最终验收', percent: '30' }], note: '按所列人天与交付范围报价；客户确认需求与验收标准后排期，范围变更另行报价。', delivery: '项目周期 8 周，分需求确认、试运行和正式验收三个阶段。', lines: [item('consulting', '高级顾问服务', '10', '2000', { unit: '人天' }), item('implementation', '实施与交付服务', '20', '1500', { unit: '人天' }), item('license', '项目软件许可', '1', '50000')] };
  if (preset === 'recurring') return { ...common, title: '年度维护方案', tax: '6', payments: [{ name: '合同生效，预付全期费用', percent: '100' }], note: '月费是计价基准，合同费用按付款计划收取；合同期内设备数量或服务范围变更另行确认。', delivery: '合同生效后 5 个工作日内完成接入，每月提供维护报告。', lines: [item('maintenance', '设备维护订阅', '40', '150', { kind: 'monthly', unit: '台', description: '设备巡检、故障响应与每月维护报告' }), item('setup', '首次部署服务', '1', '12000')] };
  return { ...common, title: '标准交付方案', tax: '13', delivery: '合同生效且收到预付款后 30 个自然日内，送达苏州工厂。', warranty: '设备验收后 12 个月原厂质保，工作日提供远程技术支持。', lines: [item('m2', 'M2 智能加工主设备', '2', '80000', { unit: '台', description: '标准控制器 · 双工位 · 含基础培训' }), item('parts', '标准配套组件包', '2', '5000', { unit: '套', discount: '10', description: '夹具、刀具及易损件 · 首批备件' }), item('install', '现场安装与调试', '1', '20000', { description: '2 位工程师 · 3 个工作日 · 含验收' }), item('freight', '运输及保险', '1', '4000', { description: '送达苏州工厂 · 含卸货与运输险' }), item('warranty', '延长质保一年', '1', '6000', { included: false, description: '原厂维修与年度巡检 · 可选增项' })] };
}

export function comparisonQuote(preset: Preset): QuoteInput {
  const quote = presetQuote(preset);
  quote.title = preset === 'equipment' ? '升级服务方案' : '基准方案';
  if (preset === 'equipment') {
    quote.lines[0] = { ...quote.lines[0]!, name: 'M2 Pro 智能加工主设备', price: '95000' };
    quote.lines[1]!.price = '6500';
    quote.lines.push(item('cloud', '设备云监测服务', '1', '1200', { kind: 'monthly', unit: '月', description: '运行看板、故障预警与月度报告' }));
  }
  return quote;
}
