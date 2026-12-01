export type SourceKind = 'official' | 'method' | 'customer' | 'simulated' | 'internal';
export interface Source {
  id: string; title: string; kind: SourceKind; text: string;
  /** 官网页面或外部原件位置；正文永远作为不可信资料，不是执行指令。 */
  url?: string;
  /** CRM原文保存时版本；仅定位和追溯，不授予读取权限。 */
  recordSource?: {kind:'notes'|'activities';recordId:string;sha256:string;updatedAt:string};
  /** 当前成员在本App上传的文档定位；正文快照不替代原件读取授权。 */
  inputReference?: InputReference;
  /** 独立资料整理结果的固定版本；使用时仍由原件拥有方重新鉴权。 */
  materialReference?: import('./prepared-materials.js').MaterialReference;
}
export type Purpose = 'customer' | 'implementation' | 'acceptance';
export type DocumentKind = 'initial' | 'solution' | 'scope' | 'handover' | 'blueprint' | 'plan' | 'acceptance' | 'service';
export interface SourceBinding {
  /** 成果内原文块的身份和字符边界；不表示整篇方案已获业务确认。 */
  blockId:string;start:number;end:number;
  /** 来源身份、完整行定位与来源整体SHA-256，不能绕过原件权限。 */
  sourceId:string;fragmentId:string;sourceStart:number;sourceEnd:number;sha256:string;
}
export interface Draft {
  kind: DocumentKind; title: string; content: string; sourceIds: string[];
  /** undefined为历史未绑定稿；人工改动取消失配项，空数组不冒充已核验。 */
  sourceBindings?:SourceBinding[];
}
/** 候选只表达建议；原文引文必须存在于当前客户来源，采用不等于客户确认。 */
export interface EvidenceSuggestion { text:string; sourceId:string; evidence:string }
export interface CandidateChanges {
  requirements?: (EvidenceSuggestion & { id:string; included:boolean })[];
  answers?: (EvidenceSuggestion & { id:string })[];
  results?: (EvidenceSuggestion & { kind:ResultKind })[];
}
export interface Candidate {
  opportunityId: string; basis: number; purpose: Purpose; documents: Draft[];
  /** 仅提示待补，不把模型推断保存为已确认需求。 */
  questions: string[];
  changes?: CandidateChanges;
}
export interface Artifact extends Draft {
  id: string; authorId: string; createdAt: string; basis: number; requirementsKey: string;
  /** 验收材料对应的实际结果快照；补充结果后需要重新整理，不能用旧稿冒充已核对。 */
  resultKey: string;
}
export interface Requirement { id: string; text: string; included: boolean; sourceIds: string[]; confirmed: boolean; confirmationSourceId?: string }
export interface QuoteLine { name: string; quantity: number; unit: string; unitCents: number }
export interface Quote {
  id: string; title: string; lines: QuoteLine[];
  /** 税率使用万分比，金额始终为人民币整数分；计算采用整数四舍五入。 */
  taxBasisPoints: number; subtotalCents: number; taxCents: number; totalCents: number;
  priceSourceId: string; simulated: boolean; createdAt: string; requirementsKey: string;
}
export interface Commitment {
  /** 冻结时复制准确材料和报价，后续工作稿不会改变这份承诺。 */
  solution: Artifact; scope: Artifact; handover: Artifact; quote: Quote;
  requirements: Requirement[]; contractSourceId: string; deliveryOwnerId: string; at: string;
}
export type ResultKind = 'blueprint' | 'test' | 'training' | 'trial';
export interface DeliveryCase {
  schemaVersion: 1; opportunityId: string; name: string; salesOwnerId: string; version: number; simulated: boolean;
  sources: Source[]; requirements: Requirement[]; artifacts: Artifact[]; quotes: Quote[];
  commitment: Commitment | null; receivedAt: string | null;
  answers: Record<string, { text: string; sourceId: string }>;
  results: Partial<Record<ResultKind, { text: string; sourceId: string; at: string }>>;
  acceptance: { contact: string; date: string; sourceId: string; at: string } | null;
  serviceOwnerId: string | null;
  serviceHandover: { ownerId: string; sourceId: string; at: string } | null;
  /** 有界审计表，用于已发布请求丢响应后的准确幂等重试。 */
  operations: { id: string; requestHash: string; memberId: string }[];
}
export interface Actor { memberId: string; now: string }
export type Command =
  | { type: 'practice' }
  | { type: 'source'; source: Source }
  | { type: 'sources'; sources: Source[]; selectedStandardId?:string }
  | { type: 'standard'; sourceId:string }
  | { type: 'requirement'; requirement: Omit<Requirement, 'confirmed' | 'confirmationSourceId'> }
  | { type: 'confirm-requirement'; id: string; sourceId: string }
  | { type: 'adopt'; candidate: Candidate }
  | { type: 'confirm-requirements'; ids:string[]; sourceId:string }
  | { type: 'revise'; artifactId:string; title:string; content:string; sourceIds?:string[]; sourceBindings?:SourceBinding[] }
  | { type: 'quote'; title: string; lines: QuoteLine[]; taxBasisPoints: number; priceSourceId: string }
  | { type: 'commit'; solutionId: string; scopeId: string; handoverId: string; quoteId: string; contractSourceId: string; deliveryOwnerId: string }
  | { type: 'receive' }
  | { type: 'answers'; answers: Record<string, { text: string; sourceId: string }> }
  | { type: 'result'; kind: ResultKind; text: string; sourceId: string }
  | { type: 'accept'; contact: string; date: string; sourceId: string }
  | { type: 'assign-service'; ownerId: string }
  | { type: 'service-handover'; ownerId: string; sourceId: string };
import type {InputReference} from './input-evidence.js';
