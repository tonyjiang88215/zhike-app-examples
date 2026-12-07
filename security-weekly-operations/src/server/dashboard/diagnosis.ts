import snapshot from './snapshot.json';
import type { DashboardAccess, Followup } from '../../shared/dashboard.js';
import {
  assessmentFocuses,
  type AccountExposure,
  type AssessmentFocus,
  type AssessmentInput,
  type AssessmentMode,
  type CrossDomainDiagnosis,
  type DataCoverageItem,
  type DiagnosisKpi,
  type DiagnosisQuery,
  type ExecutiveAssessment,
  type RedlineSignal,
  type ResonanceCell,
  type ResonanceRow,
} from '../../shared/assessment.js';

type Snapshot = typeof snapshot;

const clean = (v: unknown) => String(v ?? '').replace(/-demo$/i, '').replace(/\s+/g, '');
const toWan = (fen: number) => Number((fen / 1_000_000).toFixed(2));
const fmtWan = (fen: number) => `${(fen / 1_000_000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 万元`;
const baseToken = (name: string) => clean(name).replace(/[（(][^）)]*[）)]/g, '');
const sum = <T>(arr: T[], fn: (item: T) => number) => arr.reduce((acc, x) => acc + (Number(fn(x)) || 0), 0);

const HIGH_RISK_INSPECTION_RE = /连班24小时|未上传|玩手机|看视频|睡岗|空岗|脱岗|饮酒|打架|离岗/;
const DYNAMICS_HIGH_RE = /撤点|离职|交接|代管/;

function assertScopeAccess(scope: string, access: DashboardAccess) {
  const company = scope === '全公司';
  if (company ? access.role !== 'owner' : !access.departments.includes(scope) || (access.role !== 'owner' && scope !== access.department)) {
    throw new Error('当前成员不能读取所选评估范围。');
  }
}

function validateQuery(query: DiagnosisQuery, access: DashboardAccess) {
  if (!query || typeof query !== 'object'
    || Object.keys(query).some(k => !['scope', 'week', 'weekStart', 'project', 'focus'].includes(k))
    || typeof query.scope !== 'string' || !query.scope.trim() || query.scope.length > 100
    || !['current', 'prior'].includes(query.week)
    || (query.project !== undefined && (typeof query.project !== 'string' || query.project.length > 200))
    || (query.focus !== undefined && !assessmentFocuses.includes(query.focus))) {
    throw new Error('诊断参数无效，请检查部门范围、周次或关注维度。');
  }
  assertScopeAccess(query.scope, access);
}

interface RepeatPair {
  department: string;
  project: string;
  item: string;
  beforeDate: string;
  beforePoints: number;
  currentDate: string;
  currentPoints: number;
}

function getLivePeriod(data: Snapshot) {
  const erpMeta = (data as { erpMeta?: { mode?: string; asOf?: string; period?: { priorStart: string; priorEnd: string; currentStart: string; currentEnd: string } } }).erpMeta;
  const isLive = erpMeta?.mode === 'live-graphql' || erpMeta?.mode === 'live-openapi';
  const currStart = isLive && erpMeta?.period?.currentStart ? erpMeta.period.currentStart : '2026-11-09';
  const currEnd = isLive && erpMeta?.period?.currentEnd ? erpMeta.period.currentEnd : '2026-11-15';
  const priorStart = isLive && erpMeta?.period?.priorStart ? erpMeta.period.priorStart : '2026-11-02';
  const priorEnd = isLive && erpMeta?.period?.priorEnd ? erpMeta.period.priorEnd : '2026-11-08';
  const asOf = isLive && erpMeta?.asOf ? erpMeta.asOf : '2026-11-22';
  return { isLive, currStart, currEnd, priorStart, priorEnd, asOf };
}

function findRepeats(records: Snapshot['review']['inspections']['records'], deptFilter: (d: string) => boolean, projFilter: (p: string) => boolean, currStart = '2026-11-09'): RepeatPair[] {
  const scoped = records.filter(r => deptFilter(r.department) && projFilter(r.project));
  const currNeg = scoped.filter(r => r.date >= currStart && r.points < 0);
  const seen = new Set<string>();
  const out: RepeatPair[] = [];
  for (const c of currNeg) {
    const key = `${c.department}::${clean(c.project)}::${c.item}`;
    if (seen.has(key)) continue;
    const before = scoped.find(p => p.department === c.department && clean(p.project) === clean(c.project) && p.item === c.item && p.date < currStart && p.points < 0);
    if (before) {
      seen.add(key);
      out.push({
        department: c.department,
        project: clean(c.project),
        item: c.item,
        beforeDate: before.date,
        beforePoints: before.points,
        currentDate: c.date,
        currentPoints: c.points,
      });
    }
  }
  return out.sort((a, b) => a.currentPoints - b.currentPoints || (a.currentPoints - a.beforePoints) - (b.currentPoints - b.beforePoints));
}

function isRealFollowup(f: Followup): boolean {
  const { project: _ignoredProject, ...meta } = f as Record<string, unknown>;
  return !/演示|示例/.test(JSON.stringify(meta));
}

interface ProjectAggregate {
  department: string;
  name: string;
  config?: { exp: number; act: number | null; gap: number | null };
  cert?: { exp: number | null; act: number | null; cert: number | null; rate: number | null };
  age?: { prior: number; current: number; limits: string };
  movement?: { hires: number; exits: number };
  attendance?: { expected: number; actual: number; diff: number; rate: number };
  inspections: { negPoints: number; negCount: number; repeats: RepeatPair[] };
  dynamics: Array<{ date: string; text: string }>;
  financeFen: number;
  financeOver60Fen: number;
  financeCustomers: Set<string>;
}

