import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {createGuestRuntime} from '../../../integration-app-runtime/src/client-ui/guest.js';import {applyTreePatch,emptyTree} from '../../../integration-app-runtime/src/client-ui/index.js';
import {analyzeEconomics} from '../src/shared/operating-analysis.ts';
import {narrativeFixture} from './helpers/operating-report-narrative.mjs';
import {buildReportPacket,reportSectionKeys} from '../src/shared/operating-report.ts';
const compiled=await build({entryPoints:['src/app/pages/customer-operations/OperatingWorkbench.tsx'],bundle:true,write:false,format:'cjs',platform:'browser',target:'es2016',banner:{js:"var Promise = require('@77-zhike/app-sdk/runtime').Promise;"},external:['react','@77-zhike/app-sdk/*'],jsx:'transform',tsconfigRaw:{compilerOptions:{jsx:'react'}},plugins:[{name:'server-css',setup(p){p.onResolve({filter:/\.server$/},a=>({path:a.path.split('/').at(-1).replace('.server',''),namespace:'server'}));p.onLoad({filter:/.*/,namespace:'server'},a=>({contents:`import {invokeServerFunction} from '@77-zhike/app-sdk/runtime';export default(...args)=>invokeServerFunction('${a.path}',args);`}));p.onResolve({filter:/\.css\?inline$/},a=>({path:resolve(a.resolveDir,a.path.slice(0,-7)),namespace:'css'}));p.onLoad({filter:/.*/,namespace:'css'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));}}]});
const customer={id:'a1',name:'客户甲',opportunities:[],truth:{facts:[],currentState:null},events:[]};
const data={status:'ready',epoch:'e',currencyCode:'CNY',capturedAt:'2026-10-18T12:00:00Z',expiresAt:'2026-10-25T12:00:00Z',completed:2,total:2,items:[{id:'p1',code:'XM1',name:'关联项目',accountId:'a1',accountName:'客户甲',customerId:'c1',income:100,cost:10,grossProfit:5,received:0,progressRate:0.85},{id:'p2',code:'XM2',name:'独立项目',accountId:null,customerId:null,income:300,cost:200,grossProfit:-2,received:0,progressRate:0.35}]};
async function fixture(cold=false, snapshot=data){
 let tree=emptyTree(),refreshes=0;const errors=[],calls=[],host=[];
 const guest=createGuestRuntime(modules=>{const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>modules[name],m,m.exports);return{extensions:{page:{type:'page',name:'客户经营',order:10,variant:'full',showHeader:false,Page:m.exports.OperatingWorkbench}}};},message=>{if(message.type==='ui_patch')tree=applyTreePatch(tree,message.patch);if(message.type==='extension_error')errors.push(message);},{invokeHost(operation,input){host.push({operation,input});return null;},async invokeServerFunction(entry,args){calls.push({entry,args});if(entry==='read-operating-map')return{directory:{items:[customer]},erp:{status:'not-configured'}};if(entry==='read-operating-summary'||entry==='read-operating-workbench')return{items:[customer]};if(entry==='read-operating-economics')return cold?{...snapshot,status:'empty',items:[]}:snapshot;if(entry==='refresh-operating-economics'){refreshes++;return data;}if(entry==='read-project-workbench')return{project:{id:args[0].projectId,code:'XM',stages:{status:'ready',data:[]}},tasks:{status:'ready',data:[]},reports:{status:'ready',data:[]},deliverables:{status:'ready',data:[]},readAt:new Date().toISOString(),asOfDate:'2026-10-19'};throw new Error(entry);}});
 const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));assert.deepEqual(errors,[]);};
 const nodes=()=>Object.values(tree.nodes),text=n=>n?[n.props.text??n.props.label??'',...n.children.map(id=>text(tree.nodes[id]))].join(''):'';
 const click=async (label,index=0)=>{const n=nodes().filter(n=>n.type==='button'&&text(n)===label)[index];assert.ok(n,label);try{await guest.dispatch('view',n.props.onClick.callbackId,[]);}catch(error){if(error.message!=='runtime_callback_expired')throw error;assert.equal(nodes().some(current=>current.id===n.id&&current.props.onClick?.callbackId===n.props.onClick.callbackId),false);}await settle();};
 guest.mount('view','page',{params:{}});await settle();return{guest,settle,click,calls,host,text:()=>text({props:{},children:tree.roots}),refreshes:()=>refreshes,nodes,nodeText:text};
}
function reportResult(){
 const base=analyzeEconomics(data,{view:'overview'},'2026-10-19');
 const packet=buildReportPacket(base,{profit:analyzeEconomics(data,{view:'profit'},'2026-10-19'),delivery:analyzeEconomics(data,{view:'delivery'},'2026-10-19'),receivables:null,pipeline:null});
 return {...narrativeFixture('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',[{kind:'chart',refId:'chart:profit-contribution'},{kind:'table',refId:'table:profit'}]),type:'operating-report-v1',phase:'complete',createdAt:'2026-10-19T09:00:00Z',packet,diagnosis:{findings:[],sources:[],candidates:[],checks:[]}};
}
test('FIT-OR-003 全局/客户/项目报告入口固定范围，返回保留工作台且不自动发送或刷新',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-report-analyst');assert.ok(root);
  assert.equal(f.host.some(c=>c.operation==='conversation'&&c.input.operation==='send'),false);
  let prepared=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'报告',references:[]}],'report-scope');assert.equal(prepared.context.scope,'global');
  await f.click('返回工作台');await f.click('客户甲');await f.click('经营分析报告',1);
  root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-report-analyst');prepared=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'报告',references:[]}],'customer-report');assert.equal(prepared.context.accountId,'a1');
  await f.click('返回工作台');assert.ok(f.text().includes('客户项目'));await f.click('关联项目');await f.click('经营分析报告',1);
  root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-report-analyst');prepared=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'报告',references:[]}],'project-report');assert.equal(prepared.context.projectId,'p1');assert.equal(prepared.context.accountId,undefined);assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('FIT-HTMLAPP-002 消息只展示总结卡，点击稳定产物ID，历史重开不重复计算',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'report-c',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const result={type:'operating-report-artifact-v1',phase:'complete',reportId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',artifactId:'01M5GNN16V8GZD40GYJM76Z8KK',title:'亏损抵消正贡献，优先评审重大项目',summary:'汇总净额不能替代具体项目的经营核查，已核验数据和原文。',scope:'全局经营',asOfDate:'2026-10-19',createdAt:'2026-10-19T09:00:00Z',projectCount:2,sectionCount:4,metrics:[{label:'抵消率',value:'40',unit:'%',coverage:'2项已知'}]},tool={kind:'app',key:'render-operating-report',name:'报告'};
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'r1',conversationId:'report-c',turnId:'t',executionId:'x',toolCallId:'tc',tool,phase:'succeeded',result}]);await f.settle();
  const chartCount=f.nodes().filter(n=>n.type==='Chart').length;let messages=f.nodes().find(n=>n.type==='ConversationMessages');const view={messageId:'m',toolCallId:'tc',tool,result,readOnly:false,turnContext:{},references:[]};await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view]]);await f.settle();
  assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片').length,1);assert.equal(f.nodes().filter(n=>n.type==='Chart').length,chartCount);assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告正文'),false);assert.ok(f.text().includes(result.summary));
  await f.click('打开完整报告');assert.deepEqual(f.host.filter(c=>c.operation==='openArtifact'),[{operation:'openArtifact',input:{artifactId:result.artifactId}}]);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'history',status:'idle',canSend:false,readOnly:true}]);await f.settle();messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{...view,readOnly:true}]]);await f.settle();
  assert.ok(f.text().includes('2026-10-19'));await f.click('打开完整报告');assert.equal(f.host.filter(c=>c.operation==='openArtifact').length,2);assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-003 报告未交付不能称完成，只有真实工具事件才显示调查状态',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'p',conversationId:'c',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'read-report-evidence',name:'原文'},phase:'started'}]);await f.settle();assert.ok(f.text().includes('正在查阅业务原文与后续证据'));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onTurnFinished.callbackId,[{eventId:'f',conversationId:'c',turnId:'t',executionId:'x',status:'completed'}]);await f.settle();assert.ok(f.text().includes('本次尚未形成完整报告'),f.text());assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告正文'),false);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-012 报告关注问题只填入同一会话草稿，用户发送前不启动分析',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'prompt-report',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const questionButton=f.nodes().find(n=>n.type==='button'&&f.nodeText(n).includes('盈利与贡献'));
  assert.ok(questionButton);await f.guest.dispatch('view',questionButton.props.onClick.callbackId,[]);await f.settle();
  const fill=f.host.find(c=>c.operation==='conversation'&&c.input.operation==='setText');assert.ok(fill);assert.equal(fill.input.bindingId,root.props.bindingId);
  assert.equal(f.host.some(c=>c.operation==='conversation'&&c.input.operation==='send'),false);assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-012 准备报告触发重绘后，在途的开始与错误回调仍然有效',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');const root=f.nodes().find(n=>n.type==='ConversationRoot'),started=root.props.onTurnStarted.callbackId,error=root.props.onError.callbackId;
  await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'生成报告',references:[]}],'pending-start');await f.settle();
  await f.guest.dispatch('view',started,[{eventId:'start',conversationId:'c',turnId:'t',executionId:'x'}]);await f.settle();
  await f.guest.dispatch('view',error,[{eventId:'error',phase:'request',code:'temporarily_unavailable',message:'请求暂时不可用，请重试。',retryable:true}]);await f.settle();
  assert.ok(f.text().includes('请求暂时不可用，请重试。'));assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片'),false);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-013 无成稿历史恢复原对话，同一记录可重开，新报告保持欢迎页且不自动重跑',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'initial',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const intentFor=type=>{const child=f.nodes().find(n=>n.type===type);return f.nodes().find(n=>n.children.includes(child.id));};
  let history=intentFor('ConversationHistory');assert.ok(history.props.onClick,'历史入口应同时切回原对话');
  await f.guest.dispatch('view',history.props.onClick.callbackId,[]);await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'stopped-history',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const processVisible=()=>{const messages=f.nodes().find(n=>n.type==='ConversationMessages');return f.nodes().find(n=>n.children.includes(messages.id)).props.style.display!=='none';};
  assert.equal(processVisible(),true);assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片'),false);
  await f.click('返回报告');assert.ok(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='报告记录说明'));assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='报告分析准备'),false);await f.click('查看分析对话');assert.equal(processVisible(),true);
  const create=intentFor('ConversationNewButton');assert.ok(create.props.onClick);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'new-draft',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  await f.guest.dispatch('view',create.props.onClick.callbackId,[]);await f.settle();assert.equal(processVisible(),false);
  history=intentFor('ConversationHistory');await f.guest.dispatch('view',history.props.onClick.callbackId,[]);await f.settle();assert.equal(processVisible(),true);
  assert.equal(f.host.some(c=>c.operation==='conversation'&&c.input.operation==='send'),false);assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-012 报告生成记录跟随真实工具状态，失败与新会话不会沿用完成状态',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'activity-report',status:'running',canSend:false,readOnly:false}]);await f.settle();
  const tool={kind:'app',key:'read-report-business',name:'业务事实'};
  for(const phase of ['started','succeeded','started','failed']){
   root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:phase,conversationId:'activity-report',turnId:'t',executionId:'x',toolCallId:'call',tool,phase}]);await f.settle();
   const record=f.nodes().find(n=>n.type==='li'&&n.props['data-phase']===phase);assert.ok(record);
  }
  assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片'),false);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'revision',conversationId:'activity-report',turnId:'t',executionId:'x',toolCallId:'render',tool:{kind:'app',key:'render-operating-report',name:'报告'},phase:'succeeded',result:{phase:'revision_required',issues:[]}}]);await f.settle();
  assert.ok(f.nodes().some(n=>n.type==='li'&&n.props['data-phase']==='revision'));assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片'),false);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'fresh-report',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='li'&&n.props['data-phase']),false);assert.ok(f.nodes().some(n=>n.type==='ConversationStatus'));
 }finally{f.guest.unmount('view');}
});
test('FIT-HTMLAPP-002 旧历史投影不能覆盖追问结果，晚到的新卡仍可接收且对话保持挂载',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'report-c',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const old={type:'operating-report-artifact-v1',phase:'complete',reportId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',artifactId:'01M5GNN16V8GZD40GYJM76Z8KK',title:'旧经营报告',summary:'原来的分析摘要',scope:'全局',asOfDate:'2026-10-19',createdAt:'2026-10-19T09:00:00Z',projectCount:2,sectionCount:4,metrics:[]},tool={kind:'app',key:'render-operating-report',name:'报告'},view={messageId:'m1',toolCallId:'old-call',tool,result:old,readOnly:false,turnContext:{},references:[]};
  let messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view]]);await f.settle();assert.ok(f.text().includes(old.title));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onTurnStarted.callbackId,[{conversationId:'report-c',turnId:'t2'}]);await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'report-c',status:'running',canSend:false,readOnly:false}]);await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'start',conversationId:'report-c',turnId:'t2',executionId:'x',toolCallId:'new-call',tool,phase:'started'}]);await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onTurnFinished.callbackId,[{eventId:'finish',conversationId:'report-c',turnId:'t2',executionId:'x',status:'completed'}]);await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'report-c',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view]]);await f.settle();assert.ok(!f.text().includes(old.title));
  const next={...old,artifactId:'01M5GNN16V8GZD40GYJM76Z8KL',title:'复核后的经营报告'};messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view,{...view,messageId:'m2',toolCallId:'new-call',result:next}]]);await f.settle();
  assert.ok(f.text().includes(next.title));assert.ok(!f.text().includes(old.title));assert.equal(f.nodes().filter(n=>n.type==='ConversationMessages').length,1);assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告卡片').length,1);
 }finally{f.guest.unmount('view');}
});
test('FIT-OR-007 旧占位报告与修订中结果均不能显示正式正文或完成状态',async()=>{
 const f=await fixture();try{
  await f.click('经营分析报告');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'invalid-report',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  const bad={...reportResult(),headline:'headline',summary:'summary'},tool={kind:'app',key:'render-operating-report',name:'报告'};
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'bad',conversationId:'invalid-report',turnId:'t',executionId:'x',toolCallId:'tc',tool,phase:'succeeded',result:bad}]);await f.settle();
  let messages=f.nodes().find(n=>n.type==='ConversationMessages');const view={messageId:'m',toolCallId:'tc',tool,result:bad,readOnly:false,turnContext:{},references:[]};await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view]]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='经营分析报告正文'),false);assert.ok(f.text().includes('未通过报告完整性校验'));assert.ok(!f.text().includes('headline'));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'old-placeholder',status:'idle',canSend:false,readOnly:true}]);await f.settle();
  messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{...view,readOnly:true}]]);await f.settle();assert.ok(!f.text().includes('headline'));assert.ok(f.text().includes('不能作为经营分析报告使用'));
 }finally{f.guest.unmount('view');}
});
test('新版总览到客户、独立项目再到项目详情，命中缓存不启动报表刷新',async()=>{
 const f=await fixture();try{
  await f.click('客户甲');assert.ok(f.calls.some(c=>c.entry==='read-operating-workbench'&&c.args[0].recordId==='a1'));
  await f.click('项目经营');await f.click('未关联客户（1）');
  const values=f.nodes().filter(n=>n.type==='TextValue').map(n=>n.props.text).join(' ');assert.ok(values.includes('独立项目'));assert.ok(!values.includes('关联项目'));
  await f.click('独立项目');assert.ok(f.calls.some(c=>c.entry==='read-project-workbench'&&c.args[0].projectId==='p2'));assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('首次进入先读缓存，后台批量刷新完成后展示，重新挂载缓存命中不再刷新',async()=>{
 const f=await fixture(true);try{assert.equal(f.refreshes(),1);assert.ok(f.calls.findIndex(c=>c.entry==='read-operating-economics')<f.calls.findIndex(c=>c.entry==='refresh-operating-economics'));}finally{f.guest.unmount('view');}
 const cached=await fixture();try{assert.equal(cached.refreshes(),0);}finally{cached.guest.unmount('view');}
});
test('FIT-OA-003 从全局与客户进入经营分析师，准备上下文并返回原客户，不自动发送问题',async()=>{
 const f=await fixture();try{
  await f.click('问智客');let root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-analyst');assert.ok(root);
  const prepared=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'整体最值得关注什么？',references:[]}],'global-scope');assert.equal(prepared.context.scope,'global');assert.equal(prepared.context.accountId,undefined);
  assert.equal(f.calls.some(c=>c.entry==='analyze-operating'),false);
  await f.click('返回工作台');await f.click('客户甲');await f.click('问智客',1);
  root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-analyst');
  const customer=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'为什么？',references:[{id:'operating-analysis-request',type:'operating-analysis',label:'本次分析范围',value:{view:'profit',projectId:'p1'}}]}],'customer-scope');
  assert.equal(customer.context.accountId,'a1');assert.equal(customer.references[0].snapshot.projectId,'p1');
  await f.click('返回工作台');assert.ok(f.text().includes('客户项目'));assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
