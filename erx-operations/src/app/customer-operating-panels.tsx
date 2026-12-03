import React from 'react';
import { Button } from './native-ui.js';
import { businessMoney, businessPercent, fundsComparison, receiptTimeline, type CustomerOperatingScope } from './customer-business-presentation.js';
import type { ContractRecordLink } from './contract-payment-view.js';
import type { FinancialDetail } from '../server/customer-financial-data.js';

type Scope=CustomerOperatingScope;
type Link=(input:ContractRecordLink,native?:boolean)=>React.ReactNode;
const money=(n:number|null,c:string)=>n===null?'未核定':businessMoney(n,c);
const compact=(n:number|null)=>n===null?'未核定':`${new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(n/10000)}万`;
export function ScopeNotice({scope}:{scope:Scope}) {
  return scope.shared?<span className="business-coverage-label">共享项目 · 项目成本未分摊</span>:scope.missing.length?<span className="business-coverage-label">{scope.missing.length}个项目剩余投入待估</span>:<span className="business-coverage-label">按当前计划测算</span>;
}
export function OperatingWaterfall({scope}:{scope:Scope}) {
  const c=scope.business.currencyCode;
  const balanceLabel='预估利润';
  const afterActual=scope.forecast!==null&&scope.investment!==null?scope.forecast-scope.investment:null;
  const columns=[{label:'已确认收入',from:0,to:scope.confirmed,amount:scope.confirmed,kind:'income'},
    {label:'预计后续收入',from:scope.confirmed,to:scope.futureIncome!==null?scope.forecast:null,amount:scope.futureIncome,kind:'income future-income'},
    {label:'已投入',from:scope.forecast,to:afterActual,amount:scope.investment===null?null:-scope.investment,kind:'cost'},
    {label:'预计剩余投入',from:afterActual,to:scope.balance,amount:scope.remaining===null?null:-scope.remaining,kind:'future'},
    {label:'预估利润',from:0,to:scope.balance,amount:scope.balance,kind:'balance'}];
  const points=[0,...columns.flatMap(r=>[r.from,r.to]).filter((n):n is number=>n!==null)];
  const min=Math.min(...points),max=Math.max(1,...points),span=max-min||1,y=(n:number)=>(max-n)/span*100;
  return <section className="business-visual-panel"><header><h3>收入与投入</h3><ScopeNotice scope={scope}/></header>
    <div className="business-waterfall-summary"><div><span>已收款</span><strong>{money(scope.business.receivedAmount,c)}</strong></div><div><span>{balanceLabel}{scope.missing.length?' · 已覆盖口径':''}</span><strong>{money(scope.balance,c)}</strong></div></div>
    <div className="business-waterfall business-complete-waterfall business-five-waterfall" role="img" aria-label={`已确认收入${money(scope.confirmed,c)}，预计后续收入${money(scope.futureIncome,c)}，已投入${money(scope.investment,c)}，预计剩余投入${money(scope.remaining,c)}，预估利润${money(scope.balance,c)}`}>
      <span className="business-waterfall-continuous-zero" style={{top:`calc(38px + ${y(0)*1.9}px)`}}/>
      {columns.map((r,i)=><div className="business-waterfall-column" key={r.label}><div className="business-waterfall-plot"><strong className="business-waterfall-number" style={{top:r.from!==null&&r.to!==null?`calc(${Math.min(y(r.from),y(r.to))}% - 24px)`:'-24px'}}>{compact(r.amount)}</strong>
        {r.from===null||r.to===null?<div className="business-waterfall-unknown">未核定</div>:<><div className={`business-waterfall-bar ${r.kind}`} style={{top:`${Math.min(y(r.from),y(r.to))}%`,height:`${Math.abs(r.to-r.from)/span*100}%`}}/>{i<4&&<span className="business-waterfall-link" style={{top:`${y(r.to)}%`}}/>}</>}
      </div><span>{r.label}</span></div>)}
    </div>
    <div className="business-waterfall-legend"><span className="received">已确认</span><span className="unreceived">预计后续</span><span className="cost">已投入</span><span className="future">预计剩余</span><span className="balance">预估利润</span></div>
  </section>;
}
function ReceiptTimeline({scope}:{scope:Scope}) {
  const c=scope.business.currencyCode,timeline=receiptTimeline(scope);
  if(!timeline)return <p className="business-receipt-empty">收款计划未能读取</p>;
  const nodes=[...timeline.nodes.map(n=>({...n,key:n.date})),{key:'today',date:scope.asOfDate,amount:null,status:'today'}].sort((a,b)=>a.date.localeCompare(b.date)||(a.status==='today'?-1:1));
  return <><div className="business-receipt-plan-header"><h4>未收款时间线</h4><span>后续计划 <strong>{money(timeline.futureAmount,c)}</strong></span></div>
    <ol className="business-receipt-timeline" aria-label="逾期与后续收款计划">{nodes.map(n=><li key={n.key} className={n.status}><time>{n.status==='today'?'统计日':n.date}</time><i/>{n.amount!==null&&<><strong>{money(n.amount,c)}</strong><small>{n.status==='overdue'?'逾期未收':n.status==='due'?'统计日待收':'计划收款'}</small></>}</li>)}</ol>
    {timeline.nodes.length===0&&<p className="business-receipt-empty">当前没有已排期的未收款</p>}
    {timeline.undated>0&&<p className="business-scope-note">未排期收款 {money(timeline.undated,c)}</p>}
  </>;
}
export function OperatingReceipts({scope,details=false,openContracts}:{scope:Scope;details?:boolean;openContracts:()=>void;recordLink?:Link}) {
  const b=scope.business,c=b.currencyCode,chart=fundsComparison(b);
  const rows=[{key:'contract',label:'合同总额',amount:b.contractAmount,start:Math.min(chart.zero,chart.contractPosition),width:Math.abs(chart.contractPosition-chart.zero),share:b.contractAmount>0?100:null,overdueWidth:0},...chart.rows.filter(r=>r.key!=='outstanding')];
  return <section className="business-visual-panel business-forward-receipts"><header><h3>回款进展</h3>{!details&&<Button variant="link" onClick={openContracts}>查看明细</Button>}</header>
    <div className="business-funds-chart business-shared-funds-grid" role="img" aria-label={`合同总额${money(b.contractAmount,c)}；开票${money(b.invoicedAmount,c)}；已收${money(b.receivedAmount,c)}；未收${money(b.outstandingAmount,c)}`}>
      {rows.map(r=><div className="business-funds-row" key={r.key}><span className="business-funds-title">{r.label}</span><div className="business-funds-track"><span className={`business-funds-fill business-funds-${r.key}`} style={{left:`${r.start}%`,width:`${r.width}%`}}/><span className="business-contract-marker" style={{left:`${chart.contractPosition}%`}}/></div><strong>{money(r.amount,c)}</strong><small>{businessPercent(r.share)}</small></div>)}
    </div><ReceiptTimeline scope={scope}/>
  </section>;
}
function ProjectLink({scope,id,recordLink}:{scope:Scope;id:string|null;recordLink:Link}) {
 const p=scope.projects.find(p=>p.id===id),contract=scope.business.contracts.find(r=>r.projectId===id);
 return <>{id?recordLink({objectType:'Project',objectId:id,billTypeId:p?.billTypeId??contract?.projectBillTypeId??null,label:p?.label??contract?.projectName??contract?.projectCode??'项目'},true):'未关联项目'}</>;
}
export function OperatingReceiptDetails({scope,tab,recordLink}:{scope:Scope;tab:'plans'|'receipts';recordLink:Link}) {
 const b=scope.business,c=b.currencyCode;
 return <section className="business-visual-panel business-receipt-details"><header><h3>{tab==='plans'?'收款计划':'已收款单'}</h3><span>{tab==='plans'?'按计划日期查看未收款':'按实际日期查看到账'}</span></header>
 {tab==='plans'?<>{!scope.plansReady&&<p role="status">收款计划明细未能读取</p>}<div className="business-labor-table-scroll"><table><thead><tr><th>项目</th><th>合同</th><th>计划日期</th><th>计划未收</th><th>状态</th></tr></thead><tbody>{scope.events.filter(e=>e.kind==='receipt').slice().sort((a,b)=>(a.plannedFinish??'9999').localeCompare(b.plannedFinish??'9999')).map(e=><tr key={e.id}><td><ProjectLink scope={scope} id={e.projectId} recordLink={recordLink}/></td><td>{e.contractId?recordLink({objectType:'ArContract',objectId:e.contractId,billTypeId:b.contracts.find(r=>r.id===e.contractId)?.billTypeId??null,label:e.label},true):e.label}</td><td>{e.plannedFinish??'未排期'}</td><td className="business-money-cell">{money(e.amount,c)}</td><td><span className={`business-receipt-status ${e.plannedFinish&&e.plannedFinish<scope.asOfDate?'overdue':''}`}>{e.plannedFinish&&e.plannedFinish<scope.asOfDate?'逾期未收':'计划收款'}</span></td></tr>)}</tbody></table></div></>:
 <>{!scope.receiptsReady&&<p role="status">收款单明细未能读取</p>}<div className="business-labor-table-scroll"><table><thead><tr><th>项目</th><th>收款单</th><th>日期</th><th>已收金额</th><th>关联合同</th></tr></thead><tbody>{scope.receipts.slice().sort((a,b)=>(b.date??'').localeCompare(a.date??'')).map(r=>{const contract=b.contracts.find(x=>x.id===r.contractId);return <tr key={r.id}><td><ProjectLink scope={scope} id={contract?.projectId??r.projectId} recordLink={recordLink}/></td><td>{recordLink({objectType:'Receipt',objectId:r.documentId,billTypeId:r.billTypeId,label:r.code},true)}</td><td>{r.date??'未提供'}</td><td className="business-money-cell">{money(r.amount,c)}</td><td>{contract?recordLink({objectType:'ArContract',objectId:contract.id,billTypeId:contract.billTypeId,label:contract.name},true):'未关联合同'}</td></tr>;})}</tbody></table></div></>}
 </section>;
}
export function ProgressRing({label,rate,compact=false}:{label:string;rate:number|null;compact?:boolean}) {
 const fill=rate===null?0:Math.min(100,Math.max(0,rate));
 return <div className={`business-progress-circle ${compact?'compact':''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate===null?undefined:fill} aria-valuetext={rate===null?'未核定':businessPercent(rate)} style={{background:`conic-gradient(var(--business-accent, var(--chart-3)) ${fill}%, var(--muted) 0)`}}><strong>{rate===null?'—':businessPercent(rate)}</strong></div>;
}
function ProgressCircle({label,rate,children}:{label:string;rate:number|null;children:React.ReactNode}) {
 return <div className="business-progress-card"><ProgressRing label={label} rate={rate}/><div><h3>{label}</h3>{children}</div></div>;
}
export function TaskHours({label,actual,remaining}:{label:string;actual:number|null;remaining:number|null}) {
 const total=actual!==null&&remaining!==null?actual+remaining:null,rate=total!==null&&total>0&&actual!==null?actual/total*100:null;
 return <div className="business-task-hours"><ProgressRing compact label={label} rate={rate}/><div><span>已投 {actual===null?'未核定':`${actual} 小时`}</span><span>剩余 {remaining===null?'待估':`${remaining} 小时`}</span></div></div>;
}
export function OperatingProgress({scope}:{scope:Scope}) {
 return <section className="business-operating-progress"><ProgressCircle label="任务完成率" rate={scope.taskRate}><span>{scope.tasks.length?`${scope.completed} / ${scope.tasks.length} 项已完成`:'未编制任务'}</span></ProgressCircle><ProgressCircle label="工时投入进度" rate={scope.hourRate}><span>已投入 {scope.actualHours??'未核定'} 小时</span><span>预计剩余 {scope.remainingHours??'未核定'} 小时</span><ScopeNotice scope={scope}/></ProgressCircle></section>;
}
export function OperatingCosts({scope,detail,recordLink,insights,composition,openProjects}:{scope:Scope;detail:FinancialDetail;recordLink:Link;insights?:React.ReactNode;composition?:React.ReactNode;openProjects?:()=>void}) {
 const c=scope.business.currencyCode;
 const totalCost=scope.actualCost!==null&&scope.remaining!==null?scope.actualCost+scope.remaining:null;
 const costRate=totalCost!==null&&totalCost>0&&scope.actualCost!==null?scope.actualCost/totalCost*100:null;
 return <><section className="business-operating-stats business-labor-summary"><div><span>投入人员</span><strong>{scope.actualReady?scope.people.filter(p=>p.id!=='unassigned'&&p.actualHours>0).length:'未核定'} 人</strong></div>
 <div className="business-labor-summary-progress"><span>人工投入</span><div className="business-person-values"><div><span>已投入人工</span><strong>{money(scope.actualCost,c)}</strong></div><div><span>预计剩余人工</span><strong>{money(scope.remaining,c)}</strong></div></div><div className={`business-person-progress ${costRate===null?'unknown':''}`} role="progressbar" aria-label="人工金额投入进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={costRate??undefined} aria-valuetext={`已投入${money(scope.actualCost,c)}，预计剩余${money(scope.remaining,c)}${scope.missing.length?'，有项目剩余待估':''}`}><i style={{width:`${costRate??0}%`}}/></div>{scope.missing.length>0&&<ScopeNotice scope={scope}/>}</div>
 </section>
 {insights}<div className="business-cost-resource-grid"><section className="business-visual-panel"><header><h3>人员成本与工时</h3><span>已投 {scope.actualHours??'未核定'} 小时 · 剩余 {scope.remainingHours??'未核定'} 小时</span><ScopeNotice scope={scope}/>{openProjects&&<Button variant="link" onClick={openProjects}>查看任务资源安排</Button>}</header><div className="business-person-cards">{!scope.actualReady&&<p className="business-scope-note">实际人员成本明细未能读取，未来资源不代表已投入人员。</p>}{scope.people.map(p=>{const total=p.remainingCost===null?null:p.actualCost+p.remainingCost,rate=scope.actualReady&&total!==null&&total>0?p.actualCost/total*100:null;return <article className="business-person-card" key={p.id}><header><strong>{p.label}</strong><span>全周期 {money(!scope.actualReady||p.remainingCost===null?null:p.actualCost+p.remainingCost,c)}</span></header><div className={`business-person-progress ${rate===null?'unknown':''}`} role="progressbar" aria-label={`${p.label}人工成本投入`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate??undefined} aria-valuetext={`已投${money(scope.actualReady?p.actualCost:null,c)}，剩余${money(p.remainingCost,c)}`}><i style={{width:`${rate??0}%`}}/></div><div className="business-person-values"><div><span>已投 {scope.actualReady?p.actualHours:'未核定'} 小时</span><strong>{money(scope.actualReady?p.actualCost:null,c)}</strong></div><div><span>剩余 {p.remainingHours===null?'待估':`${p.remainingHours} 小时`}</span><strong>{money(p.remainingCost,c)}</strong></div></div></article>;})}</div></section>
 {composition}
 </div><section className="business-visual-panel"><header><h3>实际工时单</h3></header>{!scope.actualReady&&<p className="business-scope-note">实际工时单明细未能读取</p>}<div className="business-labor-table-scroll"><table><thead><tr><th>工时单</th><th>人员</th><th>日期</th><th>工时</th><th>实际成本</th></tr></thead><tbody>{scope.actual.map(r=><tr key={r.id}><td>{recordLink({objectType:'Timesheet',objectId:r.documentId,billTypeId:r.billTypeId,label:r.code},true)}</td><td>{r.personLabel}</td><td>{r.date}</td><td>{r.hours}</td><td>{money(r.cost,c)}</td></tr>)}</tbody></table></div></section>
 <section className="business-visual-panel"><header><h3>其他已投入</h3></header>{scope.projects.map(p=>{const x=p.currencies.find(r=>r.currencyCode===c);return <div className="business-other-investment" key={p.id}><strong>{p.label}</strong><span>报销 {detail.sources.reimburse?.status==='ready'?money(x?.reimburse??0,c):'未核定'}</span><span>企业报销 {detail.sources.corporate?.status==='ready'?money(x?.corporate??0,c):'未核定'}</span><span>应付 {detail.sources.payable?.status==='ready'?money(x?.payable??0,c):'未核定'}</span><span>分摊 {detail.sources.allocation?.status==='ready'?money(x?.allocation??0,c):'未核定'}</span></div>;})}</section></>;
}
