import { catalogLine, type QuoteCatalog } from './catalog.js';
import { newQuote, type Preset } from './presets.js';
import type { QuoteInput } from './quote.js';

export type SceneTemplate = {
  id: string; mode: Preset; name: string; description: string;
  /** 明确目录身份，不以排序或名称模糊匹配其他产品。 */
  catalogIds: readonly string[];
  delivery: string; warranty: string; exclusions: string;
  deliverables?: string; acceptance?: string;
  volumeMode?: QuoteInput['volumeMode'];
  payments?: QuoteInput['payments'];
};
const ids = (...numbers: number[]) => numbers.map(number => `catalog_service_${String(number).padStart(3, '0')}`);
export const sceneTemplates: readonly SceneTemplate[] = [
  { id: 'equipment-supply', mode: 'equipment', name: '设备采购与配套交付', description: '主设备与接入设备，核对规格、交货和质保。', catalogIds: ids(1, 2), delivery: '按双方确认的设备清单、型号与兼容性要求供货；交付地点和日期在下单前确认。', warranty: '设备质保范围、期限及处理方式按最终确认的供货条款执行。', exclusions: '不含安装调试、布线、第三方授权及未列明的配件。' },
  { id: 'equipment-install', mode: 'equipment', name: '设备安装与现场实施', description: '设备、信息点施工与安装配置分别计价。', catalogIds: ids(1, 3, 4), delivery: '先确认现场条件、信息点数量及施工范围，再安排设备配置、联通测试和交接。数量及人天为本次报价工作量，实施日期另行确认。', warranty: '现场实施问题在约定范围内处理；设备保修与施工保障分别核对。', exclusions: '不含桥架、墙体开槽、跨城差旅及未列明的土建工作。' },
  { id: 'distribution-standard', mode: 'distribution', name: '标准批量采购', description: '整单档价，按采购数量核对起订与成交价格。', catalogIds: ids(5, 6), volumeMode: 'all', delivery: '下单前确认设备编码兼容性、包装和收货要求；发货批次与日期按订单确认。', warranty: '质量异议、退换范围及期限由双方在下单前确认。', exclusions: '不含现场布放、安装服务及未列明的运费。' },
  { id: 'distribution-graduated', mode: 'distribution', name: '阶梯价格采购', description: '分段累进，各数量区间的金额分别解释。', catalogIds: ids(5, 7, 8), volumeMode: 'graduated', delivery: '按确认采购清单供货，各商品分别满足起订量。分段计价口径及交付批次在下单前核对。', warranty: '货物验收与质量异议按最终采购条款执行。', exclusions: '不含累计采购返利、安装施工及未列明的费用。' },
  { id: 'project-consulting', mode: 'project', name: '调研咨询与方案设计', description: '明确调研成果、客户配合和确认边界。', catalogIds: ids(9, 13), delivery: '启动前共同确认调研范围、访谈对象、资料清单和成果提交计划。人天为工作量估算，不等同于自然日工期。', deliverables: '调研纪要、业务需求清单、方案建议及相关技术资料；具体成果清单随本次范围确认。', acceptance: '按双方确认的成果清单评审；反馈由客户统一汇总，修改范围及确认日期在启动前约定。', warranty: '对已交付成果提供约定范围内的解释与澄清。', exclusions: '不含开发实施、法定检测、专业设计签章及跨城差旅。', payments: [{ name: '调研启动', percent: '40' }, { name: '成果提交', percent: '40' }, { name: '成果确认', percent: '20' }] },
  { id: 'project-implementation', mode: 'project', name: '系统开发与集成实施', description: '需求、开发、接口与上线按成果核对。', catalogIds: ids(9, 10, 11, 12), delivery: '需求与接口清单确认后安排开发、联调、验收与上线。客户提供所需系统访问与测试环境；人天不代表项目日历工期。', deliverables: '确认范围内的功能、接口、技术文档、验收记录和上线交接资料。', acceptance: '以双方确认的需求规格和验收用例为依据；新增需求或接口变化另行评估工作量、费用与计划。', warranty: '支持范围、服务期限及问题处理窗口在上线前确认。', exclusions: '不含第三方许可、云资源、历史数据整改、未确认功能及独立驻场服务。' },
  { id: 'recurring-maintenance', mode: 'recurring', name: '系统运维服务', description: '月度服务与一次性接入分开，按全期预付。', catalogIds: ids(16, 20), delivery: '接入完成后按确认的服务周期提供运维。服务系统清单、起始日期、响应级别和联系人在合同生效前核对。', deliverables: '目录约定的工作时段支持、健康巡检、问题台账和月度服务报告。', acceptance: '双方按月核对服务报告和问题台账；新增系统或范围变化另行报价。', warranty: '支持时段与响应承诺以本次服务范围为准；不承诺目录范围外的全天候值守。', exclusions: '不含功能开发、既有故障整改、第三方云资源和异地现场服务。' },
  { id: 'recurring-operations', mode: 'recurring', name: '持续运营服务', description: '内容运营与持续优化按月约定服务量。', catalogIds: ids(18, 19), delivery: '启动前确认服务对象、账号、月度计划和审核流程；按报价合同月数计价，服务起始日期另行确认。', deliverables: '目录约定的月度内容、优化工作量、评审与运营报告；额度与服务对象逐项核对。', acceptance: '客户在发布前审核内容，按月核对交付清单；超出约定数量、范围或修订轮次的工作另行报价。', warranty: '按约定工作时段提供服务沟通，不作未约定的经营结果保证。', exclusions: '不含付费投放、视频制作、外拍、第三方采购及大版本重构。' },
];

/** 模板只读取当前目录；无价格种子，不复制客户、编号或历史金额。 */
export function applySceneTemplate(template: SceneTemplate, catalog: QuoteCatalog): { input: QuoteInput; missing: string[] } {
  const input = newQuote(template.mode);
  const missing: string[] = [];
  const references = catalog.templateBindings?.find(binding => binding.templateId === template.id)?.catalogIds ?? template.catalogIds;
  const lines = references.flatMap(id => {
    const item = catalog.items.find(item => item.line.id === id && item.mode === template.mode && item.currency === input.currency);
    if (!item) { missing.push(id); return []; }
    return [catalogLine(item)];
  });
  const outcomes = template.id === 'project-consulting' ? ['调研纪要、业务需求清单与方案建议', '现场勘查记录与技术方案资料'] : ['需求规格、实施计划及确认记录', '确认范围内的功能与技术文档', '约定接口及联调记录', '验收记录、上线与交接资料'];
  return { input: { ...input, ...(template.mode === 'project' ? { projectItems: lines.map((line, index) => ({ lineId: line.id, basis: line.unit === '人天' ? 'effort' as const : 'quantity' as const, outcome: template.catalogIds.includes(line.catalogItemId ?? '') ? outcomes[template.catalogIds.indexOf(line.catalogItemId!)] ?? '' : '', acceptance: template.acceptance ?? '' })) } : {}), ...(input.serviceContract ? { serviceContract: { ...input.serviceContract, billing: template.id === 'recurring-maintenance' ? 'prepaid' : 'monthly', quota: template.deliverables ?? '' } } : {}), templateId: template.id, title: template.name, lines, delivery: template.delivery, warranty: template.warranty, exclusions: template.exclusions, deliverables: template.deliverables ?? '', acceptance: template.acceptance ?? '', volumeMode: template.volumeMode ?? input.volumeMode, payments: template.payments?.map(item => ({ ...item })) ?? input.payments }, missing };
}
