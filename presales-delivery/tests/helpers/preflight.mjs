/** 传输/门禁测试的显式复核替身，不用它证明模型语义正确。 */
export async function deliver(callTool,candidate) {
  candidate.questions=[];
  const staged=await callTool('review-delivery',candidate);
  return finishDelivery(callTool,staged,candidate);
}
export async function finishDelivery(callTool,staged,candidate) {
  if(staged.status!=='reviewing')throw new Error(staged.message);
  const context=JSON.parse(staged.context.join('')),source=context.sources.find(s=>['customer','simulated'].includes(s.kind));
  const result=await callTool('suggest-delivery',{opportunityId:candidate.opportunityId,basis:candidate.basis,reviewId:staged.reviewId,corrections:[],checks:['facts','commitments','completion','consistency'].map(topic=>({topic,note:'测试替身：仅验证核对管道与引用合同，不代表模型语义判断。',evidence:[{sourceId:source.id,quote:source.text.slice(0,100)}]})),impacts:context.relatedMaterials.map(old=>{return {kind:old.kind,note:'测试替身核对。'};}),decisions:[]});
  if(result.status!=='submitted')throw new Error(result.message);return result;
}