test('FIT-OA-003 客户笔记原文工具结果不会中断整个工作台，来源链接回到正确客户',async()=>{
 const f=await fixture();try{
  await f.click('问智客');const messages=f.nodes().find(n=>n.type==='ConversationMessages');assert.ok(messages);
  const data={messageId:'ai',toolCallId:'evidence1',tool:{kind:'app',key:'read-customer-evidence',name:'调查客户业务依据'},result:{type:'operating-evidence-v1',accountId:'a1',accountName:'客户甲',section:'evidence',readAt:'2026-10-19T00:00:00Z',sources:[{id:'notes:n1',label:'结算资料会议',text:'客户要求补齐盖章件后核对结算资料。',objectSlug:'notes',recordId:'n1'}],totalSources:1,offset:0,notes:[]},turnContext:{scope:'customer',accountId:'a1'},references:[],readOnly:false};
  await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[data]]);await f.settle();
  assert.ok(f.text().includes('结算资料会议'));assert.ok(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.object==='accounts'&&n.props.destination.recordId==='a1'));
  await f.click('返回工作台');assert.ok(f.text().includes('客户经营总览'));
 }finally{f.guest.unmount('view');}
});
test('FIT-OA-003 内部查某客户不把用户选择的全局入口改成客户范围',async()=>{
 const f=await fixture();try{
  await f.click('问智客');const root=f.nodes().find(n=>n.type==='ConversationRoot'&&n.props.agentId==='operating-analyst');
  if(root.props.onToolCall)await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'e',conversationId:'c',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'analyze-operating',name:'分析'},phase:'succeeded',result:{type:'operating-analysis-v1',accountId:'a1',scope:'客户甲'}}]);
  await f.settle();assert.ok(f.text().includes('全局经营 · 全部可读客户与项目'));
 }finally{f.guest.unmount('view');}
});

