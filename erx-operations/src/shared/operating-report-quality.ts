import type {OperatingReport,ReportNarrative} from './operating-report.js';

export type ReportRevisionIssue={path:string;code:string;requirement:string};
export type ReportRevision={type:'operating-report-v1';phase:'revision_required';reportId:string;issues:ReportRevisionIssue[];nextAction:string};
const placeholder=/^(?:headline|summary|label|analysis|title|para(?:graph)?|text|content|condition|choice|evidence|review|issue|todo|tbd|lorem\s+ipsum|占位(?:文字|内容)?|待补充|示例文本)[\s_\d.。…-]*$/i;
const compact=(value:string)=>value.replace(/[\s\p{P}\p{S}]/gu,'');

/** 只拦截可确定的不合格草稿；长度是完整性下限，不代表经营推理已被机器证实。 */
export function reportNarrativeIssues(report:ReportNarrative):ReportRevisionIssue[]{
 const issues:ReportRevisionIssue[]=[];
 const check=(value:string,path:string,min:number,requirement:string)=>{
  if(placeholder.test(value.trim()))issues.push({path,code:'placeholder',requirement:'删除字段名、占位文字，写入本次真实数据支持的完整分析。'+requirement});
  else if(compact(value).length<min)issues.push({path,code:'analysis_incomplete',requirement});
 };
 check(report.headline,'headline',12,'用具体经营矛盾说明本次评审优先级。');
 check(report.summary,'summary',60,'概括关键规模、主要对象、经营影响及判断边界，不能只写一句通用结论。');
 report.judgments.forEach((j,i)=>{check(j.label,`judgments[${i}].label`,2,'写明此判断针对的经营事项。');check(j.analysis,`judgments[${i}].analysis`,60,'展开本次具体事实、为何重要以及对管理选择的影响；不能只复述一个指标。');});
 const paragraphs=new Map<string,string>();
 report.sections.forEach((s,i)=>{
  check(s.title,`sections[${i}].title`,10,'写成有具体经营含义的判断句。');
  let length=0;
  s.blocks.forEach((b,j)=>{
   if(b.kind!=='paragraph'&&b.kind!=='callout')return;
   const path=`sections[${i}].blocks[${j}].text`,normalized=compact(b.text);length+=normalized.length;
   check(b.text,path,b.kind==='paragraph'?32:20,'围绕本节对象展开实际证据、比较关系、解释边界或条件成立后的经营选择。');
   if(b.kind==='callout')check(b.title,`sections[${i}].blocks[${j}].title`,2,'写明这段分析影响的决定。');
   if(b.kind==='paragraph'){
    const previous=paragraphs.get(normalized);
    if(previous)issues.push({path,code:'repeated_analysis',requirement:`与${previous}重复。依据本主题的实际数据、对象及已读业务条件分别论证，不能四章复制同一组通用句。`});
    else paragraphs.set(normalized,path);
   }
  });
  if(length<160)issues.push({path:`sections[${i}].blocks`,code:'section_incomplete',requirement:'本节尚未展开论证。至少说明已知规模与结构、具体对象的业务条件、对经营选择的影响及仍缺什么证据；可用两个充分展开的段落完成，不靠堆图表补内容。'});
 });
 report.decisions.forEach((d,i)=>{
  check(d.issue,`decisions[${i}].issue`,4,'指出需要管理者评审的具体经营议题。');
  check(d.review,`decisions[${i}].review`,20,'明确先核对哪个对象的什么条件，以及该条件会改变什么决定。');
  d.options.forEach((o,j)=>{
   const path=`decisions[${i}].options[${j}]`;
   check(o.condition,path+'.condition',6,'明确可被证据确认或否定的业务条件。');
   check(o.choice,path+'.choice',15,'说明该条件成立时针对具体事项采取的选择，不能只写加强跟进。');
   check(o.evidence,path+'.evidence',10,'写明哪些实际后续记录能证明完成或需要修正判断。');
  });
 });
 return issues;
}

/** 历史结果也应用同一交付下限，不能因为过去标记complete就继续展示占位报告。 */
export function isDeliveredOperatingReport(raw:unknown):raw is OperatingReport{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
 const r=raw as OperatingReport;
 try{return r.type==='operating-report-v1'&&r.phase==='complete'&&typeof r.reportId==='string'&&!!r.packet&&!!r.diagnosis&&r.judgments.length>0&&r.sections.length>0&&r.decisions.length>0&&reportNarrativeIssues(r).length===0;}catch{return false;}
}
