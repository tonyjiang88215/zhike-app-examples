import { executionLabel, type ProjectStage } from '../../../shared/project-workbench.js';

const day = 86400000;
const stamp = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
export type StageTiming = {
  kind: 'overdue' | 'late_complete' | 'complete' | 'in_progress' | 'not_started' | 'unknown';
  label: string;
  /** 自然日差；无法判断时为 null，不是预计剩余天数。 */
  days: number | null;
  /** 逾期段只截止观察日或可信的实际完成日，不延伸到未来。 */
  delayEnd: string | null;
};
export function stageTiming(stage: Pick<ProjectStage, 'plannedFinish' | 'actualFinish' | 'done' | 'status'>, asOfDate: string): StageTiming {
  const plan = stamp(stage.plannedFinish), today = stamp(asOfDate), actual = stamp(stage.actualFinish);
  if (stage.done === true) {
    const days = Number.isFinite(actual) && actual <= today && Number.isFinite(plan) ? Math.max(0, Math.round((actual - plan) / day)) : null;
    return { kind: days !== null && days > 0 ? 'late_complete' : 'complete', label: days !== null && days > 0 ? `已完成 · 晚 ${days} 天` : '已完成', days, delayEnd: days !== null && days > 0 ? stage.actualFinish : null };
  }
  if (stage.done === false && Number.isFinite(plan) && Number.isFinite(today) && plan < today) {
    const days = Math.round((today - plan) / day);
    return { kind: 'overdue', label: `已逾期 ${days} 天`, days, delayEnd: asOfDate };
  }
  return { kind: stage.done === null ? 'unknown' : ['TaskStatus.todo', 'TaskStatus.notStarted'].includes(stage.status) ? 'not_started' : 'in_progress', label: executionLabel(stage.done, stage.status), days: null, delayEnd: null };
}