test('FIT-OA-003 分阶段调查只呈现最终经营判断，中途进度不改全局范围，来源回到正确客户',async()=>{
 const f=await fixture();try{
  await f.click('问智客');assert.ok(f.text().includes('利润贡献与亏损'));assert.ok(f.text().includes('回款推进'));
  let root=f.nodes().find(n=>n.type==='ConversationRoot');const result={type:'operating-diagnosis-v1',receipt:'r',phase:'investigating',lens:'overview',scope:'全部可读客户与项目',asOfDate:'2026-10-19',projectCount:2,metrics:[],candidates:[{id:'collection:a1',kind:'customer',theme:'collection',objectId:'a1',accountId:'a1',name:'客户甲',fact:'计划逾期80元',question:'资料是否齐备'}],currentCandidateId:'collection:a1',question:'是否有后续完成记录？',sources:[{id:'s1',readId:'r1',origin:'note',anchorId:'a1',original:true,label:'结算会议',text:'仍缺盖章件',objectSlug:'notes',recordId:'n1'}],findings:[],checks:[],nextAction:'assess'};
  await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'e',conversationId:'c',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'逐层调查'},phase:'succeeded',result}]);await f.settle();assert.ok(f.text().includes('正在核对客户甲'));assert.ok(f.text().includes('全局经营 · 全部可读客户与项目'));
  let messages=f.nodes().find(n=>n.type==='ConversationMessages');const view=r=>({messageId:'m',toolCallId:'t',tool:{kind:'app',key:'investigate-operating',name:'逐层调查'},result:r,turnContext:{},references:[],readOnly:false});
  await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view(result)]]);await f.settle();assert.ok(!f.text().includes('仍缺盖章件'));
  const final={...result,phase:'complete',findings:[{candidateId:'collection:a1',name:'客户甲',fact:'计划逾期80元',question:'资料是否齐备',supportTest:'存在待补原文',refuteTest:'存在后续完成原文',verdict:'supported',claim:'原文记载盖章件待补。',quotes:[{sourceId:'s1',quote:'仍缺盖章件'}],counterQuotes:[],limit:'未核实具体款项关联',nextAction:'核对盖章件及后续记录'}]};
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'final',conversationId:'c',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'逐层调查'},phase:'succeeded',result:final}]);await f.settle();
  messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view(final)]]);await f.settle();assert.ok(f.text().includes('原文记载盖章件待补。'));assert.ok(f.text().includes('查看调查路径与依据'));assert.ok(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.recordId==='a1'));
  assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营诊断结果').length,1);
  await f.click('查看对话过程');assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营诊断结果').length,1);
  await f.click('返回经营判断');assert.ok(f.text().includes('原文记载盖章件待补。'));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'another-conversation',status:'idle',canSend:true,readOnly:false}]);await f.settle();assert.ok(!f.text().includes('原文记载盖章件待补。'));
  await f.click('返回工作台');assert.ok(f.text().includes('客户经营总览'));assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});

