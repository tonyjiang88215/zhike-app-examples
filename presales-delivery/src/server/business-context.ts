import type {JsonValue} from '@77-zhike/app-sdk';
import type {BusinessContext,CommunicationKind,CommunicationPage,CommunicationSource,ContextRecord,ContextSection,TruthData} from '../domain/business-context.js';
import {check,id,integer,list,object,oneOf,text,UserError} from '../domain/validation.js';
import {parseTruth} from './context-truth.js';

interface ReadPorts {request<T>(path:string,method?:string,body?:unknown):Promise<T>;now():string}
interface Field {
  fieldSlug:string;label:string;recordReadable:boolean;recordFilterable:boolean;recordFilterOperators:string[];recordSortable:boolean;
  relation:{cardinality:'one'|'many';targetObjectSlug:string}|null;options:{value:string;label:string}[];
}
const unavailable=<T>(reason:'forbidden_or_missing'|'unsupported'|'not_linked'):ContextSection<T>=>({status:'unavailable',reason});
async function section<T>(read:()=>Promise<T>):Promise<ContextSection<T>> {
  try{return {status:'ready',data:await read()};}
  catch(error){const status=error&&typeof error==='object'&&'status' in error?error.status:undefined;return status===403||status===404?unavailable('forbidden_or_missing'):{status:'failed',reason:'read_failed'};}
}
function boolean(value:unknown):boolean {check(typeof value==='boolean','字段能力格式错误。');return value;}
function json(value:unknown,depth=0):JsonValue {
  check(depth<=16,'字段值层级超限。');
  if(value===null||typeof value==='string'||typeof value==='boolean')return value;
  if(typeof value==='number'){check(Number.isFinite(value),'字段值格式错误。');return value;}
  if(Array.isArray(value))return value.map(v=>json(v,depth+1));
  return Object.fromEntries(Object.entries(object(value)).map(([k,v])=>[k,json(v,depth+1)]));
}
function display(value:JsonValue,field:Field):string {
  if(value===null)return '未填写';
  if(Array.isArray(value))return value.map(v=>display(v,field)).join('、');
  if(typeof value==='boolean')return value?'是':'否';
  if(typeof value==='object')return JSON.stringify(value);
  return field.options.find(o=>o.value===value)?.label??String(value);
}
function timestamp(value:unknown):string {const result=text(value,'原文时间',100);check(!Number.isNaN(Date.parse(result)),'原文时间格式错误。');return result;}

