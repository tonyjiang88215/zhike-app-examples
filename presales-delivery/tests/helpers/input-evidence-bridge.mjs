import {createInterface} from 'node:readline';
import {buildFixture} from './bundle.mjs';
import {customerHttp} from './customer-http.mjs';
import {deliver} from './preflight.mjs';
const actual=globalThis.fetch,mock=customerHttp();mock.globals();
const base=process.argv[2];if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('只允许本地测试端口');
globalThis.fetch=(url,options)=>new URL(url).pathname==='/v1/input-evidence/resolve'
 ?actual(`${base}/api/open/v1/input-evidence/resolve`,options):mock.fetch(url,options);
const fixture=await buildFixture();
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 try{
  const input=JSON.parse(line);let result;
  if(input.op==='roundtrip'){
   await invoke('start-presales',{opportunityId:'opp-1'});
   const request={opportunityId:'opp-1',role:'company',...input.source};
   const inspected=await tool('use-input-document',request);if(inspected.status!=='inspected')throw Error(inspected.message);
   const imported=await tool('use-input-document',{...request,action:'save',contextHash:inspected.contextHash});if(imported.status!=='saved')throw Error(imported.message);
   const read=await tool('read-delivery',{opportunityId:'opp-1'});if(read.status!=='ready')throw Error(read.message);const p=JSON.parse(read.context.join(''));
   const source=(await invoke('load','opp-1')).sources.find(s=>s.inputReference);
   const sourcesLeaked=[...mock.db.files.values()].some(file=>file.raw.includes(source.text));
   await deliver(tool,{opportunityId:'opp-1',basis:p.basis,purpose:'customer',questions:[],documents:[{kind:'initial',title:'方案（合成校验）',content:`## 客户需求\n\n{{source:${p.sourceFragments.find(f=>f.role==='customer').fragmentId}}}\n\n## 产品资料\n\n{{source:${p.sourceFragments.find(f=>f.sourceId===source.id).fragmentId}}}\n\n`,recommendation:'建议讨论员工填报与经理审核的工时流程；适用版本尚未核实。',sourceIds:[source.id,p.standard.id,p.sources.find(s=>s.recordSource).id]}]});
   const candidate=await invoke('candidate','opp-1');const state=await invoke('save',{opportunityId:'opp-1',basis:candidate.basis,operationId:'http-source-adopt',command:{type:'adopt',candidate}});if(state.error)throw Error(state.error);
   result={source,sourcesLeaked,notesCreated:mock.receipts.size,state,reloaded:await invoke('load','opp-1')};
  }else if(input.op==='reopen')result=await invoke('load','opp-1');
  else if(input.op==='close'){await fixture.dispose();process.stdout.write(JSON.stringify({ok:true})+'\n');process.exit(0);}
  else throw Error('未知操作');
  process.stdout.write(JSON.stringify({ok:true,result})+'\n');
 }catch(error){process.stdout.write(JSON.stringify({ok:false,error:error.message})+'\n');}
}
