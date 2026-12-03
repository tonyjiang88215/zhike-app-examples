import React,{useCallback,useId,useState,useRef,type CSSProperties} from 'react';
import {Icon} from '../../native-ui.js';
import type {OperatingProjectEconomics} from '../../../shared/operating-economics.js';

const money=(value:number|null)=>value===null?'—':new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(value/10000);
const percent=(value:number|null)=>value===null?'进度未知':`${new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(value*100)}%`;
const knownProgress=(value:number|null)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1?value:null;

function ProjectSegment({project,index,currencyCode,onToggle}:{project:OperatingProjectEconomics;index:number;currencyCode:string;onToggle:()=>void}){
  const id=`project-progress-${useId().replace(/[^a-zA-Z0-9_-]/g,'')}`;
  const [dismissed,setDismissed]=useState(false);
  const focus=useCallback(()=>setDismissed(false),[]),blur=useCallback(()=>setDismissed(false),[]);
  const keyDown=useCallback((event:{key:string})=>{if(event.key==='Escape')setDismissed(true);},[]);
  const click=useCallback(()=>{setDismissed(true);onToggle();},[onToggle]);
  const value=knownProgress(project.progressRate);
  const style={'--wb-anchor':`--${id}`,'--ow-project-color':`var(--chart-${index%5+1},var(--primary))`} as CSSProperties;
  return <span className={`wb-preview ow-project-segment${dismissed?' is-dismissed':''}`} style={style}>
    <button type="button" className="ow-segment-trigger" aria-label={`${project.name}进度，点击展开项目`} aria-describedby={id}
      onFocus={focus} onBlur={blur} onKeyDown={keyDown} onClick={click}>
      <span className={`ow-segment-track${value===null?' is-unknown':''}`} role={value===null?undefined:'progressbar'} aria-label={`${project.name}：${percent(value)}`} aria-valuenow={value===null?undefined:value*100} aria-valuemin={value===null?undefined:0} aria-valuemax={value===null?undefined:100}>
        {value!==null&&<span className="ow-segment-fill" style={{width:`${value*100}%`}}/>}
      </span>
    </button>
    <span className="wb-preview-card ow-project-tooltip" id={id} role="tooltip" aria-label={`${project.name}经营摘要`}>
      <strong><span className="ow-project-dot" aria-hidden="true"/>{project.name}</strong>
      <span className="ow-project-tooltip-progress"><span>ERP进度</span><b>{percent(value)}</b></span>
      <dl>{([['已入账收入',project.income],['已入账成本',project.cost],['已入账毛利',project.grossProfit]] as const).map(([label,amount])=><span key={label}><dt>{label}</dt><dd className={label==='已入账毛利'&&amount!==null&&amount<0?'ow-loss':''}>{money(amount)}</dd></span>)}</dl>
      <span className="ow-project-tooltip-unit">万元 · {currencyCode}</span>
    </span>
  </span>;
}

/** 每个项目等宽占一段，段内填充自己的ERP进度，不计算客户平均进度。 */
export function CustomerProjectProgress({projects,customerId,customerName,currencyCode,expanded,onToggle}:{projects:OperatingProjectEconomics[];customerId:string;customerName:string;currencyCode:string;expanded:boolean;onToggle:(id:string)=>void}){
  const latestToggle=useRef(onToggle);latestToggle.current=onToggle;
  const toggle=useCallback(()=>latestToggle.current(customerId),[customerId]);
  return <div className="ow-customer-project-progress">
    <button type="button" className="ow-project-expand" aria-label={`${expanded?'收起':'展开'}${customerName}的${projects.length}个项目`} aria-expanded={expanded} onClick={toggle}>
      <span className="ow-count-full">{projects.length} 个项目</span><span className="ow-count-compact" aria-hidden="true">{projects.length} 项</span>{projects.length===1&&<span className="ow-single-progress">{percent(knownProgress(projects[0]!.progressRate))}</span>}<Icon name={expanded?'chevron-up':'chevron-down'}/>
    </button>
    <div className="ow-project-segments">{projects.map((project,index)=><ProjectSegment key={project.id} project={project} index={index} currencyCode={currencyCode} onToggle={toggle}/>)}</div>
  </div>;
}
