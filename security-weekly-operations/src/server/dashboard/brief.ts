import snapshot from './snapshot.json';
import { buildWeeklyEvidence } from './analysis.js';
import type { DashboardAccess } from '../../shared/dashboard.js';
import type { WeeklyEvidence } from '../../shared/analysis.js';
import { briefTopics, type BriefInput, type BriefSection, type BriefTopic, type WeeklyBrief } from '../../shared/brief.js';

const normal=(value:string|undefined)=>(value??'').replace(/-demo$/i,'').replace(/\s+/g,'');
const cell=(row:string[],index:number)=>row[index]??'未记录';
const number=(text:string|undefined)=>{const n=Number.parseFloat(text??'');return Number.isFinite(n)?n:null;};
const titles={staffing:'人员配置',certificates:'持证记录',age:'超龄情况'};

export function buildWeeklyBrief(input:BriefInput,access:DashboardAccess,data=snapshot):WeeklyBrief {
  if(!input||Object.keys(input).some(k=>!['scope','week','weekStart','project','topics','questions'].includes(k))
    ||!Array.isArray(input.topics)||!input.topics.length||input.topics.length>3
    ||new Set(input.topics).size!==input.topics.length||input.topics.some(t=>!briefTopics.includes(t))
    ||input.questions!==undefined&&(!Array.isArray(input.questions)||input.questions.length>3))throw new Error('请选择一到三个人员简报主题。');
  const evidence=new Map<BriefTopic,WeeklyEvidence>();
  for(const topic of input.topics){
    const query={scope:input.scope,week:input.week,project:input.project,section:topic};
    const first=buildWeeklyEvidence(query,access,[],data),all=[...first.rows];
    let offset=first.nextOffset;
    while(offset>=0){
      const page=buildWeeklyEvidence({...query,offset},access,[],data);
      all.push(...page.rows);offset=page.nextOffset;
    }
    if(all.length!==first.totalRows)throw new Error('简报明细未读完整，请重试。');
    evidence.set(topic,{...first,rows:all,nextOffset:-1});
  }
  const questions=(input.questions??[]).map(q=>{
    if(!q||Object.keys(q).some(k=>!['topic','project'].includes(k))||!input.topics.includes(q.topic)
      ||typeof q.project!=='string'||q.project.length>200)throw new Error('核查问题只接受主题和已读取的项目，不接受自由结论。');
    const e=evidence.get(q.topic)!;
    const projectColumn=e.columns.indexOf('项目');
    if(e.dataKind==='unavailable'||q.project&&(projectColumn<0||!e.rows.some(r=>normal(r[projectColumn])===normal(q.project))))throw new Error('核查问题中的项目不在本次已读取的范围内。');
    const row=q.project?e.rows.find(r=>normal(r[projectColumn])===normal(q.project)):undefined;
    const question=q.topic==='staffing'
      ?row&&cell(row,3)==='未记录'?'实配人数未记录，能否用排班和到岗记录补齐，确认实际情况？':'周配置清单与当前班次、借调和到岗记录能否对上，差额需要核对哪些记录？'
      :q.topic==='certificates'
        ?'哪些岗位有明确持证要求？名册中的持证记录、证书有效期和当前岗位能否逐一核对？'
        :'项目约定的年龄标准是否仍适用于当前岗位？名册与实际在岗情况是否一致？';
    return{topic:q.topic,project:normal(q.project),question};
  });
  const report:WeeklyBrief={type:'weekly-brief-v1',title:`${input.project||input.scope} · 人员经营简报`,scope:input.scope,week:input.week,project:input.project??'',sections:input.topics.map(t=>section(evidence.get(t)!,t)),questions};
  if(new TextEncoder().encode(JSON.stringify(report)).length>48000)throw new Error('简报内容过多，请缩小项目范围。');
  return report;
}