function collectProjects(data: Snapshot, week: 'current' | 'prior', deptFilter: (d: string) => boolean): Map<string, ProjectAggregate> {
  const map = new Map<string, ProjectAggregate>();
  const get = (department: string, rawName: string): ProjectAggregate => {
    const name = clean(rawName);
    const key = `${department}::${name}`;
    let item = map.get(key);
    if (!item) {
      item = {
        department,
        name,
        inspections: { negPoints: 0, negCount: 0, repeats: [] },
        dynamics: [],
        financeFen: 0,
        financeOver60Fen: 0,
        financeCustomers: new Set<string>(),
      };
      map.set(key, item);
    }
    return item;
  };

  for (const x of data.review.configExceptions) {
    const d = String(x[0]);
    if (!deptFilter(d)) continue;
    const p = get(d, String(x[1]));
    const exp = Number(x[2]) || 0;
    const act = x[3] == null ? null : Number(x[3]);
    p.config = { exp, act, gap: act == null ? null : Math.max(0, exp - act) };
  }

  if (deptFilter('管理二部')) {
    for (const x of data.verified.projectPeople.projects) {
      const p = get('管理二部', x.project);
      p.cert = { exp: x.expected, act: x.actual, cert: x.certificateCount, rate: x.certificateRate };
    }
    for (const x of data.verified.age.projects) {
      const p = get('管理二部', x.project);
      p.age = { prior: x.prior, current: x.current, limits: x.ageLimits.join('/') };
    }
    for (const x of data.verified.personnel.weeklyMovement.projects) {
      const p = get('管理二部', x.project);
      p.movement = { hires: x.hires, exits: x.exits };
    }
  }

  for (const dept of data.departments) {
    if (!deptFilter(dept.name)) continue;
    for (const pr of dept.projects) {
      const p = get(dept.name, pr.name);
      const slot = week === 'current' ? pr.current : pr.prior;
      if (slot && slot.expected > 0) {
        p.attendance = {
          expected: slot.expected,
          actual: slot.actual,
          diff: Math.max(0, slot.expected - slot.actual),
          rate: slot.actual / slot.expected,
        };
      }
    }
  }

  const lp = getLivePeriod(data);
  const periodCheck = (date: string) => week === 'current' ? (date >= lp.currStart && date <= lp.currEnd) : (date >= lp.priorStart && date <= lp.priorEnd);
  for (const r of data.review.inspections.records) {
    if (!deptFilter(r.department) || !periodCheck(r.date)) continue;
    const p = get(r.department, r.project);
    if (r.points < 0) {
      p.inspections.negPoints += Math.abs(r.points);
      p.inspections.negCount += 1;
    }
  }

  const allRepeats = findRepeats(data.review.inspections.records, deptFilter, () => true, lp.currStart);
  for (const rep of allRepeats) {
    const p = get(rep.department, rep.project);
    p.inspections.repeats.push(rep);
  }

  for (const dyn of data.review.dynamics) {
    const d = String(dyn[1]);
    if (!deptFilter(d)) continue;
    const p = get(d, String(dyn[2]));
    p.dynamics.push({ date: String(dyn[0]), text: String(dyn[3]) });
  }

  if (!lp.isLive && deptFilter('管理二部')) {
    for (const rec of data.verified.finance.records) {
      const p = get('管理二部', rec.project);
      p.financeFen += rec.outstandingAmountFen;
      if (rec.expectedReceiptDate && rec.expectedReceiptDate <= '2026-09-19') {
        p.financeOver60Fen += rec.outstandingAmountFen;
      }
      if (rec.customer) p.financeCustomers.add(rec.customer);
    }
  }

  for (const g of data.financeArchive.groups) {
    if (!deptFilter(g.name) || (!lp.isLive && g.name === '管理二部')) continue;
    for (const fp of g.projects) {
      const p = get(g.name, fp.name);
      p.financeFen += fp.balance;
    }
  }

  return map;
}

function buildProjectResonanceRow(p: ProjectAggregate, week: 'current' | 'prior', realFollowups: Followup[]): ResonanceRow {
  const cells: ResonanceCell[] = [];

  // 1. 配置
  if (p.config) {
    if (p.config.gap == null) {
      cells.push({ dim: '配置', level: 'warn', label: `未返(应配${p.config.exp})` });
    } else if (p.config.gap >= 3) {
      cells.push({ dim: '配置', level: 'high', label: `缺${p.config.gap}人(${p.config.act}/${p.config.exp})` });
    } else if (p.config.gap > 0) {
      cells.push({ dim: '配置', level: 'warn', label: `缺${p.config.gap}人(${p.config.act}/${p.config.exp})` });
    } else {
      cells.push({ dim: '配置', level: 'ok', label: '达标' });
    }
  } else {
    cells.push({ dim: '配置', level: 'ok', label: '无异常' });
  }

  // 2. 持证
  if (p.cert) {
    if (p.cert.rate == null) {
      cells.push({ dim: '持证', level: 'na', label: '未记录' });
    } else {
      const pct = Number((p.cert.rate * 100).toFixed(1));
      const level = pct < 75 ? 'high' : pct < 90 ? 'warn' : 'ok';
      cells.push({ dim: '持证', level, label: `${pct}%` });
    }
  } else {
    cells.push({ dim: '持证', level: 'na', label: '未采集' });
  }

  // 3. 超龄
  if (p.age) {
    const val = week === 'current' ? p.age.current : p.age.prior;
    const level = val >= 4 ? 'high' : val > 0 ? 'warn' : 'ok';
    cells.push({ dim: '超龄', level, label: val > 0 ? `${val}人` : '0人' });
  } else if (p.department === '管理二部') {
    cells.push({ dim: '超龄', level: 'ok', label: '0人' });
  } else {
    cells.push({ dim: '超龄', level: 'na', label: '无明细' });
  }

  // 4. 考勤
  if (p.attendance) {
    const pct = Number((p.attendance.rate * 100).toFixed(1));
    const level = p.attendance.diff >= 20 || pct < 90 ? 'high' : p.attendance.diff >= 5 || pct < 96 ? 'warn' : 'ok';
    cells.push({ dim: '考勤', level, label: p.attendance.diff > 0 ? `差${p.attendance.diff}次(${pct}%)` : `${pct}%` });
  } else {
    cells.push({ dim: '考勤', level: 'na', label: '无记录' });
  }

  // 5. 督导
  if (p.inspections.repeats.length > 0) {
    cells.push({ dim: '督导', level: 'high', label: `复现${p.inspections.repeats.length}·扣${p.inspections.negPoints}分` });
  } else if (p.inspections.negPoints >= 4) {
    cells.push({ dim: '督导', level: 'high', label: `扣${p.inspections.negPoints}分` });
  } else if (p.inspections.negPoints > 0) {
    cells.push({ dim: '督导', level: 'warn', label: `扣${p.inspections.negPoints}分` });
  } else {
    cells.push({ dim: '督导', level: 'ok', label: '0扣分' });
  }

  // 6. 动态
  const hit = p.dynamics.find(d => DYNAMICS_HIGH_RE.test(d.text)) ?? p.dynamics[0];
  if (hit) {
    const isHigh = DYNAMICS_HIGH_RE.test(hit.text);
    const shortLabel = /撤点/.test(hit.text) ? '拟撤点' : /离职/.test(hit.text) ? '队长离职' : /交接/.test(hit.text) ? '队长交接' : /代管/.test(hit.text) ? '划转代管' : '岗位变动';
    cells.push({ dim: '动态', level: isHigh ? 'warn' : 'ok', label: `${shortLabel}(${hit.date.slice(5)})` });
  } else {
    cells.push({ dim: '动态', level: 'na', label: '—' });
  }

  // 7. 资金
  if (p.financeFen > 0) {
    const wan = toWan(p.financeFen);
    const level = wan >= 50 ? 'high' : wan >= 15 ? 'warn' : 'ok';
    cells.push({ dim: '资金', level, label: `未收${wan}万` });
  } else {
    cells.push({ dim: '资金', level: 'ok', label: '无未收' });
  }

  const riskCells = cells.filter(c => c.level === 'high' || c.level === 'warn');
  const tracked = realFollowups.some(f => f.department === p.department && clean(f.project) === p.name);
  const followupStatus: ResonanceRow['followupStatus'] = riskCells.length === 0 ? 'na' : tracked ? 'tracked' : 'untracked';
  const moveNote = p.movement && (p.movement.exits >= 2 || p.movement.hires >= 5) ? `；本周流动 +${p.movement.hires}/-${p.movement.exits}` : '';
  const summary = riskCells.length
    ? `${riskCells.map(c => `${c.dim}${c.label}`).join(' · ')}${moveNote}`
    : '当前周期各已采集维度未触发风险阈值';

  return {
    entity: p.name,
    department: p.department,
    riskDims: riskCells.length,
    cells,
    followupStatus,
    summary,
  };
}

