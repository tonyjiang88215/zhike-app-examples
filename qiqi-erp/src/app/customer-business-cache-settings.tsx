import React, { useEffect, useRef, useState } from 'react';
import { Banner, Button, Stack, Typography } from '@77-zhike/app-sdk/ui';
import manageCache from '../server/functions/manage-customer-business-cache.server';
import { invalidateCustomerBusinessMemory } from './customer-business-query.js';

type Status = Awaited<ReturnType<typeof manageCache>>;
export function CustomerBusinessCacheSettings() {
  const [state,setState]=useState<Status|null>(null),[error,setError]=useState(''),[progress,setProgress]=useState(''),[running,setRunning]=useState(false);
  const [request,setRequest]=useState(false),[attempt,setAttempt]=useState(0);
  const live=useRef(true),pause=useRef(false),executing=useRef(false);
  useEffect(()=>{live.current=true;manageCache({action:'status'}).then(v=>{if(live.current)setState(v);},()=>{if(live.current)setError('缓存维护状态未能读取，请重试。');});return()=>{live.current=false;pause.current=true;};},[attempt]);
  useEffect(()=>{
    if(!request||!state)return;
    void(async()=>{
      try {
        const next=await manageCache({action:'begin',expectedRevision:state.revision});
        if(live.current)setState(next);invalidateCustomerBusinessMemory();
        let revision=next.revision;
        let allowedAt=next.nextAllowedAt;
        for(let i=0;i<next.customers.length;i++) {
          while(live.current&&!pause.current&&allowedAt&&Date.parse(allowedAt)>Date.now()) {
            setProgress(`已更新 ${i}/${next.customers.length} · 等待下一位客户，约 ${Math.ceil((Date.parse(allowedAt)-Date.now())/1000)} 秒`);
            await new Promise<void>(resolve=>setTimeout(resolve,1000));
          }
          if(!live.current||pause.current)break;
          const c=next.customers[i]!;if(live.current)setProgress(`正在更新 ${i+1}/${next.customers.length} · ${c.label}`);
          try {const warmed=await manageCache({action:'warm',epoch:next.epoch!,recordId:c.id});revision=warmed.revision;allowedAt=warmed.nextAllowedAt;if(live.current)setState({...warmed,customers:next.customers});}
          catch {pause.current=true;if(live.current)setError(`${c.label} 未完成，维护已暂停。请稍后重试或核对企企连接与人员权限；已更新客户缓存保留。`);break;}
        }
        if(live.current&&!pause.current) {
          const done=await manageCache({action:'finish',expectedRevision:revision,epoch:next.epoch!});setState(done);setProgress(`已完成 ${next.customers.length} 位客户的缓存更新。`);
        }else if(live.current)setProgress('已暂停，已更新客户的缓存保留。');
      } catch {if(live.current)setError('缓存更新未完成，请重新读取维护状态后重试。');}
      finally {executing.current=false;if(live.current){setRunning(false);setRequest(false);invalidateCustomerBusinessMemory();}}
    })();
  },[request]);
  return <Stack gap="small"><Typography.Body variant="strong">客户经营查询缓存</Typography.Body>
    <Typography.Caption>缓存有效期7天。按当前人员读取客户四页经营数据；首次读取后保存快照，再次打开复用。缓存按人员隔离，更新不会修改ERP业务数据。</Typography.Caption>
    {state&&<Typography.Body>{state.finishedAt?`上次完整刷新 ${new Date(state.finishedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}`:`${state.customers.length} 位可读映射客户 · 尚未完成整批预热`}</Typography.Body>}
    {progress&&<Typography.Body>{progress}</Typography.Body>}{error&&<Banner tone="error">{error}</Banner>}
    <Stack direction="row" gap="small"><Button disabled={!state||running} onClick={()=>{if(executing.current)return;executing.current=true;pause.current=false;setError('');setRunning(true);setRequest(true);}}>刷新当前人员缓存</Button>
      {running&&<Button variant="outline" onClick={()=>{pause.current=true;}}>本位客户完成后暂停</Button>}
      <Button variant="outline" disabled={running} onClick={()=>{setError('');setAttempt(v=>v+1);}}>重新读取缓存状态</Button></Stack>
  </Stack>;
}
