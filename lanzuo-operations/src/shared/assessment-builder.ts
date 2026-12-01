import rawPortfolio from '../data/portfolio.json';
import rawDepartments from '../data/departments.json';
import type { DeptKey, DeptWorkspaceConfig, PortfolioData } from '../app/cockpit/types.js';
import { buildDeptDiagnosis, buildProjectDiagnosis } from './diagnosis.js';
import type {
  AnalyticalFinding,
  DeptAssessmentInput,
  ImpactRoiPill,
  LanzuoAssessmentReport,
  ProjectAssessmentInput,
  RoleAccent,
  RoleSignatureBlock,
} from './assessment-types.js';

const portfolio = rawPortfolio as unknown as PortfolioData;
const departments = rawDepartments as unknown as DeptWorkspaceConfig[];

function checkEntity(raw: string, validEntities: string[], fieldName: string): string {
  const cleaned = raw.trim();
  const matched =
    cleaned.length >= 2 &&
    validEntities.some((v) => v && (cleaned === v || cleaned.includes(v) || v.includes(cleaned)));
  if (!matched) {
    throw new Error(`${fieldName}「${cleaned}」未命中当前视角 validEntities 白名单，请仅引用真实核定对象。`);
  }
  return cleaned.slice(0, 80);
}

function matchPortfolioEvidence(entity: string): string[] {
  if (entity.includes('阳光') || entity.includes('波兰')) {
    return ['仓库：U8同步入库430条躺仓22天', '服务：缺2.6《整修报告》表单', '财务：锁死 ¥861.3万 发货开票'];
  }
  if (entity.includes('华南') || entity.includes('车规')) {
    return ['商务：2次七合一免费增配+32.2万', '服务：二次改制工时246/130人天', '风控：毛利跌11.6pts + 旧债680万逾期'];
  }
  if (entity.includes('华东车灯') || entity.includes('岭南微电子') || entity.includes('供应链')) {
    return ['新请购：REQ-DEMO-002拟预付380万外购', '租约台账：岭南微电子18d后退场2台同型机', '收益：内部调拨立省 ¥365万 现款'];
  }
  if (entity.includes('越南')) {
    return ['发货：供应商直发已出境放行', '关务：原产地证回传滞后+6天', '财务：卡 ¥192万 收款及480万确收'];
  }
  if (entity.includes('华南智造')) {
    return ['立项：停留2.1节点超108天零订单', '投入：已耗19人天及12.4万差旅', '关联：同客户另有112.5万旧债'];
  }
  return ['企企ERP商机订单台账', 'U8已同步出入库与序列号', '自定义技术表单与开票记录'];
}

