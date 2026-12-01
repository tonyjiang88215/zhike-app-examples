import {useEffect,useRef,useState} from 'react';
import type {BusinessContext,CommunicationKind,CommunicationPage,CommunicationSource,ContextRecord,ContextSection,TruthData} from '../domain/business-context.js';
import {call,message} from './api.js';
import {Action} from './controls.js';
import type {DeliveryController} from './useDelivery.js';

const time=(value:string)=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
function SectionState({value}:{value:Exclude<ContextSection<unknown>,{status:'ready'}>}) {
  const descriptions={forbidden_or_missing:'当前成员无权查看或来源已不存在。',unsupported:'当前接口未提供按本商机读取的能力。',not_linked:'未取得可读取的关联客户。',read_failed:'读取失败，请刷新重试。'};
  return <p role={value.status==='failed'?'alert':'status'} className="muted">{descriptions[value.reason]}</p>;
}
function RecordFields({record,account}:{record:ContextRecord;account?:ContextSection<ContextRecord>}) {
  return <><p>{record.displayLabel}</p>{record.fields.length?<dl className="facts">{record.fields.map(f=><div key={f.fieldSlug}><dt>{f.label}</dt><dd>{f.fieldSlug==='account_id'&&f.value!==null&&account?(account.status==='ready'?account.data.displayLabel:'关联客户暂不可读'):f.displayValue}</dd></div>)}</dl>:<p className="muted">没有可读取的字段。</p>}</>;
}
const reasonLabels:Record<string,string>={no_snapshot:'尚无事实快照',refresh_pending:'更新处理中',source_changed:'来源已有变化',incompatible_snapshot:'旧快照不可用',incomplete_coverage:'尚未覆盖全部来源',future_snapshot:'快照时间异常',limited_states:'部分状态未展示'};
function Facts({data}:{data:TruthData}) {
  const empty=!data.currentState&&!data.businessFacts?.length&&!data.ongoingStates?.length&&!data.contactDynamics?.length;
  return <><p className="muted">{data.availability.status==='partial'?'部分资料已整理':data.availability.status==='unavailable'?'暂不可用':'已整理'} · {time(data.asOf)}{data.availability.reasons.length?` · ${data.availability.reasons.map(r=>reasonLabels[r]??r).join('；')}`:''}</p>
    {data.currentState&&<p>{data.currentState.text}</p>}
    {data.businessFacts?.map(f=><div key={f.itemRef} className="context-fact"><h4>{f.title}</h4>{f.evidenceSummary&&<p>{f.evidenceSummary}</p>}<small>{time(f.occurredAt)} · {f.evidenceRefs.length} 项依据引用</small></div>)}
    {data.ongoingStates?.map((s,i)=><p key={i}>{s.text} <small>持续 {s.durationDays} 天</small></p>)}
    {data.contactDynamics?.map((c,i)=><p key={i}>{c.name??'联系人'}：{c.factText} <small>{time(c.occurredAt)}</small></p>)}
    {empty&&data.availability.status==='ready'&&<p className="muted">当前没有已整理的业务事实。</p>}
    {(data.hasMoreBusinessFacts||data.hasMoreOngoingStates||data.hasMoreContactDynamics)&&<p className="muted">本次展示有数量限制，未列出全部事实或动态。</p>}
    {!empty&&<p className="muted">以上为业务事实摘要，依据原文尚未在此处回查。</p>}
  </>;
}
export function BusinessSources({opportunityId,c}:{opportunityId:string;c?:DeliveryController}) {
  const [data,setData]=useState<BusinessContext|null>(null),[loading,setLoading]=useState(false),[fault,setFault]=useState(''),[source,setSource]=useState<CommunicationSource|null>(null),[sourceFault,setSourceFault]=useState(''),[sourceBusy,setSourceBusy]=useState(false),[pageBusy,setPageBusy]=useState<CommunicationKind|null>(null);
  const generation=useRef(0),readGeneration=useRef(0),pageLock=useRef(false),sourceLock=useRef(false);
  async function reload() {
    const epoch=++generation.current;++readGeneration.current;setData(null);setSource(null);setSourceFault('');setFault('');setLoading(true);
    try{const result=await call<BusinessContext>('context',{opportunityId});if(epoch===generation.current)setData(result);}
    catch(error){if(epoch===generation.current)setFault(message(error));}
    finally{if(epoch===generation.current)setLoading(false);}
  }
  useEffect(()=>{void reload();return()=>{++generation.current;++readGeneration.current;};},[opportunityId]);
  async function open(kind:CommunicationKind,recordId:string) {
    if(sourceLock.current)return;sourceLock.current=true;const epoch=generation.current,read=++readGeneration.current;setSource(null);setSourceFault('');setSourceBusy(true);
    try{const result=await call<CommunicationSource>('context-source',{opportunityId,kind,recordId});if(epoch===generation.current&&read===readGeneration.current)setSource(result);}
    catch(error){if(epoch===generation.current&&read===readGeneration.current)setSourceFault(message(error));}
    finally{sourceLock.current=false;if(epoch===generation.current)setSourceBusy(false);}
  }
  async function more(kind:CommunicationKind) {
    const current=data?.[kind];if(pageLock.current||current?.status!=='ready'||!current.data.nextCursor)return;
    pageLock.current=true;const epoch=generation.current;setPageBusy(kind);
    try{const value=await call<ContextSection<CommunicationPage>>('context-page',{opportunityId,kind,cursor:current.data.nextCursor});
      if(epoch===generation.current)setData(old=>{
        if(!old)return old;
        const existing=old[kind];
        if(value.status!=='ready')return {...old,[kind]:value};
        const ids=new Set(existing.status==='ready'?existing.data.items.map(i=>i.recordId):[]);
        return {...old,[kind]:{status:'ready',data:{items:[...(existing.status==='ready'?existing.data.items:[]),...value.data.items.filter(i=>!ids.has(i.recordId))],nextCursor:value.data.nextCursor}}};
      });
    }catch(error){if(epoch===generation.current){setSource(null);setData(null);setFault(message(error));}}
    finally{pageLock.current=false;if(epoch===generation.current)setPageBusy(null);}
  }
  function communications(kind:CommunicationKind,title:string) {
    const value=data![kind];
    return <section className="context-section"><h3>{title}</h3>{value.status!=='ready'?<SectionState value={value}/>:<>{value.data.items.length?<ul className="context-items">{value.data.items.map(item=><li key={item.recordId}><Action disabled={sourceBusy||loading} onClick={()=>{void open(kind,item.recordId);}}>{item.title}</Action><small>{time(item.updatedAt)} · {item.origin==='note'?'笔记原文':'活动摘要'}</small></li>)}</ul>:<p className="muted">本商机没有直接关联的{title}。</p>}{value.data.nextCursor&&<Action disabled={pageBusy!==null||loading} onClick={()=>{void more(kind);}}>{pageBusy===kind?'正在读取…':'读取下一页'}</Action>}</>}</section>;
  }
  return <section className="business-sources" aria-label="当前商机业务资料" aria-busy={loading}>
    <div className="row"><h2>业务资料</h2><Action disabled={loading||sourceBusy||pageBusy!==null} onClick={()=>{void reload();}}>刷新业务资料</Action></div>
    <p className="muted">读取本商机及关联客户。打开原文后可直接用于文书，无需重新录入；添加来源不会改动已保存稿。</p>
    {loading?<p role="status">正在读取业务资料…</p>:fault?<p role="alert">{fault}</p>:data&&<>
      <p className="muted">本次读取：{time(data.observedAt)}</p>
      <details open><summary>商机字段</summary><RecordFields record={data.opportunity} account={data.account}/></details>
      <details><summary>关联客户</summary>{data.account.status==='ready'?<RecordFields record={data.account.data}/>:<SectionState value={data.account}/>}</details>
      {communications('notes','沟通笔记')}{communications('activities','活动记录')}
      {sourceBusy&&<p role="status">正在读取原文…</p>}{sourceFault&&<p role="alert">{sourceFault}</p>}
      {source&&<section className="context-original" aria-label="业务资料原文"><div className="row"><h3>{source.title}</h3><Action retire onClick={()=>setSource(null)}>关闭原文</Action></div><p className="muted">{source.origin==='note'?'商机 → 笔记原文':'商机 → 活动摘要'} · 更新于 {time(source.updatedAt)}</p><pre className="prose">{source.content}</pre>{c&&<Action disabled={c.busy||!!c.pending} onClick={()=>{void c.useRecordSource(source.kind,source.recordId);}}>用于文书</Action>}</section>}
      <details><summary>业务事实</summary>{data.truth.status==='ready'?<Facts data={data.truth.data}/>:<SectionState value={data.truth}/>}</details>
    </>}
  </section>;
}
