import {defineFrontendExtension,navigate,Destinations} from '@77-zhike/app-sdk/client';
export default defineFrontendExtension({key:'presales-proposal',type:'record-action',label:'起草售前方案',icon:'file-pen-line',objects:['accounts','opportunities'],
 onTrigger:context=>navigate(Destinations.appPage('workbench',{params:context.object==='opportunities'?{opportunityId:context.recordId}:{accountId:context.recordId}}))});
