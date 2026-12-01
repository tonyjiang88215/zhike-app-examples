import rawPortfolio from '../data/portfolio.json';
import rawDepartments from '../data/departments.json';
import type { DeptKey, DeptWorkspaceConfig, PortfolioData } from '../app/cockpit/types.js';

const portfolio = rawPortfolio as unknown as PortfolioData;
const departments = rawDepartments as unknown as DeptWorkspaceConfig[];

export type ProjectDiagnosisInput = {
  /** 分析重点：comprehensive(全盘穿透) | cashflow(WIP与现金流解锁) | margin(毛利侵蚀归因) | asset(退租资产调拨与僵尸立项) */
  focus?: 'comprehensive' | 'cashflow' | 'margin' | 'asset';
  /** 可选项目ID（如 p1）或精确项目名称；为空表示分析整个项目组合 */
  projectId?: string;
};

export type ProjectDiagnosisResult = {
  type: 'lanzuo-project-diagnosis-v1';
  mode: 'portfolio' | 'single_project';
  scopeTitle: string;
  dataSourceNote: string;
  validEntities: string[];
  summaryMetrics: { label: string; value: string }[];
  crossSignals: {
    projectId: string;
    projectName: string;
    severity: 'high' | 'warn' | 'opportunity';
    headline: string;
    evidenceChain: string;
    ownerAction: string;
  }[];
  selectedProjectDetail?: {
    code: string;
    name: string;
    flow: string;
    stuckNode: string;
    marginBridgeNote: string;
    cashUnlockNote: string;
    wbsHighlights: string[];
    budgetVariances: string[];
  };
};

export type DeptDiagnosisInput = {
  dept: DeptKey;
  focus?: 'overview' | 'bottlenecks' | 'efficiency';
};

export type DeptDiagnosisResult = {
  type: 'lanzuo-dept-diagnosis-v1';
  dept: DeptKey;
  deptName: string;
  roleScope: string;
  dataSourceNote: string;
  validEntities: string[];
  kpis: { label: string; value: string; note: string }[];
  crossProjectBottlenecks: {
    projectId: string;
    projectName: string;
    wbs: string;
    owner: string;
    gap: string;
    delay: string;
    impact: string;
  }[];
  structuralInsights: string[];
  ledgerHighlights: string[];
};

export function isProjectDiagnosis(val: unknown): val is ProjectDiagnosisResult {
  return Boolean(val && typeof val === 'object' && (val as ProjectDiagnosisResult).type === 'lanzuo-project-diagnosis-v1');
}

export function isDeptDiagnosis(val: unknown): val is DeptDiagnosisResult {
  return Boolean(val && typeof val === 'object' && (val as DeptDiagnosisResult).type === 'lanzuo-dept-diagnosis-v1');
}

export function makeScenarioId(prefix: string, scopeKey: string): string {
  let hash = 2166136261;
  for (const ch of scopeKey) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return `${prefix}-v1-${(hash >>> 0).toString(16)}`;
}

export function getProjectStarterQuestions(projectId: string | null, projectName?: string): { primary: string; questions: string[] } {
  if (projectId && projectName) {
    return {
      primary: `对「${projectName}」做进度、毛利与现金流 360° 穿透诊断`,
      questions: [
        `「${projectName}」当前卡在哪个单据节点？补齐后能释放多少回款？`,
        `这个项目的实绩毛利与预算执行是否存在超支或七合一增配损耗？`,
        `下一步应该优先找哪个部门责任人核对哪张企企ERP单据？`,
      ],
    };
  }
  return {
    primary: '生成全盘在管项目 360° 经营风险与现金解锁诊断',
    questions: [
      '2,150万 WIP 待开票压款具体卡在哪几个项目的哪张单据？按回笼金额怎么排优先级？',
      '为什么采购新购降本14%，实绩毛利率仍比精算低 4.2 个百分点？哪些项目侵蚀最严重？',
      '在手租赁与立项项目里，有哪些退租旧机调拨省现款和清理无单僵尸项目的机会？',
    ],
  };
}

