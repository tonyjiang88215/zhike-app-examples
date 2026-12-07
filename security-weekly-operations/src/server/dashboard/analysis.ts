import snapshot from './snapshot.json';
import type { DashboardAccess, Followup } from '../../shared/dashboard.js';
import { evidenceSections, type EvidenceQuery, type WeeklyEvidence } from '../../shared/analysis.js';

type Snapshot = typeof snapshot;
const clean=(v:unknown)=>String(v??'').replace(/-demo$/i,'').replace(/\s+/g,'');
const display=(v:unknown)=>v===null||v===undefined?'未记录':String(v);
const total=(values:number[])=>values.reduce((a,b)=>a+b,0);
const money=(fen:number|null|undefined)=>fen==null?'未记录':(fen/1000000).toFixed(2)+' 万元';
const percent=(a:number,b:number)=>b?(100*a/b).toFixed(2)+'%':'不适用';
const locations:Record<EvidenceQuery['section'],[WeeklyEvidence['tab'],string,string]>={
  overview:['people','overview','经营数据概况'],staffing:['people','configuration','项目配置'],
  certificates:['people','certificates','保安证与消控证'],age:['people','age','超龄情况'],
  movement:['people','movement','人员变动'],attendance:['long','attendance','两周排班与打卡'],
  daily:['people','daily','当日出勤'],schedule:['long','schedule','排班完成情况'],acknowledgments:['people','ack','阅知记录'],
  alerts:['people','alerts','原看板预警存量'],'configuration-distribution':['long','configuration','配置比例分布'],
  inspections:['long','inspection','督导检查记录'],projects:['long','project-scale','长保项目与动态'],
  temporary:['temporary','temporary-scale','临保项目'],finance:['finance','cash-projects','未收款记录'],
  followups:['long','recorded-followups-panel','人工跟进记录'],demonstrations:['finance','cash-overview','完整流程演示数据'],
};

