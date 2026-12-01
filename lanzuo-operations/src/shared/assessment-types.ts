import type { DeptKey } from '../app/cockpit/types.js';

export type RoleAccent = 'indigo' | 'teal' | 'violet' | 'emerald' | 'amber' | 'sky' | 'rose';

export type ImpactRoiPill = {
  label: string;
  value: string;
  tone: 'indigo' | 'teal' | 'coral';
};

export type AnalyticalFindingInput = {
  entity: string;
  tag: string;
  severity: 'high' | 'opportunity' | 'warn';
  headline: string;
  analysis: string;
  recommendation: string;
};

export type AnalyticalFinding = AnalyticalFindingInput & {
  evidencePills: string[];
};

/**
 * 角色专属特色模块：
 * - vs_tradeoff：方案取舍 / 资产顶替配对（总经理总览、供应链PMC）
 * - benchmark_contrast：红黑标杆反差诊断（市场销售战区反差、技术服务班组负荷反差）
 * - ledger_reconcile：三账剥离与差额调节单（单项目里程碑与超支账、仓关库龄剥离账、财务BP-ERP利润调节账）
 */
export type RoleSignatureBlock = {
  kind: 'vs_tradeoff' | 'benchmark_contrast' | 'ledger_reconcile';
  title: string;
  subtitle: string;
  leftTag: string;
  leftTitle: string;
  leftMetric: string;
  leftNote: string;
  rightTag: string;
  rightTitle: string;
  rightMetric: string;
  rightNote: string;
  reconcileItems: {
    stepLabel: string;
    amountText: string;
    detail: string;
    tone: 'indigo' | 'teal' | 'coral' | 'amber';
  }[];
};

export type DecisionRow = {
  priority: 'immediate' | 'mechanism';
  owner: string;
  decision: string;
  erpDoc: string;
  expectedEffect: string;
};

export type ProjectAssessmentInput = {
  projectId?: string;
  focus?: 'comprehensive' | 'cashflow' | 'margin' | 'asset';
  verdictHeadline: string;
  verdictSummary: string;
  findings: AnalyticalFindingInput[];
  decisions: DecisionRow[];
};

export type DeptAssessmentInput = {
  dept: DeptKey;
  focus?: 'overview' | 'bottlenecks' | 'efficiency';
  verdictHeadline: string;
  verdictSummary: string;
  findings: AnalyticalFindingInput[];
  decisions: DecisionRow[];
};

export type LanzuoAssessmentReport = {
  type: 'lanzuo-executive-assessment-v5';
  title: string;
  mode: 'portfolio' | 'single_project' | 'department';
  accent: RoleAccent;
  roleBadge: string;
  analysisGoal: string;
  verdictLabel: string;
  verdictHeadline: string;
  verdictSummary: string;
  roiTitle: string;
  impactPills: ImpactRoiPill[];
  findingsSectionTitle: string;
  rxLabel: string;
  findings: AnalyticalFinding[];
  signatureBlock: RoleSignatureBlock;
  decisionSectionTitle: string;
  decisions: DecisionRow[];
};

export function isLanzuoAssessment(val: unknown): val is LanzuoAssessmentReport {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as LanzuoAssessmentReport).type === 'lanzuo-executive-assessment-v5',
  );
}

export function getProjectAssessmentPrompt(projectId: string | null, projectName?: string): {
  buttonLabel: string;
  hint: string;
  prompt: string;
} {
  if (projectId && projectName) {
    return {
      buttonLabel: `生成「${projectName}」PM 交付排堵与损益会诊单`,
      hint: '项目经理视角：聚焦本项目卡款节点排堵、超预算科目纠偏与商务签证追索',
      prompt: `请站在项目经理（PM）视角，对单项目「${projectName}」(${projectId}) 生成《交付排堵与损益纠偏会诊单》：先调用 read-project-diagnosis(projectId="${projectId}")，再调用 create-project-assessment(projectId="${projectId}")，聚焦本项目关键路径卡单排堵、超支科目归因与72h推进清单。`,
    };
  }
  return {
    buttonLabel: '生成「总经理 / PMO 跨部门仲裁与经营拍板内参」',
    hint: '高管全局视角：聚焦跨部门推诿断点仲裁、毛利失血定性与退租资产重配拍板',
    prompt: '请站在总经理与 PMO 全局视角，生成《跨部门经营仲裁与现金解锁拍板内参》：先调用 read-project-diagnosis，再调用 create-project-assessment，聚焦跨部门交接内耗定性、三大核心症结仲裁与例会一把手督办令。',
  };
}

const DEPT_ENTRY_COPY: Record<DeptKey, { btn: string; hint: string; goal: string }> = {
  sales: {
    btn: '生成销售总监《战区业绩含金量与商务风控参谋书》',
    hint: '销售总监视角：穿透“高签单低毛利”伪高绩战区、七合一漏签追认与僵尸商机清退',
    goal: '挤掉签单规模水分，严控七合一免费增配漏损，协同追讨特批逾期旧债',
  },
  supply: {
    btn: '生成供应链总监《存量退租顶替与寻源议价筹划书》',
    hint: '供应链/PMC视角：锁定临期退租机顶替现款外购请购、治理指定锁价零降幅与预付挤压',
    goal: '用退租回仓机替代100%现款外购，压缩指定供应商锁价占比，优化背靠背账期',
  },
  service: {
    btn: '生成技术服务总监《完工回单清零与班组负荷调度单》',
    hint: '服务总监视角：48h清零卡款技术表单、拆解华南组224%过载根因与跨组工时均衡',
    goal: '打通“干完活到传完单”最后一公里释放开票，削平局部班组畸高负荷与返工差旅',
  },
  warehouse: {
    btn: '生成仓关主管《库龄责任剥离与三流向单证销账单》',
    hint: '仓关物流视角：剥离前序缺单导致的被动躺仓，提速直发虚拟出入库与报关产地证核销',
    goal: '厘清企企ERP高库龄真实锁库成因，按自厂/直发/出口三通道闭环在途单证',
  },
  finance: {
    btn: '生成 CFO《现金安全红线、业财利润对账与信用管制书》',
    hint: '财务总监视角：死守春节前8,000万资金红线、拉平BP与ERP双口径利润差并熔断高危特批',
    goal: '增厚现金安全缓冲垫，消除2,958万业财口径时点差，硬性熔断多次特批转逾期风险',
  },
};

export function getDeptAssessmentPrompt(dept: DeptKey, deptName: string): {
  buttonLabel: string;
  hint: string;
  prompt: string;
} {
  const c = DEPT_ENTRY_COPY[dept];
  return {
    buttonLabel: c.btn,
    hint: c.hint,
    prompt: `请站在「${deptName}」负责人视角（核心分析目标：${c.goal}），先调用 read-department-diagnosis(dept="${dept}")，再调用 create-department-assessment(dept="${dept}") 生成本部门专属管理参谋报告。`,
  };
}
