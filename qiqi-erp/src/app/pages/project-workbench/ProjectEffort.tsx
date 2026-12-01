import React from 'react';
import {Hint} from '../../workbench-ui.js';

/** 成对展示原计划和累计生效值；差额不表示剩余工作或效率。 */
export function ProjectEffort({ planned, effective }: { planned: number | null; effective: number | null }) {
  const max = Math.max(planned ?? 0, effective ?? 0, 1), difference = planned !== null && effective !== null ? Math.round((effective - planned) * 100) / 100 : null;
  const hours = (value: number | null) => value === null ? '未提供' : `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 小时`;
  return <div className="pw-effort-comparison"><div><span>原计划</span><strong>{hours(planned)}</strong></div>{planned !== null && <div className="pw-effort-track" aria-hidden="true"><i style={{ width: `${Math.max(0, planned) / max * 100}%` }} /></div>}<div><span>已生效</span><strong>{hours(effective)}</strong></div>{effective !== null && <div className={`pw-effort-track actual${difference !== null && difference > 0 ? ' over' : ''}`} aria-hidden="true"><i style={{ width: `${Math.max(0, effective) / max * 100}%` }} /></div>}<p className={difference !== null && difference > 0 ? 'pw-timing overdue' : 'pw-caption'}>{difference === null ? '资料不足，暂不比较差额。' : difference === 0 ? '已生效与原计划相同。' : `${difference > 0 ? '超原计划' : '比原计划少'} ${Math.abs(difference).toLocaleString('zh-CN')} 小时`}</p><Hint label="工时比较口径">累计记录不代表本周投入，差额不等于剩余工时。</Hint></div>;
}
