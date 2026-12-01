import { getCurrentUser, getWorkspaceConnection, getSetting, kv } from '@77-zhike/app-sdk/server';
import { readCustomerBusinessCacheScope } from './business-view.js';
import type { CustomerBusinessView } from './business-data.js';
import type { FinancialDetail } from './customer-financial-data.js';

export const CUSTOMER_CACHE_SETTING = 'customer-business-cache-epoch';
export const CUSTOMER_CACHE_TTL = 7 * 24 * 60 * 60;
const CHUNK_BYTES = 60 * 1024, MAX_PARTS = 32;
const inFlight = new Map<string, Promise<Payload>>();
export type CustomerCacheInfo = { /** 原始读取时间，命中不续期或改为今天。 */ capturedAt: string; expiresAt: string; hit: boolean; /** KV写入完成才为true。 */ stored: boolean };
type Payload = CustomerBusinessView | FinancialDetail;
type Manifest = { version: 1; batch: string; parts: number; digest: string; capturedAt: string; expiresAt: string };
const safeCode = (error: unknown) => error instanceof Error && /^runtime_kv_[a-z_]+$/.test(error.message) ? error.message : 'customer_cache_unavailable';
async function hash(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(v => v.toString(16).padStart(2, '0')).join('');
}
export async function customerCacheSettingKey() {
  const c = getWorkspaceConnection();
  return `${CUSTOMER_CACHE_SETTING}:${(await hash(JSON.stringify([c.id,c.generation,getCurrentUser().workspaceMemberId]))).slice(0,40)}`;
}
function valid(value: Payload, kind: string, recordId: string) {
  if (!value || value.recordId !== recordId) return false;
  if (kind === 'summary') return 'source' in value && value.source === 'qiqi' && Array.isArray(value.contracts) && Number.isFinite(value.contractAmount);
  return 'projects' in value && value.status === 'ready' && Array.isArray(value.projects) && Array.isArray(value.currencies)
    && value.businessSnapshot?.recordId === recordId;
}
/** 已知权限缺口保留原标注；限流、超时或未知读取故障不能固化七天。 */
function cacheable(value: Payload) {
  if (!('projects' in value)) return true;
  const sources = [...Object.values(value.sources ?? {}),...Object.values(value.forward?.sources ?? {})];
  return sources.every(source => source.status !== 'unavailable'
    || ['qiqi_object_access_denied','qiqi_http_403'].includes(source.code));
}
async function read(base: string, kind: string, recordId: string) {
  try {
    const raw = await kv.get(`${base}:${kind}`); if (!raw) return null;
    const m = JSON.parse(raw) as Manifest;
    if (m.version !== 1 || !/^[a-f0-9-]{36}$/.test(m.batch) || !Number.isSafeInteger(m.parts) || m.parts < 1 || m.parts > MAX_PARTS
      || !/^[a-f0-9]{64}$/.test(m.digest) || !Number.isFinite(Date.parse(m.capturedAt)) || Date.parse(m.capturedAt) > Date.now()
      || Date.parse(m.expiresAt) <= Date.now() || Date.parse(m.expiresAt) - Date.parse(m.capturedAt) !== CUSTOMER_CACHE_TTL * 1000) return null;
    const pieces = await Promise.all(Array.from({length:m.parts}, (_, i) => kv.get(`${base}:${kind}:${m.batch}:${i}`)));
    if (pieces.some(v => v === null)) return null;
    const json = pieces.join(''); if (await hash(json) !== m.digest) return null;
    const value = JSON.parse(json) as Payload;
    return valid(value,kind,recordId) && cacheable(value) ? {value, info:{capturedAt:m.capturedAt,expiresAt:m.expiresAt,hit:true,stored:true}} : null;
  } catch (e) { console.warn('qiqi_customer_cache_read_failed', {code:safeCode(e)}); return null; }
}
async function write(base: string, kind: string, value: Payload, capturedAt: string) {
  try {
    const json = JSON.stringify(value), parts: string[] = [], bytes = new TextEncoder().encode(json);
    const decoder = new TextDecoder('utf-8',{fatal:true});
    for(let offset=0;offset<bytes.length;) {
      let end=Math.min(offset+CHUNK_BYTES,bytes.length);
      // 不把多字节码点截成两片，避免中文/emoji在解码时被替换。
      while(end<bytes.length&&(bytes[end]!&0xc0)===0x80)end--;
      parts.push(decoder.decode(bytes.subarray(offset,end)));offset=end;
      if(parts.length>MAX_PARTS)break;
    }
    if (!parts.length || parts.length > MAX_PARTS) { console.warn('qiqi_customer_cache_skipped', {code:'customer_cache_size_limit'}); return false; }
    const m: Manifest = {version:1,batch:crypto.randomUUID(),parts:parts.length,digest:await hash(json),capturedAt,
      expiresAt:new Date(Date.parse(capturedAt)+CUSTOMER_CACHE_TTL*1000).toISOString()};
    const ttl = Math.ceil((Date.parse(m.expiresAt)-Date.now())/1000); if (ttl <= 0) return false;
    await Promise.all(parts.map((part,i) => kv.set(`${base}:${kind}:${m.batch}:${i}`,part,{ttlInSeconds:ttl})));
    await kv.set(`${base}:${kind}`,JSON.stringify(m),{ttlInSeconds:ttl});
    return true;
  } catch (e) { console.warn('qiqi_customer_cache_write_failed',{code:safeCode(e)}); return false; }
}
/** generation写在读取前；迟到请求只写旧generation，不能覆盖强制刷新后的入口。 */
export async function cachedCustomer<T extends Payload>(kind: 'summary'|'financial', input: {recordId:string;forceRefresh?:boolean}, load:()=>Promise<T>): Promise<T> {
  const c=getWorkspaceConnection(), key=JSON.stringify([kind,c.id,c.generation,getCurrentUser().workspaceMemberId,input.recordId,!!input.forceRefresh]);
  const pending=inFlight.get(key); if(pending)return pending as Promise<T>;
  const promise=readCustomerCached(kind,input,load);inFlight.set(key,promise);
  try{return await promise;}finally{if(inFlight.get(key)===promise)inFlight.delete(key);}
}
async function readCustomerCached<T extends Payload>(kind: 'summary'|'financial', input: {recordId:string;forceRefresh?:boolean}, load:()=>Promise<T>): Promise<T> {
  const started=Date.now();
  const scope = await readCustomerBusinessCacheScope(input.recordId);
  const connection = getWorkspaceConnection(), member = getCurrentUser().workspaceMemberId;
  const setting = await getSetting(await customerCacheSettingKey());
  const epoch = setting.value === null ? 'initial' : String((setting.value as {epoch?:unknown}).epoch);
  if (epoch !== 'initial' && !/^[a-f0-9-]{36}$/.test(epoch)) throw new Error('customer_cache_setting_invalid');
  const root = `customer-cache-v1:${await hash(JSON.stringify([connection.id,connection.generation,member,input.recordId,scope.identity,epoch]))}`;
  let generation = 'initial';
  try {
    if (input.forceRefresh) { generation = crypto.randomUUID(); await kv.set(`${root}:generation`,generation,{ttlInSeconds:CUSTOMER_CACHE_TTL}); }
    else generation = await kv.get(`${root}:generation`) ?? 'initial';
  } catch (e) { console.warn('qiqi_customer_cache_generation_failed',{code:safeCode(e)}); return load(); }
  if (generation !== 'initial' && !/^[a-f0-9-]{36}$/.test(generation)) return load();
  const base = `${root}:${generation}`;
  if (!input.forceRefresh) {
    const cached = kind === 'summary' ? await read(base,'financial',input.recordId) ?? await read(base,'summary',input.recordId) : await read(base,kind,input.recordId);
    if (cached) {
      const full = 'businessSnapshot' in cached.value ? cached.value as FinancialDetail : null;
      const summary = full?.businessSnapshot ?? cached.value as CustomerBusinessView;
      if (summary.erpCustomerId !== scope.customerId) throw new Error('customer_cache_scope_mismatch');
      try {
        await scope.verify(full?.projects.map(p => p.id) ?? summary.contracts.flatMap(c => c.projectId ? [c.projectId] : []).filter((v,i,a)=>a.indexOf(v)===i));
        console.warn('qiqi_customer_cache_hit',{recordId:input.recordId,kind,elapsedMs:Date.now()-started});
        return {...(kind === 'summary' ? {...summary,...(full ? {financialSnapshot:{...full,cacheInfo:cached.info}} : {})} : cached.value),cacheInfo:cached.info} as T;
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'customer_cache_project_not_visible') throw error;
      }
    }
  }
  const capturedAt = new Date().toISOString(), value = await load();
  let stored = false;
  if (valid(value,kind,input.recordId) && cacheable(value) && (!('dataVisibility' in value) || value.dataVisibility === 'visible')) {
    stored = await write(base,kind,value,capturedAt);
    if (kind === 'financial' && 'businessSnapshot' in value && value.businessSnapshot) await write(base,'summary',value.businessSnapshot,capturedAt);
  }
  console.warn('qiqi_customer_cache_miss',{recordId:input.recordId,kind,elapsedMs:Date.now()-started});
  return {...value,cacheInfo:{capturedAt,expiresAt:new Date(Date.parse(capturedAt)+CUSTOMER_CACHE_TTL*1000).toISOString(),hit:false,stored}};
}
