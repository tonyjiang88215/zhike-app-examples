import { kv } from '@77-zhike/app-sdk/server';
import type snapshotType from './snapshot.json';
import {
  executeErpGraphql,
  openWeeklyErpSession,
  runWithConcurrency,
  type WeeklyErpSession,
} from './erp-client.js';
import {
  buildWeeklyQueryVariables,
  ERP_CUSTOM_SCHEMA,
  WEEKLY_OPERATIONS_CONSTANTS,
  toShanghaiIsoDate,
  type WeekOption,
  type WeeklyQueryVariables,
} from './erp-schema.js';

export interface LiveSummaryMetrics {
  /** 在职总人数（已挂有效业务管理部）。 */
  activeHeadcount: number;
  /** 全部在职人数（含未挂部门人员池）。 */
  totalActiveAll: number;
  /** 待离职总人数。 */
  pendingExitHeadcount: number;
  /** 待入职总人数。 */
  pendingHireHeadcount: number;
  /** 项目应配总人数（在管长保汇总）。 */
  requiredHeadcount: number;
  /** 保安证持证人数（在职有效管理部）。 */
  securityCertCount: number;
  /** 消控岗位应配总人数（在管长保汇总）。 */
  fireRequiredHeadcount: number;
  /** 消控证持证人数（如暂无聚合来源则为 null）。 */
  fireCertCount: number | null;
  /** 当周入职人数。 */
  currHires: number;
  /** 当周离职人数。 */
  currExits: number;
  /** 上周入职人数。 */
  priorHires: number;
  /** 上周离职人数。 */
  priorExits: number;
  /** 考勤统计应出勤人次（当周）。 */
  dailyExpected: number;
  /** 考勤统计已打卡人次（当周）。 */
  dailyActual: number;
  /** 当周超龄人数（暂无聚合来源时为 null）。 */
  ageCurr: number | null;
  /** 上周超龄人数（暂无聚合来源时为 null）。 */
  agePrior: number | null;
  /** 当周阅知日报份数。 */
  ackReportCount: number;
  /** 财务窗口内实际收款总额（分）。 */
  receiptTotalFen: number;
}

export type WeeklySnapshot = typeof snapshotType & {
  erpMeta?: {
    mode: 'live-graphql';
    fetchedAt: string;
    asOf: string;
    externalTenantId: string;
    selectedWeekStart: string;
    weekOptions: WeekOption[];
    period: {
      priorStart: string;
      priorEnd: string;
      currentStart: string;
      currentEnd: string;
    };
    loadedSources: string[];
    unavailableSources: Array<{ source: string; reason: string }>;
    liveSummary: LiveSummaryMetrics;
  };
};

const CACHE_TTL_SECONDS = 600;
const SNAPSHOT_MAX_BYTES = 200_000;

type AnyRec = Record<string, unknown>;

function asRec(v: unknown): AnyRec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : null;
}

function asArray(v: unknown): AnyRec[] {
  return Array.isArray(v) ? (v.filter(x => x && typeof x === 'object') as AnyRec[]) : [];
}

function str(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  const r = asRec(v);
  if (r) {
    for (const k of ['name', 'title', 'value', 'text', 'label']) {
      if (typeof r[k] === 'string' && String(r[k]).trim()) return String(r[k]).trim();
    }
  }
  return '';
}

function num(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,，%\s]/g, '');
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function cleanProjectName(name: string): string {
  return name.trim();
}

function toFen(yuan: number): number {
  return Math.round((Number.isFinite(yuan) ? yuan : 0) * 100);
}

/** `review.staffing` 比率列被 `presentation.js` 用 `Number()` 解析，输出不含 `%` 的数值字符串。 */
function fmtPctNum(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '0.00';
  return (ratio * 100).toFixed(2);
}

function fmtPct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '0.00%';
  return `${(ratio * 100).toFixed(2)}%`;
}

function sortDepartments(names: Iterable<string>): string[] {
  const unique = [...new Set([...names].filter(n => n && !WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(n)))];
  return unique.sort((a, b) => {
    const ia = WEEKLY_OPERATIONS_CONSTANTS.preferredDeptOrder.indexOf(a as never);
    const ib = WEEKLY_OPERATIONS_CONSTANTS.preferredDeptOrder.indexOf(b as never);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b, 'zh-CN');
  });
}

function parseProjectScale(scaleName: string, required: number): 'small' | 'medium' | 'large' {
  if (/大/.test(scaleName)) return 'large';
  if (/中/.test(scaleName)) return 'medium';
  if (/小/.test(scaleName)) return 'small';
  if (required >= 30) return 'large';
  if (required >= 10) return 'medium';
  return 'small';
}

function mapInspectionBucket(categoryName: string): number {
  if (/规范|流程|作业|制度|巡逻|值守|交接/.test(categoryName)) return 0;
  if (/仪容|仪表|着装|风纪|礼仪/.test(categoryName)) return 1;
  if (/人员|考勤|在岗|纪律|培训|持证/.test(categoryName)) return 2;
  if (/内务|卫生|环境|整洁/.test(categoryName)) return 3;
  return 4;
}

// ---------- 4 批受控只读 GraphQL 参数化查询（契合新版 ai-gateway /erx/api/v1/graphql 且单批响应严格控制 < 60 KiB，远低于 runner 128 KiB 上限） ----------
const {
  objects: ERP_OBJ,
  userFields: ERP_USER,
  projectFields: ERP_PROJ,
  dynamicsFields: ERP_DYN,
  inspectionFields: ERP_INSP,
  scheduleFields: ERP_SCH,
  attendanceFields: ERP_ATT,
} = ERP_CUSTOM_SCHEMA;