export function getDeptStarterQuestions(dept: DeptKey): { primary: string; questions: string[] } {
  const map: Record<DeptKey, { primary: string; questions: string[] }> = {
    sales: {
      primary: '生成市场销售中心「业绩达成 × 毛利损耗 × 逾期回款」穿透评估',
      questions: [
        '哪个销售战区存在“签单高达成但低毛利+高额特批逾期”的结构性反差？',
        '七合一未补签协议和超90天无订单立项分别集中在谁手里，该怎么处置？',
        '名下 1,070 万待协催逾期应收里，最紧急需要总监介入约谈的是哪几户？',
      ],
    },
    supply: {
      primary: '生成供应链与 PMC「比价降本 × 账期结构 × 退租调拨」穿透评估',
      questions: [
        '近期有哪些新签项目请购单可以用临期退租贴片机内部调拨替代，能省多少现款？',
        '占比 12.4% 的“指定供应商指定价格”主要发生在哪类标的，吃掉了多少议价空间？',
        '上游 46% 的预付采购主要压在哪些项目上，与下游回款账期哪里错配最严重？',
      ],
    },
    service: {
      primary: '生成技术服务与 IHE「缺单排堵 × 工时负荷 × 返工差旅」穿透评估',
      questions: [
        '服务部当前哪 3 份未回写的技术报告直接卡住了发货和终验开票？分别找谁催办？',
        '为什么华南驻场组工时负荷高达 224% 且差旅翻倍？根因出在哪个环节？',
        'IHE 驻厂运营组与厂内整修组当前的工时定额和单据回写健康度如何？',
      ],
    },
    warehouse: {
      primary: '生成仓库与关务「企企ERP库龄压占 × 直发核销 × 报关闭环」穿透评估',
      questions: [
        '企企ERP在库 2,610 万存货里，超 15 天静置压库的主因是什么？卡在谁的前置动作？',
        '自厂配线整修、供应商直发现场、海外出口报关三条路径各自卡在哪张单据？',
        '近期退租回仓设备与待发海外整线在仓储排期上需要做什么衔接？',
      ],
    },
    finance: {
      primary: '生成财务中心「现金安全红线 × 双口径利润差 × 三方催收」穿透评估',
      questions: [
        '距 8,000 万现金安全红线仅剩 420 万缓冲，当月最确定能回笼或少付现金的抓手有哪些？',
        '业务 BP 提单口径与财务企企ERP发货口径相差 2,958 万边际利润的具体构成是什么？',
        '4,287 万逾期应收中，哪些高危客户关联多次特批出货，需立即执行什么信用管控？',
      ],
    },
  };
  return map[dept];
}

