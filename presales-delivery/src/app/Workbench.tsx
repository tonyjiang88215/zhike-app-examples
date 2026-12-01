import {useEffect,useState} from 'react';
import {NativeDOM,Stack} from '@77-zhike/app-sdk/ui';
import {Action} from './controls.js';
import {useDelivery} from './useDelivery.js';
import {call} from './api.js';
import {businessPack} from '../domain/business-pack.js';
import {statusOf} from '../domain/lifecycle.js';
import {Field,Group,Sources} from './components.js';
import {SourceEditor,type MemberChoice} from './SalesWork.js';
import {WorkSession} from './WorkSession.js';
import {BusinessSources} from './BusinessSources.js';
import styles from './workspace.css?inline';
type WorkItem={opportunityId:string;name:string;version:number};
export function Workbench({initialId=''}:{initialId?:string}) {
  const c=useDelivery(initialId),[section,setSection]=useState('work'),[query,setQuery]=useState(''),[items,setItems]=useState<WorkItem[]>([]),[found,setFound]=useState<{recordId:string;displayLabel:string}[]>([]),[members,setMembers]=useState<MemberChoice[]>([]);
  useEffect(()=>{void c.run(async()=>{setItems((await call<{items:WorkItem[]}>('list')).items);setMembers((await call<{items:MemberChoice[]}>('members')).items);});},[]);
  const s=c.data,status=s?statusOf(s):null;
  return <Stack gap="none" style={{height:'100%',minHeight:0}}><NativeDOM label="顾问工作台" styles={styles}><main className={`delivery-app ${s&&section==='work'?'session-header':''}`}>
    <header className="app-header"><div><h1>顾问工作台</h1>{!s&&<p>把客户资料交给 AI，接着完成方案、调研和验收移交。</p>}</div><nav aria-label="App 导航"><Action aria-current={section==='work'?'page':undefined} onClick={()=>setSection('work')}>我的工作</Action><Action aria-current={section==='knowledge'?'page':undefined} onClick={()=>setSection('knowledge')}>企业资料</Action></nav></header>
    {c.fault&&<div className="message error" role="alert"><strong>本次操作尚未确认</strong><p>{c.fault}</p>{c.pending&&<div className="actions"><Action disabled={c.busy} onClick={()=>{void c.retry();}}>重试原保存</Action><Action disabled={c.busy} onClick={c.cancelRetry}>取消原保存重试</Action></div>}</div>}
    {c.busy&&<p className="compact-notice" role="status">正在处理本次操作，请稍候…</p>}{c.notice&&<p className="compact-notice" role="status">{c.notice}</p>}
    {section==='knowledge'?<Group title="企企服务业 AI·ERP · IT 服务业务包" description="产品与方法用于准备工作，具体范围、许可与商业条件按客户确认资料核对。"><Sources sources={businessPack}/></Group>:!c.targetId?<>
      <Group title="接着一单业务工作" description="选择现有商机，复用客户资料和此前成果。"><div className="search-row"><Field label="商机关键词" value={query} onChange={setQuery}/><Action className="primary" disabled={c.busy||!query.trim()} onClick={()=>c.run(async()=>setFound(await call('search',query)))}>查找商机</Action></div>{found.map(item=><Action retire className="work-row" key={item.recordId} onClick={()=>c.select(item.recordId)}><span>{item.displayLabel}</span><small>开始工作</small></Action>)}</Group>
      <Group title="最近开展的工作">{items.length?items.map(item=><Action retire className="work-row" key={item.opportunityId} onClick={()=>c.select(item.opportunityId)}><span>{item.name}</span><small>继续协作</small></Action>):<p className="empty">先选择一单业务，把准备方案或整理调研的工作交给 AI。</p>}</Group>
    </>:<><div className="business-heading"><div><Action retire className="link" disabled={c.busy} onClick={()=>c.select('')}>返回工作列表</Action><h2>{s?.name ?? '当前商机'}</h2></div><div className="business-meta">{status&&<span>{s?.commitment?status.delivery:status.sales}</span>}{s?.simulated&&<span>模拟练习</span>}<Action disabled={c.busy||c.loading} onClick={()=>{void c.reload();}}>刷新</Action></div></div>
      {c.loading?<p role="status" className="empty">正在读取当前成员获权资料…</p>:!c.available?<p className="empty">资料暂不可读，请核对商机与附件访问权限后刷新。</p>:!s?<><BusinessSources key={c.targetId} opportunityId={c.targetId} c={c}/><Group title="补充本次资料" description="客户沟通保存到本商机笔记，并关联为文书来源；内部要求保留在工作会话。"><SourceEditor c={c}/><details><summary>使用完整模拟资料练习</summary><p>一次装入各阶段练习资料，仅用于明确选择的模拟业务。</p><Action className="primary" disabled={c.busy} onClick={()=>{void c.save({type:'practice'});}}>在当前商机启用模拟练习</Action></details></Group></>:null}</>}
  </main></NativeDOM>
  {section==='work'&&s&&c.available&&!c.loading&&<WorkSession key={c.targetId} c={c} members={members}/>}
  </Stack>;
}
