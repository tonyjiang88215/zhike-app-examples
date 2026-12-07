import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const compiled=await build({entryPoints:['src/app/weekly-dashboard/Dashboard.tsx'],bundle:true,write:false,format:'cjs',platform:'browser',target:'es2016',banner:{js:"var Promise = require('@77-zhike/app-sdk/runtime').Promise;"},external:['react','react/jsx-runtime','@77-zhike/app-sdk/*'],jsx:'automatic',jsxImportSource:'react',tsconfigRaw:{compilerOptions:{jsx:'react-jsx',jsxImportSource:'react'}},plugins:[{name:'public-server-and-css',setup(p){
  p.onResolve({filter:/\.server$/},a=>({path:a.path.split('/').at(-1).replace('.server',''),namespace:'server'}));
  p.onLoad({filter:/.*/,namespace:'server'},a=>({contents:`import {invokeServerFunction} from '@77-zhike/app-sdk/runtime';export default(...args)=>invokeServerFunction('${a.path}',args);`}));
  p.onResolve({filter:/\.css\?inline$/},a=>({path:resolve(a.resolveDir,a.path.slice(0,-7)),namespace:'css'}));
  p.onLoad({filter:/.*/,namespace:'css'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));
}}]});
const snapshotJson=await readFile('src/server/dashboard/snapshot.json','utf8');
async function fixture(){
  let tree=emptyTree(),dialogTree=emptyTree(),request=0;const errors=[],host=[];
  const guest=createGuestRuntime(modules=>{const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>modules[name],m,m.exports);return{extensions:{page:{type:'page',name:'周经营',order:10,variant:'full',showHeader:false,Page:m.exports.ManagerBoardPage}}};},message=>{
    if(message.type==='ui_patch'){
      if(message.viewId==='view')tree=applyTreePatch(tree,message.patch);
      else dialogTree=applyTreePatch(dialogTree,message.patch);
    }
    if(message.type==='extension_error')errors.push(message);
  },{invokeHost(operation,input){host.push({operation,input});return null;},async invokeServerFunction(entry){
    if(entry==='read-weekly-dashboard')return{snapshotJson,access:{role:'owner',department:'管理二部',departments:['管理二部','管理一部']}};
    if(entry==='read-weekly-followups')return{revision:0,records:[]};throw Error(entry);
  }});
  const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setTimeout(r,1));assert.deepEqual(errors,[]);};
  const nodes=()=>Object.values(tree.nodes),text=n=>n?[n.props.text??n.props.label??'',...n.children.map(id=>text(tree.nodes[id]))].join(''):'';
  const dispatch=async(n,prop,args=[])=>{const result=await guest.dispatch('view',n.props[prop].callbackId,args,`ui-request-${++request}`);await settle();return result;};
  const click=async(label)=>{const n=nodes().find(n=>['button','Button'].includes(n.type)&&(n.props.label===label||text(n)===label));assert(n,label);return dispatch(n,'onClick',[{currentTarget:{dataset:{action:n.props['data-action'],value:n.props['data-value']}}}]);};
  guest.mount('view','page',{params:{}});await settle();
  return{guest,host,nodes,dispatch,click,settle,mountReport:contentId=>{dialogTree=emptyTree();guest.mountDialog('report-dialog','page',contentId);},text:()=>text({props:{},children:tree.roots}),dialogText:()=>Object.values(dialogTree.nodes).map(n=>n.props.text??n.props.label??'').join(' ')};
}
const root=f=>f.nodes().find(n=>n.type==='ConversationRoot');
const ready=async(f,id='analysis-1')=>f.dispatch(root(f),'onState',[{conversationId:id,canSend:true,readOnly:false,status:'idle'}]);

test('真实 Guest 挂载与切页不自动分析，点击建议问题只向本 App Agent 发送一次',async()=>{
  const f=await fixture();try{
    assert.equal(root(f).props.agentId,'weekly-analyst');assert.equal(f.host.length,0);await ready(f);
    assert.equal(f.host.length,0);
    await f.click('管理二部的人员，有哪些值得优先关注的问题？');
    const sends=f.host.filter(x=>x.operation==='conversation'&&x.input.operation==='send');assert.equal(sends.length,1);
    assert.equal(sends[0].input.payload.text,'管理二部的人员，有哪些值得优先关注的问题？');
    assert(!f.host.some(x=>x.operation==='openAssistant'));
  }finally{f.guest.unmount('view');}
});

