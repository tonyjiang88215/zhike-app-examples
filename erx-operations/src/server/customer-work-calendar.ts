import { financialAmount, financialId, type FinancialSources } from './customer-financial-data.js';
import { forwardDate } from './customer-forward.js';

const dayMs=86400000;
const weekdays=['SU','MO','TU','WE','TH','FR','SA'];
/** 全时估算而非资源利用率：仅支持已核对的周规则及有界每日例外，未知规则不得回退为周一至周五。 */
export function calendarPlanHours(s:FinancialSources,calendarId:string,start:string,end:string):number {
  if(s.laborCalendars?.status!=='ready'||s.laborCalendarRules?.status!=='ready')throw new Error('工作日历未完整读取');
  const calendars=s.laborCalendars.rows.filter(r=>r.id===calendarId);
  if(calendars.length!==1)throw new Error('项目工作日历待核实');
  const disabled=forwardDate(calendars[0]!.disabledTime);
  if(disabled&&disabled<=end)throw new Error('项目工作日历已停用');
  const from=Date.parse(`${start}T00:00:00Z`),to=Date.parse(`${end}T00:00:00Z`);
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<from||(to-from)/dayMs>=366)throw new Error('资源日历区间超出可估算范围');
  const rules=s.laborCalendarRules.rows.filter(r=>r.calendarId===calendarId);
  const ids=new Set<string>();
  const parsed=rules.map(r=>{
    const id=financialId(r.id);if(ids.has(id))throw new Error('工作日历规则重复');ids.add(id);
    const a=forwardDate(r.startDate),b=forwardDate(r.endDate);
    // 有界例外完全在资源期之外时不参与计算；基础周规则通常无起止日期。
    if((a&&a>end)||(b&&b<start))return null;
    const expr=typeof r.rruleExpr==='string'?r.rruleExpr:'';
    const pairs=expr.split(';').map(p=>p.split('='));
    if(pairs.some(p=>p.length!==2)||new Set(pairs.map(p=>p[0])).size!==pairs.length)throw new Error('工作日历规则表达式待核实');
    const rule:Record<string,string>=Object.fromEntries(pairs);
    if(Object.keys(rule).some(k=>!['FREQ','INTERVAL','BYDAY'].includes(k))||(rule.INTERVAL??'1')!=='1')throw new Error('工作日历重复规则暂不支持');
    const weekly=rule.FREQ==='WEEKLY'&&r.isBasic===true;
    const daily=rule.FREQ==='DAILY'&&r.isBasic===false&&a&&b&&b>=a&&!rule.BYDAY;
    const days=rule.BYDAY?.split(',')??[];
    if(!daily&&(!weekly||!days.length||days.some(d=>!weekdays.includes(d))))throw new Error('工作日历日期规则待核实');
    const hours=financialAmount(r.hours),priority=r.priority;
    if(r.hours==null||hours<0||hours>24||!Number.isSafeInteger(priority))throw new Error('工作日历工时或优先级待核实');
    if(!['WorkDayType_WorkDay','WorkDayType_DayOff','WorkDayType_Holiday'].includes(String(r.workdayTypeId))
      ||(r.workdayTypeId!=='WorkDayType_WorkDay'&&hours!==0))throw new Error('工作日历日期类型待核实');
    return {start:a,end:b,weekly,days,hours,priority:priority as number};
  }).filter(r=>r!==null);
  let total=0;
  for(let stamp=from;stamp<=to;stamp+=dayMs){
    const date=new Date(stamp),iso=date.toISOString().slice(0,10);
    const matches=parsed.filter(r=>(!r.start||iso>=r.start)&&(!r.end||iso<=r.end)&&(!r.weekly||r.days.includes(weekdays[date.getUTCDay()]!)));
    if(!matches.length)throw new Error('工作日历未覆盖资源期间');
    const priority=Math.max(...matches.map(r=>r.priority));
    const hours=[...new Set(matches.filter(r=>r.priority===priority).map(r=>r.hours))];
    if(hours.length!==1)throw new Error('工作日历同优先级规则冲突');
    total=financialAmount(total+hours[0]!);
  }
  return total;
}
