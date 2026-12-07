import React, { useState } from 'react';
import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import { Stack } from '@77-zhike/app-sdk/ui';
import { OperatingReportWorkspace, type OperatingReportEntry } from '../operating-workbench/OperatingReportWorkspace.js';
import { ProjectDirectoryPage } from './ProjectDirectoryPage.js';
import { ProjectDetailPage } from './ProjectDetailPage.js';

export function ProjectWorkbenchPage({ params }: PageProps) {
  const [detail, setDetail] = useState<PageProps['params'] | null>(() => params.projectId ? params : null);
  const [report,setReport]=useState<OperatingReportEntry|null>(null);
  const [hasDirectory, setHasDirectory] = useState(!params.projectId);
  const enter = (projectId: string) => { setTimeout(() => setDetail({ projectId, tab: 'overview', stage: 'all', reviewPeriod: '30d', ...(params.readOnly === '1' ? { readOnly: '1' } : {}) }), 0); };
  const back = () => { setTimeout(() => { setHasDirectory(true); setDetail(null); }, 0); };
  return <OperatingReportWorkspace entry={report} close={()=>setReport(null)}><Stack gap="none" style={{ minHeight: 0, minWidth: 0 }}>
    {hasDirectory && <div key="directory" role="region" aria-label="保留的项目工作台" aria-hidden={Boolean(detail)} style={{ display: detail ? 'none' : 'block', minWidth: 0 }}><ProjectDirectoryPage report={()=>setReport({kind:"portfolio",name:"项目组合"})} params={params} enter={enter} active={!detail} /></div>}
    {detail && <div key="detail" role="region" aria-label="当前项目详情"><ProjectDetailPage report={(id,name)=>setReport({kind:"project",id,name})} key={detail.projectId} params={detail} back={back} /></div>}
  </Stack></OperatingReportWorkspace>;
}
export default definePage({ name: '项目工作台', icon: 'chart-gantt', order: 20, variant: 'full', showHeader: false, Page: ProjectWorkbenchPage });