export function buildProjectAssessment(input: ProjectAssessmentInput): LanzuoAssessmentReport {
  const diag = buildProjectDiagnosis({ projectId: input.projectId, focus: input.focus });
  const target = input.projectId
    ? portfolio.projects.find((p) => p.id === input.projectId || p.name === input.projectId)
    : undefined;

  const validatedDecisions = input.decisions.map((d) => ({
    ...d,
    owner: checkEntity(d.owner, diag.validEntities, '责任对象'),
  }));

  /* ── 入口 2：单项目钻取（项目经理 PM 专属会诊单） ── */
  if (target) {
    const drift = +(target.actM - target.planM).toFixed(1);
    const findings: AnalyticalFinding[] = input.findings.map((f, idx) => {
      const ent = checkEntity(f.entity, diag.validEntities, '研判对象');
      const node = target.schedule[idx] ?? target.schedule.find((s) => s.st === 'blocked') ?? target.schedule[0];
      return {
        ...f,
        entity: ent,
        evidencePills: node
          ? [`节点：${node.code}（${node.dept}）`, `单据：${node.srcLabel}`, `排期：${node.actText} · ${node.pill}`]
          : [`流向：${target.flow}`, `毛利偏差 ${drift} pts`, `待开票 ¥${target.wipBlocked}万`],
      };
    });

    return {
      type: 'lanzuo-executive-assessment-v5',
      title: `「${target.name}」PM 交付排堵与损益纠偏会诊单`,
      mode: 'single_project',
      accent: 'teal',
      roleBadge: `项目经理 PM 视角 · ${target.pm}`,
      analysisGoal: `分析目标：打通「${target.node}」卡点单据、控制项目超预算科目并追回里程碑款`,
      verdictLabel: 'PM 单项目交付与损益诊断',
      verdictHeadline: input.verdictHeadline,
      verdictSummary: input.verdictSummary,
      roiTitle: '本项目排堵纠偏目标',
      impactPills: [
        { label: '待解锁里程碑开票', value: target.wipBlocked > 0 ? `+¥${target.wipBlocked.toFixed(1)}万` : '0 压款', tone: 'indigo' },
        { label: '项目毛利守护线', value: `${target.actM.toFixed(1)}% (精算${target.planM}%)`, tone: drift < -2 ? 'coral' : 'teal' },
        { label: '工时定额余量', value: `${target.hoursUsed}/${target.hoursBudget} 人天`, tone: target.hoursUsed > target.hoursBudget ? 'coral' : 'teal' },
      ],
      findingsSectionTitle: '本项目关键路径卡点与预算偏差归因',
      rxLabel: '🎯 PM 现场纠偏动作',
      findings,
      signatureBlock: {
        kind: 'ledger_reconcile',
        title: '单项目「收款里程碑 × 科目预算执行」逐笔核定单',
        subtitle: `项目编码 ${target.code} · 交付流向：${target.flow}`,
        leftTag: '',
        leftTitle: '',
        leftMetric: '',
        leftNote: '',
        rightTag: '',
        rightTitle: '',
        rightMetric: '',
        rightNote: '',
        reconcileItems: [
          ...target.milestones.map((m) => ({
            stepLabel: `里程碑 · ${m.title}`,
            amountText: `¥${m.amt.toFixed(1)}万`,
            detail: m.sub,
            tone: (m.st === 'paid' ? 'teal' : m.st === 'blocked' ? 'coral' : 'indigo') as 'teal' | 'coral' | 'indigo',
          })),
          ...target.budgetRows
            .filter((b) => !b.isRev)
            .slice(0, 2)
            .map((b) => ({
              stepLabel: `成本核定 · ${b.dim}`,
              amountText: `实绩 ¥${b.actual}万 / 预算 ¥${b.budget}万`,
              detail: b.note,
              tone: (b.actual > b.budget ? 'amber' : 'teal') as 'amber' | 'teal',
            })),
        ],
      },
      decisionSectionTitle: '项目经理 72h 催单、控费与对客签证行动表',
      decisions: validatedDecisions,
    };
  }

  /* ── 入口 1：全盘项目总览（总经理 / PMO 跨部门仲裁内参） ── */
  const findings: AnalyticalFinding[] = input.findings.map((f) => {
    const ent = checkEntity(f.entity, diag.validEntities, '研判对象');
    return {
      ...f,
      entity: ent,
      evidencePills: matchPortfolioEvidence(ent),
    };
  });

  return {
    type: 'lanzuo-executive-assessment-v5',
    title: '华东智联 · 总经理 / PMO 跨部门仲裁与现金解锁内参',
    mode: 'portfolio',
    accent: 'indigo',
    roleBadge: '总经理 / PMO 全局仲裁视角',
    analysisGoal: '分析目标：仲裁跨部门推诿断点、堵住前段无偿增配失血、统筹全司存量租赁资产重配',
    verdictLabel: '总经理全局经营定性',
    verdictHeadline: input.verdictHeadline,
    verdictSummary: input.verdictSummary,
    roiTitle: '本周一把手拍板 · 预计释放空间',
    impactPills: [
      { label: '72h 补内部表单释放开票', value: '+¥1,053万', tone: 'indigo' },
      { label: '退租机跨项目调拨少付现款', value: '+¥365万', tone: 'teal' },
      { label: '熔断高危客户特批敞口', value: '止损 ¥1,064万', tone: 'coral' },
    ],
    findingsSectionTitle: '跨部门交接三大死结定性（单部门视角无法自解的内耗）',
    rxLabel: '👉 总经理跨部门仲裁令',
    findings,
    signatureBlock: {
      kind: 'vs_tradeoff',
      title: '全局资本配置拍板：华东车灯新签整线租赁（2台松下 NPM-W2）如何配机？',
      subtitle: '打通“前端新签租赁请购”与“后端临期退租回仓资产池”的跨项目调配决策',
      leftTag: '部门局部惯性（重复外购高垫资）',
      leftTitle: '照批请购单 REQ-DEMO-002 对外现款买二手机',
      leftMetric: '需 100% 全款预付 ¥380万 · 回收期 16.5 个月',
      leftNote: '消耗春节前宝贵现金安全垫，同时岭南微电子退场同型机回仓闲置贬值。',
      rightTag: 'PMO 跨项目统筹方案（最优解）',
      rightTitle: '暂停外购打款，锁死18天后岭南微电子退场机整修调拨',
      rightMetric: '仅需 ¥15万 整修费 · 立省现款 ¥365万 · 回收期 11.8 个月',
      rightNote: '企企ERP租约与请购跨表匹配命中，既盘活退租存量资产又守住全司现金流。',
      reconcileItems: [],
    },
    decisionSectionTitle: '本周总裁办公会 · 点名各部门一把手必结军令状',
    decisions: validatedDecisions,
  };
}

