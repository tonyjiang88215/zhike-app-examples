import React from 'react';
import {NativeDOM} from '@77-zhike/app-sdk/ui';
import {Button,Icon} from '../../native-ui.js';
import type {OperatingReportEntry} from './OperatingReportWorkspace.js';
import baseStyles from './manager-base.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import styles from './operating-report-workspace.css?inline';

export type ReportActivity={key:string;label:string;phase:'started'|'succeeded'|'failed'|'cancelled'|'revision'};
export const reportActivityLabels:Record<string,string>={
 'prepare-operating-report':'读取经营结构',
 'drill-report-data':'下钻经营明细',
 'focus-report-topic':'确定重点核实问题',
 'read-report-evidence':'查阅企企实单依据',
 'assess-report-topic':'核对支持与相反证据',
 'write-report-section':'编写深入分析章节',
 'write-report-analysis':'整理核心判断与决策建议',
 'render-report-chart':'核对分析图表',
 'render-report-table':'整理分析明细',
 'render-operating-report':'复核报告完整性',
};
function topics(entry:OperatingReportEntry){
 if(entry.kind==='project')return [
  {label:'收益与投入',question:'项目收益主要来自哪里，后续投入应如何安排？'},
  {label:'交付与变更',question:'哪些里程碑或变更需要优先核实？'},
  {label:'收款与结算',question:'结算取决于哪些交付成果与收款节点？'},
 ];
 if(entry.kind==='portfolio')return [
  {label:'盈利与亏损',question:'哪些项目决定整体收益，亏损集中在哪里？'},
  {label:'交付与资源',question:'哪些项目的执行偏差需要调整资源投入？'},
  {label:'收款与结算',question:'哪些项目应优先推进交付确认与结算？'},
 ];
 if(entry.kind==='customer')return [
  {label:'盈利与贡献',question:'这个客户的哪些项目贡献收益，哪些正在拖累利润？'},
  {label:'合同与回款',question:'这个客户的哪些应收合同与收款计划节点需要优先跟进？'},
  {label:'交付与投入',question:'关联项目的交付进度与资源投入有哪些风险点？'},
 ];
 return [
  {label:'盈利与贡献',question:'哪些客户和项目贡献主要毛利，哪些正在拖累收益？'},
  {label:'回款与逾期',question:'收款计划逾期集中在哪些客户与合同，是否已有近期收款？'},
  {label:'交付与投入',question:'哪些超过原计划的项目需要优先协同交付与结算？'},
 ];
}
export function ReportIntroduction({entry,canSend,onGenerate,onPrompt}:{entry:OperatingReportEntry;canSend:boolean;onGenerate():void;onPrompt(text:string):void}){
 const title=entry.kind==='project'?'项目经营分析':entry.kind==='portfolio'?'项目组合经营分析':entry.kind==='customer'?'客户经营分析':'全局经营分析';
 return <NativeDOM label="报告分析准备" styles={baseStyles+hoverStyles+styles}>
  <section className="ors-intro">
   <div className="ors-document-icon"><Icon name="file-chart-column"/></div>
   <h2>{title}</h2>
   <p className="ors-intro-description">{entry.kind==='project'||entry.kind==='portfolio'?'联看项目收益、交付、资源投入与收款，核对关键项目的执行依据。':'联看客户项目收益、应收合同回款与交付投入，核对企企实单依据。'}</p>
   <Button disabled={!canSend} onClick={onGenerate}><Icon name="file-chart-column"/>生成经营分析报告<Icon name="arrow-right"/></Button>
   <div className="ors-topic-list"><p>也可选择关注问题，在输入区补充后发送</p>{topics(entry).map(topic=><Button key={topic.label} variant="ghost" disabled={!canSend} onClick={()=>onPrompt(topic.question)}><span className="ors-topic-label">{topic.label}</span><span className="ors-topic-question">{topic.question}</span><Icon name="arrow-up-right"/></Button>)}</div>
   <p className="ors-intro-footnote">报告包含核心判断、深入分析、决策建议与可回查依据。</p>
  </section>
 </NativeDOM>;
}
export function ReportProgress({status,activities,stopping}:{status:string;activities:ReportActivity[];stopping:boolean}){
 return <NativeDOM label="报告生成状态" styles={baseStyles+styles}>
  <section className="ors-progress">
   <div className="ors-progress-heading"><span className="ors-working-icon" aria-hidden="true"><Icon name="loader-circle"/></span><div><h2>{stopping?'正在停止本轮分析':'正在分析经营数据'}</h2><p role="status">{stopping?'保留本轮已返回的对话记录。':status||'正在恢复本轮分析状态'}</p></div></div>
   {!!activities.length&&<ul className="ors-activity-list" aria-label="本轮最近分析记录">{activities.map(item=><li key={item.key} data-phase={item.phase}><Icon name={item.phase==='succeeded'?'check':item.phase==='started'?'loader-circle':'circle-alert'}/><span>{item.label}</span><small>{item.phase==='succeeded'?'已返回':item.phase==='started'?'进行中':item.phase==='revision'?'需补充':item.phase==='cancelled'?'已停止':'未完成'}</small></li>)}</ul>}
   <p className="ors-progress-note">完整报告保存后将在这里显示，可从下方输入区停止分析。</p>
  </section>
 </NativeDOM>;
}
export function ReportFollowups({canSend,onPrompt}:{canSend:boolean;onPrompt(text:string):void}){
 return <NativeDOM label="报告追问建议" styles={baseStyles+hoverStyles+styles}><div className="ors-followups"><span>继续追问</span><Button variant="outline" disabled={!canSend} onClick={()=>onPrompt('报告中哪些判断最需要补充证据？请结合具体客户或项目说明。')}>哪些判断需要补充证据？<Icon name="arrow-up-right"/></Button><Button variant="outline" disabled={!canSend} onClick={()=>onPrompt('基于这份报告，整理经营会议最值得讨论的三项决策，说明选择和复核依据。')}>整理经营会议决策议题<Icon name="arrow-up-right"/></Button></div></NativeDOM>;
}