/** 当前成员OpenAPI的只读编排，不读写App快照、设置、KV，也不触发模型。 */
export class BusinessContextReader {
  constructor(private readonly ports:ReadPorts){}
  private async root(opportunityId:string):Promise<unknown> {return this.ports.request(`/objects/opportunities/records/${opportunityId}`);}
  private async schema(slug:string):Promise<Field[]> {
    const raw=object(await this.ports.request(`/objects/${slug}`));check(object(raw.object).objectSlug===slug,'对象Schema身份错误。');
    const seen=new Set<string>();
    return list(raw.fields,1000).map(value=>{
      const v=object(value),fieldSlug=text(v.fieldSlug,'字段标识',100);check(/^[a-z][a-z0-9_]*$/.test(fieldSlug)&&!seen.has(fieldSlug),'字段Schema不合法。');seen.add(fieldSlug);
      const r=v.relation===null||v.relation===undefined?null:object(v.relation);
      return {fieldSlug,label:text(v.label,'字段名称',500),recordReadable:boolean(v.recordReadable),recordFilterable:boolean(v.recordFilterable),recordFilterOperators:list(v.recordFilterOperators,20).map(v=>text(v,'筛选操作符',40)),recordSortable:boolean(v.recordSortable),
        relation:r?{cardinality:oneOf(r.cardinality,['one','many']),targetObjectSlug:text(r.targetObjectSlug,'关联对象',160)}:null,
        options:list(v.options,1000).map(raw=>{const o=object(raw);return {value:text(o.value,'选项值',1000),label:text(o.label,'选项名称',1000)};}),};
    });
  }
  private record(value:unknown,slug:string,recordId:string,fields:Field[]):ContextRecord {
    const row=object(value);check(row.objectSlug===slug&&row.recordId===recordId,'业务记录来源不一致。');const values=object(row.values);
    check(typeof row.displayLabel==='string'&&row.displayLabel.length<=2000,'记录名称格式错误。');
    return {objectSlug:slug,recordId,displayLabel:row.displayLabel,revision:integer(row.revision,'记录版本',0,Number.MAX_SAFE_INTEGER),fields:fields.filter(f=>f.recordReadable&&Object.hasOwn(values,f.fieldSlug)).map(f=>{
      const value=json(values[f.fieldSlug]);return {fieldSlug:f.fieldSlug,label:f.label,value,displayValue:display(value,f)};
    })};
  }
  private async account(root:ContextRecord,fields:Field[]):Promise<ContextSection<ContextRecord>> {
    const relation=fields.find(f=>f.fieldSlug==='account_id'&&f.recordReadable&&f.relation?.cardinality==='one'&&f.relation.targetObjectSlug==='accounts');
    const linked=relation&&root.fields.find(f=>f.fieldSlug===relation.fieldSlug)?.value;
    if(linked===undefined||linked===null||!relation)return unavailable('not_linked');
    return section(async()=>{const accountId=id(linked),value=await this.ports.request(`/objects/accounts/records/${accountId}`);return this.record(value,'accounts',accountId,await this.schema('accounts'));});
  }
  private async sourceBody(opportunityId:string,kind:CommunicationKind,recordId:string):Promise<CommunicationSource> {
    const row=object(await this.ports.request(`/${kind}/${recordId}`)),identity=object(row.id);
    check(identity[kind==='notes'?'noteId':'activityId']===recordId,'沟通记录身份不一致。');
    const related=list(row.relatedRecords,100).map(v=>object(v));
    const direct=related.some(r=>r.objectSlug==='opportunities'&&r.recordId===opportunityId);
    if(!direct){const raw=await this.root(opportunityId),fields=await this.schema('opportunities'),root=this.record(raw,'opportunities',opportunityId,fields),account=await this.account(root,fields);check(account.status==='ready'&&related.some(r=>r.objectSlug==='accounts'&&r.recordId===account.data.recordId)&&!related.some(r=>r.objectSlug==='opportunities'),'沟通记录不属于当前商机或客户公共背景。');}
    const content=kind==='notes'?row.content:row.summary;check(typeof content==='string'&&content.length<=120000,'沟通原文格式错误或超出读取范围。');
    const title=kind==='notes'?text(row.title,'笔记标题',2000):(content.length>80?`${content.slice(0,80)}…`:content)||text(row.activityType,'活动类型',100);
    return {opportunityId,kind,recordId,title,content,origin:kind==='notes'?'note':'activity_summary',createdAt:timestamp(row.createdAt),updatedAt:timestamp(row.updatedAt),observedAt:this.ports.now()};
  }
  private async communication(opportunityId:string,kind:CommunicationKind,cursor?:string,accountId?:string):Promise<ContextSection<CommunicationPage>> {
    // 关联字段为query-only，不要求recordReadable；每份原文另通过详情核对归属。
    const schema=await section(()=>this.schema(kind));if(schema.status!=='ready')return schema;
    const relation=schema.data.find(f=>f.fieldSlug===(accountId?'account_id':'opportunity_id')&&f.recordFilterable&&f.recordFilterOperators.includes('eq')&&f.relation?.cardinality==='one'&&f.relation.targetObjectSlug===(accountId?'accounts':'opportunities'));
    if(!relation)return unavailable('unsupported');
    return section(async()=>{
      const sortable=schema.data.find(f=>f.fieldSlug==='updated_at'&&f.recordSortable);
      const identity=schema.data.find(f=>f.fieldSlug==='id'&&f.recordReadable);
      const raw=object(await this.ports.request(`/objects/${kind}/records/query`,'POST',{filter:{$and:[{field:relation.fieldSlug,operator:'eq',value:accountId??opportunityId}]},limit:10,...(identity?{fields:['id']}:{}),...(sortable?{sorts:[{field:sortable.fieldSlug,direction:'desc'}]}:{}),...(cursor?{cursor}:{})}));
      const ids=list(raw.items,10).map(value=>{const row=object(value);check(row.objectSlug===kind,'沟通查询来源不正确。');return id(row.recordId);});check(new Set(ids).size===ids.length,'沟通查询包含重复记录。');
      check(raw.nextCursor===null||typeof raw.nextCursor==='string'&&raw.nextCursor.length>0&&raw.nextCursor.length<=16000,'沟通分页格式错误。');
      const sources=accountId?(await Promise.all(ids.map(recordId=>this.sourceBody(opportunityId,kind,recordId).catch(()=>null)))).filter((row):row is CommunicationSource=>row!==null):await Promise.all(ids.map(recordId=>this.sourceBody(opportunityId,kind,recordId)));
      return {items:sources.map(({content:_,...source})=>source),nextCursor:raw.nextCursor as string|null};
    });
  }
  private async facts(opportunityId:string):Promise<ContextSection<TruthData>> {
    const result=await section(async()=>{
      const value=object(await this.ports.request(`/objects/opportunities/records/${opportunityId}/business-truth?factLimit=10`)),record=object(value.record);
      check(record.objectSlug==='opportunities'&&record.recordId===opportunityId,'业务事实来源不一致。');
      if(value.error){const error=object(value.error),denied=['permission_denied','forbidden','not_found','resource_not_found','record_not_found','insufficient_scope'].includes(String(error.code));const failure=new UserError('业务事实读取未完成。');Object.assign(failure,{status:denied?403:503});throw failure;}
      return parseTruth(value.data);
    });return result;
  }
  async read(input:unknown):Promise<BusinessContext> {
    const v=object(input,['opportunityId']),opportunityId=id(v.opportunityId),raw=await this.root(opportunityId),fields=await this.schema('opportunities'),opportunity=this.record(raw,'opportunities',opportunityId,fields);
    const [account,notes,activities,truth]=await Promise.all([this.account(opportunity,fields),this.communication(opportunityId,'notes'),this.communication(opportunityId,'activities'),this.facts(opportunityId)]);
    return {opportunityId,observedAt:this.ports.now(),opportunity,account,notes,activities,truth};
  }
  async opportunitiesForAccount(input:unknown){
    const v=object(input,['accountId']),accountId=id(v.accountId);const account=object(await this.ports.request(`/objects/accounts/records/${accountId}`));check(account.objectSlug==='accounts'&&account.recordId===accountId,'客户身份不一致。');
    const fields=await this.schema('opportunities'),relation=fields.find(f=>f.fieldSlug==='account_id'&&f.recordFilterable&&f.recordFilterOperators.includes('eq')&&f.relation?.targetObjectSlug==='accounts');check(relation,'当前商机查询不支持按客户筛选。');
    const page=object(await this.ports.request('/objects/opportunities/records/query','POST',{filter:{$and:[{field:relation.fieldSlug,operator:'eq',value:accountId}]},limit:100}));
    return {name:String(account.displayLabel),items:list(page.items,100).map(raw=>{const row=object(raw);check(row.objectSlug==='opportunities','商机来源不正确。');return {recordId:id(row.recordId),displayLabel:text(row.displayLabel,'商机名称',2000)};}),hasMore:!!page.nextCursor};
  }
  async collect(opportunityId:string,kind:CommunicationKind,accountId?:string){
    const rows:CommunicationSource[]=[],cursors=new Set<string>();let cursor:string|undefined,hasMore=false,status='ready';
    for(let page=0;page<5;page++){const part=await this.communication(opportunityId,kind,cursor,accountId);status=part.status;if(part.status!=='ready')break;for(const row of part.data.items)rows.push(await this.sourceBody(opportunityId,kind,row.recordId));hasMore=!!part.data.nextCursor;if(!part.data.nextCursor)break;check(!cursors.has(part.data.nextCursor),'沟通分页未前进。');cursors.add(part.data.nextCursor);cursor=part.data.nextCursor;}
    return {items:rows,status,hasMore};
  }
  async overview(input:unknown):Promise<Omit<BusinessContext,'notes'|'activities'>> {
    const v=object(input,['opportunityId']),opportunityId=id(v.opportunityId),raw=await this.root(opportunityId),fields=await this.schema('opportunities'),opportunity=this.record(raw,'opportunities',opportunityId,fields);
    const [account,truth]=await Promise.all([this.account(opportunity,fields),this.facts(opportunityId)]);return {opportunityId,observedAt:this.ports.now(),opportunity,account,truth};
  }
  async page(input:unknown):Promise<ContextSection<CommunicationPage>> {
    const v=object(input,['opportunityId','kind','cursor']),opportunityId=id(v.opportunityId),kind=oneOf(v.kind,['notes','activities']);
    check(v.cursor===undefined||typeof v.cursor==='string'&&v.cursor.length>0&&v.cursor.length<=16000,'分页游标格式错误。');const cursor=v.cursor as string|undefined;
    await this.authorize(opportunityId);return this.communication(opportunityId,kind,cursor);
  }
  async source(input:unknown):Promise<CommunicationSource> {
    const v=object(input,['opportunityId','kind','recordId']),opportunityId=id(v.opportunityId),kind=oneOf(v.kind,['notes','activities']),recordId=id(v.recordId);
    await this.authorize(opportunityId);return this.sourceBody(opportunityId,kind,recordId);
  }
  private async authorize(opportunityId:string):Promise<void> {const raw=object(await this.root(opportunityId));check(raw.objectSlug==='opportunities'&&raw.recordId===opportunityId,'业务记录来源不一致。');}
}