export function buildWeeklyEvidence(query:EvidenceQuery, access:DashboardAccess, records:Followup[]=[], data:Snapshot=snapshot):WeeklyEvidence {
  if(!query||Object.keys(query).some(k=>!['scope','week','weekStart','section','project','offset'].includes(k))
    ||!evidenceSections.includes(query.section)||!['current','prior'].includes(query.week)
    ||typeof query.scope!=='string'||query.project!==undefined&&(typeof query.project!=='string'||query.project.length>200)
    ||query.offset!==undefined&&(!Number.isSafeInteger(query.offset)||query.offset<0||query.offset>10000))throw new Error('分析范围无效，请重新选择部门、期间和数据类别。');
  const company=query.scope==='全公司';
  if(company?access.role!=='owner':!access.departments.includes(query.scope)||access.role!=='owner'&&query.scope!==access.department)throw new Error('当前成员不能读取所选分析范围。');
  const {scope,week,section}=query, project=clean(query.project), offset=query.offset??0;
  const group=(name:unknown)=>company||name===scope;
  const match=(name:unknown)=>!project||clean(name)===project;
  const detailed=scope==='管理二部'||company;
  const [tab,target,title]=locations[section];
  const erpMeta=(data as { erpMeta?: { mode?: string; asOf?: string; period?: { priorStart: string; priorEnd: string; currentStart: string; currentEnd: string }; unavailableSources?: Array<{ source: string; reason: string }> } }).erpMeta;
  const isLiveErp=erpMeta?.mode==='live-graphql'||erpMeta?.mode==='live-openapi';
  const liveAsOf=erpMeta?.asOf||'';
  const currStart=isLiveErp&&erpMeta?.period?.currentStart?erpMeta.period.currentStart:'2026-11-09';
  const currEnd=isLiveErp&&erpMeta?.period?.currentEnd?erpMeta.period.currentEnd:'2026-11-15';
  const priorStart=isLiveErp&&erpMeta?.period?.priorStart?erpMeta.period.priorStart:'2026-11-02';
  const priorEnd=isLiveErp&&erpMeta?.period?.priorEnd?erpMeta.period.priorEnd:'2026-11-08';
  const twoWeekPeriod=`${priorStart} 至 ${currEnd} 两周`;
  const period=week==='current'?`${currStart} 至 ${currEnd}`:`${priorStart} 至 ${priorEnd}`;
  const baseNotes=isLiveErp
    ?[
      `数据来自企企 ERP ai-gateway (/erx/api/v1) 实时取数（基线日期 ${erpMeta?.asOf ?? ''}），已清空演示假数据。`,
      ...(erpMeta?.unavailableSources?.length ? [`部分 ERP 数据源未返回或受限：${erpMeta.unavailableSources.map(u=>`${u.source}(${u.reason})`).join('、')}。`] : []),
    ]
    :['当前是历史 JSON PoC；所选周次不会改变人员名册和财务快照日期。'];
  const result:WeeklyEvidence={type:'weekly-evidence-v1',scope,week,section,project,title,source:isLiveErp?'企企 ERP 网关 (/erx/api/v1) 实时':'ERP 历史快照',period,dataKind:'historical',metrics:[],columns:[],rows:[],totalRows:0,nextOffset:-1,notes:baseNotes,tab,target};
  const metric=(label:string,value:unknown)=>result.metrics.push({label,value:display(value)});
  const rows=(columns:string[],values:unknown[][])=>{result.columns=columns;result.rows=values.map(row=>row.map(display));};
  const unavailable=(note:string)=>{result.dataKind='unavailable';result.notes.push(note);};
  const r=data.review;
  if(section==='overview'){
    const groups=r.staffing.filter(x=>group(x[0])&&x[0]!=='合计');
    if(project){unavailable('概况只有部门汇总。所选项目请读取配置、持证、考勤、督导或资金明细。');return result;}
    if(!isLiveErp&&scope==='管理二部'){
      const v=data.verified.personnel.staffingAndCertification;result.period=v.asOf+' 人员情况';
      metric('在职人数',v.activeHeadcount);metric('应配人数',v.requiredHeadcount);metric('不参与配置率人数',v.excludedFromStaffingRate);metric('整体配置率',v.staffingRatePercent+'%');
      metric('保安证人数',v.securityCertificateHeadcount);metric('不参与持证率人数',v.excludedFromCertificateRate);metric('保安证持证率',v.securityCertificateRatePercent+'%');
      metric('消控应配人数',v.fireControlRequiredHeadcount);metric('消控证人数',v.fireControlCertificateHeadcount);metric('消控证配置率',v.fireControlCertificateRatePercent+'%');
      result.notes.push('整体配置率按（在职人数－不参与配置率人数）/ 应配人数计算，不是在职人数直接除以应配。保安证持证率已排除不参与统计的人员，分母不是在职总人数；引用已给出的持证率，不用持证人数除以在职总人数替代或解释。');
      rows(['部门','在职 / 人','应配 / 人','排除配置人数','配置率 / %','持证人数','排除持证人数','持证率 / %'],[[scope,v.activeHeadcount,v.requiredHeadcount,v.excludedFromStaffingRate,v.staffingRatePercent,v.securityCertificateHeadcount,v.excludedFromCertificateRate,v.securityCertificateRatePercent]]);
    }else{
      result.period=isLiveErp?`实时 ${liveAsOf}（周期 ${period}）`:'2026-11-22 原看板人员情况';
      const actSum=total(groups.map(x=>Number(x[2])));
      const reqSum=total(groups.map(x=>Number(x[1])));
      const certSum=total(groups.map(x=>Number(x[5])));
      const fireReqSum=total(groups.map(x=>Number(x[8])));
      metric('在职人数',actSum);metric('应配人数',reqSum);
      if(isLiveErp){
        metric('整体配置率',reqSum?percent(actSum,reqSum):'—');
        metric('保安证人数',certSum);
        metric('保安证持证率',actSum?percent(certSum,actSum):'—');
        metric('消控应配人数',fireReqSum);
      }
      rows(['部门','在职 / 人','应配 / 人','排除配置人数','配置率 / %','持证人数','排除持证人数','持证率 / %','消控应配人数','消控证人数','消控证配置率 / %'],groups.map(x=>[x[0],x[2],x[1],x[3],x[4],x[5],x[6],x[7],x[8],x[9],x[10]]));
    }
    const exceptions=r.configExceptions.filter(x=>group(x[0]));
    const managedProjects=r.projectManagement.long.filter(x=>group(x[0]));
    if(managedProjects.length)metric(isLiveErp?'在管长保项目总数 / 项':'长保项目总数 / 项（11/16–22）',total(managedProjects.map(x=>Number(x[1]))));
    metric('周配置需核对项目 / 项（非全部项目）',exceptions.length);
    metric('已知配置缺口 / 人',total(exceptions.filter(x=>x[3]!=null).map(x=>Math.max(0,Number(x[2])-Number(x[3])))));
    const age=r.age.groups.filter(x=>group(x[0]));metric('所选周超龄人数',total(age.map(x=>Number(x[week==='current'?2:1]))));
    result.notes.push(isLiveErp?`人员基本盘为截至 ${liveAsOf} 的企企 ERP 实时聚合，周变动与考勤按所选周期（${period}）统计。`:'周配置缺口与超龄人数另取 11/9–15 周统计，不是人员名册快照。管理二部部门页用 11/19 人员快照，公司汇总用 11/22 原看板，不能据此解释人员增减。','需核对项目数只是周配置清单的范围，不是部门在管项目总数。上周与本周不达标总数不能证明是同一批项目，需逐项目匹配。不同日期的项目总数与异常清单不能直接算比例。','消控证人数是持证人员数量，不是该岗位实际排班或到岗人数；高于应配不能据此认定冗余、超配、闲置或可以直接调剂。整体配置率高于100%也不证明每个项目人员齐备。','提出项目补人、持证或整改建议前，应继续读取对应项目明细；没有岗位安排和合同要求，不能把筛查指标直接判断为履约不合格。');
  } else if(section==='staffing'){
    const list=r.configExceptions.filter(x=>group(x[0])&&match(x[1]));
    const known=list.filter(x=>x[3]!=null);
    metric('周配置需核对项目 / 项（非全部项目）',list.length);metric('有实配人数 / 项',known.length);metric('实配未记录 / 项',list.length-known.length);
    metric('已知缺口 / 人',total(known.map(x=>Math.max(0,Number(x[2])-Number(x[3])))));
    rows(['部门','项目','应配 / 人','实配 / 人','已知缺口 / 人','配置率'],[...list].sort((a,b)=>(b[3]==null?-1:Number(b[2])-Number(b[3]))-(a[3]==null?-1:Number(a[2])-Number(a[3]))).map(x=>[x[0],x[1],x[2],x[3],x[3]==null?null:Math.max(0,Number(x[2])-Number(x[3])),x[4]]));
    result.period=isLiveErp?`${period} 周配置实时查询`:'2026-11-09 至 2026-11-15 周配置查询';result.notes.push('此清单只包含需核对配置的项目，不是全部在管项目。缺口单位为人，不是项目数；缺口也不等于已证实的缺岗人次。','已知缺口按 max(应配人数－已记录实配人数, 0) 计算，表内是正数，不能加负号。有实配人数项目和实配未记录项目共同组成需核对清单，不能把清单总数称作有已知缺口的项目数。',isLiveErp?'未记录人数不等于 0。':'周配置清单与 11/19 项目名册是不同来源，不能拼成连续两周。未记录人数不等于 0。');
  } else if(section==='certificates'){
    if(company&&!project){
      rows(['部门','保安证人数','持证率 / %','消控应配人数','消控证人数','消控证配置率 / %'],r.staffing.filter(x=>x[0]!=='合计').map(x=>[x[0],x[5],x[7],x[8],x[9],x[10]]));result.period=isLiveErp?`实时 ${liveAsOf}`:'2026-11-22 原看板';
    } else if(isLiveErp&&!project){
      rows(['部门','保安证人数','持证率 / %','消控应配人数','消控证人数','消控证配置率 / %'],r.staffing.filter(x=>group(x[0])&&x[0]!=='合计').map(x=>[x[0],x[5],x[7],x[8],x[9],x[10]]));result.period=`实时 ${liveAsOf}`;
    } else if(detailed){
      const list=data.verified.projectPeople.projects.filter(x=>match(x.project));
      metric('项目数',list.length);metric('持证率不足 100% / 项',list.filter(x=>x.certificateRate!=null&&x.certificateRate<1).length);
      metric('持证率达到 100% / 项',list.filter(x=>x.certificateRate!=null&&x.certificateRate>=1).length);metric('持证率未记录 / 项',list.filter(x=>x.certificateRate==null).length);
      rows(['项目','应配人数','统计人数','持证人数','持证率'],list.map(x=>[clean(x.project),x.expected,x.actual,x.certificateCount,x.certificateRate==null?null:(x.certificateRate*100).toFixed(2)+'%']));result.period=data.verified.projectPeople.asOf;
      result.notes.push('项目明细仅覆盖管理二部。持证率沿用项目档案，不能用简单平均替代部门持证率。','持证率100%只是此处的筛查分组，未提供各岗位合同持证要求，不能直接认定违约。消控证人数高于应配不证明实际在岗超配或存在可调剂的闲置人员。','低持证率只说明名册未记为持证，不能证明人员实际没有有效证书。统计人数为0时持证率无分母，不能凭比例未记录就认定人数缺失；应分别核对零值、空值与项目状态。');
    }else unavailable('该部门未采集项目持证明细；页面的示例项目分布不用于实际经营判断。');
  } else if(section==='age'){
    if(company&&!project){
      const list=r.age.groups;rows(['部门','上周人数','本周人数'],list);
      metric('上周人数',total(list.map(x=>Number(x[1]))));metric('本周人数',total(list.map(x=>Number(x[2]))));
    }else if(!isLiveErp&&detailed){
      const list=data.verified.age.projects.filter(x=>match(x.project));
      metric('涉及项目',list.length);metric('上周人数',total(list.map(x=>x.prior)));metric('本周人数',total(list.map(x=>x.current)));
      if(!project)metric('占管理二部在管项目比例',percent(list.length,data.verified.projectPeople.totalProjects));
      rows(['项目','年龄上限 / 岁','上周人数','本周人数'],list.map(x=>[clean(x.project),x.ageLimits.join(' / '),x.prior,x.current]));
    }else{rows(['部门','上周人数','本周人数'],r.age.groups.filter(x=>group(x[0])));result.notes.push('只有部门总数，项目明细未完整采集。');}
    result.period=twoWeekPeriod;result.notes.push('超龄按各项目约定标准判断，不等同于统一法定年龄或已发生履约事故。');
  } else if(section==='movement'){
    if(!isLiveErp&&!detailed)unavailable('仅采集了管理二部 11/9–15 的人员变动；其他部门或上一周数据缺失。');
    else{
      const list=isLiveErp
        ?data.verified.personnel.weeklyMovement.projects.filter(x=>(company?true:x.project===scope)&&match(x.project))
        :data.verified.personnel.weeklyMovement.projects.filter(x=>match(x.project));
      metric('入职 / 人',total(list.map(x=>x.hires)));metric('离职 / 人',total(list.map(x=>x.exits)));metric('净变化 / 人',total(list.map(x=>x.hires-x.exits)));
      rows([isLiveErp?'部门':'项目','入职人数','离职人数','净变化'],list.map(x=>[clean(x.project),x.hires,x.exits,x.hires-x.exits]));
      result.period=isLiveErp?`${scope} · ${period}`:'管理二部 · 2026-11-09 至 2026-11-15';result.notes.push(data.verified.personnel.weeklyMovement.note,'人员变动不能直接解释同期打卡差额。');
    }
  } else if(section==='daily'){
    result.period=isLiveErp?`${period} 当周班次实时打卡`:'2026-11-22 当日快照，未记录采集时刻';
    if((company||isLiveErp)&&!project)rows(['班次','应出勤 / 人次','已打卡 / 人次'],r.daily);
    else unavailable('真实当日出勤只有全公司汇总；部门班次是演示补充，不能用来判定实际缺勤。');
    result.notes.push('夜班打卡为 0 需要先核对班次开始时间，不能直接视为全部缺勤。');
  } else if(section==='schedule'){
    result.period=twoWeekPeriod;
    if(!isLiveErp&&(scope==='管理二部'||company&&project)){
      rows(['项目','上周应排班数','上周已排班数','本周应排班数','本周已排班数'],r.schedule.filter(x=>match(x.name)).map(x=>[x.name,x.priorRequired,x.priorScheduled,x.required,x.scheduled]));
      result.notes.push('项目排班明细仅覆盖管理二部；排班数表示排班记录数量，不是人员或班次人次。');
    }else if(!project)rows(['部门','上周应排班数','上周已排班数','上周排班率','本周应排班数','本周已排班数','本周排班率'],r.scheduleGroups.filter(x=>group(x[0])));
    else unavailable('未采集该部门的逐项目排班记录。');
  } else if(section==='acknowledgments'){
    result.period=twoWeekPeriod;
    const list=r.ackProjects.filter(x=>group(x[0])&&match(x[1]));
    rows(['部门','项目','本周未阅次数','上周未阅次数'],list);
    if(!project)for(const entry of r.acknowledgments.filter(x=>group(x[0])))metric(String(entry[0])+' 上周 / 本周阅知率',entry[1]+' / '+entry[2]);
    result.notes.push('未阅记录用于确认通知是否阅知，不证明员工没有执行工作；项目名称沿用原阅知报表，名称不一致时不能强行归并。');
  } else if(section==='alerts'){
    result.period=isLiveErp?`实时 ${liveAsOf} 预警存量`:'2026-11-22 原看板预警存量';
    if((company||isLiveErp)&&!project)rows(['预警类型','原报表数量'],[...r.peopleAlerts,...r.financeAlerts]);
    else unavailable('预警真实数量只有全公司汇总；部门展示的预警数量是演示补充，未采集实际项目明细。');
    result.notes.push('预警数量是原报表存量，不代表本周新增。各类预警可能交叉，不能相加当作独立问题总数。合同与收款预警仍需核对原合同口径。');
  } else if(section==='configuration-distribution'){
    result.period=isLiveErp?`实时 ${liveAsOf} 配置分布`:'2026-11-22 原看板配置分布；两周不达标数量另列';
    if(project)unavailable('配置分布只有部门汇总，项目人数请查询 staffing 或 certificates。');
    else{
      rows(['部门','比例=0项目数','比例=1项目数','比例=2项目数','比例2至3项目数'],r.configBands.filter(x=>group(x[0])));
      for(const entry of r.boardConfig.filter(x=>group(x[0])))metric(String(entry[0])+' 上周 / 本周不达标项目',entry[1]+' / '+entry[2]);
      result.notes.push('比例分档直接沿用原 ERP 标签，不能把比例=2理解为超配一倍；分档项目数与在管项目数可能筛选不同，需核对业务定义。');
    }
  } else if(section==='attendance'){
    const list=data.departments.filter(x=>group(x.name)).flatMap(d=>d.projects.filter(p=>match(p.name)).map(p=>({...p,department:d.name})));
    metric('本次项目数',list.length);
    for(const key of ['prior','current'] as const){
      const known=list.flatMap(p=>p[key]?[p[key]]:[]),expected=total(known.map(p=>p.expected)),actual=total(known.map(p=>p.actual)),label=key==='prior'?'上周':'本周';
      metric(label+'有记录项目',known.length);metric(label+'打卡差额 / 人次（已记录）',known.length?expected-actual:null);metric(label+'打卡率（已记录）',known.length?percent(actual,expected):null);
      if(known.length<list.length)result.notes.push(`${label}有 ${list.length-known.length} 个项目没有独立记录，不能与另一周全量直接比较。`);
    }
    rows(['部门','项目','上周应出勤 / 人次','上周打卡 / 人次','本周应出勤 / 人次','本周打卡 / 人次','本周差额 / 人次'],[...list].sort((a,b)=>(b.current.expected-b.current.actual)-(a.current.expected-a.current.actual)).map(p=>[p.department,p.name,p.prior?.expected,p.prior?.actual,p.current.expected,p.current.actual,p.current.expected-p.current.actual]));
    result.period=twoWeekPeriod;result.notes.push('打卡差额是记录差额，不是已证实缺岗。排班率是排班记录是否齐备，不能替代实际岗位配置或到岗核实。');
  } else if(section==='inspections'){
    const reports=r.inspections.groups.filter(x=>group(x.name));
    if(!project&&week==='current'){
      metric('原报表本周检查次数',total(reports.map(x=>x.checks)));metric('原报表本周覆盖项目',total(reports.map(x=>x.covered)));
      metric('原报表上周扣分绝对值',total(reports.map(x=>x.prior)));metric('原报表本周扣分绝对值',total(reports.map(x=>x.current)));
      result.notes.push(`检查次数、覆盖项目和本周扣分为 ${currStart} 至 ${currEnd} 汇总；上周扣分为 ${priorStart} 至 ${priorEnd}。检查项明细可能不含所有检查单的加分或无扣分项，不能据明细行数替代汇总次数。`);
    }
    const list=r.inspections.records.filter(x=>group(x.department)&&match(x.project)&&x.date<=(week==='current'?currEnd:priorEnd));
    const prior=list.filter(x=>x.date>=priorStart&&x.date<=priorEnd), current=list.filter(x=>x.date>=currStart&&x.date<=currEnd);
    metric('读取检查项记录',list.length);metric('上周扣分绝对值',-total(prior.filter(x=>x.points<0).map(x=>x.points)));
    if(week==='current'){
      metric('本周扣分绝对值',-total(current.filter(x=>x.points<0).map(x=>x.points)));
      const repeated=new Set(current.filter(x=>x.points<0&&prior.some(p=>p.department===x.department&&p.project===x.project&&p.item===x.item&&p.points<0)).map(x=>x.department+'|'+x.project+'|'+x.item));metric('两周同项目同检查项均扣分',repeated.size);
    }
    rows(['部门','项目','检查日期','检查项原文','分值','类型'],[...list].sort((a,b)=>b.date.localeCompare(a.date)).map(x=>[x.department,x.project,x.date,x.item,x.points,x.type]));
    result.period=week==='current'?twoWeekPeriod:period;
    result.notes.push('检查项记录数、检查单次数、覆盖项目数是不同口径。重复扣分只说明同项再次被记录，不能推断整改措施没有执行；需结合人工跟进核实。');
  } else if(section==='projects'){
    if(!project)rows(['部门','项目总数','小项目','中项目','大项目','上周结项','上周新增'],r.projectManagement.long.filter(x=>group(x[0])));
    else rows(['业务日期','部门','项目','动态原文'],r.dynamics.filter(x=>group(x[1])&&match(x[2])));
    result.period=isLiveErp?`实时 ${period}；动态各自标日期`:'2026-11-16 至 2026-11-22 原看板；动态各自标日期';result.notes.push('项目动态记录是作者当时陈述，计划撤点或人员调整不等于已经完成。未来日期动态不用于解释此前周次。');
  } else if(section==='temporary'){
    if(project)unavailable('真实临保项目逐笔结项与结算过程未采集，不能用演示案例判断实际项目。');
    else rows(['部门','项目总数','小项目','中项目','大项目','上周结项','上周新增','超过7天未结算'],r.projectManagement.temporary.filter(x=>group(x[0])));
    result.period=isLiveErp?`实时 ${period}`:'2026-11-16 至 2026-11-22 原看板';result.notes.push('项目总数与超过 7 天未结算使用原报表不同筛选口径；未核实前不能作占比或相减。');
  } else if(section==='finance'){
    if(!isLiveErp&&scope==='管理二部'){
      const list=data.verified.finance.records.filter(x=>match(x.project));
      metric('未收余额',money(total(list.map(x=>x.outstandingAmountFen))));metric('记录数',list.length);metric('项目数',new Set(list.map(x=>x.project)).size);
      rows(['项目','客户','业务月份','结算日期','预计收款日','结算金额','已收金额','未收余额'],[...list].sort((a,b)=>b.outstandingAmountFen-a.outstandingAmountFen).map(x=>[clean(x.project),x.customer,x.businessMonth,x.settlementDate,x.expectedReceiptDate,money(x.settlementAmountFen),money(x.receivedAmountFen),money(x.outstandingAmountFen)]));
      result.period='2026-11-19 未收款报表';result.source=data.verified.finance.source.report;
    }else{
      const list=data.financeArchive.groups.filter(g=>group(g.name)).flatMap(g=>g.projects.filter(p=>match(p.name)).map(p=>({...p,department:g.name})));
      metric(isLiveErp?'近 180 天收入确认总额':'原报表未收余额',money(total(list.map(x=>x.balance))));metric(isLiveErp?'涉及客户数':'返回项目数',list.length);
      rows(['部门',isLiveErp?'客户':'项目',isLiveErp?'收入确认金额':'结算金额','原报表已收金额',isLiveErp?'余额':'原报表未收余额'],[...list].sort((a,b)=>b.balance-a.balance).map(x=>[x.department,x.name,money(x.settlement),money(x.received),money(x.balance)]));result.period=isLiveErp?`实时 ${liveAsOf}（近 180 天）`:'2026-11-17 未收款报表';
    }
    result.notes.push('预计收款日不等于合同到期日，未收余额不直接等于合同逾期或坏账。空白已收金额保留未知。不同快照不能直接比较增减。','完整的同服务期收入、成本、开票、到账链条目前只有明确标记的演示项目；不得借演示数据判断实际项目利润。');
  } else if(section==='followups'){
    const list=records.filter(x=>group(x.department)&&match(x.project));
    result.dataKind='recorded';result.source='App 已保存的人工跟进';result.period='各记录按操作时间标记';metric('跟进事项',list.length);
    rows(['部门','项目','事项','负责人','复查日','当前状态','原始依据','执行与复查过程','记录性质'],list.map(x=>[x.department,x.project,x.title,x.owner,x.due,x.status,x.baseline,x.actions.map(a=>`${a.date} ${a.status}：${a.text}`).join('\n'),/演示|示例/.test(JSON.stringify(x))?'人工填写的演示记录':'人工记录，业务真实性待复核']));
    result.notes.push('人工填报不是自动验收；未记录进展不代表从未执行。内容注明演示或示例的已保存记录也不得作为真实整改证明。JSON 内置演示交办仅由 demonstrations 返回。');
  } else if(section==='demonstrations'){
    result.dataKind='demo';result.source='明确标注的 PoC 演示补充';result.period='案例各自标注';
    rows(['类型','部门','项目','演示内容'],[
      ...data.demo.followups.filter(x=>group(x.department)&&match(x.project)).map(x=>['跟进演示',x.department,x.project,JSON.stringify(x)]),
      ...data.demo.cashProjects.filter(x=>group(x.department)&&match(x.name)).map(x=>['资金演示（原始金额单位：分）',x.department,x.name,JSON.stringify(x)]),
      ...data.demo.temporary.filter(x=>group(x.department)&&match(x.name)).map(x=>['临保演示（金额单位：分）',x.department,x.name,JSON.stringify(x)]),
    ]);result.notes.push('以下内容全部为演示补充，不是客户已确认的经营事实、负责人承诺或整改结果。');
  }
  result.totalRows=result.rows.length;
  result.nextOffset=offset+20<result.totalRows?offset+20:-1;
  result.rows=result.rows.slice(offset,offset+20).map(row=>row.map(value=>value.length>1600?value.slice(0,1600)+'…（节选，完整内容见跟进记录）':value));
  if(result.rows.some(row=>row.some(value=>value.endsWith('（节选，完整内容见跟进记录）'))))result.notes.push('长文本按字段节选，未返回的部分不能当作已核对；完整过程可在看板跟进记录中查看。');
  while(new TextEncoder().encode(JSON.stringify(result)).length>140000&&result.rows.length>1){result.rows.pop();result.nextOffset=offset+result.rows.length;}
  if(!result.totalRows&&project)result.notes.push('该精确项目在本次数据类别中没有返回记录；不代表业务上不存在该事项。');
  return result;
}
