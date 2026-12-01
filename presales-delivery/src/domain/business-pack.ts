import type { Source } from './types.js';

export const businessPack: readonly Source[] = [
  {id:'method-consulting',title:'顾问工作方法：方案、蓝图与验收',kind:'method',text:'本方法是本 App 的工作建议，不是客户事实或已购买产品的功能承诺。售前方案：先概括客户目前怎样工作、问题的业务影响和本期目标，再列需求到产品能力映射；能力只有官方依据时标明需核对版本与许可。用角色、输入、操作、输出说明目标流程，给出范围、客户配合、验收样例及未决问题。实施蓝图：逐场景说明谁发起、谁审批、依赖什么资料、规则和口径、何时产生什么结果，用业务样例说明如何核对。项目成本应核对成本率来源与有效期、工时归属及核对责任；收入/毛利口径未明时保留问题，不把合同总额默认为已确认收入。工时流程应核对周期、审批人、退回修改、跨项目填报和试点配合；资料未说明的异常处理只作为建议待核对。验收按每项客户承诺列预期结果、当前证据、差距和遗留处理人；不能从培训计划推断培训完成，不能把回执缺失的FAQ或手册写成已交付。服务移交带准确成交范围、最终工作稿、操作要点、联系人与遗留事项，最新验收登记优先于旧稿。'},
  { id: 'official-product', title: '企企服务业 AI·ERP 产品介绍', kind: 'official', url: 'https://www.77hub.com/', text: '企企面向服务业，官网介绍经营计划、客户管理、项目管理、运营管理与智元平台。具体版本、许可与实施范围需要逐项目确认。' },
  { id: 'official-it', title: 'IT 服务行业方案：项目经营', kind: 'official', url: 'https://www.77hub.com/solution/it.html', text: 'IT 行业方案介绍项目预立项和立项、任务与责任人、项目成果、工时、预算及项目文档。面向项目型业务连接经营过程。官网能力不是本项目已经签订的交付承诺。' },
  { id: 'official-contract', title: 'IT 服务行业方案：合同与收付款', kind: 'official', url: 'https://www.77hub.com/solution/it.html', text: '官网介绍合同评审、签订与履约，以及收付款和收入计划等经营内容。客户实际核算方式、财务连接与上线范围尚需确认。' },
  { id: 'official-project', title: '项目管理产品介绍', kind: 'official', url: 'https://www.77hub.com/products/pm.html', text: '官网提供项目管理产品介绍。本业务包围绕项目、合同、工时和项目经营准备售前与实施材料，不代替 ERP 的项目管理功能。' },
  { id: 'method-whitepaper', title: '服务业 ERP 白皮书 2025b，第 45、49、53、66–70 页', kind: 'method', text: '已有 92 页白皮书用于理解项目预算与范围、工时成本、合同经营及 IT 服务企业背景。这里是方法与行业参考，不能据此推断具体版本已支持某接口或承诺某工期。' },
];
export const survey = [
  { id: 'sponsor', title: '谁确认业务方案与验收结果？', help: '沿用已有联系人，只补业务确认人和验收职责。' },
  { id: 'cost', title: '项目成本和利润按什么口径核对？', help: '确认人工成本口径、核对人及试点验收样例。' },
  { id: 'time', title: '工时如何填报、审批与配合试点？', help: '确认填报周期、审批责任和客户配合，不涉及数据加工执行。' },
] as const;
export const resultLabels = { blueprint: '蓝图确认', test: '业务测试', training: '培训交付', trial: '试运行核对' } as const;
export const documentLabels = { initial: '初步建议', solution: '售前方案', scope: '范围与边界', handover: '销售到实施交接', blueprint: '实施蓝图', plan: '实施安排', acceptance: '验收材料', service: '服务移交材料' } as const;