function section(e:WeeklyEvidence,topic:BriefTopic):BriefSection {
  const s:BriefSection={topic,title:titles[topic],source:e.source,period:e.period,status:e.dataKind==='unavailable'?'unavailable':'historical',headline:'没有可用明细',summary:'当前快照没有采集这一范围的数据。',boundary:'未采集不等于没有问题。',check:'请补充同一范围的原始记录后再判断。',metrics:[],columns:[],rows:[],totalRows:e.totalRows,selection:'',bars:[]};
  if(s.status==='unavailable')return s;
  if(!e.totalRows){s.summary='本次精确范围没有返回记录。';s.boundary='这不代表业务上不存在该事项，也不表示已经达标。';return s;}
  if(topic==='staffing'){
    const known=e.rows.filter(r=>cell(r,3)!=='未记录'),missing=e.rows.length-known.length;
    const gap=known.reduce((sum,r)=>sum+Number(cell(r,4)),0);
    s.headline=`${known.length} 个项目有实配记录，已知差额 ${gap} 人`;
    s.summary=`需核查清单共 ${e.totalRows} 个项目；${missing} 个项目的实配人数未记录，不能把它们算成已确认的人员缺口。`;
    s.metrics=[{label:'需核查项目',value:`${e.totalRows} 项`},{label:'已知配置差额',value:`${gap} 人`},{label:'实配未记录',value:`${missing} 项`}];
    s.boundary='差额来自周配置清单，不等于实际缺岗。该清单不包含全部在管项目，也不能与其他日期的名册直接拼成趋势。';
    s.check='逐项目核对合同应配、实际班次、借调及实配登记，确认是人员安排问题还是记录尚未更新。';
    s.bars=known.filter(r=>Number(cell(r,4))>0).slice(0,5).map(r=>({label:cell(r,1),value:Number(cell(r,4)),unit:'人'}));
    const selected=e.rows.slice(0,8),keep=e.scope==='全公司'?[0,1,2,3,4,5]:[1,2,3,4,5];
    s.columns=keep.map(i=>cell(e.columns,i));s.rows=selected.map(r=>keep.map(i=>cell(r,i)));
    s.selection=`按已知差额从大到小列出前 ${selected.length} 项；本次核对 ${e.totalRows} 项。`;
    const absent=e.rows.filter(r=>cell(r,3)==='未记录').map(r=>cell(r,1));
    if(absent.length)s.check+=` 实配未记录：${absent.join('、')}。`;
  }else if(topic==='certificates'){
    if(e.columns[0]==='部门'){
      s.headline=`已读取 ${e.totalRows} 个部门的持证汇总`;
      s.summary='公司视角保留部门持证率；逐项目核查需要进入有真实项目明细的部门。';
      s.columns=e.columns;s.rows=e.rows;s.selection=`展示全部 ${e.totalRows} 个部门。`;
      s.bars=e.rows.filter(r=>number(cell(r,2))!==null).slice(0,8).map(r=>({label:cell(r,0),value:number(cell(r,2))!,unit:'%'}));
    }else{
      const low=e.rows.filter(r=>number(cell(r,4))!==null&&number(cell(r,4))!<100).sort((a,b)=>number(a[4])!-number(b[4])!);
      const absent=e.rows.filter(r=>number(cell(r,4))===null),met=e.totalRows-low.length-absent.length;
      s.headline=`${low.length} 个项目的名册持证率低于 100%`;
      s.summary=`本次核对 ${e.totalRows} 个项目：${met} 项达到 100%，${absent.length} 项比例未记录或无有效分母。100% 是本页的筛查参考。`;
      s.metrics=[{label:'低于筛查参考',value:`${low.length} 项`},{label:'达到筛查参考',value:`${met} 项`},{label:'比例未记录',value:`${absent.length} 项`}];
      s.bars=[{label:'低于 100%',value:low.length,unit:'项'},{label:'达到 100%',value:met,unit:'项'},{label:'比例未记录',value:absent.length,unit:'项'}];
      s.columns=e.columns;s.rows=[...low,...absent].slice(0,8);s.selection=`优先列出持证率较低及比例未记录的 ${s.rows.length} 项；已核对全部 ${e.totalRows} 项。`;
    }
    s.boundary='名册未记为持证，不等于实际无证。未提供合同岗位要求，不能据此认定违约；持证人数也不代表可调剂人员。';
    s.check='核对具体岗位的持证要求、证书有效期和名册更新情况；统计人数为零时另查项目状态，不补成缺失人数。';
  }else{
    const project=e.columns[0]==='项目',selected=e.week==='current'?'本周人数':'上周人数';
    const column=e.columns.indexOf(selected),rows=[...e.rows].sort((a,b)=>Number(b[column])-Number(a[column]));
    const count=rows.reduce((sum,r)=>sum+Number(r[column]),0),affected=rows.filter(r=>Number(r[column])>0);
    s.headline=project?`${affected.length} 个项目涉及 ${count} 名超龄人员`:`所选周记录超龄 ${count} 人`;
    s.summary=project?'人数按各项目约定的年龄标准统计，先看人员集中在哪些项目。':'当前范围提供部门汇总，不能从中推出涉及多少个项目。';
    s.metrics=[{label:e.week==='current'?'本周人数':'上周人数',value:`${count} 人`},{label:'已读取清单',value:`${e.totalRows} ${project?'个项目':'个部门'}`}];
    s.bars=affected.slice(0,5).map(r=>({label:cell(r,0),value:Number(r[column]),unit:'人'}));
    s.columns=e.columns;s.rows=rows.slice(0,8);s.selection=`按所选周人数从多到少列出 ${s.rows.length} 项；本次读取 ${e.totalRows} 项。`;
    s.boundary='超龄沿用各项目标准，不是统一法定年龄，也不代表已发生履约事故。';
    s.check='结合项目合同年龄要求、当前岗位安排与名册核查；仅凭这份统计，不直接安排人员替换。';
  }
  return s;
}
