import type { DashboardState } from './dashboard.js';

export const briefTopics=['staffing','certificates','age'] as const;
export type BriefTopic=typeof briefTopics[number];
export type BriefQuestion={topic:BriefTopic;project:string;question:string};
export type BriefInput={
  scope:string;
  week:DashboardState['week'];
  /** 可选自然周周一日期（YYYY-MM-DD），与看板所选周次保持一致。 */
  weekStart?:string;
  project?:string;
  /** 由 Agent 按问题选择顺序，最多三个；数字由工具重新读取并计算。 */
  topics:BriefTopic[];
  /** 模型只选择核查主题和项目，问题由同源数据规则生成，不接受自由结论。 */
  questions?:Pick<BriefQuestion,'topic'|'project'>[];
};
export type BriefSection={
  topic:BriefTopic;title:string;period:string;source:string;
  status:'historical'|'unavailable';
  headline:string;summary:string;boundary:string;check:string;
  metrics:{label:string;value:string}[];
  /** rows 是明确排序后的重点节选，totalRows 为本次完整查询范围。 */
  columns:string[];rows:string[][];totalRows:number;selection:string;
  bars:{label:string;value:number;unit:string}[];
};
export type WeeklyBrief={
  type:'weekly-brief-v1';title:string;scope:string;week:DashboardState['week'];project:string;
  sections:BriefSection[];questions:BriefQuestion[];
};

export function isWeeklyBrief(value:unknown):value is WeeklyBrief {
  if(!value||typeof value!=='object')return false;
  const v=value as WeeklyBrief;
  return v.type==='weekly-brief-v1'&&typeof v.title==='string'&&typeof v.scope==='string'
    &&typeof v.project==='string'&&['current','prior'].includes(v.week)
    &&Array.isArray(v.sections)&&v.sections.length>0&&v.sections.length<=3
    &&v.sections.every(s=>s&&briefTopics.includes(s.topic)&&['historical','unavailable'].includes(s.status)
      &&[s.title,s.period,s.source,s.headline,s.summary,s.boundary,s.check,s.selection].every(x=>typeof x==='string')
      &&Number.isSafeInteger(s.totalRows)&&s.totalRows>=0
      &&Array.isArray(s.metrics)&&s.metrics.every(m=>m&&typeof m.label==='string'&&typeof m.value==='string')
      &&Array.isArray(s.columns)&&s.columns.every(x=>typeof x==='string')&&Array.isArray(s.rows)
      &&s.rows.every(r=>Array.isArray(r)&&r.length===s.columns.length&&r.every(x=>typeof x==='string'))
      &&Array.isArray(s.bars)&&s.bars.every(b=>b&&typeof b.label==='string'&&typeof b.unit==='string'&&Number.isFinite(b.value)&&b.value>=0))
    &&Array.isArray(v.questions)&&v.questions.length<=3
    &&v.questions.every(q=>q&&briefTopics.includes(q.topic)&&typeof q.project==='string'&&typeof q.question==='string');
}
