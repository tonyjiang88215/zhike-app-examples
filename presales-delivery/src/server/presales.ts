import type {Source} from '../domain/types.js';
import {activePresalesStandard,isPresales,presalesStandard} from '../domain/presales.js';
import {check,id,object,oneOf,text} from '../domain/validation.js';
import {DeliveryStore} from './store.js';
import {BusinessContextReader} from './business-context.js';
import {recordSource,sourceDigest} from './record-sources.js';
import {inputSource,resolveInput,inspectedInput} from './input-evidence.js';
interface Ports {request<T>(path:string,method?:string,body?:unknown):Promise<T>;now():string}
/** 首版只编排已有获权记录和App来源快照，不写CRM笔记、事实或阶段。 */
export class Presales {
 constructor(private readonly store:DeliveryStore,private readonly ports:Ports){}
 async document(value:unknown){
  const v=object(value,['opportunityId','role','conversationId','messageId','reference','action','contextHash']),opportunityId=id(v.opportunityId),role=oneOf(v.role??'unknown',['customer','company','standard','unknown']),action=oneOf(v.action??'inspect',['inspect','save']);
  const state=await this.store.load(opportunityId);check(state&&isPresales(state),'请先打开当前商机的售前方案。');
  const {inputReference,resolved}=await resolveInput({conversationId:v.conversationId,messageId:v.messageId,reference:v.reference},this.ports);
  const inspection=await inspectedInput(inputReference,resolved);
  if(action==='inspect')return {status:'inspected' as const,message:'已读取上传说明和原文上下文，尚未保存资料。资料用途未由平台确认，请结合真实上下文判断；缺少归属时保持未知。',...inspection};
  check(v.contextHash===inspection.contextHash,'资料上下文已变化或尚未读取，请先查看最新上传说明和文档上下文。');
  if(role==='unknown')return {status:'needs_clarification' as const,message:'这段内容是客户提出的需求、我方现有产品说明，还是方案模板？归属未明确前不会保存为方案依据。',title:inspection.title};
  const source=await inputSource(role==='company'?'official':role==='standard'?'method':'customer',inputReference,resolved);
  await this.store.appendSources(opportunityId,[source]);
  return {status:'saved' as const,message:`已保存《${inspection.title}》中的${role==='company'?'产品资料':role==='customer'?'客户资料':'方案结构参考'}原句，可供当前方案使用。`,title:inspection.title};
 }
 async start(value:unknown){
  const v=object(value,['opportunityId']),opportunityId=id(v.opportunityId),reader=new BusinessContextReader(this.ports);
  const context=await reader.read({opportunityId}),existing=await this.store.load(opportunityId);
  check(!existing||isPresales(existing),'此商机保留旧版顾问流程资料。首版不会转换或覆盖，请选择尚未开展旧版工作的商机。');
  check(!existing?.commitment,'此商机已冻结成交资料，不能由售前入口覆盖。');
  const sources:Source[]=[presalesStandard],coverage:{kind:string;status:string;hasMore:boolean}[]=[];
  for(const kind of ['notes','activities'] as const){
   for(const accountId of [undefined,...(context.account.status==='ready'?[context.account.data.recordId]:[])]){
    const collected=await reader.collect(opportunityId,kind,accountId);coverage.push({kind:(accountId?'account-':'')+kind,status:collected.status,hasMore:collected.hasMore});
    for(const row of collected.items){if(sources.length>=61){coverage[coverage.length-1]!.hasMore=true;break;}if(!sources.some(source=>source.recordSource?.kind===kind&&source.recordSource.recordId===row.recordId))sources.push(await recordSource(row));}
   }
  }
  const state=await this.store.appendSources(opportunityId,sources);
  return {state,context,coverage,standard:{...activePresalesStandard(state),status:'reference' as const}};
 }
 async provide(value:unknown){
  const v=object(value,['opportunityId','role','title','text']),opportunityId=id(v.opportunityId),role=oneOf(v.role,['customer','company','standard']);
  const title=text(v.title,'资料名称',150);text(v.text,'资料正文',12000);const body=v.text as string;
  check(!/^https?:\/\/\S+$/.test(body),'首版不读取网址，请提供文档正文。');
  const state=await this.store.load(opportunityId);check(state&&isPresales(state),'请先打开当前商机的售前方案。');
  const hash=await sourceDigest(`${role}:${title}`,body),kind=role==='company'?'official':role==='standard'?'method':'customer';
  const sourceId=`provided-${role}-${hash.slice(0,40)}`;
  return this.store.appendSources(opportunityId,[{id:sourceId,kind,title:`用户提供：${title}`,text:body}],role==='standard'?sourceId:undefined);
 }
}
