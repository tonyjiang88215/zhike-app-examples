import {Destinations} from '@77-zhike/app-sdk/client';
const standardObjects=new Set(['accounts','contacts','opportunities','tasks','activities']);
/** SDK无独立笔记详情目标，沿用客户资料中的笔记入口；缺少客户身份时只展示原文。 */
export function operatingSourceDestination(source:{objectSlug?:string;recordId?:string},accountId?:string){
  const valid=(id:string|undefined):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
  if(source.objectSlug==='notes')return valid(accountId)?Destinations.record({object:'accounts',recordId:accountId}):null;
  if(!source.objectSlug||!valid(source.recordId)||!standardObjects.has(source.objectSlug)&&!/^custom_[a-z0-9_]{1,92}$/.test(source.objectSlug))return null;
  return Destinations.record({object:source.objectSlug,recordId:source.recordId});
}
