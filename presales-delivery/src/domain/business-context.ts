import type {JsonValue} from '@77-zhike/app-sdk';

export type CommunicationKind='notes'|'activities';
/** ready包括合法空集合；unavailable缺权或能力未发布；failed为网络或返回合同错误。 */
export type ContextSection<T>={status:'ready';data:T}|{status:'unavailable'|'failed';reason:'forbidden_or_missing'|'unsupported'|'not_linked'|'read_failed'};
export interface ContextField {fieldSlug:string;label:string;value:JsonValue;displayValue:string}
export interface ContextRecord {objectSlug:string;recordId:string;displayLabel:string;revision:number;fields:ContextField[]}
export interface CommunicationSource {
  opportunityId:string;kind:CommunicationKind;recordId:string;title:string;content:string;
  /** Activity仅为摘要，不代表会议逐字稿。正文不trim、不由模型改写。 */
  origin:'note'|'activity_summary';createdAt:string;updatedAt:string;observedAt:string;
}
export interface CommunicationPage {
  items:Omit<CommunicationSource,'content'>[];
  /** 平台不透明游标，只能在相同业务与来源下继续读取。null表示本次列表已到末页。 */
  nextCursor:string|null;
}
export interface TruthData {
  businessFacts:{itemRef:string;title:string;evidenceSummary:string|null;occurredAt:string;evidenceRefs:string[]}[]|null;
  currentState:{text:string;kind:string;effectiveAt:string;evidenceRefs:string[]}|null;
  ongoingStates:{type:string;text:string;anchorAt:string;activeSince:string;ageDays:number;durationDays:number;calculatedAt:string;evidenceRefs:string[]}[]|null;
  contactDynamics:{contact:{objectSlug:'contacts';recordId:string};name:string|null;title:string|null;factText:string;occurredAt:string;evidenceRefs:string[]}[]|null;
  hasMoreBusinessFacts:boolean;hasMoreOngoingStates:boolean;hasMoreContactDynamics:boolean;
  /** 平台快照的覆盖状态，与外层读取是否成功分开；asOf不是原文发生时间。 */
  availability:{status:'ready'|'partial'|'unavailable';reasons:string[]};asOf:string;
}
export interface BusinessContext {
  opportunityId:string;observedAt:string;opportunity:ContextRecord;
  account:ContextSection<ContextRecord>;notes:ContextSection<CommunicationPage>;activities:ContextSection<CommunicationPage>;truth:ContextSection<TruthData>;
}