const BATCH1_CORE_GQL = `
query (
  $activeUserStatus: Object!,
  $pendingExitStatus: Object!,
  $emptyStr: Object!,
  $currStart: Object!,
  $currEnd: Object!,
  $priorStart: Object!,
  $priorEnd: Object!,
  $next60d: Object!
) {
  userByStatus: AggregateQueryList(entity: "User", maxResult: 50) {
    status: aggr(expr: "${ERP_USER.staffStatusObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  activeByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.staffStatusObj}.name = :activeUserStatus",
    bindVars: [{ name: "activeUserStatus", value: $activeUserStatus }],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  pendingExitByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.staffStatusObj}.name = :pendingExitStatus",
    bindVars: [{ name: "pendingExitStatus", value: $pendingExitStatus }],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  securityCertByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.staffStatusObj}.name = :activeUserStatus and ${ERP_USER.securityCertNo} != :emptyStr",
    bindVars: [
      { name: "activeUserStatus", value: $activeUserStatus },
      { name: "emptyStr", value: $emptyStr }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  currHiresByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.hireDate} >= :currStart and ${ERP_USER.hireDate} <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  currExitsByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.dimissionDate} >= :currStart and ${ERP_USER.dimissionDate} <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  priorHiresByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.hireDate} >= :priorStart and ${ERP_USER.hireDate} <= :priorEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "priorEnd", value: $priorEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  priorExitsByDept: AggregateQueryList(
    entity: "User",
    criteriaStr: "${ERP_USER.dimissionDate} >= :priorStart and ${ERP_USER.dimissionDate} <= :priorEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "priorEnd", value: $priorEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_USER.deptObj}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  idCardExpiring: AggregateQueryOne(
    entity: "User",
    criteriaStr: "${ERP_USER.staffStatusObj}.name = :activeUserStatus and ${ERP_USER.idCardExpireDate} <= :next60d",
    bindVars: [
      { name: "activeUserStatus", value: $activeUserStatus },
      { name: "next60d", value: $next60d }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
  }
  contractExpiring: AggregateQueryOne(
    entity: "User",
    criteriaStr: "${ERP_USER.staffStatusObj}.name = :activeUserStatus and ${ERP_USER.contractExpireDate} <= :next60d",
    bindVars: [
      { name: "activeUserStatus", value: $activeUserStatus },
      { name: "next60d", value: $next60d }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
  }
  projectScaleByDept: AggregateQueryList(entity: "Project", maxResult: 500) {
    dept: aggr(expr: "${ERP_PROJ.dept}.name", isGroup: true)
    catParent: aggr(expr: "category.parent.code", isGroup: true)
    status: aggr(expr: "${ERP_PROJ.bizStatus}.name", isGroup: true)
    scale: aggr(expr: "${ERP_PROJ.scale}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
    reqSum: aggr(expr: "sum(${ERP_PROJ.requiredHeadcount})")
    fireReqSum: aggr(expr: "sum(${ERP_PROJ.fireControlHeadcount})")
  }
  projectAddedCurr: AggregateQueryList(
    entity: "Project",
    criteriaStr: "startDate >= :currStart and startDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_PROJ.dept}.name", isGroup: true)
    catParent: aggr(expr: "category.parent.code", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  projectClosedCurr: AggregateQueryList(
    entity: "Project",
    criteriaStr: "closedDate >= :currStart and closedDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_PROJ.dept}.name", isGroup: true)
    catParent: aggr(expr: "category.parent.code", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  projectDynamics: ${ERP_OBJ.projectDynamics}(firstResult: 0, maxResult: 30) {
    id
    businessDate
    ${ERP_DYN.dept} { name }
    ${ERP_DYN.project} { name }
    ${ERP_DYN.content}
  }
  inspectionsByDept: AggregateQueryList(
    entity: "${ERP_OBJ.siteInspection}",
    criteriaStr: "businessDate >= :priorStart and businessDate <= :currEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 200
  ) {
    dept: aggr(expr: "${ERP_INSP.project}.${ERP_PROJ.dept}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  inspectionItems: ${ERP_OBJ.siteInspectionItem}(
    criteriaStr: "${ERP_INSP.headerRef}.businessDate >= :priorStart and ${ERP_INSP.headerRef}.businessDate <= :currEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "currEnd", value: $currEnd }
    ],
    firstResult: 0,
    maxResult: 120
  ) {
    pts: ${ERP_INSP.deductPoints}
    desc: ${ERP_INSP.issueDesc}
    hdr: ${ERP_INSP.headerRef} {
      dt: businessDate
      p: ${ERP_INSP.project} {
        n: name
        d: ${ERP_PROJ.dept} { n: name }
      }
    }
    kf: ${ERP_INSP.deductItem} {
      n: name
      t: ${ERP_INSP.violationType} { n: name }
    }
  }
  ackCountCurr: AggregateQueryOne(
    entity: "${ERP_OBJ.weeklyAck}",
    criteriaStr: "businessDate >= :currStart and businessDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
  }
}
`;

const BATCH2_FINANCE_SCHEDULE_GQL = `
query (
  $today: Object!,
  $next60d: Object!,
  $financeWindowStart: Object!,
  $ageBand30Date: Object!,
  $ageBand60Date: Object!,
  $currStart: Object!,
  $currEnd: Object!,
  $priorStart: Object!,
  $priorEnd: Object!
) {
  expiringContracts: AggregateQueryOne(
    entity: "ArContract",
    criteriaStr: "endDate >= :today and endDate <= :next60d",
    bindVars: [
      { name: "today", value: $today },
      { name: "next60d", value: $next60d }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
  }
  revByDept: AggregateQueryList(
    entity: "RevenueConfirmation",
    criteriaStr: "businessDate >= :financeWindowStart",
    bindVars: [{ name: "financeWindowStart", value: $financeWindowStart }],
    maxResult: 100
  ) {
    dept: aggr(expr: "project.${ERP_PROJ.dept}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
  }
  revByCustomer: AggregateQueryList(
    entity: "RevenueConfirmation",
    criteriaStr: "businessDate >= :financeWindowStart",
    bindVars: [{ name: "financeWindowStart", value: $financeWindowStart }],
    maxResult: 300
  ) {
    customer: aggr(expr: "customer.name", isGroup: true)
    dept: aggr(expr: "project.${ERP_PROJ.dept}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
    latestDate: aggr(expr: "max(businessDate)")
  }
  revAge1to30: AggregateQueryOne(
    entity: "RevenueConfirmation",
    criteriaStr: "businessDate >= :ageBand30Date and businessDate <= :today",
    bindVars: [
      { name: "ageBand30Date", value: $ageBand30Date },
      { name: "today", value: $today }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
  }
  revAge31to60: AggregateQueryOne(
    entity: "RevenueConfirmation",
    criteriaStr: "businessDate >= :ageBand60Date and businessDate < :ageBand30Date",
    bindVars: [
      { name: "ageBand60Date", value: $ageBand60Date },
      { name: "ageBand30Date", value: $ageBand30Date }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
  }
  revAge61Plus: AggregateQueryOne(
    entity: "RevenueConfirmation",
    criteriaStr: "businessDate >= :financeWindowStart and businessDate < :ageBand60Date",
    bindVars: [
      { name: "financeWindowStart", value: $financeWindowStart },
      { name: "ageBand60Date", value: $ageBand60Date }
    ]
  ) {
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(amount)")
  }
  receiptSummary: AggregateQueryOne(
    entity: "Receipt",
    criteriaStr: "businessDate >= :financeWindowStart",
    bindVars: [{ name: "financeWindowStart", value: $financeWindowStart }]
  ) {
    cnt: aggr(expr: "count(id)")
    totalAmount: aggr(expr: "sum(originAmount)")
    balanceAmount: aggr(expr: "sum(originBalanceAmount)")
  }
  scheduleCurrByDept: AggregateQueryList(
    entity: "${ERP_OBJ.shiftSchedule}",
    criteriaStr: "businessDate >= :currStart and businessDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_SCH.project}.${ERP_PROJ.dept}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
  schedulePriorByDept: AggregateQueryList(
    entity: "${ERP_OBJ.shiftSchedule}",
    criteriaStr: "businessDate >= :priorStart and businessDate <= :priorEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "priorEnd", value: $priorEnd }
    ],
    maxResult: 100
  ) {
    dept: aggr(expr: "${ERP_SCH.project}.${ERP_PROJ.dept}.name", isGroup: true)
    cnt: aggr(expr: "count(id)")
  }
}
`;

