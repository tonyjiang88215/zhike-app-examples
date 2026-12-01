import {Action} from './controls.js';
import { useEffect,useState } from 'react';
import type { DeliveryController } from './useDelivery.js';
import type { DeliveryCase, QuoteLine } from '../domain/types.js';
import { Field, Group, Select, SourceSelect, QuoteView } from './components.js';
import scenario from '../domain/scenario.json';
import { decimalHundredths } from '../domain/validation.js';
import type {CaptureRequest} from '../server/customer-sources.js';
import {call,message} from './api.js';

export function SourceEditor({c,onSaved}:{c:DeliveryController;onSaved?:(title:string)=>Promise<void>}) {
  const [title,setTitle]=useState(''),[content,setContent]=useState(''),[kind,setKind]=useState('customer');
  const [pending,setPending]=useState<CaptureRequest|null>(null),[receipt,setReceipt]=useState(''),[recovering,setRecovering]=useState(true);
  useEffect(()=>{let active=true;setRecovering(true);void call<{request:CaptureRequest}|null>('customer-source-pending',{opportunityId:c.targetId}).then(value=>{if(active&&value){setPending(value.request);setTitle(value.request.title);setContent(value.request.text);setReceipt('有一份未完成的客户补充，已恢复原输入。请重试原保存。');}}).catch(error=>{if(active)setReceipt(message(error));}).finally(()=>{if(active)setRecovering(false);});return()=>{active=false;};},[c.targetId]);
  const save=async(organize:boolean)=>{
    if(kind==='simulated'){const saved=await c.save({type:'source',source:{id:`source-${Date.now()}`,title,text:content,kind:'simulated'}});if(saved){setTitle('');setContent('');}return;}
    const request=pending??{opportunityId:c.targetId,operationId:`capture-${Date.now()}-${Math.random().toString(36).slice(2,9)}`,startedAt:Date.now(),title,text:content};setPending(request);
    const result=await c.captureSource(request);if(result?.status==='saved'){setPending(null);setTitle('');setContent('');setReceipt('已保存到本商机笔记，并关联为文书来源。业务事实整理异步更新。');if(organize)await onSaved?.(request.title);}else if(result)setReceipt(result.message);
  };
  const disabled=c.busy||recovering||!title.trim()||!content.trim();
  return <details><summary>添加沟通、反馈或确认依据</summary><div className="editor"><p className="muted">客户原话保存到本商机笔记，并供后续文书复用。内部改稿要求在工作会话发送。</p>{receipt&&<p role="status">{receipt}</p>}<Field label="资料名称" value={title} onChange={setTitle} disabled={!!pending||c.busy}/><Field label="资料正文" area value={content} onChange={setContent} disabled={!!pending||c.busy}/><Select label="资料性质" value={kind} onChange={setKind} disabled={!!pending||c.busy} options={[{id:'customer',name:'客户沟通资料 · 保存到商机笔记'},{id:'simulated',name:'模拟练习资料 · 仅保存在 App'}]}/><div className="actions"><Action disabled={disabled} onClick={()=>{void save(false);}}>{pending?'重试原资料保存':kind==='customer'?'保存到商机笔记':'保存练习资料'}</Action>{onSaved&&kind==='customer'&&!pending&&<Action className="primary" disabled={disabled} onClick={()=>{void save(true);}}>保存并让 AI 整理</Action>}</div></div></details>;
}
export function Requirements({c,s}:{c:DeliveryController;s:DeliveryCase}) {
  const [value,setValue]=useState(''),[included,setIncluded]=useState('yes'),[sourceId,setSourceId]=useState('');
  return <Group title="需求与本期边界" description="从资料整理候选后，结合客户依据逐项确认。确认不等于成交。">
    {s.requirements.map(r=><div className="requirement" key={r.id}><div><strong>{r.included?'包含':'排除'} · {r.text}</strong><p className="muted">{r.confirmed?'已登记客户确认':'待确认'} · 整理依据：{r.sourceIds.map(id=>s.sources.find(v=>v.id===id)?.title ?? id).join('、')}{r.confirmationSourceId&&`；确认依据：${s.sources.find(v=>v.id===r.confirmationSourceId)?.title ?? r.confirmationSourceId}`}</p></div>{!r.confirmed&&!s.commitment&&<Action disabled={c.busy||!sourceId} onClick={()=>{void c.save({type:'confirm-requirement',id:r.id,sourceId});}}>登记本条确认</Action>}</div>)}
    {!s.commitment&&<>{s.requirements.some(r=>!r.confirmed)&&<div className="actions"><Action disabled={c.busy||!sourceId} className="primary" onClick={()=>{void c.save({type:'confirm-requirements',ids:s.requirements.filter(r=>!r.confirmed).map(r=>r.id),sourceId});}}>依据客户反馈确认以上待确认范围</Action></div>}<SourceSelect s={s} label="需求与确认依据" value={sourceId} onChange={setSourceId}/><details><summary>补充一条需求或排除项</summary><div className="editor"><Field label="需求或边界说明" value={value} onChange={setValue} area/><Select label="本期是否包含" value={included} onChange={setIncluded} options={[{id:'yes',name:'本期包含'},{id:'no',name:'本期排除'}]}/><Action disabled={c.busy||!value.trim()||!sourceId} onClick={()=>{void c.save({type:'requirement',requirement:{id:`req-${Date.now()}`,text:value,included:included==='yes',sourceIds:[sourceId]}});}}>保存为待确认</Action></div></details></>}
    {s.commitment&&<p className="muted">成交范围已冻结。新增诉求可先添加资料，另行确认变更，原承诺保持可追溯。</p>}
  </Group>;
}
export function Pricing({c,s}:{c:DeliveryController;s:DeliveryCase}) {
  type LineInput=Omit<QuoteLine,'unitCents'>&{price:string};
  const [lines,setLines]=useState<LineInput[]>([{name:'',unit:'项',quantity:1,price:''}]),[title,setTitle]=useState('一期报价'),[tax,setTax]=useState('0'),[sourceId,setSourceId]=useState(''),[validation,setValidation]=useState('');
  const set=(index:number,patch:Partial<LineInput>)=>setLines(lines.map((line,i)=>i===index?{...line,...patch}:line));
  const save=()=>{try{const values=lines.map(({price,...line})=>({...line,unitCents:decimalHundredths(price,'单价')})),taxBasisPoints=decimalHundredths(tax,'税率');setValidation('');void c.save({type:'quote',title,lines:values,taxBasisPoints,priceSourceId:sourceId});}catch(error){setValidation(error instanceof Error?error.message:'请检查计价内容。');}};
  return <Group title="报价与商业依据" description="价格由顾问录入并核对来源。数量、税额和合计确定性计算，AI 不定价。">
    <details><summary>编制一份报价</summary><div className="editor">
      {s.simulated&&s.sources.some(v=>v.id==='price-1')&&<Action className="link" disabled={c.busy} onClick={()=>{setLines(scenario.quoteLines.map(({unitCents,...line})=>({...line,price:String(unitCents/100)})));setTax('6');setSourceId('price-1');setTitle('一期报价（模拟）');}}>填入模拟计价资料</Action>}
      <Field label="报价名称" value={title} onChange={setTitle}/><SourceSelect s={s} label="价格依据" value={sourceId} onChange={setSourceId}/>
      {lines.map((line,index)=><fieldset className="quote-line" key={index}><legend>第 {index+1} 项</legend><Field label="产品或服务" value={line.name} onChange={v=>set(index,{name:v})}/><div className="form-grid"><Field label="数量（整数）" type="number" value={String(line.quantity)} onChange={v=>set(index,{quantity:Number(v)})}/><Field label="单位" value={line.unit} onChange={v=>set(index,{unit:v})}/><Field label="未税单价（元）" value={line.price} onChange={v=>set(index,{price:v})}/></div>{lines.length>1&&<Action retire className="link" onClick={()=>setLines(lines.filter((_,i)=>i!==index))}>移除此项</Action>}</fieldset>)}
      <div className="actions"><Action disabled={lines.length>=30} onClick={()=>setLines([...lines,{name:'',unit:'项',quantity:1,price:''}])}>添加报价项</Action><Field label="税率（%）" value={tax} onChange={setTax}/></div>
      {validation&&<p role="alert">{validation}</p>}<Action disabled={c.busy||!sourceId} className="primary" onClick={save}>计算并保存报价版本</Action>
    </div></details>
    {[...s.quotes].reverse().map(quote=><QuoteView key={quote.id} quote={quote}/>)}
  </Group>;
}
export interface MemberChoice {id:string;displayName:string}
export function CommitmentEditor({c,s,members}:{c:DeliveryController;s:DeliveryCase;members:MemberChoice[]}) {
  const [solutionId,setSolution]=useState(''),[scopeId,setScope]=useState(''),[handoverId,setHandover]=useState(''),[quoteId,setQuote]=useState(''),[contractId,setContract]=useState(''),[ownerId,setOwner]=useState('');
  const options=(kind:string)=>[...s.artifacts].reverse().filter(d=>d.kind===kind).map(d=>({id:d.id,name:`${d.title} · ${d.id}`}));
  if(s.commitment) {const commit=s.commitment;return <Group title="准确成交与交接包" description="这里固定保留成交时选择的内容。后续工作稿不会改写原包。"><dl className="facts"><div><dt>售前方案</dt><dd>{commit.solution.title} · {commit.solution.id}</dd></div><div><dt>范围与边界</dt><dd>{commit.scope.title} · {commit.scope.id}</dd></div><div><dt>交接材料</dt><dd>{commit.handover.title} · {commit.handover.id}</dd></div><div><dt>实施负责人</dt><dd>{members.find(m=>m.id===commit.deliveryOwnerId)?.displayName ?? commit.deliveryOwnerId}</dd></div></dl><QuoteView quote={commit.quote}/><details><summary>回看冻结范围、交接与合同依据</summary><pre className="prose">{commit.scope.content}{'\n\n'}{commit.handover.content}</pre><p className="muted">合同依据：{s.sources.find(v=>v.id===commit.contractSourceId)?.title}</p></details></Group>;}
  return <Group title="确认成交版本并交接" description="选择准确材料和报价，登记合同依据与实施负责人。不会修改 CRM 的销售阶段。"><details><summary>选择本次成交与交接内容</summary><div className="editor"><Select label="成交采用的售前方案" value={solutionId} onChange={setSolution} options={options('solution')}/><Select label="成交采用的范围与边界" value={scopeId} onChange={setScope} options={options('scope')}/><Select label="销售到实施交接材料" value={handoverId} onChange={setHandover} options={options('handover')}/><Select label="成交采用的报价" value={quoteId} onChange={setQuote} options={s.quotes.map(q=>({id:q.id,name:`${q.title} · ${q.id}`}))}/><SourceSelect s={s} label="合同或成交确认依据" value={contractId} onChange={setContract}/><Select label="实施负责人" value={ownerId} onChange={setOwner} options={members.map(m=>({id:m.id,name:m.displayName}))}/><p className="muted">小团队可由本人兼任实施；多人协作需选择真实成员。交接包一经确认保留原版。</p><Action className="primary" disabled={c.busy||![solutionId,scopeId,handoverId,quoteId,contractId,ownerId].every(Boolean)} onClick={()=>{void c.save({type:'commit',solutionId,scopeId,handoverId,quoteId,contractSourceId:contractId,deliveryOwnerId:ownerId});}}>冻结成交版本并交接</Action></div></details></Group>;
}