function buildOwnerDepartmentRows(data: Snapshot, week: 'current' | 'prior', realFollowups: Followup[]): ResonanceRow[] {
  const totalAge = sum(data.review.age.groups, x => Number(x[week === 'current' ? 2 : 1]) || 0);
  const allRepeats = findRepeats(data.review.inspections.records, () => true, () => true);
  const rows: ResonanceRow[] = [];

  for (const s of data.review.staffing) {
    const dept = String(s[0]);
    if (dept === '合计' || (Number(s[1]) === 0 && Number(s[2]) === 0)) continue;
    const staffRate = Number(s[4]) || 0;
    const certRate = Number(s[7]) || 0;
    const cfg = data.review.configExceptions.filter(x => x[0] === dept);
    const cfgGap = sum(cfg.filter(x => x[3] != null), x => Math.max(0, Number(x[2]) - Number(x[3])));
    const ageRow = data.review.age.groups.find(x => x[0] === dept);
    const ageVal = ageRow ? Number(ageRow[week === 'current' ? 2 : 1]) || 0 : null;
    const ins = data.review.inspections.groups.find(x => x.name === dept);
    const deptRepeats = allRepeats.filter(r => r.department === dept);
    const deptDyn = data.review.dynamics.filter(x => x[1] === dept);
    const fin = dept === '管理二部'
      ? data.verified.finance.outstandingAmountFen
      : (data.financeArchive.groups.find(x => x.name === dept)?.balance ?? 0);
    const deptProjAtt = data.departments.find(d => d.name === dept)?.projects ?? [];
    const attSlots = deptProjAtt.map(p => week === 'current' ? p.current : p.prior).filter((x): x is { expected: number; actual: number } => Boolean(x && x.expected > 0));
    const attExp = sum(attSlots, x => x.expected);
    const attAct = sum(attSlots, x => x.actual);
    const attRate = attExp > 0 ? Number((100 * attAct / attExp).toFixed(1)) : null;

    const cells: ResonanceCell[] = [
      {
        dim: '配置',
        level: staffRate < 95 || cfg.length >= 10 ? 'high' : staffRate < 100 || cfg.length >= 4 ? 'warn' : 'ok',
        label: cfg.length ? `${staffRate.toFixed(1)}%·缺${cfgGap}人` : `${staffRate.toFixed(1)}%`,
      },
      {
        dim: '持证',
        level: certRate < 82 ? 'high' : certRate < 90 ? 'warn' : 'ok',
        label: `${certRate.toFixed(1)}%`,
      },
      ageVal == null
        ? { dim: '超龄', level: 'na', label: '未纳入' }
        : {
            dim: '超龄',
            level: (totalAge > 0 && ageVal / totalAge >= 0.35) || ageVal >= 30 ? 'high' : ageVal >= 15 ? 'warn' : 'ok',
            label: `${ageVal}人`,
          },
      attRate == null
        ? { dim: '考勤', level: 'na', label: '无明细' }
        : {
            dim: '考勤',
            level: attRate < 94 ? 'high' : attRate < 98 ? 'warn' : 'ok',
            label: `${attRate}%`,
          },
      !ins
        ? { dim: '督导', level: 'na', label: '非长保' }
        : (() => {
            const score = week === 'current' ? ins.current : ins.prior;
            const surged = week === 'current' && ins.prior > 0 && ins.current - ins.prior >= 15;
            const level = deptRepeats.length >= 2 || surged || score >= 40 ? 'high' : deptRepeats.length >= 1 || score >= 25 ? 'warn' : 'ok';
            const label = deptRepeats.length ? `${score}分·复现${deptRepeats.length}` : `${score}分`;
            return { dim: '督导', level, label };
          })(),
      deptDyn.length
        ? (() => {
            const highHit = deptDyn.find(d => DYNAMICS_HIGH_RE.test(String(d[3])));
            const label = highHit
              ? (/撤点/.test(String(highHit[3])) ? '拟撤点' : /离职/.test(String(highHit[3])) ? '队长离职' : '队长交接')
              : `${deptDyn.length}条动态`;
            return { dim: '动态', level: highHit ? 'warn' : 'ok', label };
          })()
        : { dim: '动态', level: 'na', label: '—' },
      fin > 0
        ? {
            dim: '资金',
            level: toWan(fin) >= 500 ? 'high' : toWan(fin) >= 200 ? 'warn' : 'ok',
            label: `${Math.round(toWan(fin))}万`,
          }
        : { dim: '资金', level: 'ok', label: '0万' },
    ];

    const riskCells = cells.filter(c => c.level === 'high' || c.level === 'warn');
    const tracked = realFollowups.some(f => f.department === dept);
    rows.push({
      entity: dept,
      department: dept,
      riskDims: riskCells.length,
      cells,
      followupStatus: riskCells.length === 0 ? 'na' : tracked ? 'tracked' : 'untracked',
      summary: riskCells.length ? riskCells.map(c => `${c.dim}${c.label}`).join(' · ') : '整体指标稳健',
    });
  }

  return rows.sort((a, b) => {
    const ha = a.cells.filter(c => c.level === 'high').length;
    const hb = b.cells.filter(c => c.level === 'high').length;
    return b.riskDims - a.riskDims || hb - ha;
  });
}