test('每轮范围同步最新部门和周次，改变范围隔离会话且不自动发送',async()=>{
  const f=await fixture();try{
    await ready(f);const original=root(f).props.scenario;
    let context=await f.dispatch(root(f),'onPrepareTurn',[{text:'看看人员',references:[]}]);
    assert.equal(context.context.scope,'管理二部');
    const department=f.nodes().find(n=>n.type==='select'&&n.props.id==='department');
    await f.dispatch(department,'onChange',[{currentTarget:{id:'department',value:'管理一部',name:''}}]);
    assert.notEqual(root(f).props.scenario,original);
    await ready(f,'analysis-2');context=await f.dispatch(root(f),'onPrepareTurn',[{text:'还有哪些问题',references:[]}]);
    assert.equal(context.context.scope,'管理一部');assert.equal(context.context.project,'');
    const week=f.nodes().find(n=>n.type==='select'&&n.props.id==='week');
    await f.dispatch(week,'onChange',[{currentTarget:{id:'week',value:'prior',name:''}}]);await ready(f,'analysis-3');
    context=await f.dispatch(root(f),'onPrepareTurn',[{text:'上周呢',references:[]}]);assert.equal(context.context.week,'prior');
    assert.equal(f.host.filter(x=>x.input?.operation==='send').length,0);
  }finally{f.guest.unmount('view');}
});

test('分析工具依据在本页打开，恢复结果不触发模型、保存或主对话',async()=>{
  const f=await fixture();try{
    await ready(f);const messages=f.nodes().find(n=>n.type==='ConversationMessages');
    const result={type:'weekly-evidence-v1',scope:'管理二部',week:'current',section:'certificates',project:'',title:'保安证与消控证',source:'ERP 历史快照',period:'2026-11-19',dataKind:'historical',metrics:[{label:'持证率不足 100% / 项',value:'20'}],columns:['项目','持证率'],rows:[['示例物流园区-062','80%']],totalRows:47,nextOffset:20,notes:['当前展示为读取时的快照'],tab:'people',target:'certificates'};
    await f.dispatch(messages,'onToolViews',[[{messageId:'m',toolCallId:'tc',tool:{kind:'app',key:'read-weekly-evidence',name:'读取周会数据依据'},result,turnContext:{scope:'管理二部'},references:[],readOnly:false}]]);
    assert(!f.text().includes('可以从这些问题开始'));
    await f.click('保安证与消控证 · 47 条 · 查看依据');assert(f.text().includes('分析使用的数据依据'));assert(f.text().includes('2026-11-19'));assert(f.text().includes('80%'));
    assert.equal(f.host.length,0);
  }finally{f.guest.unmount('view');}
});

test('手机独立分析页返回后保留同一个对话与数据位置，宽屏恢复两栏且不自动发送',async()=>{
  const f=await fixture();try{
    await ready(f);const binding=root(f).props.bindingId;
    const viewport=f.nodes().find(n=>n.type==='ScrollViewport');
    const size=width=>({scrollLeft:0,scrollTop:0,clientWidth:width,clientHeight:720,scrollWidth:width,scrollHeight:1200,sequence:width,reason:'resize',appliedRequestId:null});
    await f.dispatch(viewport,'onViewportChange',[{...size(390),scrollTop:480}]);
    const split=()=>f.nodes().find(n=>n.type==='SplitLayout');
    assert.equal(split().props.asideHidden,true);assert.equal(split().props.mainHidden,false);
    await f.click('展开经营分析');assert.equal(split().props.mainHidden,true);assert.equal(split().props.asideHidden,false);
    assert.equal(root(f).props.bindingId,binding);
    await f.click('返回看板');assert.equal(split().props.asideHidden,true);assert.equal(root(f).props.bindingId,binding);
    assert.equal(f.nodes().find(n=>n.type==='ScrollViewport').props.request.top,480);
    await f.dispatch(viewport,'onViewportChange',[size(1200)]);assert.equal(split().props.asideHidden,false);assert.equal(split().props.mainHidden,false);
    assert.equal(f.host.length,0);
  }finally{f.guest.unmount('view');}
});

