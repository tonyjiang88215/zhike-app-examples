/** 原始历史 JSON 仅驻留服务端；按登录成员授权裁剪后再返回 Worker。 */
export function projectDashboard(source, access) {
  const d=structuredClone(source);
  if(access.role==='owner')return d;
  const group=access.department, r=d.review;
  const byName=xs=>xs.filter(x=>x.name===group);
  const tuple=xs=>xs.filter(x=>x[0]===group);
  d.departments=byName(d.departments);
  d.company=null;
  d.temporary.groups=byName(d.temporary.groups);
  delete d.temporary.total;delete d.temporary.managementTotal;
  d.financeArchive.groups=byName(d.financeArchive.groups);
  d.financeArchive.company=null;
  d.financeArchive.economics=d.financeArchive.economics.filter(x=>x.department===group);
  for(const k of ['staffing','configBands','configExceptions','boardConfig','acknowledgments','ackProjects'])r[k]=tuple(r[k]);
  r.staffingTotals=null;r.daily=[];r.peopleAlerts=[];r.financeAlerts=[];
  r.scheduleGroups=tuple(r.scheduleGroups);
  r.dynamics=r.dynamics.filter(x=>x[1]===group);
  r.age.groups=tuple(r.age.groups);r.age.company=[];
  r.projectManagement.long=tuple(r.projectManagement.long);
  r.projectManagement.temporary=tuple(r.projectManagement.temporary);
  r.projectManagement.longTotals=null;r.projectManagement.temporaryTotals=null;
  r.inspections.groups=byName(r.inspections.groups);
  r.inspections.records=r.inspections.records.filter(x=>x.department===group);
  const names=new Set(r.inspections.records.map(x=>x.project));
  r.inspections.companyProjects=r.inspections.companyProjects.filter(x=>names.has(x.name));
  r.inspections.total=null;r.inspections.items=[];r.inspections.subtypes=[];r.inspections.priorCategories=[];
  for(const k of ['followups','cashProjects','temporary'])d.demo[k]=d.demo[k].filter(x=>x.department===group);
  // 首期的项目人员、逐笔收款与年龄名册只采集了管理二部。
  if(group!=='管理二部'){
    d.people=null;d.finance={projects:[]};
    d.verified={personnel:{staffingAndCertification:{},weeklyMovement:{projects:[]}},finance:{records:[]},age:{projects:[]},projectPeople:{projects:[]},quality:{}};
    r.projectStaffing=[];r.schedule=[];r.age.manager=[];
    d.demo.dailyB2=[];d.demo.alertsB2=[];
  }
  return d;
}
