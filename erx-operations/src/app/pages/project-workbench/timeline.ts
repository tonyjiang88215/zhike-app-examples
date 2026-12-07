import type { Project } from '../../../shared/project-workbench.js';

const day = 86400000;
const stamp = (value: string | null) => value ? Date.parse(`${value}T00:00:00Z`) : NaN;
const plain = (value: number) => new Date(value).toISOString().slice(0, 10);
export const timelineScales = { week: '周', month: '月', quarter: '季度', year: '年', fit: '适应项目' } as const;
export type TimelineScale = keyof typeof timelineScales;

/** 周期移动保留关注日期；月末和闰日收束到目标月份的最后一天。 */
export function moveTimelineFocus(focus: string, scale: TimelineScale, direction: -1 | 1) {
  const value = new Date(stamp(focus));
  if (scale === 'fit') return focus;
  if (scale === 'week') return plain(value.getTime() + direction * 7 * day);
  const date = value.getUTCDate(); value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + direction * (scale === 'month' ? 1 : scale === 'quarter' ? 3 : 12));
  const last = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0)).getUTCDate();
  value.setUTCDate(Math.min(date, last)); return plain(value.getTime());
}

export function projectTimeline(scale: TimelineScale, focus: string, projects: Project[], asOfDate: string, options: { includeToday?: boolean; visibleDays?: number; pixelWidth?: number; window?: { start: string; finish: string } } = {}) {
  const date = new Date(stamp(focus)), today = stamp(asOfDate);
  let low: number, high: number;
  if (options.window) {
    low = stamp(options.window.start); high = stamp(options.window.finish) + day;
  } else if (scale === 'fit') {
    const dates = [...(options.includeToday === false ? [] : [today]), ...projects.flatMap(p => [stamp(p.plannedStart), stamp(p.plannedFinish), ...(p.stages.status === 'ready' ? p.stages.data.flatMap(s => [stamp(s.plannedStart), stamp(s.plannedFinish), ...(s.done === true && stamp(s.actualFinish) <= today ? [stamp(s.actualFinish)] : [])]) : [])])].filter(Number.isFinite);
    if (!dates.length) dates.push(today);
    const first = new Date(Math.min(...dates)), last = new Date(Math.max(...dates));
    const years = (last.getTime() - first.getTime()) / day > 730;
    low = Date.UTC(first.getUTCFullYear(), years ? 0 : first.getUTCMonth(), 1);
    high = years ? Date.UTC(last.getUTCFullYear() + 1, 0, 1) : Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
  } else if (scale === 'week') {
    low = date.getTime() - (date.getUTCDay() + 6) % 7 * day; high = low + 7 * day;
  } else {
    const year = date.getUTCFullYear(), month = date.getUTCMonth();
    low = Date.UTC(year, month, 1); high = Date.UTC(year, month + (scale === 'year' ? 12 : scale === 'quarter' ? 3 : 1), 1);
  }
  const span = high - low, days = span / day, position = (value: number) => (value - low) / span * 100;
  /** 仅返回视窗内的日期点；不能把窗外结束日钳制成边缘里程碑。 */
  const point = (value: string | null) => { const time = stamp(value); return time >= low && time < high ? position(time) : null; };
  const interval = (start: string | null, finish: string | null) => {
    const a = stamp(start), b = stamp(finish);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a > b || b < low || a >= high) return null;
    return { left: position(Math.max(low, a)), width: (Math.min(high, b + day) - Math.max(low, a)) / span * 100, clippedStart: a < low, clippedFinish: b >= high };
  };
  const minWidth = scale === 'week' ? 224 : scale === 'month' ? 320 : scale === 'quarter' ? 420 : 720;
  const density = options.visibleDays ?? days, axisWidth = options.pixelWidth ?? minWidth;
  const ticks: { date: string; label: string; position: number }[] = [];
  if (density <= 10) {
    for (let t = low; t < high; t += day) ticks.push({ date: plain(t), label: `${new Date(t).getUTCDate()}`, position: position(t) });
  } else if (density <= 120) {
    ticks.push({ date: plain(low), label: `${new Date(low).getUTCMonth() + 1}/${new Date(low).getUTCDate()}`, position: 0 });
    const step = density <= 45 ? 7 : 14, firstMonday = low + (8 - new Date(low).getUTCDay()) % 7 * day;
    // 首日标签左对齐，邻近周刻度居中；按最窄画布留出读数间隔，日期坐标不变。
    for (let t = firstMonday; t < high; t += step * day) if (position(t) * axisWidth / 100 >= 56) ticks.push({ date: plain(t), label: `${new Date(t).getUTCMonth() + 1}/${new Date(t).getUTCDate()}`, position: position(t) });
  } else {
    const months = Math.ceil(density / 28), step = Math.max(1, Math.ceil(months / 24));
    const first = new Date(low); first.setUTCDate(1);
    for (let t = first; t.getTime() < high; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + step, 1))) if (t.getTime() >= low) ticks.push({ date: plain(t.getTime()), label: `${t.getUTCMonth() + 1}月`, position: position(t.getTime()) });
  }
  const bands: { label: string; compactLabel: string; left: number; width: number }[] = [];
  const first = new Date(low), yearStep = Math.max(1, Math.ceil((new Date(high).getUTCFullYear() - first.getUTCFullYear() + 1) / 12));
  let cursor = density > 400 ? Date.UTC(first.getUTCFullYear(), 0, 1) : Date.UTC(first.getUTCFullYear(), scale === 'year' ? Math.floor(first.getUTCMonth() / 3) * 3 : first.getUTCMonth(), 1);
  while (cursor < high) {
    const current = new Date(cursor), next = density > 400 ? Date.UTC(current.getUTCFullYear() + yearStep, 0, 1) : Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + (scale === 'year' ? 3 : 1), 1);
    const label = density > 400 ? `${current.getUTCFullYear()}${yearStep > 1 ? `—${current.getUTCFullYear() + yearStep - 1}` : ''}年` : scale === 'year' ? `${current.getUTCFullYear()}年 · ${Math.floor(current.getUTCMonth() / 3) + 1}季度` : `${current.getUTCFullYear()}年${current.getUTCMonth() + 1}月`;
    const compactLabel = density > 400 ? `${current.getUTCFullYear()}年` : scale === 'year' ? `${Math.floor(current.getUTCMonth() / 3) + 1}季度` : `${current.getUTCMonth() + 1}月`;
    bands.push({ label, compactLabel, left: position(Math.max(low, cursor)), width: (Math.min(high, next) - Math.max(low, cursor)) / span * 100 }); cursor = next;
  }
  const weekends = density <= 10 ? Array.from({ length: days }, (_, i) => low + i * day).filter(t => [0, 6].includes(new Date(t).getUTCDay())).map(t => ({ left: position(t), width: day / span * 100 })) : [];
  return { start: plain(low), finish: plain(high - day), days, ticks, bands, weekends, point, interval, minWidth };
}
