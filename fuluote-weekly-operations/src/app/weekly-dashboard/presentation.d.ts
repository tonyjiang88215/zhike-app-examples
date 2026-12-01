import type { DashboardState, Detail, Signal } from '../../shared/dashboard.js';

/** 历史 JSON 的形状由服务端数据清单与覆盖检查约束，模板不执行浏览器操作。 */
export function createPresentation(snapshot: unknown, state: DashboardState): {
  header: { heading: string; tabs: string };
  main: string;
  aside: string;
  renderAside(activeSignalId: string | null): string;
  signals: Signal[];
  evidence: string;
  evidenceFor(project: string | null): string;
  detail(action: string, value: unknown): Detail | null;
};
