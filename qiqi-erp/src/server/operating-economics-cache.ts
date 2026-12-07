import { getCurrentUser, getWorkspaceConnection, getSetting, setSetting, kv, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk';
import { createWorkspaceMemberErp } from './erp-api.js';
import { reader } from './project-workbench/read.js';
import { readProjectEconomics } from './project-economics.js';
import { reportProjectCode } from './project-report-xlsx.js';
import { financialAmount, financialId, financialRow } from './customer-financial-data.js';
import { forwardDate } from './customer-forward.js';
import { findCustomerSet } from './customer-mapping.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { allPages } from './mappings/pages.js';
import { listLinks, listRecords } from './zhike-open-api.js';
import type { OperatingEconomics, OperatingProjectEconomics } from '../shared/operating-economics.js';

export const ECONOMICS_CONFIG = 'operating-project-economics-v1';
export const ECONOMICS_TTL = 7 * 86400;
type Config = { version: 1; epoch: string; reportDefinitionId: string; currencyCode: string };
/** Setting只保存批次引用和租约；金额仅保存到有TTL的当前安装KV。 */
type Job = { version: 1; context: string; epoch: string; run: string; ids: string[]; cursor: number;
  status: 'running' | 'complete'; capturedAt: string; expiresAt: string; lease: { token: string; until: number } | null };
async function hash(value: unknown) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
async function config() {
  const setting=await getSetting(ECONOMICS_CONFIG),c=setting.value as Config|null;
  if(c&&(c.version!==1||typeof c.epoch!=='string'||!c.epoch||!c.reportDefinitionId||!/^[A-Z]{3}$/.test(c.currencyCode)))throw new Error('operating_economics_config_invalid');
  return {...setting,config:c};
}
async function scope() {
  const member=getCurrentUser().workspaceMemberId,connection=getWorkspaceConnection();
  const actor=await createWorkspaceMemberErp(member);
  const context=await hash([connection.id,connection.generation,actor.externalTenantId]);
  return {actor,context,key:`operating-economics-shared-job:${(await hash([connection.id,actor.externalTenantId])).slice(0,32)}`};
}
type Scope = Awaited<ReturnType<typeof scope>>;
async function job(s:Scope,c:Config) {
  const value=await getSetting(s.key),j=value.value as Job|null;
  if(!j||j.version!==1||j.context!==s.context||j.epoch!==c.epoch||!Number.isFinite(Date.parse(j.expiresAt))||Date.parse(j.expiresAt)<=Date.now())return {...value,job:null};
  if(!Array.isArray(j.ids)||j.ids.length>200||new Set(j.ids).size!==j.ids.length||!Number.isSafeInteger(j.cursor)||j.cursor<0||j.cursor>j.ids.length||!['running','complete'].includes(j.status))throw new Error('operating_economics_cache_invalid');
  j.ids.forEach(financialId);
  return {...value,job:j};
}
const partKey=(s:Scope,j:Job,index:number)=>`operating-economics:${s.context}:${j.epoch}:${j.run}:${index}`;
async function catalog(s:Scope) {
  const rows=await reader(s.actor.erp)('Project',['id','code','name','customerId','progressRate'],'billStatus in :activeStatuses',{activeStatuses:['BillStatus.effective','BillStatus.closed']});
  if(rows.length>200)throw new Error('operating_economics_project_limit');
  return rows;
}
async function mapped(s:Scope,items:OperatingProjectEconomics[]) {
  const [accounts,set]=await Promise.all([allPages(cursor=>listRecords('accounts',{limit:100,...(cursor?{cursor}:{})})),findCustomerSet({environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:s.actor.externalTenantId})]);
  const links=set?await allPages(cursor=>listLinks(set.id,{limit:100,...(cursor?{cursor}:{})})):[];
  const allowed=new Map(accounts.map(a=>[a.recordId,a.displayLabel])),byExternal=new Map<string,string>();
  for(const link of links){if(byExternal.has(link.externalId))throw new Error('operating_economics_mapping_ambiguous');if(allowed.has(link.localId))byExternal.set(link.externalId,link.localId);}
  return items.map(p=>{const id=p.customerId?byExternal.get(p.customerId):undefined;return {...p,accountId:id??null,accountName:id?allowed.get(id)!:null};});
}
async function view(s:Scope,c:Config,j:Job|null):Promise<OperatingEconomics> {
  const base:OperatingEconomics={status:'empty',epoch:c.epoch,currencyCode:c.currencyCode,capturedAt:null,expiresAt:null,completed:j?.cursor??0,total:j?.ids.length??0,items:[]};
  if(!j||j.status!=='complete')return {...base,status:j?'refreshing':'empty'};
  const items:OperatingProjectEconomics[]=[];
  for(let i=0;i<j.ids.length;i+=20){
    const raw=await kv.get(partKey(s,j,i));if(!raw)return {...base,status:'empty'};
    const part=JSON.parse(raw) as OperatingProjectEconomics[];
    if(!Array.isArray(part)||part.length!==Math.min(20,j.ids.length-i)||part.some((p,n)=>p.id!==j.ids[i+n]))throw new Error('operating_economics_cache_invalid');
    items.push(...part);
  }
  // 缓存不授予权限。每次进入仅批量核验项目可读范围，不重拉利润报表。
  const current=new Map((await catalog(s)).map(p=>[String(p.id),p]));
  // 共享批次必须覆盖当前可读项目；不能把其他人员的较小范围当作完整结果。
  if([...current].some(([id,p])=>!items.some(item=>item.id===id&&item.code===p.code)))return {...base,status:'empty'};
  const visible=items.filter(p=>current.get(p.id)?.code===p.code).map(p=>({...p,customerId:current.get(p.id)!.customerId?financialId(current.get(p.id)!.customerId):null}));
  const output=await mapped(s,visible);
  if((await config()).config?.epoch!==c.epoch)throw new Error('operating_economics_cache_cleared');
  console.warn('qiqi_operating_economics_cache_hit',{projects:visible.length});
  return {...base,status:'ready',capturedAt:j.capturedAt,expiresAt:j.expiresAt,items:output};
}
export async function readOperatingEconomics():Promise<OperatingEconomics> {
  const c=(await config()).config;
  if(!c)return {status:'not-configured',epoch:null,currencyCode:'CNY',capturedAt:null,expiresAt:null,completed:0,total:0,items:[]};
  const s=await scope();return view(s,c,(await job(s,c)).job);
}
export async function refreshOperatingEconomics():Promise<OperatingEconomics> {
  const c=(await config()).config;if(!c)throw new Error('operating_economics_not_configured');
  const s=await scope();let state=await job(s,c),j=state.job;
  if(j?.status==='complete'){
    const cached=await view(s,c,j);if(cached.status==='ready')return cached;
    j=null;
  }
  if(!j){
    const ids=(await catalog(s)).map(p=>financialId(p.id)).sort();
    const capturedAt=new Date().toISOString();
    j={version:1,context:s.context,epoch:c.epoch,run:crypto.randomUUID(),ids,cursor:0,status:'running',capturedAt,expiresAt:new Date(Date.parse(capturedAt)+ECONOMICS_TTL*1000).toISOString(),lease:null};
  }
  if(j.lease&&j.lease.until>Date.now())return view(s,c,j);
  const token=crypto.randomUUID();
  const locked={...j,lease:{token,until:Date.now()+120000}};
  await setSetting(s.key,locked as unknown as JsonValue,{expectedRevision:state.revision});
  try{
    const ids=j.ids.slice(j.cursor,j.cursor+20);
    if(ids.length){
      const reportCriteriaJson=JSON.stringify([
        {fieldName:'project.billStatusObject',operator:'in',values:['BillStatus.effective','BillStatus.closed']},
        ...['includeSubmittedBill','containsInit','showSubProject'].map(fieldName=>({fieldName,operator:'eq',values:[false]})),
      ]);
      const result=await readProjectEconomics({projectIds:ids,reportDefinitionId:c.reportDefinitionId,reportCriteriaJson},{request:s.actor.erp,allowMissing:true,compact:true});
      const report=financialRow(result.report);if(report.error)throw new Error('operating_economics_report_failed');
      const reports=report.projects as {projectCode:string;metrics:Record<string,unknown>}[];
      const part=result.projects.map(p=>{
        const metrics=reports.find(r=>r.projectCode===p.code)?.metrics;if(!metrics)throw new Error('operating_economics_report_invalid');
        const amount=(key:string)=>metrics[key]===undefined?null:financialAmount(metrics[key]);
        const progress=p.progressRate;
        const stages=Array.isArray(p.stages)?p.stages.map(financialRow):[];
        const pending=stages.filter(stage=>!stage.endDate&&stage.statusId!=='TaskStatus.done').sort((a,b)=>String(forwardDate(a.planEndDate)??'9999').localeCompare(String(forwardDate(b.planEndDate)??'9999')));
        const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
        const next=pending.find(stage=>{const date=forwardDate(stage.planEndDate);return date!==null&&date>=today;})??pending[0];
        return {id:financialId(p.id),code:reportProjectCode(p.code),name:String(p.name??p.code),customerId:p.customerId?financialId(p.customerId):null,
          progressRate:typeof progress==='number'&&Number.isFinite(progress)&&progress>=0&&progress<=1?progress:null,
          plannedFinish:forwardDate(p.planEndDate),nextStage:next?{name:String(next.name??''),plannedFinish:forwardDate(next.planEndDate)}:null,
          income:amount('主营业务收入'),cost:amount('主营业务成本'),grossProfit:amount('毛利'),received:amount('收款')};
      });
      // 输出和存储顺序使用已核验的固定ID范围，不依赖ERP返回排序。
      const ordered=ids.map(id=>part.find(p=>p.id===id)!);if(ordered.some(p=>!p))throw new Error('operating_economics_report_invalid');
      const bytes=JSON.stringify(ordered);if(new TextEncoder().encode(bytes).length>60*1024)throw new Error('operating_economics_cache_too_large');
      await kv.set(partKey(s,j,j.cursor),bytes,{ttlInSeconds:Math.max(1,Math.floor((Date.parse(j.expiresAt)-Date.now())/1000))});
    }
    const latest=await job(s,c);
    if((await config()).config?.epoch!==c.epoch||latest.job?.run!==j.run||latest.job.lease?.token!==token)throw new Error('operating_economics_cache_cleared');
    const cursor=Math.min(j.cursor+20,j.ids.length),next={...latest.job,cursor,status:cursor===j.ids.length?'complete' as const:'running' as const,lease:null};
    await setSetting(s.key,next as unknown as JsonValue,{expectedRevision:latest.revision});
    return view(s,c,next);
  }catch(error){
    const latest=await job(s,c);
    if(latest.job?.run===j.run&&latest.job.lease?.token===token)await setSetting(s.key,{...latest.job,lease:null} as unknown as JsonValue,{expectedRevision:latest.revision});
    throw error;
  }
}
export async function manageOperatingEconomics(input:{action:'status'|'save'|'clear';expectedRevision?:number;reportDefinitionId?:string;currencyCode?:string}) {
  await requireWorkspaceAdmin();
  if(!input||!['status','save','clear'].includes(input.action)||Object.keys(input).some(k=>!['action','expectedRevision','reportDefinitionId','currencyCode'].includes(k)))throw new Error('operating_economics_input_invalid');
  const current=await config();
  if(input.action!=='status'){
    if(current.revision!==input.expectedRevision)throw new Error('operating_economics_config_changed');
    const reportDefinitionId=input.action==='save'?financialId(input.reportDefinitionId):current.config?.reportDefinitionId;
    const currencyCode=input.action==='save'?input.currencyCode:current.config?.currencyCode;
    if(!reportDefinitionId||!currencyCode||!/^[A-Z]{3}$/.test(currencyCode))throw new Error('operating_economics_config_invalid');
    await setSetting(ECONOMICS_CONFIG,{version:1,epoch:crypto.randomUUID(),reportDefinitionId,currencyCode},{expectedRevision:current.revision});
  }
  const after=await config();return {revision:after.revision,reportDefinitionId:after.config?.reportDefinitionId??'',currencyCode:after.config?.currencyCode??'CNY',ttlDays:7,epoch:after.config?.epoch??null};
}
