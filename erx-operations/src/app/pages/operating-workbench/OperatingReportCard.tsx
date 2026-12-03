import React,{useState} from 'react';
import {NativeDOM,type ToolResultView} from '@77-zhike/app-sdk/ui';
import {openArtifact} from '@77-zhike/app-sdk/client';
import {Button,Icon} from '../../native-ui.js';
import {isReportMiniCard,type ReportMiniCard} from '../../../shared/operating-report.js';
import baseStyles from './manager-base.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import styles from './operating-report.css?inline';

export function OperatingReportCard({report}:{report:ReportMiniCard}){
 const [opening,setOpening]=useState(false),[error,setError]=useState('');
 const open=async()=>{setOpening(true);setError('');try{await openArtifact({artifactId:report.artifactId});}catch{setError('报告暂时无法打开，请重试；若权限已变更，请联系管理员。');}finally{setOpening(false);}};
 return <NativeDOM label="经营分析报告卡片" styles={baseStyles+hoverStyles+styles}><article className="or-card">
  <div className="or-card-meta"><span><Icon name="file-chart-column"/>经营分析报告<span className="or-card-saved"><Icon name="check"/>已保存</span></span><span>{report.asOfDate}</span></div>
  <h2>{report.title}</h2><p className="or-card-summary">{report.summary}</p>
  {!!report.metrics.length&&<div className="or-card-metrics">{report.metrics.map(m=><div key={m.label}><span>{m.label}</span><strong>{m.value}<small>{m.unit}</small></strong><span>{m.coverage}</span></div>)}</div>}
  <footer><span>{report.scope} · {report.projectCount}个项目 · {report.sectionCount}个分析主题</span><Button disabled={opening} onClick={()=>{void open();}}>{opening?'正在打开':'打开完整报告'}<Icon name="arrow-up-right"/></Button></footer>
  {error&&<p className="or-card-error" role="alert">{error}</p>}
 </article></NativeDOM>;
}
export function ReportCardResult({result}:ToolResultView){
 if(isReportMiniCard(result))return <OperatingReportCard report={result}/>;
 if(result&&typeof result==='object'&&!Array.isArray(result)&&result.type==='operating-report-v1'&&result.phase==='complete')return <NativeDOM label="历史报告提示" styles={styles}><p className="or-card-error">这份历史结果没有独立报告产物，不能作为经营分析报告使用。请基于当前数据重新分析。</p></NativeDOM>;
 return null;
}