/* ── 入口 3~7：五大职能部门总监各自完全不同的角色配置与专属模块 ── */
const DEPT_BLUEPRINTS: Record<
  DeptKey,
  {
    title: string;
    accent: RoleAccent;
    roleBadge: string;
    analysisGoal: string;
    verdictLabel: string;
    roiTitle: string;
    impacts: ImpactRoiPill[];
    findingsTitle: string;
    rxLabel: string;
    decisionTitle: string;
    signature: RoleSignatureBlock;
  }
> = {
  sales: {
    title: '市场销售中心 · 战区业绩含金量与商务风控参谋书',
    accent: 'violet',
    roleBadge: '销售总监视角 · 业绩质量与回款风控',
    analysisGoal: '分析目标：识破“高签单额掩盖低毛利+高特批逾期”的伪高绩战区，追签七合一协议并清理僵尸商机',
    verdictLabel: '销售总监战区质量断语',
    roiTitle: '商务纪律纠偏预期挽回',
    impacts: [
      { label: '补签七合一协议修复毛利', value: '+2.6 pts', tone: 'teal' },
      { label: '总监陪访重点攻坚逾期款', value: '¥680万', tone: 'indigo' },
      { label: '硬性关停超90d无单立项', value: '清退 7 项', tone: 'coral' },
    ],
    findingsTitle: '销售漏斗水分、商务让利与特批回款三大症结',
    rxLabel: '💼 销售总监管控指令',
    decisionTitle: '各销售战区 · 补充协议追签、僵尸清退与陪访清收表',
    signature: {
      kind: 'benchmark_contrast',
      title: '销售战区“规模 vs 含金量”红黑标杆反差诊断',
      subtitle: '同样卖整线，为什么签单第一名反而成了利润与坏账出血点？',
      leftTag: '🏆 高含金量标杆战区 · 海外整线部（林远）',
      leftTitle: '严守精算底线 + 变更必签补充单 + 零特批发货',
      leftMetric: '实绩 ¥1,890万（达成95%）· 毛利率 38.6% · 逾期 ¥0',
      leftNote: '合同条款与技术边界清晰，不仅贡献全司最高毛利，且回款节奏完全可控。',
      rightTag: '🚨 伪高绩预警战区 · 大客户一部（周明）',
      rightTitle: '靠口头免费送“七合一”增配冲签单 + 3次申请特批带病发货',
      rightMetric: '实绩 ¥1,536万（达成102%居首）· 毛利仅 26.4% · 压逾期 ¥680万',
      rightNote: '表面超额完成签单考核，实则把 32.2 万增配与返工成本甩给后端，旧债 94 天无人催。',
      reconcileItems: [],
    },
  },
  supply: {
    title: '供应链与 PMC · 存量退租顶替与寻源议价筹划书',
    accent: 'emerald',
    roleBadge: '供应链 / PMC 总监视角 · 寻源降本与资产调拨',
    analysisGoal: '分析目标：优先调拨临期退租设备顶替100%现款外购请购，压降12.4%指定锁价采购与46%预付占比',
    verdictLabel: '供应链寻源与调拨总判断',
    roiTitle: '供应链节流与账期优化空间',
    impacts: [
      { label: '退租机顶替新购立省现款', value: '+¥365万', tone: 'teal' },
      { label: '三方比价当月已实现节资', value: '¥39.6万', tone: 'indigo' },
      { label: '待治理零降幅指定锁价盘', value: '占比 12.4%', tone: 'coral' },
    ],
    findingsTitle: '请购现款外流、指定锁价漏损与上下游账期错配剖析',
    rxLabel: '🔄 PMC 与采购执行方略',
    decisionTitle: '本周请购单拦截、退租调拨锁机与供应商账期重谈清单',
    signature: {
      kind: 'vs_tradeoff',
      title: 'PMC 存量退租池 ➔ 新增请购单「一对一精准顶替配对单」',
      subtitle: '把企企ERP租约到期台账前置接入采购请购审批流，严禁“一边退租闲置、一边全款买旧机”',
      leftTag: '待拦截外购请购单 · REQ-DEMO-002（车灯租赁）',
      leftTitle: '申请外购 2 台二手松下 NPM-W2 贴片机',
      leftMetric: '需提货前 100% 现款预付 ¥380.0万',
      leftNote: '二手设备商不给账期，直接吃掉当月采购现金预算。',
      rightTag: '已命中回仓自有资产 · 岭南微电子 4.1 退场机',
      rightTitle: '18天后退租回金山仓同型号 2 台松下 NPM-W2',
      rightMetric: '厂内整修保养仅 ¥15.0万 · 净省现款 ¥365.0万',
      rightNote: '序列号与稼动记录已在企企ERP核实完好，交期与华东车灯进场排期完全咬合。',
      reconcileItems: [],
    },
  },
  service: {
    title: '技术服务与 IHE · 完工回单清零与班组负荷调度单',
    accent: 'amber',
    roleBadge: '技术服务总监视角 · 现场交付闭环与工时调度',
    analysisGoal: '分析目标：48h内补齐3份已完成作业却未回写的技术报告以释放1,245万开票，削平华南组224%过载负荷',
    verdictLabel: '技术服务交付与工时总诊断',
    roiTitle: '服务回单闭环与工时纠偏成效',
    impacts: [
      { label: '补交3份报告直接解锁开票', value: '+¥1,245万', tone: 'indigo' },
      { label: '前置评审可砍掉异常返工', value: '-65% 超支工时', tone: 'teal' },
      { label: 'IHE 驻厂月结确认回写率', value: '100% 标杆', tone: 'teal' },
    ],
    findingsTitle: '“重干活轻回单”锁死公司现金及局部班组过载根因',
    rxLabel: '🛠️ 服务总监派工与考核指令',
    decisionTitle: '缺交技术表单 48h 催办到人与跨班组支援派工单',
    signature: {
      kind: 'benchmark_contrast',
      title: '服务与驻厂班组：定额执行与回单纪律反差对比',
      subtitle: '为什么 IHE 驻厂组稳拿 37.6% 高毛利，而华南驻场二组工时与差旅双双爆表？',
      leftTag: '✅ 稳健标杆班组 · IHE 驻厂运营组（韩雪莹）',
      leftTitle: 'SOP 标准化驻厂 + 每月 25 日准时回写《稼动确认单》',
      leftMetric: '工时 310/320人天（97%）· 差旅 ¥8.5/10万 · 回写率 100%',
      leftNote: '单据自动触发财务按月对账收款，零拖期、零返工投诉。',
      rightTag: '🔥 严重过载与漏单 · 华南二组（马超）& 服务一部（徐刚）',
      rightTitle: '前段七合一双轨宽度漏项致现场二次改制 + 完工5天不传整修单',
      rightMetric: '华南组负荷 224%（差旅超支121%）· 缺单锁死 ¥1,245万开票',
      rightNote: '既要立即催徐刚/马超补传报告，更要规定“无变更签证不免费改线”。',
      reconcileItems: [],
    },
  },
  warehouse: {
    title: '仓库与关务物流 · 库龄责任剥离与三流向单证销账单',
    accent: 'sky',
    roleBadge: '仓关物流主管视角 · 在库周转与报关核销',
    analysisGoal: '分析目标：剥离因前序缺整修单导致的1,604万被动躺仓责任，按自厂/直发/报关三流向精准清零在途单证',
    verdictLabel: '仓储压占成因与关务核销诊断',
    roiTitle: '单证解锁后库存与外销释放额',
    impacts: [
      { label: '波兰线解锁后立可出库降库', value: '-¥1,604万', tone: 'teal' },
      { label: '越南原产地证闭环释放收款', value: '+¥192万', tone: 'indigo' },
      { label: '直发补录虚拟出入库结转', value: '2 票 ¥151万+', tone: 'coral' },
    ],
    findingsTitle: '企企ERP在库静置真相剥离与直发/报关单据断点',
    rxLabel: '📦 仓关协同作业指令',
    decisionTitle: '金山主仓发运锁舱、直发补单与关务核销排期表',
    signature: {
      kind: 'ledger_reconcile',
      title: '企企ERP ¥2,610万 在库存货「真实责任剥离核定账」（含U8同步序列号）',
      subtitle: '明确区分“前序技术缺单锁库”与“正常安全周转”，避免盲目考核仓管周转率',
      leftTag: '',
      leftTitle: '',
      leftMetric: '',
      leftNote: '',
      rightTag: '',
      rightTitle: '',
      rightMetric: '',
      rightNote: '',
      reconcileItems: [
        { stepLabel: '① 前序缺单被动锁库（占61.5%）', amountText: '¥1,604.3万', detail: '波兰线430条物料已齐套躺仓22天，等服务部2.6《整修报告》方可下推出库单', tone: 'coral' },
        { stepLabel: '② 常规MRO备件与安全周转库存', amountText: '¥640.7万', detail: 'U8同步序列号账实相符率 99.4%，出入库流转正常', tone: 'teal' },
        { stepLabel: '③ 租赁整修周转与18d后回仓预留', amountText: '¥365.0万', detail: '预留绿色工位接收岭南微电子退场2台NPM-W2，入库即转车灯项目整备', tone: 'indigo' },
        { stepLabel: '④ 仓外直发未补录ERP虚拟出入库', amountText: '2 票待补录', detail: '华东渠道 PARMI 3D AOI（¥151万）直发客户现场，需凭签收单48h补录结转成本', tone: 'amber' },
      ],
    },
  },
  finance: {
    title: '财务中心 · 现金安全红线、业财利润对账与信用管制书',
    accent: 'rose',
    roleBadge: 'CFO / 财务总监视角 · 资金红线与业财风控',
    analysisGoal: '分析目标：死守春节前8,000万现金安全红线，拉平业务BP与财务ERP 2,958万利润差，熔断高危特批客户信用',
    verdictLabel: 'CFO 资金安全与业财核算总断语',
    roiTitle: '现金安全垫增厚与风控目标',
    impacts: [
      { label: '当前距8,000万红线仅余缓冲', value: '+¥420万', tone: 'coral' },
      { label: 'WIP开票+退租节流可增厚现金', value: '+¥2,515万', tone: 'teal' },
      { label: '特批转高危逾期须熔断敞口', value: '¥1,037万', tone: 'indigo' },
    ],
    findingsTitle: '现金剪刀差预警、双口径利润失真与特批信用失控三大财务研判',
    rxLabel: '🛡️ CFO 核算与风控刚性指令',
    decisionTitle: '里程碑开票督办、业财周清对账与高危客户停发熔断令',
    signature: {
      kind: 'ledger_reconcile',
      title: '年度边际利润「业务BP提单口径 ➔ 财务企企ERP确收口径」差额调节表',
      subtitle: '向总经理与业务部门彻底讲清 ¥2,958万 利润差在哪里，杜绝按“纸面提单利润”盲目乐观花钱',
      leftTag: '',
      leftTitle: '',
      leftMetric: '',
      leftNote: '',
      rightTag: '',
      rightTitle: '',
      rightMetric: '',
      rightNote: '',
      reconcileItems: [
        { stepLabel: '基准 · 业务BP销售提单口径边际利润', amountText: '¥11,698万', detail: '按前端已下达销售订单与立项精算毛利率静态汇总', tone: 'indigo' },
        { stepLabel: '调减① · 已提单未完成ERP出库时点差', amountText: '-¥2,180万', detail: '对应未出库营收差额 4,229万（如波兰线在库未发运，不符合收入确认准则）', tone: 'coral' },
        { stepLabel: '调减② · 七合一免费增配与超支差旅入账', amountText: '-¥492万', detail: '签单后无偿赠送双轨/治具及现场二次改制返工成本真实吃掉的利润', tone: 'coral' },
        { stepLabel: '调减③ · 海外直发报关单证跨期未核销', amountText: '-¥286万', detail: '如越南贴片机直发缺原产地证与水单匹配，暂缓当期外销确收', tone: 'amber' },
        { stepLabel: '核定 · 财务企企ERP发货确收边际利润', amountText: '¥8,740万', detail: '基于企企ERP（含U8同步出库单）与审计准则锁定的真实可支配边际利润', tone: 'teal' },
      ],
    },
  },
};