test('FIT-OA-003 模型结束但未交付完整结果不能冒称已复核；新会话清除旧阶段',async()=>{
 const f=await fixture();try{
  await f.click('问智客');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'做经营诊断',references:[{id:'q',type:'operating-analysis',label:'范围',value:{view:'overview'}}]}],'prepare-finish');await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onTurnFinished.callbackId,[{eventId:'f',conversationId:'c',turnId:'t',executionId:'x',status:'completed'}]);await f.settle();assert.ok(f.text().includes('本次尚未完成结论复核'));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'new-conversation',status:'idle',canSend:true,readOnly:false}]);await f.settle();assert.ok(!f.text().includes('本次尚未完成结论复核'));
 }finally{f.guest.unmount('view');}
});

test('FIT-OA-005 运行时过程保持挂载但隐藏，只显一条真实状态，概览交付后可追查',async()=>{
 const f=await fixture();try{
  await f.click('问智客');let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'brief-conversation',status:'running',canSend:false,readOnly:false}]);await f.settle();root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onTurnStarted.callbackId,[{eventId:'s',conversationId:'brief-conversation',turnId:'t',executionId:'x'}]);await f.settle();
  let messages=f.nodes().find(n=>n.type==='ConversationMessages');assert.ok(messages);const parent=f.nodes().find(n=>n.children.includes(messages.id));assert.equal(parent.props.style.display,'none');assert.ok(f.text().includes('正在准备本次分析'));
  const result={type:'operating-diagnosis-v1',phase:'brief',receipt:'brief-r',lens:'overview',scope:'全部可读客户与项目',asOfDate:'2026-10-19',projectCount:2,summary:'盈利受到亏损拖累，交付安排也值得核对。',observations:[{id:'o1',title:'盈利与亏损的抵消',fact:'已知亏损抵消正毛利的20%。',basis:'同币种报表已知范围',question:'核对具体亏损项目的业务依据。',projectId:'p2'}],candidates:[],sources:[],findings:[],metrics:[],checks:['仅概览，未核查原因'],nextAction:'可继续追查'};
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'e',conversationId:'brief-conversation',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'分析'},phase:'succeeded',result}]);await f.settle();
  messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{messageId:'m',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'分析'},result,turnContext:{},references:[],readOnly:false}]]);await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'brief-conversation',status:'idle',canSend:true,readOnly:false}]);await f.settle();root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onTurnFinished.callbackId,[{eventId:'f',conversationId:'brief-conversation',turnId:'t',executionId:'x',status:'completed'}]);await f.settle();
  assert.ok(f.text().includes(result.summary));assert.ok(!f.text().includes('本次尚未完成结论复核'));assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营概览结果').length,1);
  assert.ok(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.params?.projectId==='p2'&&n.props.destination.params?.ai==='1'));
 }finally{f.guest.unmount('view');}
});