function buildAccountExposures(
  data: Snapshot,
  scope: string,
  projectFilter: string,
  projects: Map<string, ProjectAggregate>,
  week: 'current' | 'prior',
): AccountExposure[] {
  const matchProject = (name: string) => !projectFilter || clean(name) === projectFilter || baseToken(name) === baseToken(projectFilter);

  const collectSignalsForProjects = (department: string, rawNames: string[]): string[] => {
    const signals: string[] = [];
    const matchedKeys = new Set<string>();
    for (const raw of rawNames) {
      const cleaned = clean(raw);
      const token = baseToken(raw);
      for (const p of projects.values()) {
        if (p.department !== department) continue;
        const exact = p.name === cleaned;
        const fuzzy = !exact && token.length >= 2 && (p.name.includes(token) || token.includes(p.name));
        if (exact || fuzzy) {
          const key = `${p.department}::${p.name}`;
          if (matchedKeys.has(key)) continue;
          matchedKeys.add(key);
          const prefix = fuzzy ? `${p.name}(关联)` : p.name;
          if (p.config?.gap != null && p.config.gap > 0) signals.push(`${prefix}缺编${p.config.gap}人`);
          if (p.cert?.rate != null && p.cert.rate < 0.85) signals.push(`${prefix}持证${(p.cert.rate * 100).toFixed(1)}%`);
          if (p.age && (week === 'current' ? p.age.current : p.age.prior) > 0) signals.push(`${prefix}超龄${week === 'current' ? p.age.current : p.age.prior}人`);
          if (p.attendance && p.attendance.diff >= 5) signals.push(`${prefix}打卡差${p.attendance.diff}人次`);
          if (p.inspections.negPoints > 0) signals.push(`${prefix}督导扣${p.inspections.negPoints}分${p.inspections.repeats.length ? '(含跨周复现)' : ''}`);
          for (const d of p.dynamics.filter(x => DYNAMICS_HIGH_RE.test(x.text))) {
            signals.push(`${prefix}${d.date.slice(5)}${d.text.replace(/。$/, '')}`);
          }
        }
      }
    }
    return [...new Set(signals)].slice(0, 6);
  };

  if (scope === '管理二部' || (scope === '全公司' && projectFilter && data.verified.finance.records.some(r => matchProject(r.project)))) {
    const byCust = new Map<string, { customer: string; projects: Set<string>; outFen: number; over60Fen: number; count: number }>();
    for (const rec of data.verified.finance.records) {
      if (!matchProject(rec.project)) continue;
      const cust = rec.customer || clean(rec.project);
      let entry = byCust.get(cust);
      if (!entry) {
        entry = { customer: cust, projects: new Set<string>(), outFen: 0, over60Fen: 0, count: 0 };
        byCust.set(cust, entry);
      }
      entry.projects.add(clean(rec.project));
      entry.outFen += rec.outstandingAmountFen;
      entry.count += 1;
      if (rec.expectedReceiptDate && rec.expectedReceiptDate <= '2026-09-19') {
        entry.over60Fen += rec.outstandingAmountFen;
      }
    }
    return [...byCust.values()]
      .sort((a, b) => b.outFen - a.outFen)
      .slice(0, 6)
      .map(c => {
        const projs = [...c.projects];
        const overRatio = c.outFen > 0 ? Math.round((100 * c.over60Fen) / c.outFen) : 0;
        return {
          account: c.customer,
          department: '管理二部',
          projects: projs,
          outstandingWan: toWan(c.outFen),
          outstandingLabel: fmtWan(c.outFen),
          agingNote: c.over60Fen > 0 ? `距预计收款日 61 天+ 约 ${fmtWan(c.over60Fen)}（占 ${overRatio}%）· ${c.count} 条` : `${c.count} 条待核对记录`,
          serviceSignals: collectSignalsForProjects('管理二部', projs),
          basisDate: '2026-11-19 核实未收台账',
        };
      });
  }

  if (scope === '全公司' && !projectFilter) {
    return data.financeArchive.groups
      .filter(g => g.balance > 0)
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 6)
      .map(g => {
        const topProjs = g.projects.slice(0, 3).map(p => clean(p.name));
        const st = data.review.staffing.find(x => x[0] === g.name);
        const ins = data.review.inspections.groups.find(x => x.name === g.name);
        const cfgCount = data.review.configExceptions.filter(x => x[0] === g.name).length;
        const signals: string[] = [];
        if (st && Number(st[7]) < 85) signals.push(`保安证持证率 ${st[7]}%`);
        if (cfgCount > 0) signals.push(`周配置异常 ${cfgCount} 项`);
        if (ins && ins.current >= 25) signals.push(`本周督导扣 ${ins.current} 分（上周 ${ins.prior} 分）`);
        const dyn = data.review.dynamics.find(d => d[1] === g.name && DYNAMICS_HIGH_RE.test(String(d[3])));
        if (dyn) signals.push(`${clean(dyn[2])}${String(dyn[0]).slice(5)}${String(dyn[3]).replace(/。$/, '')}`);
        return {
          account: g.name,
          department: g.name,
          projects: topProjs,
          outstandingWan: toWan(g.balance),
          outstandingLabel: fmtWan(g.balance),
          agingNote: `涉及 ${g.projectCount} 个项目 · 重点如 ${topProjs.slice(0, 2).join('、')}`,
          serviceSignals: signals,
          basisDate: '2026-11-17 ERP 归档未收余额',
        };
      });
  }

  const grp = data.financeArchive.groups.find(g => g.name === scope);
  if (!grp) return [];
  return grp.projects
    .filter(p => matchProject(p.name) && p.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 5)
    .map(p => ({
      account: clean(p.name),
      department: scope,
      projects: [clean(p.name)],
      outstandingWan: toWan(p.balance),
      outstandingLabel: fmtWan(p.balance),
      agingNote: p.received == null ? '原报表已收字段为空（未填零）' : `原报表已收 ${fmtWan(p.received)}`,
      serviceSignals: collectSignalsForProjects(scope, [p.name]),
      basisDate: '2026-11-17 ERP 归档未收余额',
    }));
}

