import { getSetting, setSetting, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { CUSTOMER_CACHE_TTL, customerCacheSettingKey } from '../customer-business-cache.js';
import { connectionContext } from '../erp-context.js';
import { findCustomerSet } from '../customer-mapping.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { allPages } from '../mappings/pages.js';
import { listLinks, getRecord, OpenApiDataError } from '../zhike-open-api.js';
import readFinancial from './read-customer-financial-detail.server.js';

type Input = {action:'status'|'begin'|'warm'|'finish';recordId?:string;expectedRevision?:number;epoch?:string};
const WARM_INTERVAL_MS = 60_000;
type State = {epoch:string;startedAt:string;finishedAt:string|null;/** 同成员维护请求的开始间隔，跨页面或重新开始仍生效。 */ lastWarmStartedAt?:string|null;/** 本轮获权客户固定范围，后续调用不能扩大。 */ customerIds:string[];/** 仅KV完整写入后计入完成。 */ completedIds:string[]};
const nextAllowedAt = (state:State|null) => state?.lastWarmStartedAt
  ? new Date(Date.parse(state.lastWarmStartedAt)+WARM_INTERVAL_MS).toISOString() : null;
async function customers() {
  const context=await connectionContext(),set=await findCustomerSet({environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:context.externalTenantId});
  const links=set?await allPages(cursor=>listLinks(set.id,{limit:100,...(cursor?{cursor}:{})})):[];
  if(links.length>200)throw new Error('customer_cache_customer_limit');
  const result:{id:string;label:string}[]=[];
  for(let i=0;i<links.length;i+=10) {
    const group=await Promise.allSettled(links.slice(i,i+10).map(link=>getRecord('accounts',link.localId)));
    for(const r of group) {
      if(r.status==='fulfilled')result.push({id:r.value.recordId,label:r.value.displayLabel});
      else if(!(r.reason instanceof OpenApiDataError)||![403,404].includes(r.reason.status))throw r.reason;
    }
  }
  return result;
}
export default async function manageCustomerBusinessCache(input: Input) {
  await requireWorkspaceAdmin();
  if(!['status','begin','warm','finish'].includes(input.action))throw new Error('customer_cache_action_invalid');
  const key=await customerCacheSettingKey(),current=await getSetting(key),state=current.value as State|null;
  if(state&&(!Array.isArray(state.customerIds)||!Array.isArray(state.completedIds)))throw new Error('customer_cache_setting_invalid');
  let saved=current,roster:{id:string;label:string}[]=[];
  if(input.action==='warm') {
    if(!input.epoch||state?.epoch!==input.epoch||!input.recordId||!state.customerIds.includes(input.recordId))throw new Error('customer_cache_refresh_changed');
    const allowed=nextAllowedAt(state);
    if(allowed&&Date.parse(allowed)>Date.now())throw new Error('customer_cache_refresh_wait');
    // 先以CAS占用读取窗口；并发页面不能同时把整批ERP请求打出去。
    await setSetting(key,{...state,lastWarmStartedAt:new Date().toISOString()},{expectedRevision:current.revision});
    const value=await readFinancial({object:'accounts',recordId:input.recordId,forceRefresh:true});
    const after=await getSetting(key),latest=after.value as State|null;
    if(latest?.epoch!==input.epoch)throw new Error('customer_cache_refresh_changed');
    if(value.status!=='ready')throw new Error('customer_cache_not_visible');
    if(value.cacheInfo?.stored!==true)throw new Error('customer_cache_not_stored');
    saved=await setSetting(key,{...latest,completedIds:[...new Set([...latest.completedIds,input.recordId])]}, {expectedRevision:after.revision});
  }else if(input.action==='finish') {
    if(input.expectedRevision!==current.revision||state?.epoch!==input.epoch||!state||state.customerIds.some(id=>!state.completedIds.includes(id)))throw new Error('customer_cache_refresh_incomplete');
    saved=await setSetting(key,{...state,finishedAt:new Date().toISOString()},{expectedRevision:current.revision});
  }else {
    roster=await customers();
    if(input.action==='begin') {
      if(input.expectedRevision!==current.revision)throw new Error('customer_cache_refresh_changed');
      saved=await setSetting(key,{epoch:crypto.randomUUID(),startedAt:new Date().toISOString(),finishedAt:null,lastWarmStartedAt:state?.lastWarmStartedAt??null,customerIds:roster.map(c=>c.id),completedIds:[]},{expectedRevision:current.revision});
    }
  }
  const next=saved.value as State|null;
  return {revision:saved.revision,epoch:next?.epoch??null,ttlDays:CUSTOMER_CACHE_TTL/86400,startedAt:next?.startedAt??null,
    finishedAt:next?.finishedAt??null,nextAllowedAt:nextAllowedAt(next),customers:roster,completedCount:next?.completedIds.length??0,totalCount:next?.customerIds.length??0};
}
