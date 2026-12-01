import { ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { limits } from './store.js';
import { check } from '../domain/validation.js';

const origin='https://api-clm.77hub.com/v1';
export class PlatformError extends Error {constructor(public readonly status:number){super(status===403 || status===404 ? '当前成员无权读取商机或附件，请核对授权。' : `平台请求失败（${status}），本次未确认保存，请刷新核对后重试。`);}}
async function bounded(response:Response,max:number):Promise<string> {
  const reader=response.body?.getReader();check(reader,'平台返回了空内容。');const chunks:Uint8Array[]=[];let length=0;
  try{while(true){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;check(length<=max,'平台返回内容超出本次读取范围。');chunks.push(part.value);}}
  finally{await reader.cancel();reader.releaseLock();}
  const all=new Uint8Array(length);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}return new TextDecoder('utf-8',{fatal:true}).decode(all);
}
function headers():Record<string,string> {
  check(typeof ZHIKE_CURRENT_USER_TOKEN==='string' && ZHIKE_CURRENT_USER_TOKEN.length,'本 App 需要当前成员授权，请管理员核对 User scopes 后重开。');
  return {authorization:`Bearer ${ZHIKE_CURRENT_USER_TOKEN}`};
}
/** 根记录、目录和文件始终使用当前成员，不回落到安装 Token。 */
export const platform = {
  async readBytes(path:string,max:number):Promise<Uint8Array>{
    const response=await fetch(origin+path,{headers:headers(),redirect:'manual',signal:AbortSignal.timeout(25000)});
    if(!response.ok)throw new PlatformError(response.status);
    const reader=response.body?.getReader();check(reader,'文件内容为空。');const chunks:Uint8Array[]=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;check(size<=max,'文件超过本次读取范围。');chunks.push(value);}}
    finally{await reader.cancel();reader.releaseLock();}
    const result=new Uint8Array(size);let offset=0;for(const part of chunks){result.set(part,offset);offset+=part.byteLength;}return result;
  },
  async request<T>(path:string,method='GET',body?:unknown,key?:string,revision?:number):Promise<T> {
    const h=headers(),form=body instanceof FormData;if(key)h['idempotency-key']=key;if(body!==undefined && !form)h['content-type']='application/json';
    if(revision!==undefined){check(Number.isSafeInteger(revision)&&revision>0,'目录版本不合法。');h['if-match']=`"${revision}"`;}
    const r=await fetch(origin+path,{method,headers:h,redirect:'manual',signal:AbortSignal.timeout(25000),...(body===undefined?{}:{body:form?body:JSON.stringify(body)})});
    if(!r.ok)throw new PlatformError(r.status);return JSON.parse(await bounded(r,limits.responseBytes)) as T;
  },
  async downloadUrl(path:string):Promise<string> {
    const r=await fetch(origin+path,{headers:headers(),redirect:'manual',signal:AbortSignal.timeout(25000)});
    if(r.status!==302)throw new PlatformError(r.status);const value=r.headers.get('location');check(value,'附件下载地址缺失。');
    const url=new URL(value);check(url.protocol==='https:' && !url.username && !url.password,'附件下载地址不合法。');return url.href;
  },
  async download(path:string):Promise<string> {
    const signal=AbortSignal.timeout(25000),r=await fetch(origin+path,{headers:headers(),redirect:'manual',signal});
    if(r.status!==302)throw new PlatformError(r.status);const location=r.headers.get('location');check(location,'附件下载地址缺失。');
    const url=new URL(location);check(url.protocol==='https:' && !url.username && !url.password,'附件下载地址不合法。');
    const file=await fetch(url.href,{redirect:'manual',credentials:'omit',signal});if(!file.ok)throw new PlatformError(file.status);
    return bounded(file,limits.snapshotBytes);
  },
};
