import {useEffect,useRef,useState} from 'react';
import {NativeDOM,Stack} from '@77-zhike/app-sdk/ui';
import type {DeliveryCase} from '../domain/types.js';
import {isPresales} from '../domain/presales.js';
import {useDelivery} from './useDelivery.js';
import {WorkSession} from './WorkSession.js';
import {Action} from './controls.js';
import {Field} from './components.js';
import {call} from './api.js';
import styles from './workspace.css?inline';
import canvasStyles from './presales-canvas.css?inline';
export function PresalesWorkbench({initialId='',initialAccountId=''}:{initialId?:string;initialAccountId?:string}){
 const c=useDelivery(initialId),[query,setQuery]=useState(''),[searched,setSearched]=useState<string|null>(null),[found,setFound]=useState<{recordId:string;displayLabel:string}[]>([]),attempted=useRef('');
 const [accountName,setAccountName]=useState(''),[accountMore,setAccountMore]=useState(false);
 useEffect(()=>{if(initialAccountId&&!initialId)void c.run(async()=>{const result=await call<{name:string;items:{recordId:string;displayLabel:string}[];hasMore:boolean}>('account-opportunities',{accountId:initialAccountId});setAccountName(result.name);setFound(result.items);setAccountMore(result.hasMore);setSearched('本客户的商机');if(result.items.length===1&&!result.hasMore)c.select(result.items[0]!.recordId);});},[initialAccountId,initialId]);
 async function refresh(){await c.run(async()=>{const result=await call<{state:DeliveryCase;context:{account:{status:string;data?:{displayLabel:string}}};coverage:{kind:string;status:string;hasMore:boolean}[]}>('start-presales',{opportunityId:c.targetId});c.acceptSources(result.state);if(result.context.account.status==='ready')setAccountName(result.context.account.data!.displayLabel);});}
 useEffect(()=>{if(c.targetId&&c.available&&!c.loading&&attempted.current!==c.targetId){attempted.current=c.targetId;void refresh();}},[c.targetId,c.available,c.loading]);
 const ready=c.data&&isPresales(c.data);
 if(ready&&c.available)return <WorkSession key={c.targetId} c={c} members={[]} presales customerName={accountName}/>;
 return <Stack gap="none" style={{height:'100%',minHeight:0}}><NativeDOM label="售前方案" styles={styles+'\n'+canvasStyles}><main className="delivery-app session-header">
  <header className="app-header"><h1>售前方案</h1>{c.targetId&&<div className="actions"><Action disabled={c.busy} onClick={()=>c.select('')}>选择商机</Action><Action disabled={c.busy||c.loading} onClick={refresh}>刷新业务资料</Action></div>}</header>
  {c.fault&&<p className="message error" role="alert">{c.fault}</p>}{c.pending&&<div className="actions"><Action disabled={c.busy} onClick={()=>{void c.retry();}}>重试原保存</Action><Action disabled={c.busy} onClick={c.cancelRetry}>取消原保存重试</Action></div>}{c.notice&&<p role="status" className="compact-notice">{c.notice}</p>}{c.busy&&<p role="status">正在读取或保存…</p>}
  {!c.targetId?<section className="group presales-entry"><h2>{accountName?`为${accountName}的哪个商机准备方案？`:'为哪个商机准备方案？'}</h2>{accountMore&&<p>这里展示前 100 个可见商机，可从具体商机记录继续进入。</p>}<p className="muted">查找已有商机，沿用客户背景和可读取的沟通记录。进入后可上传产品资料、客户纪要和方案标准。</p><div className="search-row"><Field label="商机关键词" value={query} onChange={setQuery}/><Action disabled={c.busy||!query.trim()} onClick={()=>c.run(async()=>{const keyword=query.trim();const result=await call<{recordId:string;displayLabel:string}[]>('search',keyword);setFound(result);setSearched(keyword);})}>查找商机</Action></div>{searched!==null&&<p className="presales-search-result" role="status">{found.length?`“${searched}”找到 ${found.length} 个商机`:`没有找到与“${searched}”匹配的商机。请换一个关键词，或检查当前账号的可见范围。`}</p>}{found.map(item=><Action retire className="work-row" key={item.recordId} onClick={()=>c.select(item.recordId)}>{item.displayLabel}</Action>)}</section>:<div className="business-heading"><h2>{c.data?.name??'当前商机'}</h2>{c.loading&&!ready&&<p role="status">正在读取获权背景…</p>}{!ready&&!c.loading&&!c.busy&&!c.fault&&<p>正在准备本次售前资料…</p>}</div>}
 </main></NativeDOM>{ready&&c.available&&<WorkSession key={c.targetId} c={c} members={[]} presales customerName={accountName}/>}</Stack>;
}
