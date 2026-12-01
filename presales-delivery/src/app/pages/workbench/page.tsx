import { definePage, type PageProps } from '@77-zhike/app-sdk/client';
import {PresalesWorkbench} from '../../PresalesWorkbench.js';
import { Workbench } from '../../Workbench.js';
export default definePage({name:'售前方案',icon:'briefcase-business',order:20,variant:'full',showHeader:false,fillHeight:true,showInNavigation:true,
  Page:({params}:PageProps)=>params.experience==='legacy'?<Workbench initialId={typeof params.opportunityId==='string'?params.opportunityId:''}/>:<PresalesWorkbench initialAccountId={typeof params.accountId==='string'?params.accountId:''} initialId={typeof params.opportunityId==='string'?params.opportunityId:''}/>,});
