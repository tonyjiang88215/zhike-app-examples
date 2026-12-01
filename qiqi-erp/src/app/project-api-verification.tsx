import React, { useState } from 'react';
import type { JsonValue } from '@77-zhike/app-sdk';
import { Button, Json, SearchInput, Stack, TextBlock } from '@77-zhike/app-sdk/ui';
import verify from '../server/functions/verify-project-economics.server';

export function ProjectApiVerification() {
  const [projectId,setProjectId] = useState(''), [reportDefinitionId,setReportDefinitionId] = useState('');
  const [reportCriteriaJson,setReportCriteriaJson] = useState('');
  const [output,setOutput] = useState<JsonValue|null>(null), [busy,setBusy] = useState(false);
  return <Stack gap="medium"><TextBlock>项目开放接口只读验证</TextBlock>
    <SearchInput label="项目 ID 或编码（逗号分隔，最多20个）" placeholder="XM000014, XM000012" value={projectId} onValueChange={setProjectId} />
    <SearchInput label="报表方案 ID" placeholder="报表方案 ID" value={reportDefinitionId} onValueChange={setReportDefinitionId} />
    <SearchInput label="报表附加查询条件 JSON" placeholder="报表附加查询条件 JSON" value={reportCriteriaJson} onValueChange={setReportCriteriaJson} />
    <Button disabled={busy||!projectId.trim()||!reportDefinitionId.trim()} onClick={()=>{setBusy(true);setOutput(null);void verify({projectIds:projectId.trim().split(/[\s,，;；]+/).filter(Boolean),reportDefinitionId,reportCriteriaJson})
      .then(setOutput,e=>setOutput({error:e instanceof Error?e.message:'读取失败'})).finally(()=>setBusy(false));}}>{busy?'正在调用开放接口…':'验证只读接口'}</Button>
    {output!==null&&<Json data={output} />}
  </Stack>;
}