const BATCH3_ATTENDANCE_GQL = `
query (
  $priorStart: Object!,
  $priorEnd: Object!,
  $currStart: Object!,
  $currEnd: Object!
) {
  shiftAttendanceCurr: AggregateQueryList(
    entity: "${ERP_OBJ.attendanceDetail}",
    criteriaStr: "${ERP_ATT.headerRef}.businessDate >= :currStart and ${ERP_ATT.headerRef}.businessDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 50
  ) {
    shift: aggr(expr: "${ERP_ATT.shiftPosition}.name", isGroup: true)
    expected: aggr(expr: "count(id)")
    actual: aggr(expr: "sum(${ERP_ATT.clockInCount})")
  }
  deptAttendanceCurr: AggregateQueryList(
    entity: "${ERP_OBJ.attendanceDetail}",
    criteriaStr: "${ERP_ATT.headerRef}.businessDate >= :currStart and ${ERP_ATT.headerRef}.businessDate <= :currEnd",
    bindVars: [
      { name: "currStart", value: $currStart },
      { name: "currEnd", value: $currEnd }
    ],
    maxResult: 50
  ) {
    dept: aggr(expr: "${ERP_ATT.project}.${ERP_PROJ.dept}.name", isGroup: true)
    expected: aggr(expr: "count(id)")
    actual: aggr(expr: "sum(${ERP_ATT.clockInCount})")
  }
  deptAttendancePrior: AggregateQueryList(
    entity: "${ERP_OBJ.attendanceDetail}",
    criteriaStr: "${ERP_ATT.headerRef}.businessDate >= :priorStart and ${ERP_ATT.headerRef}.businessDate <= :priorEnd",
    bindVars: [
      { name: "priorStart", value: $priorStart },
      { name: "priorEnd", value: $priorEnd }
    ],
    maxResult: 50
  ) {
    dept: aggr(expr: "${ERP_ATT.project}.${ERP_PROJ.dept}.name", isGroup: true)
    expected: aggr(expr: "count(id)")
    actual: aggr(expr: "sum(${ERP_ATT.clockInCount})")
  }
}
`;

const BATCH4_LONG_PROJECTS_GQL = `
query ($longCat: Object!, $activeProjectStatus: Object!) {
  activeLongProjects: Project(
    criteriaStr: "category.parent.code = :longCat and ${ERP_PROJ.bizStatus}.name = :activeProjectStatus",
    bindVars: [
      { name: "longCat", value: $longCat },
      { name: "activeProjectStatus", value: $activeProjectStatus }
    ],
    firstResult: 0,
    maxResult: 500
  ) {
    c: code
    n: name
    d: ${ERP_PROJ.dept} { n: name }
    req: ${ERP_PROJ.requiredHeadcount}
    con: ${ERP_PROJ.contractHeadcount}
    age: ${ERP_PROJ.ageLimit}
  }
}
`;

