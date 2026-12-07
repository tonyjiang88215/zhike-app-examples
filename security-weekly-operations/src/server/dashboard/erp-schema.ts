/**
 * 安防/物业周经营看板 · 企企 ERP 自定义对象、字段与业务常量统一注册表（单一真相源）。
 *
 * 对接实际租户时，通过 `ai-gateway /erx/api/v1/meta/objects` 与 `/erx/api/v1/meta/fields`
 * 查询目标租户的自定义对象/字段 API 名称，替换下方 `ERP_CUSTOM_SCHEMA` 映射表即可。
 */

export const ERP_CUSTOM_SCHEMA = {
  objects: {
    /** 项目动态单自定义对象 */
    projectDynamics: 'CsProjectDynamics',
    /** 项目督导检查报告自定义对象 */
    siteInspection: 'CsSiteInspection',
    /** 项目督导检查扣分明细自定义对象 */
    siteInspectionItem: 'CsSiteInspectionItem',
    /** 周报阅知记录自定义对象 */
    weeklyAck: 'CsWeeklyAcknowledgment',
    /** 排班计划自定义对象 */
    shiftSchedule: 'CsShiftSchedule',
    /** 考勤打卡明细表自定义对象 */
    attendanceDetail: 'CsAttendanceDetail',
  },
  userFields: {
    /** 人员状态引用字段（需包含 .name） */
    staffStatusObj: 'csStaffStatusObject',
    /** 所属管理部门引用字段（需包含 .name） */
    deptObj: 'csDepartmentObject',
    /** 保安证证件号字段 */
    securityCertNo: 'csSecurityCertNo',
    /** 入职日期字段 */
    hireDate: 'csHireDate',
    /** 离职日期字段 */
    dimissionDate: 'csDimissionDate',
    /** 身份证有效期截止日字段 */
    idCardExpireDate: 'csIdCardExpireDate',
    /** 劳动合同终止日期字段 */
    contractExpireDate: 'csContractExpireDate',
  },
  projectFields: {
    /** 项目所属管理部门引用字段 */
    dept: 'csDepartment',
    /** 项目业务状态引用字段 */
    bizStatus: 'csBusinessStatus',
    /** 项目规模引用字段 */
    scale: 'csProjectScale',
    /** 应配置人数数值字段 */
    requiredHeadcount: 'csRequiredHeadcount',
    /** 合同人数数值字段 */
    contractHeadcount: 'csContractHeadcount',
    /** 消控/监控岗合同人数数值字段 */
    fireControlHeadcount: 'csFireControlHeadcount',
    /** 人员年龄上限数值字段 */
    ageLimit: 'csAgeLimit',
  },
  dynamicsFields: {
    dept: 'csDepartment',
    project: 'csProject',
    content: 'csContent',
  },
  inspectionFields: {
    project: 'csProject',
    headerRef: 'csSiteInspectionId',
    deductPoints: 'csDeductPoints',
    issueDesc: 'csIssueDescription',
    deductItem: 'csDeductItem',
    violationType: 'csViolationType',
  },
  scheduleFields: {
    project: 'csProject',
  },
  attendanceFields: {
    headerRef: 'csAttendanceRecordId',
    shiftPosition: 'csShiftPosition',
    project: 'csProject',
    clockInCount: 'csClockInCount',
  },
} as const;

export interface WeekOption {
  /** 自然周周一 ISO 日期（YYYY-MM-DD），用作下拉选项值与缓存键。 */
  value: string;
  /** 周一 ISO 日期（YYYY-MM-DD）。 */
  start: string;
  /** 周日 ISO 日期（YYYY-MM-DD）。 */
  end: string;
  /** 展示标签，如「本周 11.30–12.06」或「11.23–11.29」。 */
  label: string;
  /** 是否为当前北京时间所在的自然周。 */
  isCurrentCalendarWeek: boolean;
}

export interface WeeklyQueryVariables {
  /** 当前北京时间日期（YYYY-MM-DD）。 */
  today: string;
  /** 所选自然周起始日（周一 YYYY-MM-DD）。 */
  currStart: string;
  /** 所选自然周截止日（周日 YYYY-MM-DD）。 */
  currEnd: string;
  /** 环比上一自然周起始日（周一 YYYY-MM-DD）。 */
  priorStart: string;
  /** 环比上一自然周截止日（周日 YYYY-MM-DD）。 */
  priorEnd: string;
  /** 30 天预警截止日（YYYY-MM-DD）。 */
  next30d: string;
  /** 60 天合同/证件到期预警截止日（YYYY-MM-DD）。 */
  next60d: string;
  /** 财务应收/收款窗口起始日（近 180 天 YYYY-MM-DD）。 */
  financeWindowStart: string;
  /** 账期 1–30 天与 31–60 天分界日（YYYY-MM-DD）。 */
  ageBand30Date: string;
  /** 账期 31–60 天与 61 天+ 分界日（YYYY-MM-DD）。 */
  ageBand60Date: string;
  /** 企企标准单据已生效枚举值。 */
  effectiveBillStatus: string;
  /** 长保项目分类父编码。 */
  longCat: string;
  /** 临保项目分类父编码。 */
  tempCat: string;
  /** 在管项目业务状态值。 */
  activeProjectStatus: string;
  /** 人员在职状态值。 */
  activeUserStatus: string;
  /** 人员待离职状态值。 */
  pendingExitStatus: string;
  /** 人员待入职状态值。 */
  pendingHireStatus: string;
  /** 空字符串常量（用于 != :emptyStr 过滤）。 */
  emptyStr: string;
}

