import type {TruthData} from '../domain/business-context.js';
import {check,integer,list,object,oneOf,text} from '../domain/validation.js';

function date(value:unknown):string {const v=text(value,'来源时间',100);check(!Number.isNaN(Date.parse(v)),'来源时间格式错误。');return v;}
function nullable(value:unknown,max:number):string|null {return value===null?null:typeof value==='string'&&value.length===0?'':text(value,'业务事实',max);}
function refs(value:unknown):string[] {return list(value,50).map(v=>text(v,'依据引用',2048));}
function rows<T>(value:unknown,parse:(v:unknown)=>T):T[]|null {return value===null?null:list(value,20).map(parse);}
function bool(value:unknown):boolean {check(typeof value==='boolean','事实覆盖标记缺失。');return value;}
/** 仅投影已发布字段，不透传内部payload或未声明字段。 */
export function parseTruth(value:unknown):TruthData {
  const v=object(value),a=object(v.availability);
  return {
    businessFacts:rows(v.businessFacts,raw=>{const r=object(raw);return {itemRef:text(r.itemRef,'事实位置',2048),title:text(r.title,'事实标题',500),evidenceSummary:nullable(r.evidenceSummary,1000),occurredAt:date(r.occurredAt),evidenceRefs:refs(r.evidenceRefs)};}),
    currentState:v.currentState===null?null:(()=>{const r=object(v.currentState);return {text:text(r.text,'当前状态',500),kind:oneOf(r.kind,['current_stage','active_progress','confirmed_business_context']),effectiveAt:date(r.effectiveAt),evidenceRefs:refs(r.evidenceRefs)};})(),
    ongoingStates:rows(v.ongoingStates,raw=>{const r=object(raw);return {type:text(r.type,'状态类型',1000),text:text(r.text,'持续状态',1000),anchorAt:date(r.anchorAt),activeSince:date(r.activeSince),ageDays:integer(r.ageDays,'间隔天数'),durationDays:integer(r.durationDays,'持续天数'),calculatedAt:date(r.calculatedAt),evidenceRefs:refs(r.evidenceRefs)};}),
    contactDynamics:rows(v.contactDynamics,raw=>{const r=object(raw),c=object(r.contact);check(c.objectSlug==='contacts','联系人来源不正确。');return {contact:{objectSlug:'contacts' as const,recordId:text(c.recordId,'联系人标识',200)},name:nullable(r.name,500),title:nullable(r.title,500),factText:text(r.factText,'联系人动态',500),occurredAt:date(r.occurredAt),evidenceRefs:refs(r.evidenceRefs)};}),
    hasMoreBusinessFacts:bool(v.hasMoreBusinessFacts),hasMoreOngoingStates:bool(v.hasMoreOngoingStates),hasMoreContactDynamics:bool(v.hasMoreContactDynamics),
    availability:{status:oneOf(a.status,['ready','partial','unavailable']),reasons:list(a.reasons,20).map(v=>oneOf(v,['no_snapshot','refresh_pending','source_changed','incompatible_snapshot','incomplete_coverage','future_snapshot','limited_states']))},asOf:date(v.asOf),
  };
}