test('FIT-OA-005 单客户与全局使用独立历史范围，进入客户不恢复上一份全局判断',async()=>{
 const f=await fixture();try{await f.click('问智客');const global=f.nodes().find(n=>n.type==='ConversationRoot').props.scenario;await f.click('返回工作台');await f.click('客户甲');await f.click('问智客',1);const customer=f.nodes().find(n=>n.type==='ConversationRoot').props.scenario;assert.notEqual(customer,global);assert.ok(customer.includes('a1'));}finally{f.guest.unmount('view');}
});

test('FIT-OA-005 概览追查延续客户身份，标题不把问题文字当客户名',async()=>{
 const f=await fixture();try{await f.click('客户甲');await f.click('问智客',1);let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'customer-a1',status:'idle',canSend:true,readOnly:false}]);await f.settle();
 const messages=f.nodes().find(n=>n.type==='ConversationMessages'),result={type:'operating-diagnosis-v1',phase:'brief',receipt:'b',lens:'overview',scope:'客户甲',accountId:'a1',asOfDate:'2026-10-19',projectCount:1,summary:'回款计划值得核对',observations:[{id:'collection-concentration',title:'收款推进',fact:'计划逾期',basis:'合同计划',question:'核对结算资料',accountId:'a1'}],metrics:[],candidates:[],sources:[],findings:[],checks:[],nextAction:'继续'};await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{messageId:'m',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'经营分析'},result,turnContext:{},references:[],readOnly:false}]]);await f.settle();await f.click('继续追查');
 assert.ok(f.text().includes('客户 · 客户甲'));const send=f.host.find(c=>c.operation==='conversation'&&c.input.operation==='send');assert.equal(send.input.payload.references[0].value.accountId,'a1');assert.ok(send.input.payload.text.includes('核对结算资料'));
 }finally{f.guest.unmount('view');}
});