function buildRedlines(
  data: Snapshot,
  scope: string,
  projectFilter: string,
  week: 'current' | 'prior',
): RedlineSignal[] {
  const company = scope === '全公司';
  const deptFilter = (d: string) => company || d === scope;
  const projFilter = (p: string) => !projectFilter || clean(p) === projectFilter;
  const signals: RedlineSignal[] = [];

  // 1. Cross-week repeat inspections
  const repeats = findRepeats(data.review.inspections.records, deptFilter, projFilter);
  for (const r of repeats) {
    const escalated = Math.abs(r.currentPoints) > Math.abs(r.beforePoints);
    const severeKeyword = HIGH_RISK_INSPECTION_RE.test(r.item);
    signals.push({
      kind: 'repeat',
      department: r.department,
      entity: r.project,
      severity: escalated || severeKeyword ? 'high' : 'warn',
      title: `${r.project} · 督导跨周同项复现${escalated ? '（扣分加重）' : ''}`,
      detail: `${r.item}（上周 ${r.beforeDate.slice(5)} ${r.beforePoints} 分 → 本周 ${r.currentDate.slice(5)} ${r.currentPoints} 分）`,
      period: '2026-11-02 至 11-15 两周',
    });
  }

  // 2. High-impact project dynamics (withdrawal / captain handover / captain exit)
  for (const d of data.review.dynamics) {
    const dept = String(d[1]);
    const proj = clean(d[2]);
    const text = String(d[3]);
    if (!deptFilter(dept) || !projFilter(proj)) continue;
    if (DYNAMICS_HIGH_RE.test(text)) {
      signals.push({
        kind: 'dynamics',
        department: dept,
        entity: proj,
        severity: /撤点|离职/.test(text) ? 'high' : 'warn',
        title: `${proj} · ${/撤点/.test(text) ? '计划撤点预警' : /离职/.test(text) ? '项目队长离职' : '队长交接/划转'}`,
        detail: `${String(d[0])}：${text}`,
        period: `动态记录 ${String(d[0])}`,
      });
    }
  }

  // 3. Temporary security >7d unsettled backlog
  if (!projectFilter) {
    const tempRows = data.review.projectManagement.temporary.filter(t => deptFilter(String(t[0])) && Number(t[7]) > 0);
    const totalTemp = sum(tempRows, t => Number(t[7]));
    const firstTemp = tempRows[0];
    if (totalTemp > 0 && firstTemp) {
      const breakdown = tempRows.map(t => `${t[0]} ${t[7]} 项`).join('、');
      signals.push({
        kind: 'temporary',
        department: company ? String(firstTemp[0]) : scope,
        entity: company ? String(firstTemp[0]) : scope,
        severity: totalTemp >= 100 ? 'high' : 'warn',
        title: `临保超 7 天未结算存量 ${totalTemp} 项`,
        detail: `构成：${breakdown}（历史未结算存量，与当周进行中项目口径不同）`,
        period: '2026-11-16 至 11-22 临保汇总',
      });
    }
  }

  // 4. Severe compliance concentrations (company or dept level)
  if (!projectFilter) {
    const totalAge = sum(data.review.age.groups, x => Number(x[week === 'current' ? 2 : 1]) || 0);
    for (const st of data.review.staffing) {
      const dept = String(st[0]);
      if (dept === '合计' || !deptFilter(dept) || Number(st[2]) === 0) continue;
      if (Number(st[7]) < 82) {
        signals.push({
          kind: 'compliance',
          department: dept,
          entity: dept,
          severity: Number(st[7]) < 78 ? 'high' : 'warn',
          title: `${dept} · 保安证持证率偏低（${st[7]}%）`,
          detail: `在职 ${st[2]} 人、持证 ${st[5]} 人（已按部门口径排除 ${st[6]} 人），低于 82% 重点预警线`,
          period: '2026-11-22 人员快照',
        });
      }
      const ageRow = data.review.age.groups.find(a => a[0] === dept);
      const ageVal = ageRow ? Number(ageRow[week === 'current' ? 2 : 1]) || 0 : 0;
      if (company && totalAge > 0 && ageVal / totalAge >= 0.4) {
        signals.push({
          kind: 'compliance',
          department: dept,
          entity: dept,
          severity: 'high',
          title: `${dept} · 超龄高度集中（${ageVal} 人，占全司 ${Math.round((100 * ageVal) / totalAge)}%）`,
          detail: `全司所选周超龄共 ${totalAge} 人，${dept} 占比过半，需重点核对各项目合同年龄标准`,
          period: week === 'current' ? '2026-11-09 至 11-15' : '2026-11-02 至 11-08',
        });
      }
    }
  }

  return signals
    .sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1))
    .slice(0, 10);
}