test('桌面收起与展开保留会话，收起后从项目进入分析自动展开并只填草稿',async()=>{
  const f=await fixture();try{
    await ready(f);const binding=root(f).props.bindingId;
    const split=()=>f.nodes().find(n=>n.type==='SplitLayout');
    await f.click('收起经营分析');assert.equal(split().props.asideHidden,true);assert.equal(split().props.mainHidden,false);
    assert.equal(root(f).props.bindingId,binding);
    await f.click('展开经营分析');assert.equal(split().props.asideHidden,false);assert.equal(root(f).props.bindingId,binding);
    assert.equal(f.host.length,0);
    await f.click('收起经营分析');
    await f.click('示例物流园区-062');
    await f.click('经营分析');
    assert.equal(split().props.asideHidden,false);assert.equal(root(f).props.bindingId,binding);
    const drafts=f.host.filter(x=>x.operation==='conversation'&&x.input.operation==='setText');
    assert.equal(drafts.length,1);assert.match(drafts[0].input.payload.text,/示例物流园区-062/);
    await f.click('收起经营分析');await f.click('展开经营分析');
    assert.equal(root(f).props.bindingId,binding);
    assert.equal(f.host.length,1);
  }finally{f.guest.unmount('view');}
});


test('实时与历史简报卡打开 App 自有阅读界面，不调用平台报告或重新分析',async()=>{
  const f=await fixture();try{
    await ready(f);const messages=f.nodes().find(n=>n.type==='ConversationMessages');
    const report={type:'weekly-brief-v1',title:'管理二部 · 人员经营简报',scope:'管理二部',week:'current',project:'',questions:[],sections:[{
      topic:'staffing',title:'人员配置',period:'2026-11-09 至 2026-11-15',source:'ERP 历史快照',status:'historical',headline:'11 个项目有实配记录，已知差额 24 人',summary:'需核查清单共14项，3项实配未记录。',boundary:'差额不等于已证实的缺岗。',check:'核对实际排班。',metrics:[{label:'实配未记录',value:'3 项'}],columns:['项目','应配 / 人','实配 / 人','已知差额 / 人'],rows:[['天籁园','10','6','4']],totalRows:14,selection:'重点项目节选',bars:[{label:'天籁园',value:4,unit:'人'}],
    }]};
    for(const readOnly of [false,true]){
      await f.dispatch(messages,'onToolViews',[[{messageId:'report',toolCallId:'report-call',
        tool:{kind:'app',key:'create-weekly-brief',name:'整理人员经营简报'},
        result:report,turnContext:{scope:'管理二部'},references:[],readOnly}]]);
      await f.click('管理二部 · 人员经营简报 · 打开报告');
      const dialog=f.host.at(-1);assert.equal(dialog.operation,'showDialog');assert.equal(dialog.input.size,'wide');
      f.mountReport(dialog.input.contentId);await f.settle();
      assert(f.dialogText().includes('已知差额 24 人'));assert(f.dialogText().includes('天籁园'));
      f.guest.closeDialog(dialog.input.contentId);f.guest.unmount('report-dialog');await f.settle();
    }
    assert.deepEqual(f.host.map(x=>x.operation),['showDialog','showDialog']);
  }finally{f.guest.unmount('view');}
});

test('统一右侧工作台在依据检视与问答分析间切换时同时保留检视内容与同一会话',async()=>{
  const f=await fixture();try{
    await ready(f);const binding=root(f).props.bindingId;
    await f.click('示例物流园区-062');
    assert(f.text().includes('← 返回重点与跟进'));
    await f.click('经营分析');
    assert.equal(root(f).props.bindingId,binding);
    await f.click('依据检视');
    assert(f.text().includes('← 返回重点与跟进')&&f.text().includes('示例物流园区-062'));
    assert.equal(root(f).props.bindingId,binding);
  }finally{f.guest.unmount('view');}
});

