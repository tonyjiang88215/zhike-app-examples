import type {JsonValue} from '@77-zhike/app-sdk';
import {PlatformError} from '../platform.js';
import { readPreparation } from '../functions/delivery.server.js';
import { check, object, oneOf, UserError } from '../../domain/validation.js';
export async function execute(input:{opportunityId:string;purpose?:'customer'|'implementation'|'acceptance';editId?:string}):Promise<JsonValue> {
    try {
    object(input,['opportunityId','purpose','editId']);if(input.purpose!==undefined)oneOf(input.purpose,['customer','implementation','acceptance']);const p=await readPreparation(input.opportunityId,input.editId);
    const deliveryHint={...(p.standard?{sourceBindingContract:'新稿/获准全文改写写完整Markdown正文和sourceIds（当前客户、产品的sources[].id；当前标准由App关联）。standard约束本次写法，writingReferences提供完整写作参考，示范不是当前项目事实。不要以大段引文替代业务方案。旧占位符稿可兼容读取；普通修改继续保留units.writable=false的旧原文块。'}:{}),revisionContract:'revision 是系统冻结的准确基准与允许范围。edit-delivery 的 edits 的 before 只复制指定单元内需改的唯一原文，并提交 after；未修改单元不传。rewrites 仅限 rewriteKinds。已有稿不能绕回 review-delivery 全文覆盖。全文替换目标以用户实际授权为准，不能自行升级。',requiredNextStep:p.newFile?'本轮明确新建独立文档，writingInstruction是用户本轮的文体、篇幅和范围要求，优先于标准中的默认大纲。existingMaterials为空，referenceMaterials仅为旧稿标题索引，不能复用旧稿全文或恢复旧段落。用review-delivery提交新稿，复核后用suggest-delivery交回新文件；不要用edit-delivery修改旧稿。':'用户要求整理建议或材料时，已有文书必须使用 revision.editId 调用 edit-delivery 提交单元操作；首次新建或仅结构化建议才调用 review-delivery 暂存初稿，按返回依据复核修正后用 suggest-delivery 送审，不把结构化内容打印在聊天中。仅解释与概况问题可只读回答。',
      revisionPriority:'existingMaterials 是本轮准确工作全文，包含顾问尚未保存的校订；未保存内容不是已确认事实或正式版本。与本会话早期草稿或旧工具参数冲突时，必须保留这里的事实校订、产品名称及待确认标记，不从旧草稿恢复被改掉的内容。本轮明确要求的修改优先，其他段落复用已有成果。',
      allowedChanges:p.standard?[]:!p.commitment?['requirements']:p.acceptance||p.status.delivery==='待实施接收'?[]:['answers','results'],
      revisionCompleteness:'局部返修可只提交受影响稿，系统仅在范围/结果依据有效且本轮无结构化变更时补回已存伴随稿；首次或依据已变仍须完整出稿。若draft引用里有未采用校订，必须按引用全文保留并提交，不得省略为旧已存稿。',
      qualityPriority:'送审前先核对无依据的产品规格、流程强制规则、工期拆分与完成声明，删除不必要猜测。保留顾问校订和待确认口径。正文使用资料标题，不出现内部编号。只把影响商业边界和交付判断的缺口交给顾问。',
      evidenceRule:'evidence 必须是当前来源 text 的连续原文，不允许省略号或拼接。仅建议时 documents=[]。未知事实保留 questions。'};
    const {sources,...state}=p;
    const serialized=JSON.stringify({deliveryHint,...state,sources});check(serialized.length<=8*8192,'资料较长，请在页面分段整理后再起草。');
    return {status:'ready',message:p.newFile?'已取得当前来源；本轮用 review-delivery 起一份独立新稿，旧稿仅供参考。':'已取得当前阶段与资料，已有稿用 edit-delivery 修改；首次材料或仅建议用 review-delivery；不要重复读取。',opportunityId:p.opportunityId,basis:p.basis,purpose:p.purpose,context:serialized.match(/[\s\S]{1,8192}/g) ?? []};
    } catch(error) {if(error instanceof UserError||error instanceof PlatformError)return {status:'unavailable',message:error.message};throw error;}
  }