export function buildDeptAssessment(input: DeptAssessmentInput): LanzuoAssessmentReport {
  const cfg = departments.find((d) => d.key === input.dept);
  if (!cfg) throw new Error(`未知部门标识：${String(input.dept)}`);
  const diag = buildDeptDiagnosis({ dept: input.dept, focus: input.focus });

  if (input.dept !== 'finance') {
    const combinedText = JSON.stringify([
      input.verdictHeadline,
      input.verdictSummary,
      input.findings,
      input.decisions,
    ]);
    if (combinedText.includes('8,420') || combinedText.includes('货币资金余额')) {
      throw new Error('越权拦截：非财务部门报告严禁包含公司货币资金余额数据。');
    }
  }

  const bp = DEPT_BLUEPRINTS[input.dept];
  const findings: AnalyticalFinding[] = input.findings.map((f, idx) => {
    const ent = checkEntity(f.entity, diag.validEntities, '部门研判对象');
    const todo = cfg.todos[idx] ?? cfg.todos[0];
    return {
      ...f,
      entity: ent,
      evidencePills: todo
        ? [`关联项目：${todo.proj}`, `节点：${todo.wbs}（${todo.delay}）`, `影响：${todo.impact}`]
        : [cfg.name, cfg.shortRole, '企企ERP本部门隔离台账'],
    };
  });

  const decisions = input.decisions.map((d) => ({
    ...d,
    owner: checkEntity(d.owner, diag.validEntities, '部门责任对象'),
  }));

  return {
    type: 'lanzuo-executive-assessment-v5',
    title: bp.title,
    mode: 'department',
    accent: bp.accent,
    roleBadge: bp.roleBadge,
    analysisGoal: bp.analysisGoal,
    verdictLabel: bp.verdictLabel,
    verdictHeadline: input.verdictHeadline,
    verdictSummary: input.verdictSummary,
    roiTitle: bp.roiTitle,
    impactPills: bp.impacts,
    findingsSectionTitle: bp.findingsTitle,
    rxLabel: bp.rxLabel,
    findings,
    signatureBlock: bp.signature,
    decisionSectionTitle: bp.decisionTitle,
    decisions,
  };
}
