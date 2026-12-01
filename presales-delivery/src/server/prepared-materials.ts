import type {Source} from '../domain/types.js';
import {materialKind,parseMaterialReference,type PreparedMaterial,type MaterialReference} from '../domain/prepared-materials.js';
import {check,id,object,oneOf,text} from '../domain/validation.js';
import type {DeliveryStore} from './store.js';
import {BusinessContextReader} from './business-context.js';
import {sourceDigest} from './record-sources.js';
interface Ports {request<T>(path:string,method?:string,body?:unknown):Promise<T>;memberId?():string;kv?:{get(key:string):Promise<string|null>;set(key:string,value:string):Promise<unknown>}}

export async function preparedSources(material:PreparedMaterial):Promise<Source[]> {
 check(['ready','needs_clarification'].includes(material.status)&&material.analysis&&material.segments,'资料尚未整理完成。');
 const result:Source[]=[];
 for(const role of ['company','customer','standard','internal'] as const){
  const ordinals=material.analysis.blocks.filter(block=>block.role===role).map(block=>block.ordinal);
  if(!ordinals.length)continue;
  const segments=material.segments.filter(segment=>ordinals.includes(segment.ordinal));
  check(segments.length===ordinals.length,'整理结果与原文覆盖不一致。');
  const body=segments.map(segment=>segment.text).join('\n\n');text(body,'本次编写资料',12000);
  const materialReference:MaterialReference={preparationId:material.preparationId,attachmentId:material.attachmentId,
   revisionId:material.revisionId,sha256:material.sha256,role,ordinals};
  const title=`文档：${material.fileName.slice(0,110)}`;
  const hash=await sourceDigest('prepared-material',JSON.stringify([materialReference,body]));
  result.push({id:`material-${hash.slice(0,40)}`,title,kind:materialKind(role),text:body,materialReference});
 }
 check(result.length>0,'资料用途还不明确，请先补充用途。');
 return result;
}
export async function verifyPreparedSources(sources:readonly Source[],ports:Ports):Promise<void>{
 const loaded=new Map<string,Source[]>();
 for(const source of sources.filter(s=>s.materialReference)){
  const ref=parseMaterialReference(source.materialReference);
  if(!loaded.has(ref.preparationId))loaded.set(ref.preparationId,await preparedSources(await ports.request<PreparedMaterial>(`/input-material-preparations/${ref.preparationId}`)));
  const actual=loaded.get(ref.preparationId)!.find(s=>s.id===source.id);
  check(actual&&actual.kind===source.kind&&actual.title===source.title&&actual.text===source.text&&!source.recordSource&&!source.inputReference&&!source.url&&JSON.stringify(actual.materialReference)===JSON.stringify(ref),'整理资料的正文或用途已失配，请重新整理。');
 }
}
export class PreparedMaterials {
 constructor(private readonly store:DeliveryStore,private readonly ports:Ports){}
 private key(opportunityId:string){return `material-exclusions-v1:${id(this.ports.memberId!())}:${opportunityId}`;}
 private async exclusions(opportunityId:string):Promise<string[]>{
  const raw=await this.ports.kv?.get(this.key(opportunityId));
  return raw?JSON.parse(raw).map(id):[];
 }
 async exclude(value:unknown){
  const v=object(value,['opportunityId','preparationId','excluded']),opportunityId=id(v.opportunityId),preparationId=id(v.preparationId);
  check(await this.store.load(opportunityId),'请先打开售前方案。');check(typeof v.excluded==='boolean'&&this.ports.kv,'资料选择不可用。');
  const page=await this.ports.request<{items:PreparedMaterial[]}>(`/input-material-preparations?contextKey=presales:${opportunityId}`);
  check(page.items.some(item=>item.preparationId===preparationId),'资料不属于本商机。');
  const actual=await this.ports.request<PreparedMaterial>(`/input-material-preparations/${preparationId}`);
  check(actual.preparationId===preparationId,'资料身份不一致。');
  const current=await this.exclusions(opportunityId),next=v.excluded?[...new Set([...current,preparationId])]:current.filter(key=>key!==preparationId);
  check(next.length<=100,'暂不引用的资料较多，请先核对本次资料。');
  await this.ports.kv!.set(this.key(opportunityId),JSON.stringify(next));return this.sync(opportunityId);
 }
 async discover(opportunityId:string,known:PreparedMaterial[]){
  const context=await new BusinessContextReader({...this.ports,now:()=>new Date().toISOString()}).overview({opportunityId});
  const roots=[{objectSlug:'opportunities',recordId:opportunityId},...(context.account.status==='ready'?[{objectSlug:'accounts',recordId:context.account.data.recordId}]:[])];
  const intake:{key:string;fileId:string;name:string;message:string}[]=[],excluded=await this.exclusions(opportunityId);
  for(const root of roots){let cursor:string|undefined;const cursors=new Set<string>();
   for(let index=0;index<3;index++){
    let page:{items:{fileId:string;name:string;objectSlug:string;recordId:string}[];nextCursor:string|null};
    try{page=await this.ports.request(`/objects/${root.objectSlug}/records/${root.recordId}/files?limit=30${cursor?'&cursor='+encodeURIComponent(cursor):''}`);}catch(error){const status=(error as {status?:number}).status;if(status===403||status===404)break;throw error;}
    for(const file of page.items){check(file.objectSlug===root.objectSlug&&file.recordId===root.recordId,'附件不属于目标业务记录。');
     if(/^[a-f0-9]{64}\.txt$/.test(file.name)||!/\.(pdf|docx?|txt|md)$/i.test(file.name)||known.some(item=>item.attachmentId===file.fileId))continue;
     const key=`file-${(await sourceDigest(JSON.stringify(root),file.fileId)).slice(0,40)}`;if(excluded.includes(key))continue;
     try{const prepared=await this.ports.request<PreparedMaterial>('/input-material-preparations','POST',{attachmentId:file.fileId,contextKey:`presales:${opportunityId}`,description:'当前业务记录的原附件；用途须按正文判断，不能由文件名判断。',purposeHint:'auto',source:{kind:'record_file',...root}});check(prepared.attachmentId===file.fileId&&prepared.preparationId,'附件整理回执不一致。');known.push(prepared);}
     catch(error){const status=(error as {status?:number}).status;if(status===403||status===404)continue;intake.push({key,fileId:file.fileId,name:file.name,message:status===409?'正在等待原附件解析；就绪后自动接续':'附件暂未受理，可稍后重试或本次暂不引用'});}
    }
    if(!page.nextCursor)break;if(cursors.has(page.nextCursor))throw new Error('附件分页未前进。');cursors.add(page.nextCursor);cursor=page.nextCursor;
    if(index===2)intake.push({key:`more-${root.objectSlug}`,fileId:'',name:'更多业务附件',message:'本次已读取前 90 份附件，请在原记录核对其余资料。'});
   }
  }return intake;
 }
 async skipFile(value:unknown){const v=object(value,['opportunityId','key']),opportunityId=id(v.opportunityId),key=id(v.key);check(await this.store.load(opportunityId),'请先打开售前方案。');const current=await this.exclusions(opportunityId);check(current.length<100&&this.ports.kv,'资料选择不可用。');await this.ports.kv.set(this.key(opportunityId),JSON.stringify([...new Set([...current,key])]));return this.sync(opportunityId);}
 async prepare(value:unknown){
  const v=object(value,['opportunityId','fileId','description','purposeHint','retryOf','source']);
  const opportunityId=id(v.opportunityId);check(await this.store.load(opportunityId),'请先打开售前方案。');
  if(v.source){const source=object(v.source,['kind','objectSlug','recordId']);check(source.kind==='record_file','附件来源不正确。');const context=await new BusinessContextReader({...this.ports,now:()=>new Date().toISOString()}).overview({opportunityId});check(source.objectSlug==='opportunities'&&source.recordId===opportunityId||source.objectSlug==='accounts'&&context.account.status==='ready'&&source.recordId===context.account.data.recordId,'附件不属于当前商机或关联客户。');}
  const description=v.description===undefined?'':v.description;check(typeof description==='string'&&description.length<=4000,'资料说明超过本次容量。');
  return this.ports.request<PreparedMaterial>('/input-material-preparations','POST',{attachmentId:id(v.fileId),contextKey:`presales:${opportunityId}`,description,
   ...(v.source?{source:v.source}:{}),purposeHint:oneOf(v.purposeHint??'auto',['auto','customer','company','standard','internal']),...(v.retryOf?{retryOf:id(v.retryOf)}:{})});
 }
 async sync(value:unknown){
  const opportunityId=id(value),state=await this.store.load(opportunityId);check(state,'请先打开售前方案。');
  const {items}=await this.ports.request<{items:PreparedMaterial[]}>(`/input-material-preparations?contextKey=presales:${opportunityId}`);
  const intake=await this.discover(opportunityId,items);
  const latest=new Map<string,PreparedMaterial>();for(const item of items)if(!latest.has(item.attachmentId))latest.set(item.attachmentId,item);
  const excluded=await this.exclusions(opportunityId),materials=[...latest.values()].map(item=>({...item,excluded:excluded.includes(item.preparationId)})),additions:Source[]=[];
  for(const item of materials.filter(item=>!item.excluded&&(item.status==='ready'||item.status==='needs_clarification'&&item.analysis?.blocks.some(block=>['company','customer','standard','internal'].includes(block.role))))){
   if(state.sources.some(source=>source.materialReference?.preparationId===item.preparationId))continue;
   additions.push(...await preparedSources(await this.ports.request<PreparedMaterial>(`/input-material-preparations/${id(item.preparationId)}`)));
  }
  return {intake,materials,state:additions.length?await this.store.appendSources(opportunityId,additions):state};
 }
}