function buildDataCoverage(data: Snapshot, scope: string, week: 'current' | 'prior'): DataCoverageItem[] {
  const lp = getLivePeriod(data);
  const isOwner = scope === '全公司';
  const isM2 = !lp.isLive && scope === '管理二部';
  const weekLabel = week === 'current' ? `${lp.currStart} 至 ${lp.currEnd.slice(5)}` : `${lp.priorStart} 至 ${lp.priorEnd.slice(5)}`;
  const twoWeekLabel = `${lp.priorStart.slice(5)} 至 ${lp.currEnd.slice(5)}`;
  const certCount = data.verified.projectPeople.projects.length;
  const finProjCount = data.verified.finance.projects.length;
  const finRecCount = data.verified.finance.records.length;
  return [
    {
      module: '人员配置与异常清单',
      period: lp.isLive ? `实时 ${lp.asOf} + ${weekLabel}` : (isM2 ? '11/19 部门快照 + 11/9–15 周配置' : '11/22 原看板 + 11/9–15 周配置'),
      status: 'available',
      note: '跨日期快照分别展示，不做直接相减',
    },
    {
      module: '保安证项目明细 / 人员周流动',
      period: lp.isLive ? `实时 ${lp.asOf}（${weekLabel} 流动）` : (isM2 ? `11/19 ${certCount}项目名册 + 11/9–15 流动` : '仅部门汇总（缺逐项目明细）'),
      status: lp.isLive || isM2 ? 'available' : isOwner ? 'partial' : 'unavailable',
      note: lp.isLive ? '按部门实时聚合在职、保安证及入离职变动' : (isM2 ? `完整覆盖 ${certCount} 个在管项目` : '非管理二部未采集逐项目持证与流动明细，已标注未采集不编造'),
    },
    {
      module: '超龄与排班打卡',
      period: `${weekLabel} 两周明细`,
      status: lp.isLive || isM2 || isOwner ? 'available' : 'partial',
      note: '超龄随周次切换；考勤差额为打卡记录差额，不等同已证实缺岗',
    },
    {
      module: '督导品保与项目动态',
      period: `${twoWeekLabel} 两周明细 + 动态单各自标日期`,
      status: 'available',
      note: '跨周复现按「部门+项目+检查项」精确去重匹配',
    },
    {
      module: lp.isLive ? '收入确认与收款汇总' : '应收未收余额与账龄',
      period: lp.isLive ? `实时 ${lp.asOf}（近 180 天）` : (isM2 ? `11/19 核实台账（${finProjCount} 项 / ${finRecCount} 条）` : '11/17 ERP 归档余额'),
      status: lp.isLive || isM2 ? 'available' : 'partial',
      note: '预计收款日不等同合同到期日；未收余额不等同已确认坏账',
    },
  ];
}

