import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:8795',out=resolve('../../output/pdf/presales-delivery'),data=JSON.parse(await readFile('src/domain/scenario.json','utf8'));
await mkdir(out,{recursive:true});
const hash=value=>createHash('sha256').update(value).digest('hex');
let actor='sales',state,sequence=0;const records=[];
async function call(action,payload){const response=await fetch(base+'/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryKey:'server/functions/delivery',args:[{action,payload}],actor})});const value=await response.json();if(!response.ok||value?.error)throw new Error(value?.error??'本地请求未完成');return value;}
async function save(command){state=await call('save',{opportunityId:'opp-1',basis:state?.version??0,operationId:`pdf-seed-${++sequence}`,command});}
const latest=kind=>state.artifacts.filter(doc=>doc.kind===kind).at(-1);
async function candidate(purpose,overrides={}){const value=await call('template',{opportunityId:'opp-1',purpose});for(const doc of value.documents)if(overrides[doc.kind])doc.content=overrides[doc.kind];await save({type:'adopt',candidate:value});}
async function generate(kind,name){
 const doc=latest(kind),before=await call('load','opp-1'),input={opportunityId:'opp-1',artifactId:doc.id};
 let view=await call('pdf-create',{...input,operationId:`pdf-output-${kind}-${sequence}`});const deadline=Date.now()+60000;
 while(['queued','running'].includes(view.job.status)){if(Date.now()>deadline)throw new Error('PDF本地生成超时');await new Promise(r=>setTimeout(r,300));view=await call('pdf-status',input);}
 assert.equal(view.job.status,'succeeded',JSON.stringify(view));assert(view.pdfHash);
 assert.deepEqual(await call('load','opp-1'),before);
 const pdf=await fetch(`${base}/pdf/${view.job.jobId}?actor=${actor}`);assert(pdf.ok);const bytes=Buffer.from(await pdf.arrayBuffer());assert.equal(hash(bytes),view.pdfHash);
 const sourceResponse=await fetch(`http://127.0.0.1:8796/api/open/v1/document-jobs/${view.job.jobId}/source`,{headers:{authorization:`Bearer document-fixture-only-${actor}`}});assert(sourceResponse.ok);const source=await sourceResponse.json();
 await writeFile(resolve(out,name+'.pdf'),bytes);await writeFile(resolve(out,name+'-source.json'),JSON.stringify(source,null,2));
 records.push({kind,name,actor,artifactId:doc.id,materialVersion:view.materialVersion,jobId:view.job.jobId,pageCount:view.job.output.pageCount,pdfHash:view.pdfHash,sourceHash:source.sourceHash,businessStateHash:hash(JSON.stringify(before)),businessStateUnchanged:true,markdown:doc.content,title:doc.title});
 console.log(`${name}: ${view.job.output.pageCount}页，材料第${view.materialVersion}版，原稿及业务状态保持`);return view;
}
assert.equal(await call('load','opp-1'),null,'请使用新启动的PDF模拟服务，已有演练不覆盖');
await save({type:'practice'});
await save({type:'confirm-requirements',ids:data.requirements.map(r=>r.id),sourceId:'feedback-1'});
const sample=async name=>readFile(`resources/simulation/pdf/${name}.md`,'utf8');
await candidate('customer',{solution:await sample('solution')});
const first=await generate('solution','01-presales-solution-v1');
await save({type:'quote',title:'一期报价（模拟）',lines:data.quoteLines,taxBasisPoints:data.taxBasisPoints,priceSourceId:'price-1'});
await save({type:'commit',solutionId:latest('solution').id,scopeId:latest('scope').id,handoverId:latest('handover').id,quoteId:state.quotes.at(-1).id,contractSourceId:'contract-1',deliveryOwnerId:'delivery'});
actor='delivery';await save({type:'receive'});await save({type:'answers',answers:data.answers});
await candidate('implementation',{blueprint:await sample('blueprint')});await generate('blueprint','02-implementation-blueprint');
for(const kind of ['blueprint','test','training','trial'])await save({type:'result',kind,text:data.sources.find(s=>s.id==='execution-1').text,sourceId:'execution-1'});
await candidate('acceptance',{acceptance:await sample('acceptance')});await generate('acceptance','03-acceptance-report');
await save({type:'accept',contact:'林岚',date:'2026-10-25',sourceId:'acceptance-1'});
await save({type:'revise',artifactId:latest('service').id,title:latest('service').title,content:await sample('service')});await generate('service','04-service-handover');
await save({type:'assign-service',ownerId:'sales'});actor='sales';await save({type:'service-handover',ownerId:'sales',sourceId:'acceptance-1'});
const original=state.artifacts.find(d=>d.id===first.artifactId),frozen=JSON.stringify(state.commitment);
await save({type:'revise',artifactId:original.id,title:original.title,content:original.content.replace('上线日期待双方安排。','上线日期仍待双方安排。')});
const second=await generate('solution','05-presales-solution-v2');assert.notEqual(second.job.jobId,first.job.jobId);assert.equal(JSON.stringify(state.commitment),frozen);
assert.equal((await call('pdf-status',{opportunityId:'opp-1',artifactId:original.id})).job.jobId,first.job.jobId);
assert.equal(state.artifacts.find(d=>d.id===original.id).content,original.content);
await writeFile(resolve(out,'manifest.json'),JSON.stringify({classification:'synthetic',modelCalls:0,records,finalStateVersion:state.version,customerAcceptance:state.acceptance,serviceHandover:state.serviceHandover,originalCommitmentUnchanged:true},null,2));
console.log(`四阶段与新旧版本验证完成，${records.length}份PDF：${out}`);