test('一键 AI 深度评估按钮按需发送，实时与历史深度评估卡可打开宽版报告窗口且不重复调用模型',async()=>{
  const f=await fixture();try{
    await ready(f);
    assert.equal(f.host.length,0);
    await f.click('生成管理二部 AI 深度评估');
    assert(!f.text().includes('生成管理二部 AI 深度评估'));
    const sends=f.host.filter(x=>x.operation==='conversation'&&x.input.operation==='send');
    assert.equal(sends.length,1);
    assert.match(sends[0].input.payload.text,/管理二部.*跨板块 AI 经营深度评估/);

    const messages=f.nodes().find(n=>n.type==='ConversationMessages');
    const diagnosis={
      type:'cross-domain-diagnosis-v1',scope:'管理二部',week:'current',project:'',focus:'comprehensive',mode:'department',
      validEntities:{departments:['管理二部'],projects:['示例创新基地-053'],accounts:['示例物业服务有限公司-001']},
      kpis:[{label:'3 维+ 共振风险项目',value:'3 个项目',note:'全范围共扫描 47 个项目',tone:'danger'}],
      resonanceRows:[{entity:'示例创新基地-053',department:'管理二部',riskDims:3,cells:[{dim:'配置',level:'warn',label:'缺1人(9/10)'},{dim:'持证',level:'high',label:'70%'},{dim:'超龄',level:'ok',label:'0人'},{dim:'考勤',level:'ok',label:'98%'},{dim:'督导',level:'high',label:'复现1·扣4分'},{dim:'动态',level:'na',label:'—'},{dim:'资金',level:'ok',label:'无未收'}],followupStatus:'untracked',summary:'配置缺1人 · 持证70% · 督导复现1'}],
      accountExposures:[{account:'示例物业服务有限公司-001',department:'管理二部',projects:['示例物流园区-062'],outstandingWan:128.07,outstandingLabel:'128.07 万元',agingNote:'距预计收款日 61 天+ 约 60.00 万元',serviceSignals:['示例物流园区-062(关联)持证80.0%'],basisDate:'2026-11-19 核实未收台账'}],
      redlines:[{kind:'repeat',department:'管理二部',entity:'示例创新基地-053',severity:'high',title:'示例创新基地-053 · 督导跨周同项复现',detail:'未按规定着装（上周 -2 分 → 本周 -4 分）',period:'2026-11-02 至 11-15 两周'}],
      followupSummary:{totalRecords:0,trackedEntities:[],untrackedHighRisk:['示例创新基地-053'],note:'当前范围暂无真实保存的人工跟进记录。'},
      dataCoverage:[{module:'人员配置与异常清单',period:'11/19 + 11/9–15',status:'available',note:'跨日期快照分别展示'}],
      notes:['系统实时计算'],
    };
    const assessment={
      ...diagnosis,
      type:'executive-assessment-v1',
      title:'管理二部 · 部门经营深度评估',
      executiveVerdict:'管理二部本期 3 维共振项目集中，周会需重点核查示例创新基地-053跨周复现问题。',
      priorityFindings:[{entity:'示例创新基地-053',department:'管理二部',severity:'high',headline:'示例创新基地-053三维度同期预警',rationale:'配置、持证与督导复现同时亮灯，存在现场管控滑坡线索。',boundary:'具体原因须结合排班表与督导原单核实。'}],
      meetingAgenda:[{target:'示例创新基地-053',topic:'跨周复现整改',question:'为什么上周扣分项本周仍复现且加重？',evidenceToCheck:'两周督导扣分单与整改回执'}],
      actionRecommendations:[{horizon:'this_week',target:'示例创新基地-053',action:'现场复查着装与排班并登记跟进状态',expectedOutcome:'周三前提交整改回执'}],
    };

    for(const readOnly of [false,true]){
      await f.dispatch(messages,'onToolViews',[[
        {messageId:'d',toolCallId:`diag-${readOnly}`,tool:{kind:'app',key:'read-cross-domain-diagnosis',name:'读取跨板块共振诊断事实'},result:diagnosis,turnContext:{scope:'管理二部'},references:[],readOnly},
        {messageId:'a',toolCallId:`assess-${readOnly}`,tool:{kind:'app',key:'create-executive-assessment',name:'生成 AI 深度经营评估报告'},result:assessment,turnContext:{scope:'管理二部'},references:[],readOnly},
      ]]);
      assert(f.text().includes('跨维共振透视'));
      await f.click('管理二部 · 部门经营深度评估 · 打开深度评估报告');
      const dialog=f.host.at(-1);assert.equal(dialog.operation,'showDialog');assert.equal(dialog.input.size,'wide');
      f.mountReport(dialog.input.contentId);await f.settle();
      const dt=f.dialogText();
      assert(dt.includes('跨维风险共振矩阵'));
      assert(dt.includes('示例创新基地-053三维度同期预警'));
      assert(dt.includes('128.07 万元'));
      assert(dt.includes('为什么上周扣分项本周仍复现且加重'));
      f.guest.closeDialog(dialog.input.contentId);f.guest.unmount('report-dialog');await f.settle();
    }
    assert.deepEqual(f.host.map(x=>x.operation),['conversation','showDialog','showDialog']);
  }finally{f.guest.unmount('view');}
});

