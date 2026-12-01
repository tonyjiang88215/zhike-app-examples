export const ready=rows=>({status:'ready',rows});
const people=[{id:'manager',name:'经理',rankId:'rank-m'},{id:'engineer',name:'develop',rankId:'rank-e'}];
const rates=[{id:'rank-m',laborCostHour:800,laborCostDay:5000,isDisabled:false},{id:'rank-e',laborCostHour:600,laborCostDay:3500,isDisabled:false}];
const assignment=(taskId,userId,days,start,end)=>({id:`${taskId}-${userId}`,taskId,userId,scheduledDuration:days,scheduledEnter:start,scheduledLeave:end,projectRoleId:null});
const task=(id,start,end,days,ids,status,actualHours)=>({id,name:({discovery:'需求',design:'设计',develop:'开发',acceptance:'验收'})[id]??id,projectId:'p1',scheduleId:'schedule',elementTypeId:'TaskSpec',isLeaf:true,parentId:null,scheduledStart:start,scheduledFinish:end,statusId:status,actualFinish:status==='TaskStatus.done'?end:null,workingHoursEffective:actualHours,
  assignmentsCount:ids.length,assignments:ids.map(uid=>assignment(id,uid,days,start,end))});
const actual=(id,tid,userId,hours,dateFrom,dateThru,rate)=>({id,projectId:'p1',projectTaskId:tid,indvRoleId:userId,indvRoleTypeId:'User',rankId:userId==='manager'?'rank-m':'rank-e',dateFrom,dateThru,hours,days:hours/8,costRate:rate,workCost:hours*rate,timesheet:{id:'sheet',billStatus:'BillStatus.effective',costRateTypeId:'WorkCostRateType.hourly',currency:{code:'CNY'}}});
export const laborFixture=()=>({asOfDate:'2026-10-15',currencyCode:'CNY',projects:[{id:'p1',label:'演示项目',shared:false,ownershipUnknown:false}],sources:{
  laborProfiles:ready([{id:'p1',convRateD2h:8,membersCount:2,members:people.map(p=>({id:`member-${p.id}`,projectId:'p1',userId:p.id,rankId:p.rankId,projectStageId:null}))}]),
  tasks:ready([{id:'schedule',projectId:'p1',billStatus:'BillStatus.effective',isChangeBill:false,changeVersion:0,tasksCount:4,tasks:[
    task('discovery','2026-10-09','2026-10-12',2,['manager','engineer'],'TaskStatus.done',32),
    task('design','2026-10-13','2026-10-16',4,['manager','engineer'],'TaskStatus.doing',48),
    task('develop','2026-10-19','2026-10-27',7,['engineer'],'TaskStatus.todo',0),
    task('acceptance','2026-10-28','2026-10-30',3,['manager','engineer'],'TaskStatus.todo',0),
  ]}]),workTasks:ready([]),laborUsers:ready(people.map(p=>({...p}))),laborRanks:ready(rates.map(r=>({...r}))),
  laborActual:ready([actual('l1','discovery','manager',16,'2026-10-09','2026-10-12',800),actual('l2','discovery','engineer',16,'2026-10-09','2026-10-12',600),actual('l3','design','manager',24,'2026-10-13','2026-10-15',800),actual('l4','design','engineer',24,'2026-10-13','2026-10-15',600)]),
}});
