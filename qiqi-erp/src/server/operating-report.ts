import {getCurrentUser,getWorkspaceConnection,kv} from '@77-zhike/app-sdk/server';
import {readOperatingEconomics} from './operating-economics-cache.js';
import {analyzeOperating,createOperatingReadContext} from './operating-analyst.js';
import {investigateOperating} from './operating-investigation.js';
import {parseOperatingQuery,type OperatingAnalysis,type OperatingQuery} from '../shared/operating-analysis.js';
import type {DiagnosisInput,DiagnosisResult} from '../shared/operating-diagnosis.js';
import {buildReportPacket,parseReportNarrative,reportInput,reportSectionKeys,requiredReportSections,type ReportProfile,type OperatingReport,type ReportMiniCard,type ReportNarrative,type ReportBlock,type ReportPacket,type ReportSectionKey,type ReportChartResult,type ReportTableResult} from '../shared/operating-report.js';

import {parseDataDrill,parseBusinessDrill,drillReportData,readReportBusiness,type ResearchRead,type DataDrill,type BusinessDrill} from './operating-report-research.js';
import {reportNarrativeIssues,type ReportRevision,type ReportRevisionIssue} from '../shared/operating-report-quality.js';
import {publishOperatingDocument} from './operating-report-document.js';

type State={version:1;packet:ReportPacket;diagnosis:DiagnosisResult;query:OperatingQuery;renderedVisuals?:string[];research?:ResearchRead[];draft?:Partial<ReportNarrative>};
async function digest(value:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function owner(){const c=getWorkspaceConnection();return digest(JSON.stringify([getCurrentUser().workspaceMemberId,c.id,c.generation]));}
const key=(who:string,id:string)=>`operating-report:${who}:${id}`;
async function save(state:State,who:string){
 const reportId=crypto.randomUUID(),value=JSON.stringify(state),bytes=new TextEncoder().encode(value);if(bytes.length>512000)throw new Error('report_scope_too_large_narrow_scope');
 const parts:string[]=[],decoder=new TextDecoder('utf-8',{fatal:true});
 for(let start=0;start<bytes.length;){let end=Math.min(start+60*1024,bytes.length);while(end<bytes.length&&(bytes[end]!&0xc0)===0x80)end--;parts.push(decoder.decode(bytes.subarray(start,end)));start=end;}
 // 复用既有缓存的UTF8分片约束；只保存一小时的不可变调查状态，manifest最后写入。
 await Promise.all(parts.map((part,i)=>kv.set(`${key(who,reportId)}:${i}`,part,{ttlInSeconds:3600})));
 await kv.set(key(who,reportId),JSON.stringify({version:1,parts:parts.length,digest:await digest(value)}),{ttlInSeconds:3600});return reportId;
}
async function load(raw:unknown,keys:readonly string[]){
 const input=reportInput(raw,['reportId',...keys]);if(typeof input.reportId!=='string'||!/^[a-f0-9-]{36}$/.test(input.reportId))throw new Error('report_id_invalid');
 const who=await owner(),base=key(who,input.reportId),value=await kv.get(base);if(!value)throw new Error('report_unavailable');
 const manifest=JSON.parse(value) as {version:number;parts:number;digest:string};if(manifest.version!==1||!Number.isInteger(manifest.parts)||manifest.parts<1||manifest.parts>9||!/^[a-f0-9]{64}$/.test(manifest.digest))throw new Error('report_unavailable');
 const parts=await Promise.all(Array.from({length:manifest.parts},(_,i)=>kv.get(`${base}:${i}`)));if(parts.some(p=>p===null))throw new Error('report_unavailable');const json=parts.join('');if(await digest(json)!==manifest.digest)throw new Error('report_unavailable');
 const state=JSON.parse(json) as State;if(state.version!==1||state.diagnosis.phase==='complete')throw new Error('report_unavailable');return {input,state,who};
}
function researchNextAction(state:State,reportId:string):string|undefined{
 const reads=state.research??[],packet=state.packet;
 const plans:DataDrill[]=[];
 for(const section of requiredReportSections(packet)){
  const table=packet.tables[section];if(!table.available||!table.rows.length)continue;
  const cohorts:DataDrill['cohort'][]=section==='profit'&&table.rows.some(r=>typeof r.value==='number'&&r.value!==0)?['positive','loss']:['all'];
  for(const cohort of cohorts)plans.push({section,cohort,offset:0});
 }
 const pending=plans.find(p=>!reads.some(r=>'cohort' in r.query&&r.query.section===p.section&&r.query.cohort===p.cohort&&!r.query.accountId&&!r.query.objectId));
 if(pending)return `先完成有价值的数值下钻，再选择重点调查。直接调用drill-report-data：${JSON.stringify({reportId,...pending})}。summary覆盖完整筛选集，利用返回的真实ID继续查客户和商机；不要用预览代替下钻。`;
 if(reads.some(r=>r.result.failureCode==='execution_mode_not_supported'))return;
 const last=reads.find(r=>'objectSlug' in r.query&&r.query.section==='facts'&&r.result.items.some(i=>i.evidenceRefs?.length)&&!reads.some(e=>'objectSlug' in e.query&&e.query.section==='evidence'&&e.query.objectSlug===r.result.subjectObject&&e.query.recordId===r.result.subjectId));
 if(last&&'objectSlug' in last.query){
  const evidenceRefs=[...new Set(last.result.items.flatMap(item=>item.evidenceRefs??[]))].slice(0,1);
  if(evidenceRefs.length)return `业务事实只用于定位，先回查本主体的原始依据。直接调用read-report-business：${JSON.stringify({reportId,section:'evidence',objectSlug:last.query.objectSlug,recordId:last.query.recordId,evidenceRefs,purpose:'核对关键业务条件的原话、发生时间及是否已经完成或改约',check:'support'})}。若另有较晚事实或相反事项，用其本主体引用继续核对，不能只用摘要解释数字。`;
 }
 if(packet.projectId)return;
 const important=[...packet.tables.profit.rows.filter(r=>r.value!==undefined).sort((a,b)=>Math.abs(b.value??0)-Math.abs(a.value??0)).slice(0,2),...packet.tables.receivables.rows.slice(0,1)];
 const accountIds=[...new Set([...(packet.accountId?[packet.accountId]:[]),...important.flatMap(r=>r.accountId?[r.accountId]:r.kind==='customer'?[r.id]:[])])];
 const subjects=[...accountIds.map(recordId=>({objectSlug:'accounts' as const,recordId})),...packet.tables.pipeline.rows.slice(0,1).map(r=>({objectSlug:'opportunities' as const,recordId:r.id}))];
 const subject=subjects.find(s=>!reads.some(r=>'objectSlug' in r.query&&r.query.section==='facts'&&r.query.objectSlug===s.objectSlug&&r.query.recordId===s.recordId));
 if(subject)return `数值影响已定位，下一步查改变经营选择的实际业务条件。直接调用read-report-business：${JSON.stringify({reportId,...subject,section:'facts',purpose:'核对重大贡献、亏损、结算或合作对象的业务条件及较晚变化',check:'context'})}。事实摘要只定位；有evidenceRefs时继续查同主体原文和后续反证。`;
 const deal=subjects.find(s=>s.objectSlug==='opportunities'&&!reads.some(r=>'objectSlug' in r.query&&r.query.section==='opportunity'&&r.query.recordId===s.recordId));
 if(deal)return `核对后续合作的原始业务字段，区分录入背景与客户确认。直接调用read-report-business：${JSON.stringify({reportId,...deal,section:'opportunity',purpose:'核对需求边界、决策过程与下一节点，和业务事实及原文交叉比较',check:'context'})}。`;
}
function progress(state:State,reportId:string,includePacket=false){
 const d=state.diagnosis,c=d.candidates.find(c=>c.id===d.currentCandidateId),refs=d.sources.flatMap(s=>s.evidenceRefs??[]),original=d.sources.find(s=>s.original&&(s.objectSlug==='notes'||s.objectSlug==='activities')&&s.recordId);
 let nextAction=d.phase==='scanned'?'从候选选择1—3个会改变管理决策的重点，focus-report-topic；sources为空是尚未读取原文，不表示业务没有记录。':d.phase==='reviewed'?'可继续选择另一个重点；已有关键调查即render-operating-report，不反复扫描。':'read-report-evidence：按问题选取客户facts或项目execution/changes/timesheets/finance。sources为空是尚未查原文，不是错误。';
 if(d.phase==='focused'&&c){const section=c.kind==='customer'?'facts':c.theme==='loss'?'finance':'execution';nextAction=`下一步直接调用read-report-evidence：${JSON.stringify({reportId,section,check:'context',purpose:c.kind==='customer'?'定位本客户的结算、验收与后续进展依据':'核对当前项目原文及财务口径边界'})}。此步不传recordId或evidenceRefs；不能先换focus或assess，必须先完成本问题的一次合法读取。`;}
 if(d.phase==='investigating'){
  if(c?.theme==='loss'&&d.sources.some(s=>s.origin==='finance'))nextAction='下一步assess-report-topic，verdict=unresolved。财务数值可确认，未取得互斥归集明细，不再读取这个问题或确认亏损原因。';
  else if(refs.length)nextAction=`下一步read-report-evidence：${JSON.stringify({reportId,section:'evidence',check:'support',purpose:'回查本次事项原文与完成状态',evidenceRefs:refs.slice(0,1)})}。不传action/receipt。`;
  else if(original)nextAction=`可核对相反情况，read-report-evidence：${JSON.stringify({reportId,section:original.objectSlug==='notes'?'note':'activity',recordId:original.recordId,check:'refute',purpose:'核对全文是否有后续完成或相反证据'})}；已反证核对即可assess-report-topic。`;
  else nextAction='没有可回查原文时assess-report-topic，verdict=unresolved，quotes=[]、counterQuotes=[]，明确未能证实及下一步；不要猜recordId或重新扫描。';
 }
 if(d.phase==='scanned'||d.phase==='reviewed')nextAction=researchNextAction(state,reportId)??nextAction;
 return {type:'operating-report-progress-v1',reportId,phase:d.phase,scope:state.packet.scope,projectCount:d.projectCount,asOfDate:d.asOfDate,...(includePacket?{figures:state.packet.figures,tables:reportSectionKeys.map(key=>({id:`table:${key}`,available:state.packet.tables[key].available,totalRows:state.packet.tables[key].rows.length,rows:state.packet.tables[key].rows.slice(0,12),notes:state.packet.tables[key].notes})),availableVisuals:[...state.packet.charts.map(c=>({kind:'chart',sourceId:c.id,title:c.title})),...reportSectionKeys.filter(key=>state.packet.tables[key].available).map(key=>({kind:'table',sourceId:key,title:state.packet.tables[key].title})),{kind:'table',sourceId:'calculations',title:'计算底稿'}]}:{}),basisIds:[...state.packet.figures.map(f=>f.id),...reportSectionKeys.map(k=>`table:${k}`),...d.findings.map(f=>`finding:${f.candidateId}`),...(state.research??[]).map(r=>r.result.id)],candidates:d.candidates,sources:d.sources,findings:d.findings,checks:d.checks,nextAction};
}
async function readPacket(query:OperatingQuery,profile?:ReportProfile):Promise<ReportPacket>{
 const data=await readOperatingEconomics(),reads=query.projectId?undefined:createOperatingReadContext();
 const base=await analyzeOperating({...query,view:profile?'profit':'overview',offset:0},data,reads);
 const all=async(view:OperatingQuery['view'])=>{let result:OperatingAnalysis|undefined;const rows:OperatingAnalysis['rows']=[];let offset=0;for(let page=0;page<100;page++){const r=await analyzeOperating({...query,view,offset,...(base.snapshot?{snapshot:base.snapshot}:{})},data,reads);result??=r;rows.push(...r.rows);if(r.nextOffset===undefined)return {...result,rows,offset:0,nextOffset:undefined};if(r.nextOffset<=offset)throw new Error('report_pagination_invalid');offset=r.nextOffset;}throw new Error('report_scope_too_large_narrow_scope');};
 const views={} as Record<ReportSectionKey,OperatingAnalysis|null>;
 for(const key of reportSectionKeys)views[key]=(query.projectId||profile)&&(key==='receivables'||key==='pipeline')?null:await all(key);
 return buildReportPacket(base,views,profile);
}
export async function prepareOperatingReport(raw:unknown){
 const input=reportInput(raw,['accountId','projectId','profile']),{profile,...r}=input;
 if(profile!==undefined&&(profile!=='project-portfolio'||r.accountId||r.projectId))throw new Error('report_profile_invalid');
 const query=parseOperatingQuery({view:'overview',...r}),who=await owner();
 const packet=await readPacket(query,profile as ReportProfile|undefined),diagnosis=await investigateOperating({action:'scan',lens:'overview',...r},undefined,profile==='project-portfolio');
 if(packet.snapshot!==diagnosis.snapshot)throw new Error('operating_analysis_snapshot_changed');
 const state:State={version:1,packet,diagnosis,query};return progress(state,await save(state,who),true);
}
export async function stepOperatingReport(raw:unknown,action:'focus'|'read'|'assess'){
 const keys={focus:['candidateId','question','supportTest','refuteTest'],read:['section','purpose','check','evidenceRefs','recordId'],assess:['verdict','claim','quotes','counterQuotes','limit','nextAction']} as const;
 const {input,state,who}=await load(raw,keys[action]);const {reportId:_,...fields}=input;
 try{state.diagnosis=await investigateOperating({action,receipt:state.diagnosis.receipt,...fields} as DiagnosisInput);}
 catch(error){
  // 仅参数或步骤错误可带回当前合法下一跳；失权、数据变更和来源变化仍直接拒绝。
  const recoverable=['diagnosis_input_invalid','diagnosis_project_required','diagnosis_original_read_required','diagnosis_assessment_required'];
  if(!(error instanceof Error)||!recoverable.includes(error.message))throw error;
  const fresh=await readPacket(state.query,state.packet.profile);if(JSON.stringify(fresh)!==JSON.stringify(state.packet))throw new Error('report_data_changed_prepare_again');
  const current=progress(state,input.reportId as string);return {...current,nextAction:`本次调用未执行（${error.message}），沿用当前reportId，不重新prepare。${current.nextAction}`};
 }
 return progress(state,await save(state,who));
}
export async function renderOperatingReport(raw:unknown):Promise<ReportMiniCard|ReportRevision>{
 const {input,state}=await load(raw,['delivery','headline','summary','basisIds','judgments','sections','decisions']);
 const {delivery,...content}=input;
 if(delivery!==undefined&&delivery!=='reformat')throw new Error('report_delivery_invalid');
 // 排版更新只使用本成员既有完整快照，不接受在此模式混入新分析或业务字段。
 if(delivery==='reformat'&&Object.keys(content).length!==1)throw new Error('report_reformat_input_invalid');
 const submitted=Object.keys(content).length===1?{reportId:input.reportId,...state.draft}:content;
 const revise=(issues:ReportRevisionIssue[]):ReportRevision=>({type:'operating-report-v1',phase:'revision_required',reportId:input.reportId as string,issues,nextAction:'本次草稿未发布，不是已完成报告。保留当前reportId及已读证据，按issues.path通过write-report-section/write-report-analysis修正对应项，其他合格分析与引用保留；最后render-operating-report只传最新reportId发布，不再传整篇嵌套JSON。不要缩成占位文字、重复通用段落或重新prepare。若缺实际依据，先沿用reportId继续下钻，不编造数字、原因和执行结果。'});
 let narrative;
 try{narrative=parseReportNarrative(submitted,state.packet,state.diagnosis,state.renderedVisuals??[],(state.research??[]).map(r=>r.result));}
 catch(error){
  const code=error instanceof Error?(error.message.split(':')[0]??''):'';
  const hints:Record<string,[string,string]>={report_reference_invalid:['basisIds','依据仅从本次工具basisIds目录原样复制；图表refId只放blocks，不能放basisIds。'],report_section_basis_required:['sections.basisIds','每节必须包含自己的table:key，例如profit对应table:profit；保留其他真实依据。'],report_visual_not_rendered:['sections.blocks.refId','只引用已调用Chart/Table工具返回的真实refId，每个可视化仅出现一次且放在所属章节。'],report_text_invalid:['narrative','检查正文中缺失、空字符串或超过maxLength的文本字段；paragraph需要text，callout需要text且title可省略。保留完整分析，不要用字段名替代。'],report_structure_invalid:['narrative','全局/客户恰好四章节，项目组合/单项目恰好两章节；每章2—10个block，judgments和decisions各1—4项，每项options为1—3个。'],report_analysis_required:['sections.blocks','每节至少两个paragraph论证；chart/table/callout不能替代这两个段落。'],report_section_invalid:['sections.key','全局/客户使用profit、receivables、delivery、pipeline；项目组合/单项目仅profit、delivery。'],report_sections_required:['sections.key','所需章节各出现一次，不能重复或省略。'],report_block_invalid:['sections.blocks.kind','block只允许paragraph、callout、chart或table。']};
  if(!hints[code])throw error;
  const [path,requirement]=hints[code]!;return revise([{path,code,requirement}]);
 }
 const issues=reportNarrativeIssues(narrative);
 if(issues.length)return revise(issues);
 const pendingResearch=researchNextAction(state,input.reportId as string);
 if(pendingResearch)return revise([{path:'research',code:'report_research_incomplete',requirement:pendingResearch}]);
 const report:OperatingReport={type:'operating-report-v1',phase:'complete',reportId:input.reportId as string,createdAt:new Date().toISOString(),packet:state.packet,diagnosis:state.diagnosis,research:(state.research??[]).map(r=>r.result),...narrative};
 if(delivery==='reformat'){
  const packet={...report.packet,notes:['本报告沿用既有分析快照更新排版；数据与业务依据保留原读取时间，未重新分析当前经营状态。',...report.packet.notes]};
  return publishOperatingDocument({...report,packet},`layout-v3-${report.reportId}`);
 }
 // 发布前重新查询完整范围，避免仍可读项目掩盖客户资金、商机或映射撤权。
 const fresh=await readPacket(state.query,state.packet.profile);if(JSON.stringify(fresh)!==JSON.stringify(state.packet))throw new Error('report_data_changed_prepare_again');
 await verifyResearch(state,fresh);
 const done=await investigateOperating({action:'finish',receipt:state.diagnosis.receipt});
 const diagnosis={candidates:done.candidates,sources:done.sources,findings:done.findings,checks:done.checks};
 return publishOperatingDocument({...report,diagnosis});
}

/** 长文按扁平参数逐节写入同一检查点，最终工具只需reportId，避免整篇嵌套JSON字符串失真。 */
export async function writeOperatingReport(raw:unknown,part:'analysis'|'section'){
 const fields=part==='section'?['key','title','paragraph1','paragraph2','paragraph3','impactTitle','impactText','chartRefId','tableRefId','basisIds']:['kind','headline','summary','label','replaceLabel','analysis','issue','replaceIssue','review','condition','choice','evidence','alternativeCondition','alternativeChoice','alternativeEvidence','basisIds'];
 const {input,state,who}=await load(raw,fields),draft={...state.draft};
 const str=(key:string,max=1800)=>{const value=input[key];if(typeof value!=='string'||!value.trim()||value.length>max)throw new Error(`report_draft_field_invalid:${key}`);return value.trim();};
 const allowed=new Set(progress(state,input.reportId as string).basisIds);
 const result=(reportId:string,accepted:boolean,issues:ReportRevisionIssue[]=[])=>{
  const current=accepted?draft:state.draft??{};
  return {type:'operating-report-draft-v1',reportId,accepted,issues,basisIds:[...allowed],summaryWritten:!!current.summary,judgmentCount:current.judgments?.length??0,judgmentLabels:current.judgments?.map(j=>j.label)??[],sectionKeys:current.sections?.map(s=>s.key)??[],decisionCount:current.decisions?.length??0,decisionIssues:current.decisions?.map(d=>d.issue)??[],nextAction:accepted?'本次内容已保存到报告草稿，尚未发布。沿用最新reportId。判断改名用replaceLabel指向judgmentLabels旧标题；决策改名用replaceIssue指向decisionIssues旧议题；新标题已存在时合并替换，不保留旧错误内容。章节按key替换。补齐后render-operating-report只传reportId统一校验发布。':'本次内容未写入。按issues修正当前调用，保留同一reportId；basisIds仅从本目录复制。判断改名用replaceLabel，决策改名用replaceIssue，原样使用当前judgmentLabels/decisionIssues，不追加同义版本。其他草稿保留，不重新prepare。'};
 };
 const reject=(path:string,code:string,requirement:string)=>result(input.reportId as string,false,[{path,code,requirement}]);
 let ids:unknown;
 try{ids=typeof input.basisIds==='string'?JSON.parse(input.basisIds):input.basisIds;}catch{return reject('basisIds','report_reference_invalid','依据必须为JSON数组，原样复制本次basisIds目录。');}
 if(!Array.isArray(ids)||!ids.length||ids.length>32||ids.some(id=>typeof id!=='string'||!allowed.has(id))||new Set(ids).size!==ids.length)return reject('basisIds','report_reference_invalid','含目录外或重复引用。只复制本结果basisIds中的实际ID；chart:只放write-report-section.chartRefId，不能当事实依据。');
 const basisIds=ids as string[];
 try{
 if(input.replaceLabel!==undefined&&input.kind!=='judgment')throw new Error('report_judgment_replace_invalid');
 if(input.replaceIssue!==undefined&&input.kind!=='decision')throw new Error('report_decision_replace_invalid');
 if(part==='section'){
  const key=str('key',30) as ReportSectionKey;
  if(!requiredReportSections(state.packet).includes(key)||!basisIds.includes(`table:${key}`))throw new Error('report_section_invalid');
  const blocks:ReportBlock[]=[{kind:'paragraph',text:str('paragraph1')}];
  if(input.chartRefId!==undefined){const refId=str('chartRefId',180);if(!state.renderedVisuals?.includes(refId)||!state.packet.charts.some(c=>`chart:${c.id}`===refId&&c.section===key))throw new Error('report_visual_not_rendered');blocks.push({kind:'chart',refId});}
  blocks.push({kind:'paragraph',text:str('paragraph2')});
  if(input.paragraph3!==undefined)blocks.push({kind:'paragraph',text:str('paragraph3')});
  if(input.tableRefId!==undefined){const refId=str('tableRefId',180);if(!state.renderedVisuals?.includes(refId)||![`table:${key}`,'table:calculations'].includes(refId))throw new Error('report_visual_not_rendered');blocks.push({kind:'table',refId});}
  if(input.impactText!==undefined)blocks.push({kind:'callout',title:input.impactTitle===undefined?'对管理选择的影响':str('impactTitle',140),text:str('impactText')});
  draft.sections=[...(draft.sections??[]).filter(s=>s.key!==key),{key,title:str('title',180),blocks,basisIds}];
 }else if(input.kind==='summary'){
  draft.headline=str('headline',180);draft.summary=str('summary');draft.basisIds=basisIds;
 }else if(input.kind==='judgment'){
  const label=str('label',100),replaceLabel=input.replaceLabel===undefined?undefined:str('replaceLabel',100);
  if(replaceLabel!==undefined&&!draft.judgments?.some(j=>j.label===replaceLabel))throw new Error('report_judgment_replace_invalid');
  draft.judgments=[...(draft.judgments??[]).filter(j=>j.label!==label&&j.label!==replaceLabel),{label,analysis:str('analysis'),basisIds}];
  if(draft.judgments.length>4)throw new Error('report_structure_invalid');
 }else if(input.kind==='decision'){
  const issue=str('issue',140),replaceIssue=input.replaceIssue===undefined?undefined:str('replaceIssue',140),options=[{condition:str('condition',600),choice:str('choice',900),evidence:str('evidence',600)}];
  if(replaceIssue!==undefined&&!draft.decisions?.some(d=>d.issue===replaceIssue))throw new Error('report_decision_replace_invalid');
  if(input.alternativeCondition!==undefined||input.alternativeChoice!==undefined||input.alternativeEvidence!==undefined)options.push({condition:str('alternativeCondition',600),choice:str('alternativeChoice',900),evidence:str('alternativeEvidence',600)});
  draft.decisions=[...(draft.decisions??[]).filter(d=>d.issue!==issue&&d.issue!==replaceIssue),{issue,review:str('review',900),options,basisIds}];
  if(draft.decisions.length>4)throw new Error('report_structure_invalid');
 }else throw new Error('report_draft_part_invalid');
 }catch(error){
  const [code,field]=error instanceof Error?error.message.split(':'):[];
  if(code==='report_draft_field_invalid')return reject(field??'input',code,'本字段须填写非空文本并符合工具maxLength；检查该kind所需字段，保留完整经营分析。');
  if(code==='report_visual_not_rendered')return reject('chartRefId/tableRefId',code,'只能引用本章已调用renderer返回的真实refId；未调用或属于其他章节的不能使用。');
  if(code==='report_section_invalid')return reject('key/basisIds',code,'本章key须属于当前范围，basisIds必须含对应table:key；其他真实引用从目录选择。');
  if(code==='report_judgment_replace_invalid')return reject('replaceLabel',code,'仅kind=judgment允许改名，replaceLabel必须原样使用judgmentLabels中的现有标题；没有该标题时不覆盖其他判断。');
  if(code==='report_decision_replace_invalid')return reject('replaceIssue',code,'仅kind=decision允许改名，replaceIssue必须原样使用decisionIssues中的现有议题；没有该议题时不覆盖其他决策。');
  if(code==='report_structure_invalid')return reject('kind/label/issue',code,'核心判断与决策各不超过4项；判断改标题用replaceLabel，决策改议题用replaceIssue，明确替换目录中的旧项，不追加同义版本。');
  throw error;
 }
 state.draft=draft;
 return result(await save(state,who),true);
}
export async function renderReportChart(raw:unknown):Promise<ReportChartResult>{
 const {input,state,who}=await load(raw,['sourceId']),chart=state.packet.charts.find(c=>c.id===input.sourceId);if(!chart)throw new Error('report_visual_invalid');
 const fresh=await readPacket(state.query,state.packet.profile);if(JSON.stringify(fresh)!==JSON.stringify(state.packet))throw new Error('report_data_changed_prepare_again');
 const refId=`chart:${chart.id}`;state.renderedVisuals=[...new Set([...(state.renderedVisuals??[]),refId])];
 return {type:'operating-report-chart-v1',reportId:await save(state,who),refId,scope:fresh.scope,asOfDate:fresh.asOfDate,...(fresh.capturedAt?{capturedAt:fresh.capturedAt}:{}),chart};
}
export async function renderReportTable(raw:unknown):Promise<ReportTableResult>{
 const {input,state,who}=await load(raw,['sourceId']);if(input.sourceId!=='calculations'&&(!reportSectionKeys.includes(input.sourceId as ReportSectionKey)||!state.packet.tables[input.sourceId as ReportSectionKey].available))throw new Error('report_visual_invalid');
 const fresh=await readPacket(state.query,state.packet.profile);if(JSON.stringify(fresh)!==JSON.stringify(state.packet))throw new Error('report_data_changed_prepare_again');
 const refId=`table:${input.sourceId}`;state.renderedVisuals=[...new Set([...(state.renderedVisuals??[]),refId])];
 return {type:'operating-report-table-v1',reportId:await save(state,who),refId,scope:fresh.scope,asOfDate:fresh.asOfDate,...(fresh.capturedAt?{capturedAt:fresh.capturedAt}:{}),...(input.sourceId==='calculations'?{figures:fresh.figures}:{table:fresh.tables[input.sourceId as ReportSectionKey]})};
}

const comparable=(value:ResearchRead['result'])=>{const {observedAt:_,...stable}=value;return JSON.stringify(stable);};
async function verifyResearch(state:State,fresh:ReportPacket){
 // 原文/事实不使用观察时间冒充版本号；重查内容、可用性、覆盖和关联，任一变化均重建报告。
 let next=0;const reads=state.research??[];
 await Promise.all(Array.from({length:Math.min(3,reads.length)},async()=>{for(;;){const read=reads[next++];if(!read)return;const result=read.result.kind==='data'?drillReportData(fresh,read.query as DataDrill,read.result.id).result:await readReportBusiness(fresh,read.query as BusinessDrill,read.result.id,reads);if(comparable(result)!==comparable(read.result))throw new Error('report_business_data_changed_prepare_again');}}));
}
export async function drillOperatingReport(raw:unknown,kind:'data'|'business'){
 const keys=kind==='data'?['section','accountId','objectId','cohort','offset']:['section','objectSlug','recordId','purpose','check','evidenceRefs'];
 const {input,state,who}=await load(raw,keys),{reportId:_,...fields}=input;
 if((state.research?.length??0)>=40)throw new Error('report_research_limit_summarize_or_narrow_scope');
 const fresh=await readPacket(state.query,state.packet.profile);if(JSON.stringify(fresh)!==JSON.stringify(state.packet))throw new Error('report_data_changed_prepare_again');
 const id=`research:${crypto.randomUUID()}`;
 if(kind==='data'){
  const query=parseDataDrill(fields),data=drillReportData(fresh,query,id);state.research=[...(state.research??[]),{query,result:data.result}];
  const reportId=await save(state,who),{basisIds,nextAction}=progress(state,reportId);
  return {type:'operating-report-drill-v1',reportId,basisIds,nextAction,...data};
 }
 const query=parseBusinessDrill(fields),result=await readReportBusiness(fresh,query,id,state.research??[]);state.research=[...(state.research??[]),{query,result}];
 const reportId=await save(state,who),{basisIds,nextAction}=progress(state,reportId);
 return {type:'operating-report-business-v1',reportId,basisIds,nextAction,result};
}
