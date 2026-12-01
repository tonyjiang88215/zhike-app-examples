import React from 'react';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { FilterSelect } from './sdk-filter-select.js';
import { Button, Tabs, TabsList, TabsTrigger } from './native-ui.js';
import type { CustomerBusinessView } from '../server/business-data.js';
import { type ContractRecordLink } from './contract-payment-view.js';
import { customerOperatingScope } from './customer-business-presentation.js';
import { useCustomerFinancialDetail } from './customer-financial-panels.js';
import { ForwardTimeline } from './customer-forward-panels.js';
import { OperatingWaterfall, OperatingReceipts, OperatingCosts } from './customer-operating-panels.js';
import { OperatingOverviewInsights, OperatingDeliveryInsights, OperatingTaskResources, OperatingContractTree, OperatingCostInsights, OperatingCostComposition } from './customer-insights-panels.js';
import { deliveryFacts } from './customer-business-insights.js';
import styles from './customer-business-detail.css?inline';
export type BusinessSection='overview'|'projects'|'contracts'|'costs';
export type BusinessSelection={projectId:string|null;section:BusinessSection;receiptTab?:'contracts'|'plans'|'receipts'};
type Props={value:CustomerBusinessView;busy:boolean;onReload:()=>Promise<void>;recordLink:(input:ContractRecordLink,native?:boolean)=>React.JSX.Element;navigationError:string;tools:React.ReactNode;view:BusinessSelection;onViewChange:(view:BusinessSelection)=>void};
export function CustomerBusinessDetail({value,busy,onReload,recordLink,navigationError,tools,view,onViewChange}:Props) {
 const financial=useCustomerFinancialDetail(value.recordId,value.dataVisibility!=='not-visible',value.financialSnapshot);
 const d=financial.state.status==='ready'?financial.state.value:null;
 const business=d?.businessSnapshot??value;
 const selectionInvalid=Boolean(d&&view.projectId&&!d.projects.some(p=>p.id===view.projectId));
 const selected=view.projectId;
 const scope=d&&!selectionInvalid?customerOperatingScope(d,business,selected):null;
 const contractScope=scope??(!selected?customerOperatingScope({recordId:business.recordId,asOf:business.asOfDate,status:'ready',projects:[],currencies:[],sources:{},costComplete:false,sharedCount:0,unassignedIncomeCount:0,notes:[]},business,null):null);
 const section=view.section,available=business.dataVisibility!=='not-visible';
 const setSection=(section:BusinessSection)=>onViewChange({...view,section});
 return <NativeDOM label="客户经营详情" styles={styles}><div className="customer-business-detail" data-business-section={section}>
  <div className="business-tab-row"><Tabs value={section} onValueChange={next=>setSection(next as BusinessSection)}><TabsList label="客户经营内容">{([['overview','经营概况'],['projects','项目与交付'],['contracts','合同与回款'],['costs','成本与投入']] as const).map(([key,label])=><TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}</TabsList></Tabs><div className="business-tab-tools">{tools}</div></div>
  {!available?<div className="business-empty">当前人员没有可见经营数据</div>:selectionInvalid?<section className="business-visual-panel" role="status"><h3>所选项目已不在当前可见范围</h3><Button onClick={()=>onViewChange({...view,projectId:null})}>查看客户整体</Button></section>:!scope||!d?<section className="business-visual-panel" role="status"><h3>{financial.state.status==='error'?'经营明细未能读取':'正在读取经营明细…'}</h3>{financial.state.status==='error'&&<Button onClick={financial.retry}>重新读取明细</Button>}</section>:<>
   <div className="business-lens-bar"><strong>观察范围</strong><FilterSelect label="收入投入观察范围" value={selected??'customer'} onValueChange={id=>onViewChange({...view,projectId:id==='customer'?null:id})} options={[{value:'customer',label:'客户整体'},...d.projects.map(p=>({value:p.id,label:`${p.label}${p.shared?' · 共享':''}`}))]}/></div>
   {section==='overview'?<><div className="business-overview-grid"><OperatingWaterfall scope={scope}/><OperatingReceipts scope={scope} openContracts={()=>setSection('contracts')} recordLink={recordLink}/></div><OperatingOverviewInsights scope={scope} jump={(section,projectId)=>onViewChange({...view,section,projectId:projectId??view.projectId})}/></>:section==='projects'?<>
    <OperatingDeliveryInsights scope={scope}/>
    <ForwardTimeline state={{status:'ready',value:{...d,forward:d.forward?{...d.forward,events:deliveryFacts(scope).events}:undefined}}} c={business.currencyCode} projectLink={id=>{const p=scope.projects.find(p=>p.id===id);return p?recordLink({objectType:'Project',objectId:p.id,billTypeId:p.billTypeId,label:p.label},true):null;}}/>
    <OperatingTaskResources scope={scope}/>
   </>:section==='contracts'?<><OperatingReceipts scope={scope} details openContracts={()=>setSection('contracts')}/></>:<OperatingCosts scope={scope} detail={d} recordLink={recordLink} openProjects={()=>setSection('projects')} insights={<OperatingCostInsights scope={scope}/>} composition={<OperatingCostComposition scope={scope}/>}/>}
  </>}
  {navigationError&&<p role="alert" className="business-warning">{navigationError}</p>}
 {available&&section==='contracts'&&contractScope&&<section aria-label="合同三级回款明细"><OperatingContractTree key={`${business.recordId}:${selected}`} scope={contractScope} recordLink={recordLink}/></section>}
 <footer aria-label="经营数据来源" className="business-detail-source">企企经营数据 · {scope?.asOfDate??business.asOfDate}{d?.cacheInfo ? ` · ${d.cacheInfo.hit?'缓存快照':'已更新快照'} ${new Date(d.cacheInfo.capturedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}` : ''} · {business.currencyLabel||business.currencyCode}</footer>
 </div></NativeDOM>;
}
