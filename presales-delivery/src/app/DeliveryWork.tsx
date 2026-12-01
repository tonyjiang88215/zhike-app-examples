import {Action} from './controls.js';
import { useState } from 'react';
import type { DeliveryCase, ResultKind } from '../domain/types.js';
import type { DeliveryController } from './useDelivery.js';
import type { MemberChoice } from './SalesWork.js';
import { Field, Group, Select, SourceSelect } from './components.js';
import { resultLabels, survey } from '../domain/business-pack.js';
import scenario from '../domain/scenario.json';

function Survey({s,c}:{s:DeliveryCase;c:DeliveryController}) {
  const [all,setAll]=useState(false),[values,setValues]=useState<Record<string,string>>({}),[sourceId,setSource]=useState('');
  const missing=survey.filter(q=>!s.answers[q.id]),visible=all?survey:missing;
  return <Group title="只补实施缺口" description={`已保留 ${Object.keys(s.answers).length} 项回答；已有内容不需要重问。`}>
    <Action className="link" onClick={()=>setAll(!all)}>{all?'仅看待补':'回看全部回答'}</Action>
    {s.simulated&&s.sources.some(v=>v.id==='survey-1')&&<Action className="link" disabled={c.busy} onClick={()=>{setValues(Object.fromEntries(visible.map(q=>[q.id,scenario.answers[q.id].text])));setSource('survey-1');}}>填入待补的模拟调研</Action>}
    {visible.map(q=><div key={q.id}><Field label={q.title} value={values[q.id] ?? s.answers[q.id]?.text ?? ''} onChange={v=>setValues({...values,[q.id]:v})} area/><p className="muted">{q.help}</p></div>)}
    {!missing.length&&!all&&<p className="empty">实施问题已补齐，可继续准备蓝图与实施安排。</p>}
    {!!visible.length&&<><SourceSelect s={s} label="本次补充依据" value={sourceId} onChange={setSource}/><Action disabled={c.busy||!sourceId||!Object.keys(values).length} onClick={()=>{const answers=Object.fromEntries(Object.entries(values).filter(([,text])=>text.trim()).map(([key,text])=>[key,{text,sourceId}]));void c.save({type:'answers',answers});}}>保存本次补充回答</Action></>}
  </Group>;
}
function ResultEditor({s,c,kind}:{s:DeliveryCase;c:DeliveryController;kind:ResultKind}) {
  const [value,setValue]=useState(''),[sourceId,setSource]=useState(''),saved=s.results[kind];
  return <details><summary><span>{resultLabels[kind]}</span><small>{saved?'已关联结果':'尚无结果依据'}</small></summary><div className="editor">{saved&&<p className="prose">{saved.text} · {s.sources.find(v=>v.id===saved.sourceId)?.title}</p>}{!s.acceptance&&<><Field label={`${resultLabels[kind]}实际结果`} value={value} onChange={setValue} area/><SourceSelect s={s} label="实际结果依据" value={sourceId} onChange={setSource}/>{s.simulated&&s.sources.some(v=>v.id==='execution-1')&&<Action className="link" onClick={()=>{setValue(`${resultLabels[kind]}已按模拟练习回执核对，非真实 ERP 执行结果。`);setSource('execution-1');}}>填入模拟回执</Action>}<Action disabled={c.busy||!value.trim()||!sourceId} onClick={()=>{void c.save({type:'result',kind,text:value,sourceId});}}>关联本项实际结果</Action></>}</div></details>;
}
function Acceptance({c,s,members}:{c:DeliveryController;s:DeliveryCase;members:MemberChoice[]}) {
  const [contact,setContact]=useState(''),[date,setDate]=useState(''),[sourceId,setSource]=useState(''),[serviceOwner,setServiceOwner]=useState('');
  return <Group title="客户验收与服务接收" description="生成验收材料、记录客户确认和服务接收，是三个独立动作。">
    {s.acceptance?<p className="confirmation">客户验收：{s.acceptance.contact} · {s.acceptance.date} · {s.sources.find(v=>v.id===s.acceptance?.sourceId)?.title}</p>:<details><summary>登记客户验收结果</summary><div className="editor"><Field label="客户确认人" value={contact} onChange={setContact}/><Field label="客户确认日期" type="date" value={date} onChange={setDate}/><SourceSelect s={s} label="客户确认凭据" value={sourceId} onChange={setSource}/><Action className="primary" disabled={c.busy||!contact||!date||!sourceId} onClick={()=>{void c.save({type:'accept',contact,date,sourceId});}}>登记客户已确认验收</Action></div></details>}
    {s.acceptance&&!s.serviceHandover&&<div className="editor"><Select label="服务接收负责人" value={serviceOwner || s.serviceOwnerId || s.commitment?.deliveryOwnerId || ''} onChange={setServiceOwner} options={members.map(m=>({id:m.id,name:m.displayName}))}/><Action disabled={c.busy||!serviceOwner||c.member.workspaceMemberId!==s.commitment?.deliveryOwnerId} onClick={()=>{void c.save({type:'assign-service',ownerId:serviceOwner});}}>指定服务接收人</Action><SourceSelect s={s} label="服务接收依据" value={sourceId} onChange={setSource}/><Action disabled={c.busy||!sourceId||c.member.workspaceMemberId!==(s.serviceOwnerId ?? s.commitment?.deliveryOwnerId)} onClick={()=>{void c.save({type:'service-handover',ownerId:c.member.workspaceMemberId,sourceId});}}>本人确认接收服务移交</Action><small>实施负责人可兼任；指定其他成员后，由该成员获权进入并接收。</small></div>}
    {s.serviceHandover&&<p className="confirmation">服务接收已登记 · {members.find(m=>m.id===s.serviceHandover?.ownerId)?.displayName ?? s.serviceHandover.ownerId}</p>}
  </Group>;
}
export function DeliveryWork({c,s,members}:{c:DeliveryController;s:DeliveryCase;members:MemberChoice[]}) {
  if(!s.commitment)return <p className="empty">先在业务确认中选定准确成交与交接版本。实施将直接复用范围、资料和已有回答。</p>;
  return <>
    {!s.receivedAt?<Group title="接收销售到实施交接" description="接收后沿用准确范围和报价。接收本身不表示实施完成。"><p>实施负责人：{members.find(m=>m.id===s.commitment?.deliveryOwnerId)?.displayName ?? s.commitment.deliveryOwnerId}</p><Action className="primary" disabled={c.busy||c.member.workspaceMemberId!==s.commitment.deliveryOwnerId} onClick={()=>{void c.save({type:'receive'});}}>本人接收准确交接包</Action></Group>:<>
      <Survey c={c} s={s}/><Group title="关联实际实施结果" description="App 记录外部实际工作的结果与依据。准备材料不会自动完成这些事项。">{(Object.keys(resultLabels) as ResultKind[]).map(kind=><ResultEditor key={kind} kind={kind} c={c} s={s}/>)}</Group><Acceptance c={c} s={s} members={members}/>
    </>}
  </>;
}
