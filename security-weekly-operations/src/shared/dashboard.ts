/** PoC 的页面视角及可选部门；访问资格由宿主租户和应用权限控制。 */
export type DashboardAccess = {
  role: 'owner' | 'manager';
  department: string;
  departments: string[];
}

export type Followup = {
  id: string;
  department: string;
  project: string;
  title: string;
  owner: string;
  /** 日期为业务复查日，YYYY-MM-DD。 */
  due: string;
  status: '待推进' | '进行中' | '待复查' | '已完成';
  baseline: string;
  actions: { date: string; text: string; actor: string; status: string }[];
}

export type FollowupStore = {
  /** 安装级设置的乐观锁版本，0 表示尚未创建。 */
  revision: number;
  records: Followup[];
}

export type SaveFollowupInput = {
  department: string;
  project: string;
  title: string;
  owner: string;
  due: string;
  status: Followup['status'];
  baseline: string;
  text: string;
  id: string;
  /** 每次用户提交生成一个请求号；重试沿用，避免重复写入。 */
  requestId: string;
  expectedRevision: number;
}

/** 单表排序状态：记录当前排序列键与方向（asc 由低到高 / desc 由高到低）。 */
export type TableSort = {
  key: string;
  dir: 'asc' | 'desc';
}

export type DashboardState = {
  isOwner: boolean;
  isVisitingOwner: boolean;
  scope: string;
  departments: string[];
  week: 'current' | 'prior';
  tab: 'people' | 'long' | 'temporary' | 'finance';
  longView: string;
  inspectionView: string;
  inspectionSearch: string;
  selectedSignal: string | null;
  selectedProject: string | null;
  /** 老板人员配置异常两周对比图联动选中的部门筛选（默认 all 显示全司）。 */
  configDeptFilter?: string;
  /** 项目持证清单渐进筛选：默认优先聚焦持证不足项，也可一键展开全部 47 项。 */
  certFilter?: 'low' | 'unknown' | 'full' | 'all';
  /** 督导检查帕累托图选中的检查大类（用于高亮与内联分布联动，再次点击取消）。 */
  inspectionCategory?: string | null;
  /** 临保结算漏斗阶段筛选。 */
  tempStageFilter?: string;
  /** 财务未收款项目部门筛选（老板全公司 113 项视角）。 */
  financeDeptFilter?: string;
  /** 财务客户帕累托图联动选中的客户名。 */
  financeCustomerFilter?: string | null;
  /** 财务预计收款日账期分层联动筛选。 */
  financeAgeFilter?: string | null;
  /** 财务项目/客户搜索词。 */
  financeSearch?: string;
  /** 各业务表的交互排序状态，键为表格 ID。 */
  tableSorts?: Record<string, TableSort>;
  /** 长表的渐进渲染条数上限，键为表格 ID；未设置时按默认 pageSize 优先展示。 */
  tableLimits?: Record<string, number>;
}

export type Signal = {
  id: string; kind: string; title: string; text: string;
  target: string; basis: string; project?: string | null; department?: string; long?: string;
}
export type Detail = { title: string; html: string; kicker: string }