export function buildCrossDomainDiagnosis(
  query: DiagnosisQuery,
  access: DashboardAccess,
  followups: Followup[] = [],
  data: Snapshot = snapshot,
): CrossDomainDiagnosis {
  validateQuery(query, access);
  const scope = query.scope;
  const week = query.week;
  const project = clean(query.project);
  const focus: AssessmentFocus = query.focus ?? 'comprehensive';
  const isOwner = scope === '全公司';
  const mode: AssessmentMode = project ? 'project' : isOwner ? 'owner' : 'department';

  const deptFilter = (d: string) => isOwner || d === scope;
  const realFollowups = followups.filter(f => deptFilter(f.department) && isRealFollowup(f));

  const projectMap = collectProjects(data, week, deptFilter);
  const allProjectRows = [...projectMap.values()]
    .filter(p => !project || p.name === project || baseToken(p.name) === baseToken(project))
    .map(p => buildProjectResonanceRow(p, week, realFollowups))
    .sort((a, b) => {
      const ha = a.cells.filter(c => c.level === 'high').length;
      const hb = b.cells.filter(c => c.level === 'high').length;
      return b.riskDims - a.riskDims || hb - ha || a.entity.localeCompare(b.entity, 'zh-CN');
    });

  const resonanceRows = mode === 'owner'
    ? buildOwnerDepartmentRows(data, week, realFollowups)
    : allProjectRows.slice(0, 10);

  const accountExposures = buildAccountExposures(data, scope, project, projectMap, week);
  const redlines = buildRedlines(data, scope, project, week);

  // Followup coverage summary
  const highRiskEntities = resonanceRows
    .filter(r => r.riskDims >= (mode === 'owner' ? 3 : 2) || r.cells.some(c => c.level === 'high'))
    .map(r => r.entity);
  const trackedSet = new Set(realFollowups.map(f => mode === 'owner' ? f.department : clean(f.project)));
  const trackedEntities = highRiskEntities.filter(e => trackedSet.has(e));
  const untrackedHighRisk = highRiskEntities.filter(e => !trackedSet.has(e)).slice(0, 8);

  // High-contrast cross-domain KPIs
  const scopedConfigs = data.review.configExceptions.filter(x => deptFilter(String(x[0])) && (!project || clean(x[1]) === project));
  const knownGap = sum(scopedConfigs.filter(x => x[3] != null), x => Math.max(0, Number(x[2]) - Number(x[3])));
  const lp = getLivePeriod(data);
  const repeatCount = findRepeats(data.review.inspections.records, deptFilter, p => !project || clean(p) === project, lp.currStart).length;
  const m2RecordsTotalFen = sum(data.verified.finance.records, r => r.outstandingAmountFen);
  const m2Over60Fen = sum(
    data.verified.finance.records.filter(r => r.expectedReceiptDate && r.expectedReceiptDate <= '2026-09-19'),
    r => r.outstandingAmountFen,
  );
  const finFen = project
    ? sum([...projectMap.values()].filter(p => p.name === project || baseToken(p.name) === baseToken(project)), p => p.financeFen)
    : !lp.isLive && scope === '管理二部'
      ? (data.verified.finance.records.length ? m2RecordsTotalFen : data.verified.finance.outstandingAmountFen)
      : isOwner
        ? data.financeArchive.company.balance
        : (data.financeArchive.groups.find(g => g.name === scope)?.balance ?? 0);
  const m2Over60Pct = finFen > 0 ? ((100 * m2Over60Fen) / finFen).toFixed(1) : '0.0';

  const multiDimCount = resonanceRows.filter(r => r.riskDims >= 3).length;
  const kpis: DiagnosisKpi[] = mode === 'project'
    ? [
        {
          label: '触发风险维度',
          value: `${resonanceRows[0]?.riskDims ?? 0} / 7 维`,
          note: resonanceRows[0]?.riskDims ? '按配置/持证/超龄/考勤/督导/动态/资金核定' : '当前已采集维度未触发高风险',
          tone: (resonanceRows[0]?.riskDims ?? 0) >= 3 ? 'danger' : (resonanceRows[0]?.riskDims ?? 0) >= 1 ? 'warn' : 'good',
        },
        {
          label: '已知配置缺口',
          value: scopedConfigs.length ? (scopedConfigs[0]?.[3] == null ? '实配未返' : `${knownGap} 人`) : '0 人',
          note: scopedConfigs.length ? `${lp.currStart.slice(5)}–${lp.currEnd.slice(5)} 周配置清单` : '不在本周配置异常清单',
          tone: knownGap > 0 ? 'warn' : 'good',
        },
        {
          label: lp.isLive ? '近 180 天收入确认' : '未收余额敞口',
          value: finFen > 0 ? fmtWan(finFen) : '0.00 万元',
          note: lp.isLive ? `实时 ${lp.asOf}` : (scope === '管理二部' ? '11/19 核实应收台账' : '11/17 ERP 归档余额'),
          tone: toWan(finFen) >= 50 ? 'danger' : finFen > 0 ? 'warn' : 'neutral',
        },
        {
          label: '跨周复现 / 跟进',
          value: `复现 ${repeatCount} · 跟进 ${realFollowups.filter(f => clean(f.project) === project).length}`,
          note: '不含演示交办记录',
          tone: repeatCount > 0 ? 'danger' : 'neutral',
        },
      ]
    : [
        {
          label: mode === 'owner' ? '3 维+ 叠加风险部门' : '3 维+ 共振风险项目',
          value: `${multiDimCount} ${mode === 'owner' ? '个部门' : '个项目'}`,
          note: mode === 'owner' ? `覆盖 ${resonanceRows.length} 个在运行业务组` : `全范围共扫描 ${allProjectRows.length} 个项目`,
          tone: multiDimCount >= 3 ? 'danger' : multiDimCount > 0 ? 'warn' : 'good',
        },
        {
          label: '督导跨周同项复现',
          value: `${repeatCount} 项`,
          note: `${lp.priorStart.slice(5)}–${lp.priorEnd.slice(5)} 与 ${lp.currStart.slice(5)}–${lp.currEnd.slice(5)} 同项目同项连续扣分`,
          tone: repeatCount > 0 ? 'danger' : 'good',
        },
        {
          label: lp.isLive ? '近 180 天收入确认' : '未收余额敞口',
          value: `${Math.round(toWan(finFen)).toLocaleString('zh-CN')} 万元`,
          note: lp.isLive ? `精确 ${fmtWan(finFen)} · 实时 ${lp.asOf}` : (scope === '管理二部' ? `精确 ${fmtWan(finFen)} · 61天+ 占 ${m2Over60Pct}%` : isOwner ? '11/17 全司归档未收余额' : '11/17 部门归档未收余额'),
          tone: toWan(finFen) >= 500 ? 'warn' : 'neutral',
        },
        {
          label: '高风险未立项跟进',
          value: `${untrackedHighRisk.length} 项`,
          note: `当前范围真实人工跟进 ${realFollowups.length} 条（不含演示）`,
          tone: untrackedHighRisk.length > 0 ? 'warn' : 'good',
        },
      ];

  const validDepartments = isOwner
    ? [...new Set([...data.review.staffing.map(x => String(x[0])).filter(x => x !== '合计'), ...data.review.projectManagement.temporary.map(x => String(x[0]))])]
    : [scope];
  const validProjects = [...new Set([...projectMap.values()].map(p => p.name))];
  const validAccounts = [...new Set(accountExposures.map(a => a.account))];

  return {
    type: 'cross-domain-diagnosis-v1',
    scope,
    week,
    project,
    focus,
    mode,
    validEntities: {
      departments: validDepartments.slice(0, 32),
      projects: validProjects.slice(0, 300),
      accounts: validAccounts.slice(0, 64),
    },
    kpis,
    resonanceRows,
    accountExposures,
    redlines,
    followupSummary: {
      totalRecords: realFollowups.length,
      trackedEntities,
      untrackedHighRisk,
      note: realFollowups.length
        ? `已读取工作区真实人工跟进 ${realFollowups.length} 条（已自动排除演示记录）。`
        : '当前范围暂无真实保存的人工跟进记录（未登记不代表现场未执行，建议在周会上核对并补录）。',
    },
    dataCoverage: buildDataCoverage(data, scope, week),
    notes: [
      '所有跨维数值与状态由系统从同源历史快照及实时跟进记录直接计算，各板块保留自身快照日期，不做跨日期直接相减。',
      '多维指标同期出现仅表明风险叠加线索，不直接等同因果定论；原因与责任归属须在周会结合原始单据核实。',
      '演示补充数据（demonstrations）已完全隔离，未参与本诊断的任何计算。',
    ],
  };
}

function assertText(v: unknown, label: string, maxLen: number): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > maxLen) {
    throw new Error(`${label}必须为 1–${maxLen} 字的有效文本。`);
  }
  return v.trim();
}

