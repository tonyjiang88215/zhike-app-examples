import type {PreparedMaterial} from '../domain/prepared-materials.js';
import {Action} from './controls.js';

export function MaterialPurposeActions({item,onClarify,disabled=false}:{item:PreparedMaterial;disabled?:boolean;onClarify:(item:PreparedMaterial,role:'auto'|'company'|'customer'|'standard'|'internal')=>Promise<void>}){
 return <div className="actions">{([['company','产品资料'],['customer','客户资料'],['standard','方案标准'],['internal','内部资料']] as const).map(([role,label])=><Action key={role} disabled={disabled} onClick={()=>onClarify(item,role)}>{label}</Action>)}<Action disabled={disabled} onClick={()=>onClarify(item,'auto')}>重新分析</Action></div>;
}

export function MaterialPreparationStatus({items,error,onClarify,onOpen,onExclude,intake=[],onSkipFile}:{intake?:{key:string;name:string;message:string}[];onSkipFile?:(key:string)=>Promise<void>;items:PreparedMaterial[];error:string;
 onClarify:(item:PreparedMaterial,role:'auto'|'company'|'customer'|'standard'|'internal')=>Promise<void>;onOpen:()=>void;onExclude?:(item:PreparedMaterial)=>Promise<void>}){
 const pending=items.filter(item=>item.status!=='ready'&&!item.excluded);
 const labels={queued:'等待整理',running:'正在整理',ready:'已可使用',needs_clarification:'用途待补充',failed:'整理未完成'};
 if(!items.length&&!intake.length&&!error)return null;
 return <section className="proposal-material-status" aria-label="资料整理">
  <div className="row"><strong>资料 {items.length}</strong><Action onClick={onOpen}>{pending.length?`${pending.length} 份待处理`:'全部可使用 · 查看'}</Action></div>
  {intake.map(item=><div key={item.key} className="proposal-material-job"><strong>{item.name}</strong><p>{item.message}</p><Action onClick={()=>onSkipFile?.(item.key)}>本次暂不引用</Action></div>)}
  {pending.map(item=><div key={item.preparationId} className="proposal-material-job"><div className="row"><span>{item.fileName}</span><small role="status">{labels[item.status]}</small></div>
   {item.status==='needs_clarification'&&<><p>{item.question&&item.question!=='无'?item.question:'这份文档主要用于什么？'}</p><MaterialPurposeActions item={item} onClarify={onClarify}/></>}
   {item.status==='failed'&&<Action onClick={()=>onClarify(item,item.purposeHint as 'auto'|'customer'|'company'|'standard'|'internal')}>重试整理</Action>}
   {onExclude&&['needs_clarification','failed'].includes(item.status)&&<Action onClick={()=>onExclude(item)}>{item.status==='needs_clarification'&&item.analysis?.blocks.some(block=>['company','customer','standard','internal'].includes(block.role))?'跳过不明确部分':'本次暂不引用'}</Action>}
  </div>)}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
