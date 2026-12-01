import scenario from '../src/domain/scenario.json' with {type:'json'};
const origin=process.argv.includes('--document-editor')?'http://127.0.0.1:8787':'http://127.0.0.1:8786';
// 此脚本只访问固定本地预览服务，不接受生产 URL、Token 或真实 Record 参数。
async function invoke(action,payload) {
  const response=await fetch(`${origin}/rpc`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryKey:'server/functions/delivery',args:[{action,payload}],actor:'sales'})});
  const value=await response.json();if(!response.ok || value?.error)throw new Error(value.error ?? '预览初始化失败');return value;
}
let state=await invoke('load','opp-1');
if(state){console.log('模拟工作已存在，未覆盖。');process.exit(0);}
const save=async command=>state=await invoke('save',{opportunityId:'opp-1',basis:state?.version ?? 0,operationId:`seed-${state?.version ?? 0}`,command});
await save({type:'practice'});
await save({type:'adopt',candidate:await invoke('template',{opportunityId:'opp-1',purpose:'customer'})});
for(const r of scenario.requirements)await save({type:'confirm-requirement',id:r.id,sourceId:'feedback-1'});
await save({type:'adopt',candidate:await invoke('template',{opportunityId:'opp-1',purpose:'customer'})});
await save({type:'quote',title:'一期报价（模拟）',lines:scenario.quoteLines,taxBasisPoints:scenario.taxBasisPoints,priceSourceId:'price-1'});
const doc=kind=>state.artifacts.find(d=>d.kind===kind).id;
await save({type:'commit',solutionId:doc('solution'),scopeId:doc('scope'),handoverId:doc('handover'),quoteId:state.quotes[0].id,contractSourceId:'contract-1',deliveryOwnerId:'delivery'});
console.log(`模拟工作已准备到第 ${state.version} 版：待实施顾问接收。客户、价格、合同均为模拟。`);