export function buildExecutiveAssessment(
  input: AssessmentInput,
  access: DashboardAccess,
  followups: Followup[] = [],
  data: Snapshot = snapshot,
): ExecutiveAssessment {
  if (!input || typeof input !== 'object'
    || Object.keys(input).some(k => !['scope', 'week', 'weekStart', 'project', 'focus', 'executiveVerdict', 'priorityFindings', 'meetingAgenda', 'actionRecommendations'].includes(k))) {
    throw new Error('深度评估参数包含非法字段。');
  }

  const diagnosis = buildCrossDomainDiagnosis(
    { scope: input.scope, week: input.week, project: input.project, focus: input.focus },
    access,
    followups,
    data,
  );

  const OWNER_GOV_TARGETS = new Set(['全公司', '各业务部门', '各部门', '品保部', '财务部', '人事部', '运营部']);
  const ROLE_SUFFIX_RE = /(?:部门经理|项目经理|项目队长|业务负责人|全体项目|全部项目|所有项目|在管项目|各项目|负责人|经理|队长|团队|项目部|项目组)$/;
  const validWhitelist = new Set<string>([
    clean(diagnosis.scope),
    ...diagnosis.validEntities.departments.map(clean),
    ...diagnosis.validEntities.projects.map(clean),
    ...diagnosis.validEntities.accounts.map(clean),
  ]);
  const isWhitelistedSegment = (segment: string, allowOwnerGov: boolean) => {
    const c = clean(segment);
    if (!c) return false;
    if (validWhitelist.has(c)) return true;
    const stripped = c.replace(ROLE_SUFFIX_RE, '');
    if (stripped && validWhitelist.has(stripped)) return true;
    if (allowOwnerGov && diagnosis.mode === 'owner' && (OWNER_GOV_TARGETS.has(c) || (stripped && OWNER_GOV_TARGETS.has(stripped)))) {
      return true;
    }
    return false;
  };
  const checkWhitelistedName = (name: string, label: string, allowOwnerGov: boolean) => {
    const trimmed = assertText(name, label, 120);
    // 先整串校验，避免“示范园区(A区/B区)”这类自带斜杠的真实项目名被误拆
    if (isWhitelistedSegment(trimmed, allowOwnerGov)) return trimmed;
    const segments = trimmed.split(/[、,，\/+]+/).map(s => s.trim()).filter(Boolean);
    if (!segments.length || segments.some(seg => !isWhitelistedSegment(seg, allowOwnerGov))) {
      throw new Error(`${label}「${trimmed}」不在当前评估范围的真实部门、项目或客户清单中，拒绝输出未核验实体。`);
    }
    return trimmed;
  };
  const checkEntity = (name: string, label: string) => checkWhitelistedName(name, label, false);
  const checkTarget = (name: string, label: string) => checkWhitelistedName(name, label, true);

  const executiveVerdict = assertText(input.executiveVerdict, '本周经营定调', 260);

  if (!Array.isArray(input.priorityFindings) || input.priorityFindings.length < 1 || input.priorityFindings.length > 4) {
    throw new Error('核心跨维研判（priorityFindings）需提供 1–4 条。');
  }
  const priorityFindings = input.priorityFindings.map((f, i) => {
    if (!f || typeof f !== 'object' || Object.keys(f).some(k => !['entity', 'department', 'severity', 'headline', 'rationale', 'boundary'].includes(k))) {
      throw new Error(`第 ${i + 1} 条核心研判结构无效。`);
    }
    if (!['high', 'warn'].includes(f.severity)) throw new Error(`第 ${i + 1} 条核心研判级别无效。`);
    return {
      entity: checkEntity(f.entity, `第 ${i + 1} 条核心研判对象`),
      department: assertText(f.department, `第 ${i + 1} 条所属部门`, 60),
      severity: f.severity,
      headline: assertText(f.headline, `第 ${i + 1} 条研判标题`, 100),
      rationale: assertText(f.rationale, `第 ${i + 1} 条跨维分析`, 360),
      boundary: assertText(f.boundary, `第 ${i + 1} 条判断边界`, 200),
    };
  });

  if (!Array.isArray(input.meetingAgenda) || input.meetingAgenda.length < 1 || input.meetingAgenda.length > 5) {
    throw new Error('周会追问清单（meetingAgenda）需提供 1–5 条。');
  }
  const meetingAgenda = input.meetingAgenda.map((a, i) => {
    if (!a || typeof a !== 'object' || Object.keys(a).some(k => !['target', 'topic', 'question', 'evidenceToCheck'].includes(k))) {
      throw new Error(`第 ${i + 1} 条周会追问结构无效。`);
    }
    return {
      target: checkTarget(a.target, `第 ${i + 1} 条追问对象`),
      topic: assertText(a.topic, `第 ${i + 1} 条追问议题`, 80),
      question: assertText(a.question, `第 ${i + 1} 条周会追问`, 240),
      evidenceToCheck: assertText(a.evidenceToCheck, `第 ${i + 1} 条必核原始单据`, 180),
    };
  });

  if (!Array.isArray(input.actionRecommendations) || input.actionRecommendations.length < 1 || input.actionRecommendations.length > 5) {
    throw new Error('行动建议（actionRecommendations）需提供 1–5 条。');
  }
  const actionRecommendations = input.actionRecommendations.map((r, i) => {
    if (!r || typeof r !== 'object' || Object.keys(r).some(k => !['horizon', 'target', 'action', 'expectedOutcome'].includes(k))) {
      throw new Error(`第 ${i + 1} 条行动建议结构无效。`);
    }
    if (!['this_week', 'preventive'].includes(r.horizon)) throw new Error(`第 ${i + 1} 条行动优先级无效。`);
    return {
      horizon: r.horizon,
      target: checkTarget(r.target, `第 ${i + 1} 条行动对象`),
      action: assertText(r.action, `第 ${i + 1} 条行动建议`, 220),
      expectedOutcome: assertText(r.expectedOutcome, `第 ${i + 1} 条预期验证结果`, 160),
    };
  });

  const titleSuffix = diagnosis.mode === 'project'
    ? '360° 项目深度体检'
    : diagnosis.mode === 'owner'
      ? '老板周会经营深度评估'
      : '部门经营深度评估';

  const report: ExecutiveAssessment = {
    type: 'executive-assessment-v1',
    title: `${diagnosis.project || diagnosis.scope} · ${titleSuffix}`,
    scope: diagnosis.scope,
    week: diagnosis.week,
    project: diagnosis.project,
    focus: diagnosis.focus,
    mode: diagnosis.mode,
    executiveVerdict,
    priorityFindings,
    meetingAgenda,
    actionRecommendations,
    kpis: diagnosis.kpis,
    resonanceRows: diagnosis.resonanceRows,
    accountExposures: diagnosis.accountExposures,
    redlines: diagnosis.redlines,
    followupSummary: diagnosis.followupSummary,
    dataCoverage: diagnosis.dataCoverage,
    notes: diagnosis.notes,
  };

  // Enforce SDK 48KB tool output budget cleanly
  while (new TextEncoder().encode(JSON.stringify(report)).length > 46000) {
    if (report.resonanceRows.length > 5) report.resonanceRows.pop();
    else if (report.redlines.length > 4) report.redlines.pop();
    else if (report.accountExposures.length > 3) report.accountExposures.pop();
    else throw new Error('评估报告体积超出上限，请精简研判文本后重试。');
  }

  return report;
}
