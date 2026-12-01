import React,{useEffect,useState} from 'react';
import {Banner,Button,SearchInput,Stack,Typography} from '@77-zhike/app-sdk/ui';
import manage from '../server/functions/manage-operating-economics.server';
export function OperatingEconomicsSettings(){
  const [state,setState]=useState<Awaited<ReturnType<typeof manage>>|null>(null),[report,setReport]=useState(''),[currency,setCurrency]=useState('CNY'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  useEffect(()=>{let live=true;manage({action:'status'}).then(v=>{if(live){setState(v);setReport(v.reportDefinitionId);setCurrency(v.currencyCode);}},()=>{if(live)setError('缓存设置未能读取，请重新打开设置。');});return()=>{live=false;};},[]);
  const run=async(action:'save'|'clear')=>{
    if(!state||busy)return;setBusy(true);setError('');setNotice('');
    try{const next=await manage({action,expectedRevision:state.revision,...(action==='save'?{reportDefinitionId:report.trim(),currencyCode:currency.trim().toUpperCase()}:{} )});setState(next);setNotice(action==='clear'?'工作台缓存已清空；项目执行资料下次打开时读取，经营报表自动批量读取。':'已保存，工作台将从所选报表批量读取项目经营数据。');}
    catch{setError('操作未完成，请重新打开设置后重试。');}finally{setBusy(false);}
  };
  return <Stack gap="small"><Typography.Body variant="strong">客户与项目工作台缓存</Typography.Body><Typography.Caption>有效期一周。同一工作空间和企企连接共享，切换人员可复用，读取仍核验当前权限。缓存项目成本、毛利、进度，以及阶段、任务、汇报与成果。经营报表分批刷新，执行资料首次、过期或清空后按需读取。清空对本工作空间的工作台缓存生效，不修改ERP业务数据或报表方案。</Typography.Caption>
    <SearchInput label="项目利润报表方案 ID" value={report} onValueChange={setReport}/><SearchInput label="报表本位币" value={currency} onValueChange={setCurrency}/>
    <Stack direction="row" gap="small"><Button disabled={!state||busy||!report.trim()} onClick={()=>{void run('save');}}>保存读取设置</Button><Button variant="outline" disabled={!state?.reportDefinitionId||busy} onClick={()=>{void run('clear');}}>清空工作台缓存</Button></Stack>
    {notice&&<Banner tone="success">{notice}</Banner>}{error&&<Banner tone="error">{error}</Banner>}
  </Stack>;
}
