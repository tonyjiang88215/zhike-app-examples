import {reportHeadlineFigures,type OperatingReport,type ReportFigure,type ReportMiniCard,type ReportTable} from '../shared/operating-report.js';
import {formatReportProse} from '../shared/operating-report-prose.js';
import type {AnalysisRow} from '../shared/operating-analysis.js';
import {createHtmlReportDocument} from './zhike-open-api.js';

type Block=Record<string,unknown>;
type Section={title:string;role:'summary'|'analysis'|'decision'|'sources';blocks:Block[]};
const fmt=(n:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(n);
const monetary=(unit:string)=>!['%','个','条'].includes(unit);
export function reportMetric(f:ReportFigure){
 const n=f.value??f.knownSubtotal,money=monetary(f.unit);
 return {label:f.value===undefined&&n!==undefined?`${f.label}（已知小计）`:f.label,value:n===undefined?'未提供':fmt(money?n/10000:n),unit:money?`万元 · ${f.unit}`:f.unit,coverage:`${f.knownCount}项已知 · ${f.missingCount}项缺失`};
}
// 报告正文可以富排版；封面与消息摘要使用纯文字，不能把标记暴露给读者。
const plain=(text:string)=>text.replace(/\*\*([^*]+)\*\*/g,'$1').replace(/^\s*(?:[-*] |\d{1,3}[.)] |> )/gm,'').replace(/\n+/g,' ');
const excerpt=(text:string)=>{const value=plain(text).trim();if(value.length<=180)return value;const cut=value.slice(0,180),end=Math.max(cut.lastIndexOf('。'),cut.lastIndexOf('；'));return end>=80?cut.slice(0,end+1):`${cut.slice(0,177)}…`;};
const brief=(title:string,body:string,sourceRefs:string[]=[],briefKind='context'):Block=>({type:'brief',briefKind:briefKind==='insight'?'context':briefKind,title,body:briefKind==='context'||briefKind==='caveat'?body:formatReportProse(body,briefKind==='summary'?'overview':'analysis'),sourceRefs});
const quote=(text:string)=>`> ${text.split('\n').filter(line=>line.trim()).join('\n> ')}`;
const readableSource=(text:string)=>text.replace(/@\[([^\]]+)\]\((?:account|contact|opportunity):[^)]+\)/g,'$1');
const chunks=(text:string,size=1800)=>Array.from({length:Math.ceil(text.length/size)},(_,i)=>text.slice(i*size,(i+1)*size));
function tableData(table:ReportTable):Block|undefined{
 const section=table.id.slice(6),money=(v:number|undefined)=>v===undefined?null:Math.round(v/10000*100)/100;
 let columns:string[],row:(r:AnalysisRow)=>(string|number|null)[];
 if(section==='profit'){columns=['项目','客户','入账收入','入账成本','报表毛利'];row=r=>[r.name,r.accountName??(r.accountId?'客户名称未提供':'未关联客户'),money(r.income),money(r.cost),money(r.grossProfit)];}
 else if(section==='receivables'){columns=['客户','收款计划逾期','口径与日期'];row=r=>[r.name,money(r.value),r.note??'未提供'];}
 else if(section==='delivery'){columns=['项目','ERP进度','原计划结束','报表毛利','报表收款'];row=r=>[r.name,r.progressRate===undefined?'未知':`${fmt(r.progressRate*100)}%`,r.plannedFinish??'未提供',money(r.grossProfit),money(r.received)];}
 else{columns=['商机','客户','当前阶段与节点','预计成交日期'];row=r=>[r.name,r.accountName??'未提供',r.note??'未提供',r.expectedCloseDate??'未提供'];}
 if(!table.rows.length)return;
 let selected=table.rows,selection='展示本次全部获权明细';
 if(table.rows.length>10){
  if(section==='profit'){
   const known=table.rows.filter(r=>r.grossProfit!==undefined).sort((a,b)=>Math.abs(b.grossProfit!)-Math.abs(a.grossProfit!)),missing=table.rows.filter(r=>r.grossProfit===undefined);
   selected=[...known.slice(0,8),...missing.slice(0,1)];selection=`按报表毛利绝对值列示前${Math.min(8,known.length)}项${missing.length?'，另列1项缺数示例':''}；${missing.length}项毛利缺失，不进入贡献排名`;
  }else{selected=table.rows.slice(0,8);selection='按本次查询顺序列示前8项，不视为完整客户/项目范围或经营优先级排名';}
 }
 // 阅读用的关键明细与完整计算分开，保留样本选择口径，不铺满整页原始清单。
 return {type:'dataset',dataIntent:'table',title:table.title,description:`${section==='pipeline'?'不汇总未知币种商机金额':`金额：万元 · ${table.unit}`}；展示${selected.length}/${table.rows.length}项；${selection}。空值表示未提供，不按零处理。${table.notes.join('；')}`.slice(0,2000),columns,rows:selected.map(row)};
}