test('FIT-OA-005 追问运行中历史概览重发不能盖住当前轮进度，新结果才重新交付',async()=>{
 const f=await fixture();try{await f.click('问智客');let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'turn-isolation',status:'idle',canSend:true,readOnly:false}]);await f.settle();
 const result={type:'operating-diagnosis-v1',phase:'brief',receipt:'old-brief',lens:'overview',scope:'全部范围',asOfDate:'2026-10-19',projectCount:2,summary:'旧概览应被当前追问收起',observations:[],metrics:[],candidates:[],sources:[],findings:[],checks:[],nextAction:'继续'},view={messageId:'m',toolCallId:'old',tool:{kind:'app',key:'investigate-operating',name:'分析'},result,turnContext:{},references:[],readOnly:false};
 let messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[view]]);await f.settle();assert.ok(f.text().includes(result.summary));
 root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'追查回款',references:[]}],'new-question');await f.settle();messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{...view,readOnly:true}]]);await f.settle();assert.ok(!f.text().includes(result.summary));assert.ok(f.text().includes('正在准备本次分析'));
 const fresh={...result,receipt:'fresh',summary:'当前轮的新概览'};messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{...view,toolCallId:'fresh',result:fresh}]]);await f.settle();assert.ok(!f.text().includes(fresh.summary));
 root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'done',conversationId:'turn-isolation',turnId:'new',executionId:'x',toolCallId:'fresh',tool:{kind:'app',key:'investigate-operating',name:'分析'},phase:'succeeded',result:fresh}]);await f.settle();assert.ok(f.text().includes(fresh.summary));
 }finally{f.guest.unmount('view');}
});


