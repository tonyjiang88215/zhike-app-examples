import React from 'react';
import type { projectTimeline } from './timeline.js';

/** 年月带与日期刻度共用一个坐标系；月份文字在本月范围内吸附。 */
export function GanttAxis({ domain, today }: { domain: ReturnType<typeof projectTimeline>; today: number | null }) {
  return <header className="pg-axis">
    <div className="pg-fixed"><span>项目 / 阶段</span><span className="pg-date-heading">原计划<small>开始 → 结束</small></span><span>执行状态</span></div>
    <div className="pg-dates-axis">
      <div className="pg-bands" aria-label="年月">{domain.bands.map(b => <div className="pg-band" key={b.label} title={b.label} style={{ left: `${b.left}%`, width: `${b.width}%` }}><span><span className="pg-band-full">{b.label}</span><span className="pg-band-short">{b.compactLabel}</span></span></div>)}</div>
      <div className="pg-ticks" aria-label="日期刻度">{domain.ticks.map((t, i) => <span key={t.date} className={i === 0 ? 'first' : ''} style={{ left: `${t.position}%` }}><time dateTime={t.date}>{t.label}</time></span>)}</div>
      {today !== null && <span className="pg-today-marker" style={{ left: `${today}%` }} title="今天" aria-label="今天的位置" />}
    </div>
  </header>;
}