export function buildProjectDiagnosis(input: ProjectDiagnosisInput): ProjectDiagnosisResult {
  const dataSourceNote = '数据统一取自企企ERP（用友U8供应链出入库及序列号单据已同步至企企ERP归集）与自定义技术表单。';
  const target = input.projectId
    ? portfolio.projects.find((p) => p.id === input.projectId || p.name === input.projectId)
    : undefined;

  const crossSignals: ProjectDiagnosisResult['crossSignals'] = [
    {
      projectId: 'p1',
      projectName: '海川新能源欧洲工厂SMT整线',
      severity: 'high',
      headline: '430条物料在库静置22天 + 缺1份《整修报告》卡住 ¥861.3万发货款',
      evidenceChain: '企企ERP已归集U8同步采购入库430条（占压存货1,604.3万，实付采购986.1万），厂内配线实际已完工，仅因服务一部徐刚未提交2.6《整修报告》表单，阻塞下游2.7发货款开票（861.3万）与波兰海运出库。',
      ownerAction: '督办技术服务部徐刚今日补交《整修报告》，财务财务专员同步开具30%发货款发票，关务锁舱发运。',
    },
    {
      projectId: 'p3',
      projectName: '华南车规电子SMT整线改造',
      severity: 'high',
      headline: '七合一无偿增配 + 二次返工致毛利暴跌 11.6 pts，叠加旧债 ¥680万逾期94天',
      evidenceChain: '精算毛利38.0%跌至实绩26.4%：签单后2次七合一免费送双轨接驳台与治具（+32.2万未加价），现场改线工时超支至246/130人天、差旅59.04/27.3万；且8月特批先发未收128万+终验256万共压款384万，同一客户另有旧债680万逾期94天且销售21天未跟进。',
      ownerAction: '冻结该客户新单特批权限；由销售总监协同周明约谈客户高层补签增配协议并追回马超2.11《设备验收报告》。',
    },
    {
      projectId: 'p2',
      projectName: '华东车灯 IHE 整线租赁',
      severity: 'opportunity',
      headline: '锁定岭南微电子18天后退场贴片机调拨替代新购，立省现款 ¥365万',
      evidenceChain: '车灯租赁请购单 REQ-DEMO-002 拟100%全款预付380万外购2台二手松下NPM-W2；而企企ERP租约台账显示岭南微电子（p7）4.1节点18天后即将退场同型号2台NPM-W2，内部整修调拨仅需15万。',
      ownerAction: '由PMC宋健与采购沈悦暂停 REQ-DEMO-002 外部打款，改走退租机内部调拨，投资回收期由16.5个月缩短至11.8个月。',
    },
    {
      projectId: 'p4',
      projectName: '东南亚工厂贴片机直发增配',
      severity: 'warn',
      headline: '报关原产地证与水单核销滞后6天，卡住 ¥192.0万发货款与当月外销确收',
      evidenceChain: '供应商直发出口模式下设备已放行，但关务刘主管侧原产地证回传滞后6天，同时影响192万发货里程碑款及480万跨期收入确认。',
      ownerAction: '关务组催收原产地证副本并交国际结算岗匹配外汇水单。',
    },
    {
      projectId: 'p6',
      projectName: '华南智造-整线设备租赁',
      severity: 'warn',
      headline: '立项超108天在企企ERP仍为0张销售订单，已耗售前差旅 ¥12.4万',
      evidenceChain: '华南智联赵凯名下立项停留在2.1销售助理下单节点超108天无合同订单落地，工时已耗19/10人天，且关联客户另有112.5万超期126天旧债。',
      ownerAction: '限期本周确认追单或正式结项关闭，停止无效售前差旅投入。',
    },
  ];

  const commonPeopleAndDepts = [
    ...departments.flatMap((d) => [d.name, ...d.todos.flatMap((t) => [t.owner, t.role])]),
    '销售部',
    '销售总监',
    '大客户部',
    '技术服务部',
    '服务部',
    '采购部',
    'PMC',
    '关务',
    '财务部',
    '财务专员',
    'PMO',
  ];

  if (target) {
    const filteredSignals = crossSignals.filter((s) => s.projectId === target.id);
    const drift = +(target.actM - target.planM).toFixed(1);
    const singleEntities = Array.from(
      new Set([
        target.name,
        target.customer,
        target.pm,
        ...target.schedule.flatMap((s) => [s.dept, ...s.labor.map((l) => l.who)]),
        ...commonPeopleAndDepts,
      ]),
    );
    return {
      type: 'lanzuo-project-diagnosis-v1',
      mode: 'single_project',
      scopeTitle: `${target.name} (${target.code})`,
      dataSourceNote,
      validEntities: singleEntities,
      summaryMetrics: [
        { label: '合同 / 已确认收入', value: `¥${target.contract.toFixed(1)}万 / ¥${target.recRev.toFixed(1)}万` },
        { label: '实绩成本 / 精算基准', value: `¥${target.actCost.toFixed(1)}万 / ¥${target.estCost.toFixed(1)}万` },
        { label: '实绩毛利 vs 精算', value: `${target.actM.toFixed(1)}% (${drift >= 0 ? '+' : ''}${drift} pts)` },
        { label: '净现金 / WIP待开票', value: `${target.netCash >= 0 ? '+' : ''}¥${target.netCash.toFixed(1)}万 / 待开票 ¥${target.wipBlocked.toFixed(1)}万` },
        { label: '工时执行', value: `${target.hoursUsed} / ${target.hoursBudget} 人天` },
      ],
      crossSignals: filteredSignals.length
        ? filteredSignals
        : [
            {
              projectId: target.id,
              projectName: target.name,
              severity: target.status === 'ok' ? 'opportunity' : 'warn',
              headline: `${target.node}（${target.autoSrc}）· 流向：${target.flow}`,
              evidenceChain: `合同 ¥${target.contract}万，已收款 ¥${target.recv}万，实付采购 ¥${target.paidCash}万，实绩毛利率 ${target.actM}%。`,
              ownerAction: `按 ${target.flow} 标准节点跟进 ${target.node} 单据自动回写。`,
            },
          ],
      selectedProjectDetail: {
        code: target.code,
        name: target.name,
        flow: target.flow,
        stuckNode: `${target.node}（${target.autoSrc}${target.slipDays > 0 ? `，延期 +${target.slipDays}天` : '，准点'}）`,
        marginBridgeNote: `精算基准 ${target.planM}% → 实绩 ${target.actM}%（偏差 ${drift >= 0 ? '+' : ''}${drift} pts）`,
        cashUnlockNote: `累计已收 ¥${target.recv}万，采购实付 ¥${target.paidCash}万，净现金 ¥${target.netCash}万，WIP待开票 ¥${target.wipBlocked}万`,
        wbsHighlights: target.schedule.map((s) => `${s.code} [${s.dept}]：${s.planText} → ${s.actText} | ${s.docs[0] ?? ''} | ${s.cashNote}`),
        budgetVariances: target.budgetRows.map((b) => `${b.dim}：预算 ¥${b.budget}万 vs 执行 ¥${b.actual}万（余额 ${(b.budget - b.actual).toFixed(2)}万，${b.note}）`),
      },
    };
  }

  const portfolioEntities = Array.from(
    new Set([
      ...portfolio.projects.flatMap((p) => [p.name, p.customer, p.pm]),
      ...commonPeopleAndDepts,
    ]),
  );

  return {
    type: 'lanzuo-project-diagnosis-v1',
    mode: 'portfolio',
    scopeTitle: '全盘在管项目组合（样本9项 / 总盘42项）',
    dataSourceNote,
    validEntities: portfolioEntities,
    summaryMetrics: portfolio.kpis.map((k) => ({ label: k.label, value: `${k.main}${k.unit ?? ''}（${k.sub}）` })),
    crossSignals,
  };
}

