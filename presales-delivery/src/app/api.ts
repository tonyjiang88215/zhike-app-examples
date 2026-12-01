import delivery from '../server/functions/delivery.server';
import type { JsonValue } from '@77-zhike/app-sdk';
export async function call<T>(action:string,payload?:unknown):Promise<T> {
  const result=await delivery(JSON.parse(JSON.stringify({action,...(payload===undefined?{}:{payload})})) as JsonValue);
  if(result && typeof result==='object' && !Array.isArray(result) && typeof result.error==='string')throw new Error(result.error);
  return result as unknown as T;
}
export const message=(error:unknown)=>error instanceof Error?error.message:'操作尚未完成，请刷新核对后重试。';