export const WEEKLY_OPERATIONS_CONSTANTS = {
  effectiveBillStatus: 'BillStatus.effective',
  longCat: '0001',
  tempCat: '0002',
  activeProjectStatus: '进行中',
  activeUserStatus: '在职',
  pendingExitStatus: '待离职',
  pendingHireStatus: '待入职',
  emptyStr: '',
  preferredDeptOrder: [
    '管理一部', '管理二部', '管理三部', '管理四部', '管理五部', '管理六部', '管理七部',
    '外勤一部', '外勤二部', '特保队', '保洁公司', '华东分公司', '物业公司', '华南分公司',
  ],
  excludedDepts: new Set(['停用人员库', '演示部门', '临时人员库', '未分配部门', '']),
  longCategoryCodes: new Set(['0001', 'LONG_OFFICE', 'LONG_PARK', 'LONG_COMMERCIAL', 'LONG_RESIDENTIAL']),
  tempCategoryCodes: new Set(['0002', 'TEMP_EVENT', 'TEMP_GUARD', 'TEMP_PATROL']),
  inspectionBuckets: ['工作规范', '仪容仪表', '人员管理', '内务卫生', '设备管理'] as const,
} as const;

export function toShanghaiIsoDate(value: unknown): string {
  let ms: number | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    ms = value > 1e11 ? value : value * 1000;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    if (/^\d{4}\/\d{2}\/\d{2}/.test(trimmed)) return trimmed.slice(0, 10).replaceAll('/', '-');
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) ms = parsed;
  }
  if (ms === null) return '';
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function mondayOfIsoDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  return addDays(isoDate, offsetToMonday);
}

function shortMd(isoDate: string): string {
  return `${isoDate.slice(5, 7)}.${isoDate.slice(8, 10)}`;
}

/** 按当前北京时间生成最近 3 个月（默认 13 周）的自然周选项列表，第 0 项为当周。 */
export function buildRecentWeekOptions(now: Date = new Date(), weekCount = 13): WeekOption[] {
  const todayIso = toShanghaiIsoDate(now.getTime());
  const currentMonday = mondayOfIsoDate(todayIso);
  const options: WeekOption[] = [];
  for (let i = 0; i < weekCount; i += 1) {
    const start = addDays(currentMonday, -7 * i);
    const end = addDays(start, 6);
    const range = `${shortMd(start)}–${shortMd(end)}`;
    options.push({
      value: start,
      start,
      end,
      label: i === 0 ? `本周 ${range}` : i === 1 ? `上周 ${range}` : range,
      isCurrentCalendarWeek: i === 0,
    });
  }
  return options;
}

/** 根据所选周次（或默认当周）构建全局统一的 `/erx/api/v1/graphql` 查询变量上下文。 */
export function buildWeeklyQueryVariables(
  selectedWeekStart?: string,
  now: Date = new Date(),
): {
  vars: WeeklyQueryVariables;
  dates: string[];
  weekOptions: WeekOption[];
  selectedWeek: WeekOption;
} {
  const today = toShanghaiIsoDate(now.getTime());
  const weekOptions = buildRecentWeekOptions(now, 13);
  const validStart = typeof selectedWeekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selectedWeekStart)
    ? mondayOfIsoDate(selectedWeekStart)
    : weekOptions[0]!.start;
  const matched = weekOptions.find(w => w.start === validStart);
  const selectedWeek: WeekOption = matched ?? {
    value: validStart,
    start: validStart,
    end: addDays(validStart, 6),
    label: `${shortMd(validStart)}–${shortMd(addDays(validStart, 6))}`,
    isCurrentCalendarWeek: validStart === weekOptions[0]!.start,
  };
  const currStart = selectedWeek.start;
  const currEnd = selectedWeek.end;
  const priorStart = addDays(currStart, -7);
  const priorEnd = addDays(currStart, -1);
  const dates: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    dates.push(addDays(priorStart, i));
  }
  // 以所选周截止日与今日的较早者作为账期参考基线，便于回看历史周次
  const refDate = currEnd < today ? currEnd : today;
  const vars: WeeklyQueryVariables = {
    today,
    currStart,
    currEnd,
    priorStart,
    priorEnd,
    next30d: addDays(today, 30),
    next60d: addDays(today, 60),
    financeWindowStart: addDays(refDate, -180),
    ageBand30Date: addDays(refDate, -30),
    ageBand60Date: addDays(refDate, -60),
    effectiveBillStatus: WEEKLY_OPERATIONS_CONSTANTS.effectiveBillStatus,
    longCat: WEEKLY_OPERATIONS_CONSTANTS.longCat,
    tempCat: WEEKLY_OPERATIONS_CONSTANTS.tempCat,
    activeProjectStatus: WEEKLY_OPERATIONS_CONSTANTS.activeProjectStatus,
    activeUserStatus: WEEKLY_OPERATIONS_CONSTANTS.activeUserStatus,
    pendingExitStatus: WEEKLY_OPERATIONS_CONSTANTS.pendingExitStatus,
    pendingHireStatus: WEEKLY_OPERATIONS_CONSTANTS.pendingHireStatus,
    emptyStr: WEEKLY_OPERATIONS_CONSTANTS.emptyStr,
  };
  return { vars, dates, weekOptions, selectedWeek };
}