test('客户项目进度展开与收起沿用缓存，单项目和多项目都可展开且不调用ERP',async()=>{
 const snapshot={...data,items:[...data.items,{...data.items[0],id:'p3',code:'XM3',name:'第二个关联项目',progressRate:null}]};
 const f=await fixture(false,snapshot);try{
  const toggle=async label=>{const n=f.nodes().find(n=>n.type==='button'&&n.props['aria-label']===label);assert.ok(n,label);await f.guest.dispatch('view',n.props.onClick.callbackId,[]);await f.settle();};
  const before=f.calls.length;
  await toggle('展开客户甲的2个项目');assert.ok(f.text().includes('第二个关联项目'));
  assert.ok(f.nodes().some(n=>n.props['aria-label']==='客户甲的项目明细'));
  await toggle('收起客户甲的2个项目');assert.ok(!f.nodes().some(n=>n.props['aria-label']==='客户甲的项目明细'));
  assert.equal(f.calls.length,before);assert.equal(f.refreshes(),0);
  await f.click('客户经营明细');await toggle('展开客户甲的2个项目');assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
 const single=await fixture();try{const n=single.nodes().find(n=>n.type==='button'&&n.props['aria-label']==='展开客户甲的1个项目');assert.ok(n);await single.guest.dispatch('view',n.props.onClick.callbackId,[]);await single.settle();assert.ok(single.nodes().some(n=>n.props['aria-label']==='客户甲的项目明细'));}finally{single.guest.unmount('view');}
});

test('项目进度摘要保留0与未知区别，Tooltip回调重绘后Esc可关闭且不展开详情',async()=>{
 const snapshot={...data,items:[{...data.items[0],progressRate:0},{...data.items[0],id:'p3',code:'XM3',name:'进度未知项目',progressRate:null}]};
 const f=await fixture(false,snapshot);try{
  const segments=f.nodes().filter(n=>n.type==='button'&&n.props['aria-label']?.endsWith('进度，点击展开项目'));assert.equal(segments.length,2);
  const before=f.calls.length,segment=segments[0];await f.guest.dispatch('view',segment.props.onFocus.callbackId,[]);await f.settle();
  await f.guest.dispatch('view',segment.props.onKeyDown.callbackId,[{key:'Escape'}]);await f.settle();
  assert.ok(f.nodes().some(n=>n.props.role==='tooltip'));assert.ok(f.nodes().some(n=>n.props.className?.includes('ow-project-segment is-dismissed')));
  const progress=f.nodes().filter(n=>n.props.role==='progressbar');assert.ok(progress.some(n=>n.props['aria-valuenow']===0));assert.equal(progress.filter(n=>n.props['aria-valuenow']===undefined).length,0);
  assert.ok(f.text().includes('进度未知'));assert.ok(!f.nodes().some(n=>n.props['aria-label']==='客户甲的项目明细'));assert.equal(f.calls.length,before);
 }finally{f.guest.unmount('view');}
});

test('另一客户展开引发重绘时，原进度按钮的在途回调仍有效',async()=>{
 const snapshot={...data,items:[...data.items,{...data.items[0],id:'p3',accountId:'a2',accountName:'客户乙',customerId:'c2',name:'乙项目'}]};
 const f=await fixture(false,snapshot);try{
  const original=f.nodes().find(n=>n.type==='button'&&n.props['aria-label']==='展开客户甲的1个项目');
  const other=f.nodes().find(n=>n.type==='button'&&n.props['aria-label']==='展开客户乙的1个项目');assert.ok(original);assert.ok(other);
  await f.guest.dispatch('view',other.props.onClick.callbackId,[]);await f.settle();
  await f.guest.dispatch('view',original.props.onClick.callbackId,[]);await f.settle();
  assert.ok(f.nodes().some(n=>n.props['aria-label']==='客户甲的项目明细'));assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});

for(const kind of ['global','customer'])test(`历史${kind}两轮卡片按消息恢复，保留当时范围日期，读取不发起分析`,async()=>{
 const f=await fixture();try{
  if(kind==='customer'){await f.click('客户甲');await f.click('问智客',1);}else await f.click('问智客');
  let root=f.nodes().find(n=>n.type==='ConversationRoot');
  await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'old-'+kind,status:'idle',readOnly:true,canSend:false}]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='分析数据时间'),false,'历史阅读不展示当前报表时间');
  const calls=f.calls.length,host=f.host.length;
  const views=[1,2].map(i=>({messageId:'old-message-'+i,toolCallId:'old-call-'+i,tool:{kind:'app',key:'investigate-operating',name:'分析'},readOnly:true,turnContext:{asOfDate:`2026-10-0${i}`},references:[],result:{type:'operating-diagnosis-v1',phase:'brief',receipt:'old-'+i,lens:'overview',scope:kind==='customer'?'客户甲':'当时全部客户',...(kind==='customer'?{accountId:'a1'}:{}),asOfDate:`2026-10-0${i}`,capturedAt:`2026-10-0${i}T08:00:00Z`,projectCount:1,summary:`第${i}轮原始判断`,observations:[],candidates:[],sources:[],findings:[],metrics:[],checks:['当时口径'],nextAction:'核对'}}));
  views.push({...views[0],messageId:'old-table',toolCallId:'table',tool:{kind:'app',key:'analyze-operating',name:'分析表'},result:{type:'operating-analysis-v1',status:'ready',view:'profit',query:{view:'profit'},snapshot:'old-snapshot',scope:'原分析范围',capturedAt:'2026-10-01T08:00:00Z',currencyCode:'CNY',totalRows:1,metrics:[],rows:[{kind:'project',id:'p1',name:'原表项目',income:10000,cost:2000,grossProfit:8000,progressRate:0.2}],signals:[],notes:['原统计说明'],sources:[{id:'old-source',label:'原始合同依据',text:'当时约定的业务范围'}]}});
  const messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[views]);await f.settle();
  assert.ok(f.text().includes('原表项目'));assert.ok(f.text().includes('原始合同依据'));assert.ok(f.text().includes('当时约定的业务范围'));assert.ok(f.nodes().some(n=>n.type==='DataTable'&&n.props.label==='经营分析对象与依据'));assert.ok(f.nodes().some(n=>n.type==='Chart'));
  assert.ok(f.text().includes('第1轮原始判断'));assert.ok(f.text().includes('第2轮原始判断'));assert.ok(f.text().includes('2026-10-01'));assert.ok(f.text().includes('2026-10-02'));
  assert.equal(f.nodes().filter(n=>n.type==='NativeDOM'&&n.props.label==='经营概览结果').length,2);
  assert.equal(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='经营判断阅读区'),false);
  assert.equal(f.calls.length,calls);assert.equal(f.host.length,host);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onState.callbackId,[{conversationId:'old-'+kind,status:'idle',readOnly:false,canSend:true}]);await f.settle();
  await f.guest.dispatch('view',f.nodes().find(n=>n.type==='ConversationMessages').props.onToolViews.callbackId,[views.map(v=>({...v,readOnly:false}))]);await f.settle();
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'只解释一下',references:[]}],'continue-history');await f.settle();
  await f.guest.dispatch('view',f.nodes().find(n=>n.type==='ConversationRoot').props.onTurnFinished.callbackId,[{conversationId:'old-'+kind,turnId:'follow',executionId:'follow',eventId:'follow-done',status:'completed'}]);await f.settle();
  assert.ok(f.text().includes('第1轮原始判断'));assert.ok(f.text().includes('第2轮原始判断'));
  await f.guest.dispatch('view',f.nodes().find(n=>n.type==='ConversationRoot').props.onPrepareTurn.callbackId,[{text:'另一个问题',references:[]}],'failed-history');await f.settle();
  await f.guest.dispatch('view',f.nodes().find(n=>n.type==='ConversationRoot').props.onTurnFinished.callbackId,[{conversationId:'old-'+kind,turnId:'failed',executionId:'failed',eventId:'failed-done',status:'failed'}]);await f.settle();
  await f.click('查看对话过程');assert.ok(f.text().includes('第1轮原始判断'));assert.ok(f.text().includes('第2轮原始判断'));
  const emit=async(prop,args)=>{const n=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',n.props[prop].callbackId,args);await f.settle();};
  await emit('onState',[{conversationId:'old-'+kind,status:'idle',readOnly:false,canSend:true}]);
  await emit('onPrepareTurn',[{text:'一次新的判断',references:[]}]);
  await emit('onToolCall',[{eventId:'live-again',conversationId:'old-'+kind,turnId:'live',executionId:'live',toolCallId:'live',tool:views[0].tool,phase:'succeeded',result:{...views[0].result,receipt:'live-receipt'}}]);
  let slot=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',slot.props.onToolViews.callbackId,[[{...views[0],readOnly:false,result:{...views[0].result,receipt:'live-receipt'}}]]);await f.settle();
  assert.ok(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='经营判断阅读区'));
  await emit('onState',[{conversationId:'another-history',status:'idle',readOnly:true,canSend:false}]);
  await emit('onState',[{conversationId:'old-'+kind,status:'idle',readOnly:true,canSend:false}]);
  slot=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',slot.props.onToolViews.callbackId,[views]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='经营判断阅读区'),false);
  assert.equal(f.calls.length,calls);assert.equal(f.host.length,host);
 }finally{f.guest.unmount('view');}
});

