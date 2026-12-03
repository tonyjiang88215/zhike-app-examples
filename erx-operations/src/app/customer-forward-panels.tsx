import React, { useState } from 'react';
import type { CustomerBusinessView } from '../server/business-data.js';
import type { CustomerForward, ForwardEvent } from '../server/customer-forward.js';
import type { FinancialState } from './customer-financial-panels.js';
import { businessMoney, businessPercent, fundsComparison, contractForecast } from './customer-business-presentation.js';
import { businessDays, executionState } from './customer-business-insights.js';
import { Button } from './native-ui.js';
const day=(s:string)=>Date.parse(`${s}T00:00:00Z`);
const iso=(n:number)=>new Date(n).toISOString().slice(0,10);
const short=(s:string)=>`${Number(s.slice(5,7))}/${Number(s.slice(8,10))}`;
const money=businessMoney;

function EventDetails({e,c,close}:{e:ForwardEvent;c:string;close:()=>void}) {
  return <div className="business-plan-details" role="region" aria-label="计划事件详情"><header><div><h4>{e.label}</h4><p>{e.projectLabel} · {e.kind==='receipt'?'收款计划':e.kind==='stage'?'交付阶段':'任务'}</p></div><Button label="关闭计划详情" onClick={close}>关闭 ×</Button></header>
    <dl><div><dt>计划开始</dt><dd>{e.plannedStart??'未提供'}</dd></div><div><dt>计划完成 / 收款</dt><dd>{e.plannedFinish??'未提供'}</dd></div><div><dt>实际开始</dt><dd>{e.actualStart??'未记录'}</dd></div><div><dt>实际完成</dt><dd>{e.actualFinish??'未记录'}</dd></div>{e.amount!==null&&<div><dt>计划未收金额</dt><dd>{money(e.amount,c)}</dd></div>}</dl>
    <p className="business-scope-note">计划日期与实际日期分别保留。{e.kind==='receipt'?'该金额是计划未收款，不是收入确认。':'未取得交付与收款的明确关联时，不据此推断回款条件。'}</p>
  </div>;
}
function Timeline({f,c,projectLink}:{f:CustomerForward;c:string;projectLink?:(id:string)=>React.ReactNode}) {
  const [selected,setSelected]=useState<ForwardEvent|null>(null);
  const now=day(f.asOfDate),currentStart=Date.UTC(Number(f.asOfDate.slice(0,4)),Number(f.asOfDate.slice(5,7))-1,1),currentEnd=Date.UTC(Number(f.asOfDate.slice(0,4)),Number(f.asOfDate.slice(5,7))+2,1);
  const candidates=f.events.filter(e=>e.kind!=='receipt'&&(e.plannedStart||e.plannedFinish||e.actualFinish));
  const events=candidates.sort((a,b)=>(a.kind==='receipt'?1:0)-(b.kind==='receipt'?1:0)||(a.plannedStart??a.plannedFinish??'').localeCompare(b.plannedStart??b.plannedFinish??''));
  const visible=events;
  const dates=events.flatMap(e=>[e.plannedStart,e.plannedFinish,e.actualStart,e.actualFinish].filter((s):s is string=>Boolean(s)).map(day));
  const start=Math.min(currentStart,...dates),end=Math.max(currentEnd,...dates)+86400000,span=end-start;
  const position=(n:number)=>Math.max(0,Math.min(100,(n-start)/span*100));
  const today=position(now);
  return <><header><div><h3>交付计划与实际</h3></div></header>
    <div className="business-gantt-legend"><span>计划区间</span><span className="task">实际执行</span><span>进行中</span><span className="late">逾期未完成</span></div>
    <div className="business-gantt-scroll"><div className="business-gantt" role="group" aria-label="项目任务甘特图">
      <div className="business-gantt-axis"><span>项目 / 事件</span><div>{Array.from({length:5},(_,i)=>{const n=start+(span-86400000)*i/4;return <span key={i} style={{left:`${i*25}%`}}>{short(iso(n))}</span>;})}<strong style={{left:`${today}%`}}>统计日 {short(f.asOfDate)}</strong></div></div>
      {visible.length?visible.map(e=>{
        const s=e.plannedStart?day(e.plannedStart):day(e.plannedFinish??e.actualFinish!),finish=e.plannedFinish?day(e.plannedFinish):s;
        const state=executionState(e),late=e.kind!=='receipt'&&state!=='done'&&finish<now;
        const status=state==='done'?(e.actualFinish&&e.plannedFinish?e.actualFinish>e.plannedFinish?`逾期 ${businessDays(e.actualFinish,e.plannedFinish)} 天完成`:'按时完成':'已完成 · 日期待核对'):late?`${state==='todo'?'应开始未开始':'逾期未完成'} · ${e.plannedFinish?businessDays(f.asOfDate,e.plannedFinish):0} 天`:state==='doing'?'进行中':state==='todo'?'尚未到计划时点':'状态待核定';
        const eventDate=e.actualFinish??e.plannedFinish;
        const p=position(eventDate?day(eventDate):finish);
        return <div key={e.id} className={`business-gantt-row ${late?'late':''}`}><div><strong>{e.label}</strong><small>{e.projectId&&projectLink?projectLink(e.projectId):e.projectLabel}</small></div><div className={`business-gantt-lane ${e.kind}`}>
          <i className="business-gantt-today" style={{left:`${today}%`}}/>
          {(e.plannedStart||e.plannedFinish)&&<div className={`business-gantt-bar business-gantt-plan ${late?'late':''}`} style={{left:`${position(s)}%`,width:`${Math.max(.4,position(finish)-position(s))}%`}}/>}
          {e.actualStart&&<div className={`business-gantt-actual ${state==='doing'?'doing':''} ${late?'late':''}`} style={{left:`${position(day(e.actualStart))}%`,width:`${Math.max(.4,position(day(e.actualFinish??f.asOfDate))-position(day(e.actualStart)))}%`}}/>}
          <button type="button" className={`business-gantt-annotation ${late?'late':''}`} aria-label={`查看${e.kind==='stage'?'阶段':'任务'}计划：${e.label}，${eventDate??'日期未提供'}`} onClick={()=>setSelected(e)}>{status} · 计划 {e.plannedFinish??'未排期'}</button>
        </div></div>;
      }):<div className="business-empty">当前范围没有可展示的交付或未来收款计划。</div>}

    </div></div>
    {selected&&<EventDetails e={selected} c={c} close={()=>setSelected(null)}/>}
  </>;
}
export function ForwardTimeline({state,c,projectLink}:{state:FinancialState;c:string;projectLink?:(id:string)=>React.ReactNode}) {
  const f=state.status==='ready'?state.value.forward:null;
  return <section className="business-visual-panel business-forward-timeline">{f?<Timeline key={state.status==='ready'?state.value.recordId:''} f={f} c={c} projectLink={projectLink}/>:<><h3>项目任务计划</h3><p role="status" className="business-scope-note">{state.status==='loading'?'正在读取计划…':'计划资料暂未能完整读取，缺失不代表没有计划。'}</p></>}

  </section>;
}