function opportunityEvidence(text:string){
 try{
  const raw:unknown=JSON.parse(text);if(!raw||typeof raw!=='object'||Array.isArray(raw))return text;
  const r=raw as Record<string,unknown>,context=r.businessContext&&typeof r.businessContext==='object'&&!Array.isArray(r.businessContext)?r.businessContext as Record<string,unknown>:{};
  const entries:[string,unknown][]=[['商机',r.name],['当前阶段',r.stage],['记录金额（币种未提供，不汇总）',r.amount],['预计成交日期（非客户承诺）',r.closeDate],['记录描述',r.description],['需求',context.requirement],['项目背景',context.background],['相关人',context.stakeholders],['决策过程',context.decisionProcess],['下一节点',context.nextAction],['节点日期',context.nextDate]];
  return entries.filter(([,v])=>typeof v==='string'||typeof v==='number').map(([label,v])=>`${label}：${v}`).join('\n')||text;
 }catch{return text;}
}

/** 平台负责生成HTML与图表；此处只把已核验的正文、计算结果和来源转为语义内容。 */
export function compileOperatingDocument(report:OperatingReport){
 const p=report.packet,used=new Set([...report.basisIds,...report.judgments.flatMap(j=>j.basisIds),...report.sections.flatMap(s=>s.basisIds),...report.decisions.flatMap(d=>d.basisIds)]);
 const basis=[...p.figures.map(f=>({id:f.id,label:`${f.label}；${f.formula}`})),...Object.values(p.tables).map(t=>({id:t.id,label:`${t.title}；${t.rows.length}项；${t.notes.join('；')}`})),...report.diagnosis.findings.map(f=>({id:`finding:${f.candidateId}`,label:`核实：${f.name}；${f.verdict}`})),...(report.research??[]).map(r=>({id:r.id,label:`${r.title}；${r.observedAt??'读取时间未提供'}；主体${r.subjectObject??''}:${r.subjectId??''}`}))].filter(s=>used.has(s.id));
 const sources=basis.map((s,i)=>({sourceId:`s${i+1}`,label:s.label.split('；')[0]!.slice(0,100),kind:'crm'})),refs=(ids:string[])=>ids.flatMap(id=>{const i=basis.findIndex(b=>b.id===id);return i<0?[]:[`s${i+1}`];});
 const metrics=reportHeadlineFigures(p);
 const sections:Section[]=[{title:'核心判断',role:'summary',blocks:[
  brief('本次经营判断',report.summary,refs(report.basisIds),'summary'),
  ...(metrics.length?[{type:'metrics',items:metrics.map(f=>{const v=reportMetric(f);return {label:v.label,value:v.value,unit:v.unit,sourceRefs:refs([f.id])};})}]:[]),
  ...report.judgments.map(j=>brief(j.label,j.analysis,refs(j.basisIds),'insight')),
 ]}];
 for(const section of report.sections){
  const blocks:Block[]=[];
  for(const b of section.blocks){
   if(b.kind==='paragraph'||b.kind==='callout')blocks.push(brief(b.kind==='callout'?b.title:'分析',b.text,refs(section.basisIds),b.kind==='callout'?'insight':'narrative'));
   else if(b.kind==='chart'){
    const c=p.charts.find(c=>`chart:${c.id}`===b.refId);if(!c)throw new Error('report_chart_missing');
    // 未知不绘为0；仅已知数据进入图，caption说明源覆盖。
    const pairs=c.labels.map((label,i)=>({label,value:c.values[i]})).filter((v):v is {label:string;value:number}=>typeof v.value==='number');
    if(pairs.length)blocks.push({type:'dataset',dataIntent:'compare',title:c.title,description:`单位：${monetary(c.unit)?`万元 · ${c.unit}`:c.unit}；${c.caption}`,sourceRefs:refs(section.basisIds),categories:pairs.map(v=>v.label),series:[{name:c.title,unit:monetary(c.unit)?`万元 · ${c.unit}`:c.unit,values:pairs.map(v=>monetary(c.unit)?v.value/10000:v.value)}]});
   }else{
    if(b.refId==='table:calculations')continue;
    const t=Object.values(p.tables).find(t=>t.id===b.refId),block=t?tableData(t):undefined;if(block)blocks.push({...block,sourceRefs:refs(section.basisIds)});
   }
  }
  sections.push({title:section.title,role:'analysis',blocks});
 }
 const decisions=report.decisions.flatMap(d=>[brief(d.issue,d.review,refs(d.basisIds),'insight'),...d.options.flatMap((o,i)=>chunks(`- **适用条件**：${o.condition}\n- **经营选择**：${o.choice}\n- **复核证据**：${o.evidence}`).map(part=>brief(`处理分支 ${i+1}`,part,refs(d.basisIds),'narrative')))]);
 for(let i=0;i<decisions.length;i+=12)sections.push({title:i?'决策建议（续）':'决策建议',role:'decision',blocks:decisions.slice(i,i+12)});
 const evidence:Block[]=[];
 for(const f of report.diagnosis.findings){
  const verdict={supported:'已有原文支持，仍受本次主体及来源范围限制',refuted:'已有相反证据',unresolved:'尚未证实，不作为确定事实或业务原因'}[f.verdict];
  // 正文承载经营论证，依据附录只保留问题、证据状态和原文，避免把内部调查草稿当事实发布。
  const body=`**核实问题**：${f.question}\n\n**评估结果**：${verdict}\n\n${[...f.quotes,...f.counterQuotes].map(q=>`${report.diagnosis.sources.find(s=>s.id===q.sourceId)?.label??q.sourceId}\n\n${quote(q.quote)}`).join('\n\n')}`;
  for(const part of chunks(body))evidence.push(brief(`核查记录 · ${f.name}`,part,refs([`finding:${f.candidateId}`])));
 }
 for(const r of report.research??[]){
  if(!used.has(r.id))continue;
  const items=r.kind==='data'?r.items.filter(i=>i.kind==='calculation'):r.items;
  const body=[`读取时间：${r.observedAt??report.createdAt}；可用性：${r.availability??'ready'}`, ...r.notes,...items.map(i=>`${i.title}${i.date?` · ${i.date}`:''}\n${i.kind==='opportunity-record'?opportunityEvidence(i.text):i.kind.startsWith('original:')?quote(readableSource(i.text)):i.text}${i.recordId?`\n记录：${i.objectSlug??''}:${i.recordId}`:''}`)].join('\n\n');
  for(const part of chunks(body))evidence.push(brief(r.title.slice(0,200),part,refs([r.id])));
 }
 // 大量原文不挤入消息；超过平台文档上限明确失败，保留检查点供收敛引用，不截断分析。
 for(let i=0;i<evidence.length;i+=12)sections.push({title:i?'调查依据（续）':'调查依据与业务原文',role:'sources',blocks:evidence.slice(i,i+12)});
 sections.push({title:'数据口径与判断边界',role:'sources',blocks:[
  brief('范围与数据时间',`范围：${p.scope}；项目${p.projectCount}个。观察日${p.asOfDate}；项目报表读取于${p.capturedAt??'未提供'}。报告生成于${report.createdAt}，历史报告不代表当前状态。`),
  ...chunks(p.notes.join('\n')||'仅基于本次获权范围，不补零、不推断未读事实。').map(t=>brief('口径说明',t,[],'caveat')),
  {type:'dataset',title:'指标计算与数据覆盖',dataIntent:'table',columns:['指标','结果','单位','覆盖','计算口径'],rows:p.figures.map(f=>{const m=reportMetric(f);return [m.label,m.value,m.unit,m.coverage,f.formula];})},
 ]});
 if(sections.length>12)throw new Error('report_document_too_large_narrow_citations');
 return {requestKey:report.reportId,title:plain(report.headline),summary:excerpt(report.summary),reportKind:'operational_review',sources,sections};
}
export async function publishOperatingDocument(report:OperatingReport,requestKey?:string):Promise<ReportMiniCard>{
 const document=compileOperatingDocument(report);if(requestKey)document.requestKey=requestKey;const saved=await createHtmlReportDocument(document);
 if(!saved||typeof saved.artifactId!=='string'||!/^[A-Za-z0-9]{26}$/.test(saved.artifactId)||typeof saved.title!=='string'||!saved.title.trim()||typeof saved.summary!=='string'||!saved.summary.trim())throw new Error('report_artifact_response_invalid');
 return {type:'operating-report-artifact-v1',phase:'complete',reportId:report.reportId,artifactId:saved.artifactId,title:saved.title,summary:saved.summary,scope:report.packet.scope,asOfDate:report.packet.asOfDate,createdAt:report.createdAt,projectCount:report.packet.projectCount,metrics:reportHeadlineFigures(report.packet).map(reportMetric),sectionCount:report.sections.length};
}
