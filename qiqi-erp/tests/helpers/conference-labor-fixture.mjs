import {laborFixture} from './customer-labor-fixture.mjs';
const projectId='2FH0KG6427W007M';
export function conferenceFixture(){
 const ids={p1:projectId,manager:'UUAW1F642AT00DV',engineer:'1XPMQE642AT008X',discovery:'2FH0KG6427W00BA',design:'2FH0KG6427W00CE',develop:'2FH0KG6427W00CF',acceptance:'2FH0KG6427W00CG'};
 const f=laborFixture();const replace=v=>Array.isArray(v)?v.map(replace):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,replace(x)])):typeof v==='string'&&ids[v]?ids[v]:v;
 const scoped=replace(f);scoped.asOfDate='2026-10-13';scoped.sources.laborProfiles.rows[0].workCalendarId='J6KMRX514WQ000V';
 const dates=[['2026-10-06','2026-10-07'],['2026-10-09','2026-10-23'],['2026-10-26','2026-11-30'],['2026-12-01','2026-12-31']];
 scoped.sources.tasks.rows[0].tasks.forEach((t,i)=>{[t.scheduledStart,t.scheduledFinish]=dates[i];if(i===0)t.actualFinish=dates[i][1];for(const a of t.assignments){[a.scheduledEnter,a.scheduledLeave]=dates[i];a.scheduledDuration=0;}});
 for(const a of scoped.sources.laborActual.rows){const discovery=a.projectTaskId===ids.discovery;a.dateFrom=discovery?'2026-10-06':'2026-10-09';a.dateThru=discovery?'2026-10-07':'2026-10-13';}
 scoped.sources.laborCalendars=scoped.sources.laborCalendarRules={status:'unavailable',code:'qiqi_object_access_denied'};
 return scoped;
}