export function buildDeptDiagnosis(input: DeptDiagnosisInput): DeptDiagnosisResult {
  const cfg = departments.find((d) => d.key === input.dept);
  if (!cfg) {
    throw new Error(`未知部门标识：${String(input.dept)}`);
  }

  const insightsMap: Record<DeptKey, string[]> = {
    sales: [
      '业绩与质量反差：大客户一部周明签单达成率 102%（¥1,536/1,500万）居首，但实绩毛利仅 26.4%（全司最低），且历史 3 次特批出货沉淀 ¥680万 94天逾期应收且连续21天无跟进记录。',
      '毛利流失主因：签单后口头承诺客户的“七合一”双轨与治具增配未同步签补充加价协议（吃掉本部毛利 -2.6 pts），另有终端指定品牌锁价损耗 -1.0 pts。',
      '漏斗沉淀清理：77项在手商机中有 7 项超90天未转企企ERP销售订单（销售一部3项、华南智联2项、大客户1项、华东渠道1项），其中华南智造租赁立项超108天已白耗差旅12.4万。',
    ],
    supply: [
      '议价分层显著：当月企企ERP归集697项定标共省 ¥39.6万（新购主机均降 -14.0%，多家资源池占 78.2% 均降 -4.1%），但占 12.4% 的“指定供应商指定价格”（如华东渠道 PARMI 3D AOI ¥151万）降幅为 0%，严重摊薄降本成果。',
      '退租资产替代高收益：二手整机外购月均消耗现款 ¥595万且多需 100% 提货现款；PMC锁定岭南微电子18天后退场的 2 台松下 NPM-W2 调拨至车灯租赁，可立省外购现金 ¥365万（暂停请购单 REQ-DEMO-002 释放 380万全款预付）。',
      '账期错配压力：采购端全款预付 28% + 部分预付 18% 合计达 46%，而下游含终验90天及36期收租；目前仅仿制MRO备件（月结60天 vs 下游45天）实现正向背靠背。',
    ],
    service: [
      '缺单直接阻塞现金流：服务部仅差 3 份未回写自定义技术表单，却卡住下游开票款合计 ¥1,245万——其中服务一部徐刚波兰线4台主机已配线调完，仅缺补交 2.6《整修报告》就卡住 ¥861.3万发货款；华南二组马超待追回客户签章 2.11《终验单》卡住 ¥384.0万。',
      '局部严重超负荷：部门总工时 635/595 人天（106.7%），超支集中在华南驻场二组（实填 168 / 定额 75 人天，负荷 224%，差旅 ¥48.6/22万超支 121%），根因 65% 来自前段销售七合一双轨宽度漏项导致的现场二次改制。',
      '驻厂基本盘稳健：IHE产品中心驻厂组 310/320 人天、差旅 ¥8.5/10万，3.2月结确认单回写率 100%，持续贡献 37.6% 高毛利。',
    ],
    warehouse: [
      '企企ERP库存压占主因在前序卡单而非仓储作业：U8单据已同步至企企ERP统一监控，当前在库沉淀 ¥2,610万 中超 15 天静置占 54.4%（其中波兰线 430 条物料 ¥1,604.3万 已齐套躺仓 22 天），根因是等服务部 2.6《整修报告》解锁才能下推销售出库单。',
      '直发与出口单据缺口：供应商直发客户现场不进金山仓，当前华东渠道 3D AOI（¥151万）等 2 票待凭客户签收单补录企企ERP虚拟出入库以完成成本结转；关务侧越南贴片机报关放行后缺原产地证核销（延期 +6d），影响 ¥192万发货款及外销确收。',
      '退租回仓衔接：金山租赁资产仓18天后将接收岭南微电子退场回仓的 2 台 NPM-W2（残值池 ¥365万），已锁定转调车灯租赁项目，入库即进整修通道避免呆滞。',
    ],
    finance: [
      '现金安全红线预警：货币资金 ¥8,420万 距春节前 ¥8,000万 安全红线仅余 +420万 缓冲，叠加应收周转 107 天 vs 应付 43 天（64天剪刀差）；最快增厚现金的两大抓手是：解锁 WIP 待开票 ¥2,150万（其中2.7发货款1,053万、2.11终验款885万）+ 推动PMC退租机调拨少付现款 ¥365万。',
      '消除业务BP与财务ERP口径差：年度累计边际利润 BP提单口径 ¥11,698万 vs 财务企企ERP发货口径（含U8同步出库）¥8,740万，相差 ¥2,958万，主因是已提ERP销售订单但未完成出库/报关核销（营收时点差 4,229万，当月差 1,140万）及七合一无偿增配成本滞后入账。',
      '特批出货信用失控：逾期应收总额 ¥4,287万（90天以上高危 ¥1,077万），其中历史“特殊出货审批”转逾期达 ¥1,037万；某华南车规客户（逾期680万/94天/3次特批）与昆山贴装厂（逾期112.5万/126天/2次特批）须严格执行冻结新单特批与三方协同催收。',
    ],
  };

  const deptEntities = Array.from(
    new Set([
      cfg.name,
      cfg.shortRole,
      ...cfg.todos.flatMap((t) => [t.proj, t.owner, t.role]),
      ...cfg.rows.flatMap((r) => [r.cells[0]?.text ?? '', r.cells[0]?.sub ?? '']).filter(Boolean),
      '销售总监',
      '技术服务部',
      '服务部',
      'PMC',
      '关务组',
      '财务部',
      'PMO',
    ]),
  );

  return {
    type: 'lanzuo-dept-diagnosis-v1',
    dept: cfg.key,
    deptName: cfg.name,
    roleScope: `${cfg.name} · ${cfg.shortRole}`,
    dataSourceNote: '数据源自企企ERP本部门权限范围（供应链及U8出入库单据已同步至企企ERP），严格隔离其他部门敏感财务底表。',
    validEntities: deptEntities,
    kpis: cfg.kpis.map((k) => ({ label: k.label, value: `${k.main}${k.unit ?? ''}`, note: k.sub })),
    crossProjectBottlenecks: cfg.todos.map((t) => ({
      projectId: t.projId,
      projectName: t.proj,
      wbs: t.wbs,
      owner: `${t.owner} (${t.role})`,
      gap: t.gap,
      delay: t.delay,
      impact: t.impact,
    })),
    structuralInsights: insightsMap[cfg.key],
    ledgerHighlights: cfg.rows.map((r) => r.cells.map((c) => (c.sub ? `${c.text}(${c.sub})` : c.text)).join(' | ')),
  };
}