test('长客户与项目表启用虚拟滚动，筛成短表后自然收拢且不重读报表',async()=>{
 const snapshot={...data,items:Array.from({length:8},(_,i)=>({...data.items[0],id:'p'+i,accountId:'a'+i,accountName:'测试客户'+i,name:'测试项目'+i}))};
 const f=await fixture(false,snapshot);try{
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.tableId==='customer-overview').props.virtualized,false);
  await f.click('客户经营明细');
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.tableId==='customer-details').props.virtualized,true);
  const search=async(label,value)=>{const n=f.nodes().find(n=>n.type==='input'&&n.props['aria-label']===label);await f.guest.dispatch('view',n.props.onInput.callbackId,[{currentTarget:{value}}]);await f.settle();};
  await search('搜索客户或项目','测试客户7');
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.tableId==='customer-details').props.virtualized,false);
  await f.click('项目经营');
  const table=f.nodes().find(n=>n.type==='DataTable'&&n.props.label==='项目经营明细，按 ERP 项目目录顺序');
  assert.ok(table);assert.equal(table.props.virtualized,true);
  await search('搜索项目或编码','测试项目7');
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.label==='项目经营明细，按 ERP 项目目录顺序').props.virtualized,false);
  assert.equal(f.refreshes(),0);
 }finally{f.guest.unmount('view');}
});