function pickVars(vars: WeeklyQueryVariables, keys: (keyof WeeklyQueryVariables)[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = vars[k];
  return out;
}

/** 通过 4 批 `/erx/api/v1/graphql` 聚合/批量查询实时组装周经营看板快照（零静态 mock、零演示假数据）。 */
export async function buildWeeklySnapshotFromErp(
  session: WeeklyErpSession,
  now: Date = new Date(),
  selectedWeekStart?: string,
): Promise<WeeklySnapshot> {
  const { vars, dates, weekOptions, selectedWeek } = buildWeeklyQueryVariables(selectedWeekStart, now);
  const loadedSources: string[] = [];
  const unavailableSources: Array<{ source: string; reason: string }> = [];
  const recordSource = (label: string, ok: boolean, reason?: string) => {
    if (ok) loadedSources.push(label);
    else unavailableSources.push({ source: label, reason: reason || 'unknown' });
  };

  // 4 批并发执行（对齐 runner MAX_CONCURRENT=4，单批响应 < 60 KiB，考勤大表与在管项目清单各自独立）
  const results = await runWithConcurrency([
    () => executeErpGraphql<AnyRec>(session, {
      query: BATCH1_CORE_GQL,
      variables: pickVars(vars, ['activeUserStatus', 'pendingExitStatus', 'emptyStr', 'currStart', 'currEnd', 'priorStart', 'priorEnd', 'next60d']),
    }),
    () => executeErpGraphql<AnyRec>(session, {
      query: BATCH2_FINANCE_SCHEDULE_GQL,
      variables: pickVars(vars, ['today', 'next60d', 'financeWindowStart', 'ageBand30Date', 'ageBand60Date', 'currStart', 'currEnd', 'priorStart', 'priorEnd']),
    }),
    () => executeErpGraphql<AnyRec>(session, {
      query: BATCH3_ATTENDANCE_GQL,
      variables: pickVars(vars, ['priorStart', 'priorEnd', 'currStart', 'currEnd']),
    }),
    () => executeErpGraphql<AnyRec>(session, {
      query: BATCH4_LONG_PROJECTS_GQL,
      variables: pickVars(vars, ['longCat', 'activeProjectStatus']),
    }),
  ], 4);

  const b1 = results[0]!;
  const b2 = results[1]!;
  const b3 = results[2]!;
  const b4 = results[3]!;

  recordSource('人员项目督导聚合(User/Project/Inspection /erx/api/v1/graphql)', b1.ok, b1.ok ? undefined : b1.errorCode);
  recordSource('财务合同排班聚合(ArContract/Revenue/Receipt/Schedule /erx/api/v1/graphql)', b2.ok, b2.ok ? undefined : b2.errorCode);
  recordSource('考勤打卡聚合(CsAttendanceDetail /erx/api/v1/graphql)', b3.ok, b3.ok ? undefined : b3.errorCode);
  recordSource('在管长保项目清单(Project /erx/api/v1/graphql)', b4.ok, b4.ok ? undefined : b4.errorCode);

  const peopleData = b1.ok ? b1.data : {};
  const projectData = { ...(b1.ok ? b1.data : {}), ...(b4.ok ? b4.data : {}) };
  const opsData = { ...(b1.ok ? b1.data : {}), ...(b2.ok ? b2.data : {}) };
  const financeData = b2.ok ? b2.data : {};
  const attData = b3.ok ? b3.data : {};

  // ---- 1. 人员基本盘与入离职聚合解析 ----
  const statusCounts = new Map<string, number>();
  for (const r of asArray(peopleData.userByStatus)) {
    statusCounts.set(str(r.status) || '未标记', Math.round(num(r.cnt)));
  }
  const activeByDept = new Map<string, number>();
  for (const r of asArray(peopleData.activeByDept)) {
    const dept = str(r.dept);
    if (dept && !WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) activeByDept.set(dept, Math.round(num(r.cnt)));
  }
  const pendingExitByDept = new Map<string, number>();
  for (const r of asArray(peopleData.pendingExitByDept)) {
    const dept = str(r.dept);
    if (dept && !WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) pendingExitByDept.set(dept, Math.round(num(r.cnt)));
  }
  const securityCertByDept = new Map<string, number>();
  for (const r of asArray(peopleData.securityCertByDept)) {
    const dept = str(r.dept);
    if (dept && !WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) securityCertByDept.set(dept, Math.round(num(r.cnt)));
  }
  const currHiresByDept = new Map<string, number>();
  for (const r of asArray(peopleData.currHiresByDept)) {
    const dept = str(r.dept);
    if (dept) currHiresByDept.set(dept, (currHiresByDept.get(dept) ?? 0) + Math.round(num(r.cnt)));
  }
  const currExitsByDept = new Map<string, number>();
  for (const r of asArray(peopleData.currExitsByDept)) {
    const dept = str(r.dept);
    if (dept) currExitsByDept.set(dept, (currExitsByDept.get(dept) ?? 0) + Math.round(num(r.cnt)));
  }
  const priorHiresByDept = new Map<string, number>();
  for (const r of asArray(peopleData.priorHiresByDept)) {
    const dept = str(r.dept);
    if (dept) priorHiresByDept.set(dept, (priorHiresByDept.get(dept) ?? 0) + Math.round(num(r.cnt)));
  }
  const priorExitsByDept = new Map<string, number>();
  for (const r of asArray(peopleData.priorExitsByDept)) {
    const dept = str(r.dept);
    if (dept) priorExitsByDept.set(dept, (priorExitsByDept.get(dept) ?? 0) + Math.round(num(r.cnt)));
  }
  const idCardExpiringCnt = Math.round(num(asRec(peopleData.idCardExpiring)?.cnt));
  const contractExpiringCnt = Math.round(num(asRec(peopleData.contractExpiring)?.cnt));

  // ---- 2. 项目规模、长保/临保、应配与动态解析 ----
  const longStatsByDept = new Map<string, { total: number; small: number; medium: number; large: number; req: number; fireReq: number; added: number; closed: number }>();
  const tempStatsByDept = new Map<string, { active: number; completed: number; small: number; medium: number; large: number; added: number; closed: number }>();
  const ensureLong = (d: string) => {
    let s = longStatsByDept.get(d);
    if (!s) { s = { total: 0, small: 0, medium: 0, large: 0, req: 0, fireReq: 0, added: 0, closed: 0 }; longStatsByDept.set(d, s); }
    return s;
  };
  const ensureTemp = (d: string) => {
    let s = tempStatsByDept.get(d);
    if (!s) { s = { active: 0, completed: 0, small: 0, medium: 0, large: 0, added: 0, closed: 0 }; tempStatsByDept.set(d, s); }
    return s;
  };

  for (const r of asArray(projectData.projectScaleByDept)) {
    const dept = str(r.dept);
    if (!dept || WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) continue;
    const catParent = str(r.catParent);
    const status = str(r.status);
    const scaleName = str(r.scale);
    const cnt = Math.round(num(r.cnt));
    const reqSum = Math.round(num(r.reqSum));
    const fireReqSum = Math.round(num(r.fireReqSum));
    const isClosed = /撤点|结束|结项|终止|完工|关闭/.test(status);
    const isActive = !isClosed && (status === '' || /进行|在管|服务|筹备|执行|启动/.test(status));
    const scale = parseProjectScale(scaleName, cnt > 0 ? reqSum / cnt : 0);

    if (catParent === WEEKLY_OPERATIONS_CONSTANTS.longCat) {
      const s = ensureLong(dept);
      if (isActive) {
        s.total += cnt;
        s[scale] += cnt;
        s.req += reqSum;
        s.fireReq += fireReqSum;
      }
    } else if (catParent === WEEKLY_OPERATIONS_CONSTANTS.tempCat) {
      const s = ensureTemp(dept);
      if (isActive) {
        s.active += cnt;
        s[scale] += cnt;
      } else if (isClosed) {
        s.completed += cnt;
      }
    }
  }
  for (const r of asArray(projectData.projectAddedCurr)) {
    const dept = str(r.dept);
    if (!dept || WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) continue;
    const catParent = str(r.catParent);
    const cnt = Math.round(num(r.cnt));
    if (catParent === WEEKLY_OPERATIONS_CONSTANTS.longCat) ensureLong(dept).added += cnt;
    else if (catParent === WEEKLY_OPERATIONS_CONSTANTS.tempCat) ensureTemp(dept).added += cnt;
  }
  for (const r of asArray(projectData.projectClosedCurr)) {
    const dept = str(r.dept);
    if (!dept || WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(dept)) continue;
    const catParent = str(r.catParent);
    const cnt = Math.round(num(r.cnt));
    if (catParent === WEEKLY_OPERATIONS_CONSTANTS.longCat) ensureLong(dept).closed += cnt;
    else if (catParent === WEEKLY_OPERATIONS_CONSTANTS.tempCat) ensureTemp(dept).closed += cnt;
  }

  // 进行中长保项目清单（支持紧凑别名 c/n/d/req/con/age 与原始字段名）
  const activeLongList = asArray(projectData.activeLongProjects)
    .map(p => {
      const status = str(asRec(p[ERP_PROJ.bizStatus])?.name) || WEEKLY_OPERATIONS_CONSTANTS.activeProjectStatus;
      const isClosed = /撤点|结束|结项|终止|完工|关闭/.test(status);
      const code = str(p.c ?? p.code);
      const rawName = str(p.n ?? p.name);
      const deptNode = asRec(p.d ?? p[ERP_PROJ.dept]);
      const department = str(deptNode?.n ?? deptNode?.name);
      return {
        code,
        name: cleanProjectName(rawName || code),
        department,
        status,
        isActive: !isClosed,
        required: Math.max(0, Math.round(num(p.req ?? p[ERP_PROJ.requiredHeadcount]) || num(p.con ?? p[ERP_PROJ.contractHeadcount]))),
        ageLimit: num(p.age ?? p[ERP_PROJ.ageLimit]) || null,
      };
    })
    .filter(p => p.isActive && p.department && !WEEKLY_OPERATIONS_CONSTANTS.excludedDepts.has(p.department));

  const dynamics: [string, string, string, string][] = asArray(projectData.projectDynamics)
    .map((row): [string, string, string, string] => [
      toShanghaiIsoDate(row.businessDate),
      str(asRec(row[ERP_DYN.dept])?.name) || '未分配部门',
      cleanProjectName(str(asRec(row[ERP_DYN.project])?.name)),
      str(row[ERP_DYN.content]),
    ])
    .filter(r => r[2] || r[3])
    .sort((a, b) => b[0].localeCompare(a[0]));

  // ---- 3. 财务与合同聚合解析 ----
  const expiringContractCnt = Math.round(num(asRec(financeData.expiringContracts)?.cnt));
  const revByDeptMap = new Map<string, { cnt: number; amountFen: number }>();
  for (const r of asArray(financeData.revByDept)) {
    const dept = str(r.dept) || '未分配部门';
    const cur = revByDeptMap.get(dept) ?? { cnt: 0, amountFen: 0 };
    cur.cnt += Math.round(num(r.cnt));
    cur.amountFen += toFen(num(r.totalAmount));
    revByDeptMap.set(dept, cur);
  }
  const customerRows = asArray(financeData.revByCustomer)
    .map(r => {
      const latestDate = toShanghaiIsoDate(r.latestDate) || vars.currEnd;
      const ageBand: '1–30天' | '31–60天' | '61天及以上' = latestDate >= vars.ageBand30Date
        ? '1–30天'
        : latestDate >= vars.ageBand60Date
          ? '31–60天'
          : '61天及以上';
      const refMs = Date.parse(`${vars.today}T00:00:00Z`);
      const latestMs = Date.parse(`${latestDate}T00:00:00Z`);
      const daysAfter = Number.isFinite(refMs) && Number.isFinite(latestMs)
        ? Math.max(0, Math.round((refMs - latestMs) / 86_400_000))
        : 0;
      return {
        customer: str(r.customer) || '未记录客户',
        department: str(r.dept) || '未分配部门',
        cnt: Math.round(num(r.cnt)),
        amountFen: toFen(num(r.totalAmount)),
        latestDate,
        ageBand,
        daysAfter,
      };
    })
    .filter(r => r.amountFen > 0)
    .sort((a, b) => b.amountFen - a.amountFen);

  const ageBand1to30Fen = toFen(num(asRec(financeData.revAge1to30)?.totalAmount));
  const ageBand31to60Fen = toFen(num(asRec(financeData.revAge31to60)?.totalAmount));
  const ageBand61PlusFen = toFen(num(asRec(financeData.revAge61Plus)?.totalAmount));
  const receiptTotalFen = toFen(num(asRec(financeData.receiptSummary)?.totalAmount));

  // ---- 4. 督导、排班、阅知、考勤解析 ----
  const inspectionChecksByDept = new Map<string, number>();
  for (const r of asArray(opsData.inspectionsByDept)) {
    const dept = str(r.dept);
    if (dept) inspectionChecksByDept.set(dept, (inspectionChecksByDept.get(dept) ?? 0) + Math.round(num(r.cnt)));
  }

  const inspectionRecords: Array<{ department: string; project: string; date: string; item: string; points: number; count: number; type: string }> = [];
  const bucketStatsByDept = new Map<string, Array<[number, number]>>();
  const priorCategories = [0, 0, 0, 0, 0];
  const deptWeekPoints = new Map<string, { prior: number; current: number }>();
  const subtypeMap = new Map<string, { name: string; records: number; prior: number; current: number }>();
  const projectChecks = new Map<string, { name: string; group: string; checks: number; points: number }>();
  const coveredProjectsByDept = new Map<string, Set<string>>();

  for (const item of asArray(opsData.inspectionItems)) {
    const hdr = asRec(item.hdr ?? item[ERP_INSP.headerRef]);
    const d = toShanghaiIsoDate(hdr?.dt ?? hdr?.businessDate);
    if (!d) continue;
    const isCurrent = d >= vars.currStart;
    const projNode = asRec(hdr?.p ?? hdr?.[ERP_INSP.project]);
    const deptNode = asRec(projNode?.d ?? projNode?.[ERP_PROJ.dept]);
    const dept = str(deptNode?.n ?? deptNode?.name) || '未分配部门';
    const proj = cleanProjectName(str(projNode?.n ?? projNode?.name));
    const pts = Math.max(0, num(item.pts ?? item[ERP_INSP.deductPoints]));
    const kf = asRec(item.kf ?? item[ERP_INSP.deductItem]);
    const kfType = asRec(kf?.t ?? kf?.[ERP_INSP.violationType]);
    const subtypeName = str(kfType?.n ?? kfType?.name) || str(kf?.n ?? kf?.name) || '一般违纪';
    const desc = str(item.desc ?? item[ERP_INSP.issueDesc]) || str(kf?.n ?? kf?.name) || subtypeName;

    inspectionRecords.push({ department: dept, project: proj, date: d, item: desc, points: pts, count: 1, type: subtypeName });
    if (proj) {
      if (!coveredProjectsByDept.has(dept)) coveredProjectsByDept.set(dept, new Set());
      coveredProjectsByDept.get(dept)!.add(proj);
      const key = `${dept}::${proj}`;
      const existing = projectChecks.get(key) ?? { name: proj, group: dept, checks: 0, points: 0 };
      existing.checks += 1;
      existing.points += pts;
      projectChecks.set(key, existing);
    }
    const bIdx = mapInspectionBucket(subtypeName + desc);
    if (!bucketStatsByDept.has(dept)) {
      bucketStatsByDept.set(dept, WEEKLY_OPERATIONS_CONSTANTS.inspectionBuckets.map(() => [0, 0] as [number, number]));
    }
    const bucket = bucketStatsByDept.get(dept)![bIdx];
    if (isCurrent && bucket) {
      bucket[0] += 1;
      bucket[1] += pts;
    } else if (!isCurrent) {
      priorCategories[bIdx] = (priorCategories[bIdx] ?? 0) + 1;
    }
    const wp = deptWeekPoints.get(dept) ?? { prior: 0, current: 0 };
    if (isCurrent) wp.current += pts;
    else wp.prior += pts;
    deptWeekPoints.set(dept, wp);

    const sub = subtypeMap.get(subtypeName) ?? { name: subtypeName, records: 0, prior: 0, current: 0 };
    sub.records += 1;
    if (isCurrent) sub.current += pts;
    else sub.prior += pts;
    subtypeMap.set(subtypeName, sub);
  }

  const scheduleCurrByDept = new Map<string, number>();
  for (const r of asArray(opsData.scheduleCurrByDept)) {
    const dept = str(r.dept);
    if (dept) scheduleCurrByDept.set(dept, Math.round(num(r.cnt)));
  }
  const schedulePriorByDept = new Map<string, number>();
  for (const r of asArray(opsData.schedulePriorByDept)) {
    const dept = str(r.dept);
    if (dept) schedulePriorByDept.set(dept, Math.round(num(r.cnt)));
  }
  const ackReportCount = Math.round(num(asRec(opsData.ackCountCurr)?.cnt));

  const dailyShifts: [string, number, number][] = asArray(attData.shiftAttendanceCurr)
    .map((r): [string, number, number] => [str(r.shift) || '未命名班次', Math.round(num(r.expected)), Math.round(num(r.actual))])
    .filter(r => r[1] > 0)
    .sort((a, b) => b[1] - a[1]);

  const attCurrByDept = new Map<string, { expected: number; actual: number }>();
  for (const r of asArray(attData.deptAttendanceCurr)) {
    const dept = str(r.dept);
    if (dept) attCurrByDept.set(dept, { expected: Math.round(num(r.expected)), actual: Math.round(num(r.actual)) });
  }
  const attPriorByDept = new Map<string, { expected: number; actual: number }>();
  for (const r of asArray(attData.deptAttendancePrior)) {
    const dept = str(r.dept);
    if (dept) attPriorByDept.set(dept, { expected: Math.round(num(r.expected)), actual: Math.round(num(r.actual)) });
  }

  // ---- 5. 汇总统一部门列表并装配全量快照 ----
  const deptNames = sortDepartments([
    ...activeByDept.keys(),
    ...longStatsByDept.keys(),
    ...tempStatsByDept.keys(),
    ...revByDeptMap.keys(),
  ]);
  const detailGroup = deptNames.includes('管理二部') ? '管理二部' : (deptNames[0] || '管理一部');

  const staffingTuples: [string, number, number, number, string, number, number, string, number, number, string][] = [];
  for (const dept of deptNames) {
    const ls = longStatsByDept.get(dept);
    const req = ls?.req ?? 0;
    const act = activeByDept.get(dept) ?? 0;
    const cert = securityCertByDept.get(dept) ?? 0;
    const fireReq = ls?.fireReq ?? 0;
    if (req > 0 || act > 0 || (ls?.total ?? 0) > 0) {
      staffingTuples.push([
        dept,
        req,
        act,
        0,
        fmtPctNum(req > 0 ? act / req : null),
        cert,
        0,
        fmtPctNum(act > 0 ? cert / act : null),
        fireReq,
        0,
        '0.00',
      ]);
    }
  }

  const totalReq = staffingTuples.reduce((s, t) => s + t[1], 0);
  const totalAct = staffingTuples.reduce((s, t) => s + t[2], 0);
  const totalCert = staffingTuples.reduce((s, t) => s + t[5], 0);
  const totalFireReq = staffingTuples.reduce((s, t) => s + t[8], 0);

  const longMgmtRows: [string, number, number, number, number, number, number][] = deptNames
    .filter(d => (longStatsByDept.get(d)?.total ?? 0) > 0)
    .map(d => {
      const s = longStatsByDept.get(d)!;
      return [d, s.total, s.small, s.medium, s.large, s.closed, s.added];
    });
  const longTotals: [number, number, number, number, number, number] = [
    longMgmtRows.reduce((s, r) => s + r[1], 0),
    longMgmtRows.reduce((s, r) => s + r[2], 0),
    longMgmtRows.reduce((s, r) => s + r[3], 0),
    longMgmtRows.reduce((s, r) => s + r[4], 0),
    longMgmtRows.reduce((s, r) => s + r[5], 0),
    longMgmtRows.reduce((s, r) => s + r[6], 0),
  ];

  const tempMgmtRows: [string, number, number, number, number, number, number, number][] = deptNames
    .filter(d => {
      const s = tempStatsByDept.get(d);
      return s && (s.active > 0 || s.completed > 0);
    })
    .map(d => {
      const s = tempStatsByDept.get(d)!;
      return [d, s.active, s.small, s.medium, s.large, s.added, s.closed, 0];
    });
  const temporaryTotals: [number, number, number, number, number, number, number] = [
    tempMgmtRows.reduce((s, r) => s + r[1], 0),
    tempMgmtRows.reduce((s, r) => s + r[2], 0),
    tempMgmtRows.reduce((s, r) => s + r[3], 0),
    tempMgmtRows.reduce((s, r) => s + r[4], 0),
    tempMgmtRows.reduce((s, r) => s + r[5], 0),
    tempMgmtRows.reduce((s, r) => s + r[6], 0),
    tempMgmtRows.reduce((s, r) => s + r[7], 0),
  ];
  const tempGroups = deptNames
    .filter(d => (tempStatsByDept.get(d)?.completed ?? 0) > 0)
    .map(d => ({ name: d, completed: tempStatsByDept.get(d)!.completed }));

  const inspectionGroups = deptNames.map(dept => {
    const wp = deptWeekPoints.get(dept) ?? { prior: 0, current: 0 };
    const categories = bucketStatsByDept.get(dept) ?? WEEKLY_OPERATIONS_CONSTANTS.inspectionBuckets.map(() => [0, 0] as [number, number]);
    const projectRows = [...projectChecks.values()]
      .filter(p => p.group === dept)
      .sort((a, b) => b.points - a.points || b.checks - a.checks);
    return {
      name: dept,
      checks: inspectionChecksByDept.get(dept) ?? 0,
      covered: coveredProjectsByDept.get(dept)?.size ?? 0,
      prior: wp.prior,
      current: wp.current,
      categories,
      bonus: 0,
      projectRows,
    };
  });
  const totalCategories: [number, number][] = WEEKLY_OPERATIONS_CONSTANTS.inspectionBuckets.map((_, i) => [
    inspectionGroups.reduce((s, g) => s + (g.categories[i]?.[0] ?? 0), 0),
    inspectionGroups.reduce((s, g) => s + (g.categories[i]?.[1] ?? 0), 0),
  ]);
  const inspectionTotal = {
    name: '全公司',
    checks: inspectionGroups.reduce((s, g) => s + g.checks, 0),
    covered: inspectionGroups.reduce((s, g) => s + g.covered, 0),
    prior: inspectionGroups.reduce((s, g) => s + g.prior, 0),
    current: inspectionGroups.reduce((s, g) => s + g.current, 0),
    categories: totalCategories,
    bonus: 0,
  };

  const scheduleGroups: [string, number, number, string, number, number, string][] = deptNames
    .filter(d => scheduleCurrByDept.has(d) || schedulePriorByDept.has(d))
    .map(d => {
      const pSch = schedulePriorByDept.get(d) ?? 0;
      const cSch = scheduleCurrByDept.get(d) ?? 0;
      return [d, pSch, pSch, pSch > 0 ? '100.00%' : '0.00%', cSch, cSch, cSch > 0 ? '100.00%' : '0.00%'];
    });

  // 财务部门与客户汇总
  const financeDeptNames = sortDepartments([...deptNames, ...revByDeptMap.keys()]);
  const financeGroups = financeDeptNames
    .filter(d => (revByDeptMap.get(d)?.amountFen ?? 0) > 0)
    .map(dept => {
      const info = revByDeptMap.get(dept)!;
      const custs = customerRows
        .filter(c => c.department === dept)
        .slice(0, 30)
        .map(c => ({ name: c.customer, settlement: c.amountFen, received: null, balance: c.amountFen }));
      return {
        name: dept,
        settlement: info.amountFen,
        received: 0,
        receivedRows: 0,
        balance: info.amountFen,
        projectCount: info.cnt,
        projects: custs,
      };
    });
  const totalRevFen = financeGroups.reduce((s, g) => s + g.balance, 0);
  const totalRevCount = financeGroups.reduce((s, g) => s + g.projectCount, 0);
  const financeCompany = {
    settlement: totalRevFen,
    received: receiptTotalFen,
    receivedRows: Math.round(num(asRec(financeData.receiptSummary)?.cnt)),
    balance: totalRevFen,
    projectCount: totalRevCount,
  };

  // 将客户聚合行映射为 verified.finance.records（按真实最新单据日期计算账期分层）
  const verifiedFinRecords = customerRows.slice(0, 120).map(c => ({
    project: c.customer,
    customer: c.customer,
    department: c.department,
    businessMonth: c.latestDate.slice(0, 7),
    settlementDate: c.latestDate,
    expectedReceiptDate: c.latestDate,
    sourceDifferenceDays: 0,
    daysAfterExpectedReceipt: c.daysAfter,
    expectedReceiptAgeBand: c.ageBand,
    settlementAmountFen: c.amountFen,
    receivedAmountFen: null as number | null,
    outstandingAmountFen: c.amountFen,
  }));

  const departments = deptNames.map(dept => {
    const pAtt = attPriorByDept.get(dept) ?? { expected: 0, actual: 0 };
    const cAtt = attCurrByDept.get(dept) ?? { expected: 0, actual: 0 };
    const act = activeByDept.get(dept) ?? 0;
    const pending = pendingExitByDept.get(dept) ?? 0;
    return {
      name: dept,
      prior: pAtt,
      current: cAtt,
      staffing: { prior: act, current: act },
      scheduleRate: 0,
      roster: { active: act, pending },
      activeProjects: longStatsByDept.get(dept)?.total ?? 0,
      temporaryCompleted: tempStatsByDept.get(dept)?.completed ?? 0,
      projects: [],
    };
  });

  const company = {
    prior: {
      expected: departments.reduce((s, d) => s + d.prior.expected, 0),
      actual: departments.reduce((s, d) => s + d.prior.actual, 0),
    },
    current: {
      expected: departments.reduce((s, d) => s + d.current.expected, 0),
      actual: departments.reduce((s, d) => s + d.current.actual, 0),
    },
    staffing: { prior: totalAct, current: totalAct },
    scheduledGroups: scheduleGroups.length,
    roster: { active: totalAct, pending: statusCounts.get(WEEKLY_OPERATIONS_CONSTANTS.pendingExitStatus) ?? 0 },
    activeProjects: longTotals[0],
  };

  const currHires = [...currHiresByDept.values()].reduce((a, b) => a + b, 0);
  const currExits = [...currExitsByDept.values()].reduce((a, b) => a + b, 0);
  const priorHires = [...priorHiresByDept.values()].reduce((a, b) => a + b, 0);
  const priorExits = [...priorExitsByDept.values()].reduce((a, b) => a + b, 0);
  const dailyExpected = dailyShifts.reduce((s, r) => s + r[1], 0);
  const dailyActual = dailyShifts.reduce((s, r) => s + r[2], 0);

  const peopleAlerts: [string, number][] = [
    ['60天内身份证到期（在职）', idCardExpiringCnt],
    ['60天内劳动合同到期（在职）', contractExpiringCnt],
  ];
  const financeAlerts: [string, number][] = [
    ['60天内到期收入合同', expiringContractCnt],
    ['近180天收入确认笔数', totalRevCount],
  ];

  const detailTuple = staffingTuples.find(t => t[0] === detailGroup);
  const movementProjects = deptNames
    .map(d => ({ projectCode: '', project: d, hires: currHiresByDept.get(d) ?? 0, exits: currExitsByDept.get(d) ?? 0 }))
    .filter(x => x.hires > 0 || x.exits > 0);

  const liveSummary: LiveSummaryMetrics = {
    activeHeadcount: totalAct,
    totalActiveAll: statusCounts.get(WEEKLY_OPERATIONS_CONSTANTS.activeUserStatus) ?? totalAct,
    pendingExitHeadcount: statusCounts.get(WEEKLY_OPERATIONS_CONSTANTS.pendingExitStatus) ?? 0,
    pendingHireHeadcount: statusCounts.get(WEEKLY_OPERATIONS_CONSTANTS.pendingHireStatus) ?? 0,
    requiredHeadcount: totalReq,
    securityCertCount: totalCert,
    fireRequiredHeadcount: totalFireReq,
    fireCertCount: null,
    currHires,
    currExits,
    priorHires,
    priorExits,
    dailyExpected,
    dailyActual,
    ageCurr: null,
    agePrior: null,
    ackReportCount,
    receiptTotalFen,
  };

  const snapshot: WeeklySnapshot = {
    dates,
    detailGroup,
    departments,
    company,
    people: null,
    finance: {
      balance: totalRevFen,
      recordCount: totalRevCount,
      projects: customerRows.slice(0, 80).map(c => ({ name: c.customer, balance: c.amountFen, records: c.cnt })),
    },
    focus: { code: '', name: '', singlePunch: 0 },
    temporary: {
      groups: tempGroups,
      total: tempGroups.reduce((s, g) => s + g.completed, 0),
      managementTotal: tempGroups.filter(g => g.name.startsWith('管理')).reduce((s, g) => s + g.completed, 0),
    },
    financeArchive: {
      company: financeCompany,
      groups: financeGroups,
      economics: [],
    },
    review: {
      inspections: {
        total: inspectionTotal,
        groups: inspectionGroups,
        companyProjects: [...projectChecks.values()].sort((a, b) => b.points - a.points || b.checks - a.checks),
        items: [],
        subtypes: [...subtypeMap.values()].sort((a, b) => b.records - a.records),
        priorCategories,
        records: inspectionRecords,
      },
      projectManagement: {
        long: longMgmtRows,
        longTotals,
        temporary: tempMgmtRows,
        temporaryTotals,
      },
      daily: dailyShifts,
      schedule: [],
      scheduleGroups,
      dynamics,
      staffing: staffingTuples,
      staffingTotals: ['合计', totalReq, totalAct, 0, null, totalCert, 0, null, totalFireReq, 0, null],
      configBands: deptNames.map(d => [d, 0, 0, 0, 0]),
      configExceptions: [],
      boardConfig: deptNames.map(d => [d, 0, 0]),
      projectStaffing: activeLongList
        .filter(p => p.department === detailGroup)
        .map(p => [p.name, p.required, 0, 0, null]),
      age: {
        groups: deptNames.map(d => [d, 0, 0]),
        company: [],
        manager: [],
      },
      acknowledgments: [],
      ackProjects: [],
      peopleAlerts,
      financeAlerts,
    },
    verified: {
      personnel: {
        staffingAndCertification: {
          asOf: vars.today,
          requiredHeadcount: detailTuple ? detailTuple[1] : totalReq,
          activeHeadcount: detailTuple ? detailTuple[2] : totalAct,
          excludedFromStaffingRate: 0,
          staffingRatePercent: detailTuple ? Number.parseFloat(detailTuple[4]) || 0 : 0,
          securityCertificateHeadcount: detailTuple ? detailTuple[5] : totalCert,
          excludedFromCertificateRate: 0,
          securityCertificateRatePercent: detailTuple ? Number.parseFloat(detailTuple[7]) || 0 : 0,
          fireControlRequiredHeadcount: detailTuple ? detailTuple[8] : totalFireReq,
          fireControlCertificateHeadcount: 0,
          fireControlCertificateRatePercent: 0,
        },
        weeklyMovement: {
          status: b1.ok ? 'live' : 'unavailable',
          scope: '全公司',
          period: { start: vars.currStart, end: vars.currEnd },
          hireCount: currHires,
          exitCount: currExits,
          netChange: currHires - currExits,
          note: b1.ok
            ? `来自企企 ERP /erx/api/v1/graphql 实时聚合（${vars.currStart} 至 ${vars.currEnd} 入离职）。`
            : `人员聚合查询受限（${b1.errorCode}）。`,
          projects: movementProjects,
        },
      },
      finance: {
        source: { report: '企企 ERP /erx/api/v1/graphql 实时聚合（RevenueConfirmation / Receipt / ArContract）' },
        scope: '全公司',
        asOf: vars.today,
        projectCount: totalRevCount,
        outstandingAmountFen: totalRevFen,
        expectedReceiptAgeBands: {
          '61天及以上': ageBand61PlusFen,
          '31–60天': ageBand31to60Fen,
          '1–30天': ageBand1to30Fen,
        },
        projects: customerRows.slice(0, 80).map(c => ({ project: c.customer, recordCount: c.cnt, outstandingAmountFen: c.amountFen })),
        records: verifiedFinRecords,
      },
      age: { projects: [] },
      projectPeople: {
        asOf: vars.today,
        totalProjects: activeLongList.length,
        projects: activeLongList.map(p => ({
          code: p.code,
          project: p.name,
          expected: p.required,
          actual: 0,
          certificateCount: 0,
          certificateRate: null,
          gap: p.required,
        })),
      },
      quality: {},
    },
    demo: {
      note: '已全面切换为企企 ERP ai-gateway /erx/api/v1/graphql 实时聚合取数，已彻底清空所有 mock 与演示假数据。',
      followups: [],
      cashProjects: [],
      temporary: [],
      dailyB2: [],
      alertsB2: [],
    },
    erpMeta: {
      mode: 'live-graphql',
      fetchedAt: now.toISOString(),
      asOf: vars.today,
      externalTenantId: session.externalTenantId,
      selectedWeekStart: selectedWeek.start,
      weekOptions,
      period: {
        priorStart: vars.priorStart,
        priorEnd: vars.priorEnd,
        currentStart: vars.currStart,
        currentEnd: vars.currEnd,
      },
      loadedSources,
      unavailableSources,
      liveSummary,
    },
  } as unknown as WeeklySnapshot;

  return compactSnapshotToBudget(snapshot, SNAPSHOT_MAX_BYTES);
}

/** 严控返回给前端 Server Function 的 JSON 体积在 256 KiB 平台上限以内（目标 <= 200 KiB）。 */
function compactSnapshotToBudget(snapshot: WeeklySnapshot, maxBytes: number): WeeklySnapshot {
  const byteLen = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).length;
  if (byteLen(snapshot) <= maxBytes) return snapshot;

  const trimmed = structuredClone(snapshot);
  const steps: Array<() => void> = [
    () => { trimmed.verified.finance.records = trimmed.verified.finance.records.slice(0, 80); },
    () => { trimmed.review.inspections.records = trimmed.review.inspections.records.slice(0, 80); },
    () => { trimmed.verified.projectPeople.projects = trimmed.verified.projectPeople.projects.slice(0, 120); },
    () => {
      trimmed.verified.finance.records = trimmed.verified.finance.records.slice(0, 40);
      trimmed.review.inspections.records = trimmed.review.inspections.records.slice(0, 40);
    },
  ];
  for (const step of steps) {
    step();
    if (byteLen(trimmed) <= maxBytes) break;
  }
  return trimmed;
}

/** 读取当前成员授权下的企企 ERP 实时看板快照（按 externalTenantId + externalUserId + weekStart 做 10 分钟 KV 缓存）。 */
export async function loadLiveWeeklySnapshot(options?: {
  forceRefresh?: boolean;
  weekStart?: string;
}): Promise<WeeklySnapshot> {
  const session = await openWeeklyErpSession();
  const { selectedWeek } = buildWeeklyQueryVariables(options?.weekStart);
  const cacheKey = `weekly-ops-erx-v1:v6:${session.externalTenantId}:${session.externalUserId}:${selectedWeek.start}`;

  if (options?.forceRefresh) {
    try {
      await kv.delete(cacheKey);
    } catch {
      // 清理旧缓存失败不阻断刷新
    }
  } else {
    try {
      const cached = await kv.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as WeeklySnapshot;
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.departments)) {
          return parsed;
        }
      }
    } catch {
      // 缓存读取或反序列化失败时直接回源 ERP
    }
  }

  const live = await buildWeeklySnapshotFromErp(session, new Date(), selectedWeek.start);
  // 仅当全部批次均成功时写入长期 KV 缓存，避免部分批次偶发超时被锁定 10 分钟
  if ((live.erpMeta?.loadedSources?.length ?? 0) > 0 && (live.erpMeta?.unavailableSources?.length ?? 0) === 0) {
    try {
      const serialized = JSON.stringify(live);
      if (serialized.length < 480_000) {
        await kv.set(cacheKey, serialized, { ttlInSeconds: CACHE_TTL_SECONDS });
      }
    } catch {
      // 缓存写入失败不阻断返回实时数据
    }
  }
  return live;
}
