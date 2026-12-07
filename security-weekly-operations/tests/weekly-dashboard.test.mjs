import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { parseFragment } from 'parse5';
import { projectDashboard } from '../src/server/dashboard/projection.js';
import { createPresentation } from '../src/app/weekly-dashboard/presentation.js';

const source=JSON.parse(await readFile(new URL('../src/server/dashboard/snapshot.json',import.meta.url),'utf8'));
globalThis.weeklyV4SnapshotJson=JSON.stringify(source);
const owner={role:'owner',department:'管理二部',departments:['管理二部','管理一部']};
const manager={role:'manager',department:'管理二部',departments:['管理二部']};
const state={isOwner:false,isVisitingOwner:false,scope:'管理二部',week:'current',tab:'people',longView:'overview',inspectionView:'projects',inspectionSearch:'',selectedSignal:null,selectedProject:null,departments:['管理二部']};
const api={};
for(const [name,file] of Object.entries({read:'read-weekly-dashboard',list:'read-weekly-followups',save:'save-weekly-followup'})){
  const output=await build({entryPoints:[`src/server/functions/${file}.server.ts`],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'public-sdk-fixture',setup(p){
    p.onResolve({filter:/@77-zhike\/app-sdk\/server$/},()=>({path:'sdk',namespace:'fixture'}));
    p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const getCurrentUser=()=>({workspaceMemberId:globalThis.weeklyV4.member});export const getSetting=k=>globalThis.weeklyV4.get(k);export const setSetting=(...args)=>globalThis.weeklyV4.set(...args);export const getQiqiErpSession=async()=>({externalTenantId:'DEMO_TENANT_0001',externalUserId:'test-user',apiOrigin:'https://ai-gateway.77hub.com',graphql:async()=>({})});export const kv={get:async()=>globalThis.weeklyV4SnapshotJson??null,set:async()=>{},setIfAbsent:async()=>true,delete:async()=>{}};`}));
  }}]});
  api[name]=(await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'))).default;
}
function fixture(member='manager'){
  const rows=new Map();let writes=0;
  globalThis.weeklyV4={member,get:async key=>structuredClone(rows.get(key)||{key,value:null,revision:0}),set:async(key,value,options)=>{
    const old=rows.get(key)||{revision:0};if(old.revision!==options.expectedRevision)throw Error('revision_changed');
    const next={key,value:structuredClone(value),revision:old.revision+1};rows.set(key,next);writes++;return structuredClone(next);
  }};return {rows,writes:()=>writes};
}
const input=(patch={})=>({department:'管理二部',project:'示例创新基地-053',title:'演示验证：核对检查整改',owner:'演示负责人',due:'2026-11-30',status:'待推进',baseline:'11/3 与 11/13 同项各扣 2 分',text:'仅为验证保存流程的示例，不表示客户已整改。',id:'',requestId:'test-req-1',expectedRevision:0,...patch});

test('经理数据保留完整本组事实，剔除公司和其他组',()=>{
  const d=projectDashboard(source,manager);
  assert.deepEqual(d.departments.map(x=>x.name),['管理二部']);assert.equal(d.company,null);
  assert.equal(d.review.projectStaffing.length,47);assert.equal(d.review.configExceptions.length,14);
  assert.equal(d.verified.finance.records.length,98);assert.equal(d.review.schedule.length,40);
  assert.equal(d.verified.age.projects.length,15);
  for(const r of d.review.inspections.records)assert.equal(r.department,'管理二部');
  assert.deepEqual(d.financeArchive.groups.map(x=>x.name),['管理二部']);
  assert(!JSON.stringify(d).includes('示例物流园区-102'));assert(!JSON.stringify(d).includes('外勤一部'));
});
test('固定规则根据数据变化重新产生信号',()=>{
  const a=projectDashboard(source,manager),p=createPresentation(a,state);
  assert.match(p.signals.find(x=>x.id==='cert').title,/20 个项目/);
  a.review.projectStaffing.forEach(x=>{if(x[4]!=null)x[4]=1});
  assert.match(createPresentation(a,state).signals.find(x=>x.id==='cert').title,/0 个项目/);
  a.review.inspections.records=a.review.inspections.records.filter(r=>r.date>='2026-11-09');
  assert(!createPresentation(a,{...state,tab:'long',longView:'inspection'}).signals.some(x=>x.id==='repeat'));
});
test('未登记的租户成员可以读取完整 PoC 并切换公司与部门视角',async()=>{
  fixture('colleague-not-in-old-allowlist');const got=await api.read();
  assert.equal(got.access.role,'owner');assert(got.access.departments.includes('管理一部'));assert(got.access.departments.includes('管理二部'));
  const data=JSON.parse(got.snapshotJson);assert(data.company);assert(data.departments.length>1);
  globalThis.weeklyV4.member='another-tenant-member';
  assert.deepEqual(await api.read({viewer:'manager',department:'未配置部门'}),got);
});
test('跟进完整保存、重新读取、追加过程；重复提交不重复写',async()=>{
  const f=fixture();const first=await api.save(input());assert.equal(first.revision,1);
  assert.deepEqual(await api.list('管理二部'),first);
  assert.equal((await api.save(input())).revision,1);assert.equal(f.writes(),1);
  const second=await api.save(input({id:first.records[0].id,requestId:'test-req-2',expectedRevision:1,status:'待复查',text:'演示验证：已补充现场核查记录，待复查。'}));
  const back=await api.list('管理二部');assert.equal(back.records.length,1);assert.equal(back.records[0].actions.length,2);
  assert.equal(back.records[0].status,'待复查');assert.equal(back.records[0].baseline,first.records[0].baseline);
  assert.equal(second.revision,2);assert.equal(back.records[0].actions[1].actor,'manager');
});
test('不同成员可使用各演示部门，跟进仍按部门隔离并记录真实操作者',async()=>{
  const f=fixture('colleague-a');await api.save(input());
  globalThis.weeklyV4.member='colleague-b';
  assert.equal((await api.list('管理二部')).records[0].actions[0].actor,'colleague-a');
  assert.equal((await api.list('管理一部')).records.length,0);
  await api.save(input({department:'管理一部',requestId:'another-dept'}));
  const own=await api.list('管理一部'),other=await api.list('管理二部');
  assert.equal(own.records.length,1);assert.equal(other.records.length,1);
  assert.equal(own.records[0].department,'管理一部');assert.equal(own.records[0].actions[0].actor,'colleague-b');
  assert.equal(other.records[0].actions[0].actor,'colleague-a');assert.equal(f.writes(),2);
});
test('未知部门、陈旧版本、篡改所属范围和非法输入不改变保存记录',async()=>{
  const f=fixture();await api.save(input());
  await assert.rejects(api.list('未配置部门'),/无权|不存在/);
  await assert.rejects(api.save(input({department:'未配置部门',requestId:'cross'})),/无权|不存在/);
  await assert.rejects(api.save(input({requestId:'stale'})),/记录已被更新/);
  await assert.rejects(api.save(input({id:'test-req-1',project:'另一个项目',requestId:'move',expectedRevision:1})),/不能变更/);
  await assert.rejects(api.save(input({expectedRevision:1,requestId:'bad',due:'2026-02-30'})),/日期无效/);
  assert.equal(f.writes(),1);assert.equal((await api.list('管理二部')).records[0].actions.length,1);
});
test('两请求同时保存，条件写阻止丢失更新',async()=>{
  fixture();const outcomes=await Promise.allSettled([api.save(input()),api.save(input({requestId:'parallel'}))]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await api.list('管理二部')).records.length,1);
});
test('金额明细、两周考勤、完整项目持证和年龄与展示来源一致',()=>{
  assert.equal(source.verified.finance.records.reduce((s,x)=>s+x.outstandingAmountFen,0),502941562);
  const b=source.departments.find(x=>x.name==='管理二部').projects.find(x=>x.name==='示例物流园区-062');
  assert.deepEqual([b.prior.expected-b.prior.actual,b.current.expected-b.current.actual],[84,87]);
  const ps=source.review.projectStaffing;assert.deepEqual([ps.filter(x=>x[4]!=null&&x[4]<1).length,ps.filter(x=>x[4]>=1).length,ps.filter(x=>x[4]==null).length],[20,20,7]);
  assert.equal(source.verified.age.projects.reduce((s,x)=>s+x.current,0),31);
});
test('方案A双栏与定制可视化改版满足 NativeDOM 规范、修复空值崩溃并覆盖全司 113 项财务台账',async()=>{
  const css=await readFile(new URL('../src/app/weekly-dashboard/dashboard.css',import.meta.url),'utf8');
  try {
    const { assertNativeStyleSheet } = await import('../node_modules/@77-zhike/app-sdk/src/ui/native-css.js');
    assertNativeStyleSheet(css,1024*1024);
  } catch (err) {
    if (err?.code !== 'ERR_MODULE_NOT_FOUND') throw err;
  }

  const findById=(node,id)=>{if(node.attrs?.some(a=>a.name==='id'&&a.value===id))return node;for(const c of node.childNodes||[]){const hit=findById(c,id);if(hit)return hit}return null};
  const findAll=(node,tag)=>{const out=[];if(node.tagName===tag)out.push(node);for(const c of node.childNodes||[])out.push(...findAll(c,tag));return out};
  const textOf=node=>node.nodeName==='#text'?node.value:(node.childNodes||[]).map(textOf).join('');
  const check=html=>{assert.equal(typeof html,'string');assert(!/\bNaN\b|\bundefined\b/.test(html));assert(!/<g\b[^>]*data-action=/i.test(html),'SVG <g> must not carry data-action');return parseFragment(html)};

  const mgrData=projectDashboard(source,manager), ownerData=projectDashboard(source,{...owner,departments:source.departments.map(d=>d.name)});
  for(const week of ['current','prior']){
    for(const tab of ['people','long','temporary','finance']){
      for(const longView of tab==='long'?['overview','attendance','inspection','dynamics']:['overview']){
        const pm=createPresentation(mgrData,{...state,week,tab,longView});
        const po=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name),week,tab,longView});
        check(pm.main);check(pm.aside);check(po.main);check(po.aside);
      }
    }
  }

  // 老板人员页：四象限说明收拢至标题栏 ? 悬浮卡、放大四象限图且气泡点击不自动跳转；配置异常采用两周对照条，超龄采用两周成对微条
  const ownerPeopleHtml=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name),tab:'people'}).main;
  const groupPeoplePanel=findById(check(ownerPeopleHtml),'group-people');
  const groupPeopleBubbles=findAll(groupPeoplePanel,'button').filter(b=>b.attrs?.some(a=>a.name==='class'&&a.value.includes('bubble-hit')));
  assert(groupPeopleBubbles.length===7,'expected 7 active department bubbles');
  assert(groupPeopleBubbles.every(b=>!b.attrs?.some(a=>a.name==='data-action')),'quadrant bubbles must not auto-navigate on click');
  assert(ownerPeopleHtml.includes('class="help-tip-btn"')&&ownerPeopleHtml.includes('class="help-popover"')&&ownerPeopleHtml.includes('viz-split quadrant-split')&&ownerPeopleHtml.includes('class="bubble-tip"'));
  assert(ownerPeopleHtml.includes('class="cfg-compare-list"')&&ownerPeopleHtml.includes('class="cfg-compare-row'));
  assert(ownerPeopleHtml.includes('class="tw-bar-cell"'));
  const ownerAttHtml=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name),tab:'long',longView:'attendance'}).main;
  assert(ownerAttHtml.includes('class="tw-pair-cell"'));
  const ownerInsHtml=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name),tab:'long',longView:'inspection'}).main;
  assert(ownerInsHtml.includes('class="bubble-hit')&&ownerInsHtml.includes('class="pareto-hit')&&ownerInsHtml.includes('data-action="category"'));

  // 持证渐进披露筛选：默认聚焦 20 项不足，亦可切到未记录(7)、达标(20)、全部(47)，且华夫格带悬浮详情卡与保色色块
  const mgrCertLowHtml=createPresentation(mgrData,{...state,tab:'people',certFilter:'low'}).main;
  const mgrCertPanel=findById(check(mgrCertLowHtml),'certificates');
  assert(mgrCertLowHtml.includes('waffle-card has-overlay-tip')&&mgrCertLowHtml.includes('class="waffle-swatch"')&&mgrCertLowHtml.includes('class="bubble-tip waffle-tip"'));
  assert.equal(findAll(mgrCertPanel,'button').filter(b=>b.attrs?.some(a=>a.name==='class'&&a.value.includes('waffle-cell'))).length,47);
  assert.equal(findAll(mgrCertPanel,'tbody').flatMap(tb=>findAll(tb,'tr')).length,20);
  assert.equal(findAll(findById(check(createPresentation(mgrData,{...state,tab:'people',certFilter:'unknown'}).main),'certificates'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,7);
  assert.equal(findAll(findById(check(createPresentation(mgrData,{...state,tab:'people',certFilter:'full'}).main),'certificates'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,20);
  assert.equal(findAll(findById(check(createPresentation(mgrData,{...state,tab:'people',certFilter:'all'}).main),'certificates'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,47);

  const peopleTree=check(createPresentation(mgrData,{...state,tab:'people'}).main);
  assert.equal(findAll(findById(peopleTree,'age'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,15);
  assert.equal(findAll(findById(peopleTree,'movement'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,14);
  const cfgText=textOf(findById(peopleTree,'configuration'));
  assert(!cfgText.includes('原表默认率')&&!cfgText.includes('两期标记'));

  // 财务：经理视角 16 项，老板全公司视角默认 Lazy 显示前 30 / 113 项，展开后完整呈现 113 项并支持客户联动过滤
  assert.equal(findAll(findById(check(createPresentation(mgrData,{...state,tab:'finance'}).main),'cash-projects'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,16);
  const ownerFinLazy=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',tab:'finance'}).main;
  assert.equal(findAll(findById(check(ownerFinLazy),'cash-projects'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,30);
  assert(ownerFinLazy.includes('data-action="tablemore"')&&ownerFinLazy.includes('展开全部 113 项'));
  assert.equal(findAll(findById(check(createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',tab:'finance',tableLimits:{'cash-projects':113}}).main),'cash-projects'),'tbody').flatMap(tb=>findAll(tb,'tr')).length,113);
  const topCustFiltered=findAll(findById(check(createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',tab:'finance',financeCustomerFilter:'示例智慧园区-264'}).main),'cash-projects'),'tbody').flatMap(tb=>findAll(tb,'tr'));
  assert(topCustFiltered.length>=1&&topCustFiltered.length<16);

  // 老板督导检查：上周切换采用 168 分分类数据，且完整列出全部 7 项跨周复现
  const ownerInsCurr=textOf(check(createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',tab:'long',longView:'inspection',week:'current'}).main));
  const ownerInsPrior=textOf(check(createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',tab:'long',longView:'inspection',week:'prior'}).main));
  assert(ownerInsCurr.includes('合计 194 分'));
  assert(ownerInsPrior.includes('合计 168 分'));
  assert(ownerInsCurr.includes('示例科研园区-025')&&ownerInsCurr.includes('示例创新基地-053')&&ownerInsCurr.includes('示例科技广场-148'));

  // 老板下钻到管理一部时信号严格隔离，不串出管理二部“北杨”
  const visitingDept1=createPresentation(ownerData,{...state,isOwner:false,isVisitingOwner:true,scope:'管理一部',departments:ownerData.departments.map(d=>d.name),tab:'long',longView:'attendance'});
  assert(!JSON.stringify(visitingDept1.signals).includes('北杨'));

  // 全量覆盖全部含 null 逐日记录的 32 个考勤项目，杜绝点击详情崩溃
  const po=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name)});
  const nullDayProjects=ownerData.departments.flatMap(d=>d.projects.filter(p=>p.days.some(x=>x==null)).map(p=>[p.name,d.name]));
  assert.equal(nullDayProjects.length,32);
  for(const [name,deptName] of nullDayProjects){
    const d=po.detail('detail',{name,kind:'attendance',group:deptName});
    assert(d&&d.html);check(d.html);
  }
  const nullPriorProj=ownerData.departments.find(d=>d.name==='管理一部').projects.find(p=>p.prior==null||p.current==null);
  const hq=po.detail('detail',{name:nullPriorProj.name,kind:'attendance',group:'管理一部'});
  assert(hq&&hq.html.includes('未记录'));check(hq.html);
  const hqEv=createPresentation(ownerData,{...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name),selectedProject:nullPriorProj.name}).evidence;
  assert(hqEv.includes('未采集'));
  assert.equal(po.evidenceFor(nullPriorProj.name),hqEv);
  assert(po.renderAside('config').includes('selected')&&!po.renderAside(null).includes('selected'));

  const pm=createPresentation(mgrData,state);
  for(const [action,val] of [['detail',{name:'示例物流园区-062',kind:'attendance',group:'管理二部'}],['detail',{name:'示例创新基地-053',kind:'inspection',group:'管理二部'}],['cashdetail',mgrData.demo.cashProjects[0]],['temporarydetail',mgrData.demo.temporary[0]],['category','岗位职责'],['customer',mgrData.verified.finance.records[0].customer]]){
    const d=pm.detail(action,val);assert(d&&d.html);check(d.html);
  }
});

test('所有核心业务表支持交互排序、按管理者风险优先视角默认排序并启用轻量 Lazy 渲染',()=>{
  const findById=(node,id)=>{if(node.attrs?.some(a=>a.name==='id'&&a.value===id))return node;for(const c of node.childNodes||[]){const hit=findById(c,id);if(hit)return hit}return null};
  const findAll=(node,tag)=>{const out=[];if(node.tagName===tag)out.push(node);for(const c of node.childNodes||[])out.push(...findAll(c,tag));return out};
  const textOf=node=>node.nodeName==='#text'?node.value:(node.childNodes||[]).map(textOf).join('');
  const rowTexts=(html,panelId)=>{
    const panelNode=findById(parseFragment(html),panelId);
    assert(panelNode,`missing panel ${panelId}`);
    return findAll(panelNode,'tbody').flatMap(tb=>findAll(tb,'tr')).map(textOf);
  };

  const ownerData=projectDashboard(source,{...owner,departments:source.departments.map(d=>d.name)});
  const ownerState={...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name)};

  // 1. 全公司考勤在管项目清单：默认按打卡率由低到高倒排 + Lazy 前 30 项 + 轻量纯 HTML 14 天微矩阵
  const longDefault=createPresentation(ownerData,{...ownerState,tab:'long',longView:'overview'}).main;
  const longPanel=findById(parseFragment(longDefault),'project-list');
  const longRows=rowTexts(longDefault,'project-list');
  assert.equal(longRows.length,30,'expected lazy initial slice of 30 rows');
  assert(longDefault.includes('class="spark-matrix"')&&findAll(longPanel,'rect').length===0,'expected lightweight HTML spark-matrix with zero SVG rect bloat');
  assert(longDefault.includes('展开全部 195 项')&&longDefault.includes('再加载 50 项'));
  assert(longRows[0].includes('示例科研园区-081')&&longRows[0].includes('75.0%'),`expected lowest attendance first, got: ${longRows[0]}`);
  assert(longRows[1].includes('示例物流园区-062')&&longRows[1].includes('86.5%'),`expected Beiyang second on tie-break, got: ${longRows[1]}`);

  // 展开全部 195 项 & 切换正序/倒序 & 空值始终置底
  const longExpanded=createPresentation(ownerData,{...ownerState,tab:'long',longView:'overview',tableLimits:{'long-project-list':195}}).main;
  const longAllRows=rowTexts(longExpanded,'project-list');
  assert.equal(longAllRows.length,195);
  assert(longAllRows.at(-1).includes('102.2%'),`expected highest attendance last when asc, got: ${longAllRows.at(-1)}`);
  assert(longExpanded.includes('收起至前 30 项'));
  const longDesc=createPresentation(ownerData,{...ownerState,tab:'long',longView:'overview',tableSorts:{'long-project-list':{key:'rate',dir:'desc'}}}).main;
  assert(rowTexts(longDesc,'project-list')[0].includes('102.2%'));
  const priorAsc=createPresentation(ownerData,{...ownerState,week:'prior',tab:'long',longView:'overview',tableLimits:{'long-project-list':195}}).main;
  const priorDesc=createPresentation(ownerData,{...ownerState,week:'prior',tab:'long',longView:'overview',tableSorts:{'long-project-list':{key:'rate',dir:'desc'}},tableLimits:{'long-project-list':195}}).main;
  assert(rowTexts(priorAsc,'project-list').at(-1).includes('未记录'),'expected null pinned at bottom in asc');
  assert(rowTexts(priorDesc,'project-list').at(-1).includes('未记录'),'expected null pinned at bottom in desc');

  // 2. 项目人员配置与缺口：默认按实配率由低到高倒排（Lazy 前 30 / 42 项，50% 最前；展开全部后未记录置底），支持按缺口切换
  const peopleDefault=createPresentation(ownerData,{...ownerState,tab:'people'}).main;
  const cfgRows=rowTexts(peopleDefault,'configuration');
  assert.equal(cfgRows.length,30);
  assert(cfgRows[0].includes('50%'),`expected 50% staffing rate first, got: ${cfgRows[0]}`);
  const peopleCfgAll=createPresentation(ownerData,{...ownerState,tab:'people',tableLimits:{'config-exceptions':42}}).main;
  const cfgAllRows=rowTexts(peopleCfgAll,'configuration');
  assert.equal(cfgAllRows.length,42);
  assert(cfgAllRows.at(-1).includes('未记录'),`expected unrecorded staffing pinned at bottom, got: ${cfgAllRows.at(-1)}`);
  const cfgByGap=createPresentation(ownerData,{...ownerState,tab:'people',tableSorts:{'config-exceptions':{key:'gap',dir:'desc'}}}).main;
  assert(rowTexts(cfgByGap,'configuration')[0].includes('特保队'),`expected largest absolute gap first when sorted by gap`);

  // 3. 其余业务表默认管理者视角排序：各组四象限（保安证率低优先）、待离职（多优先）、财务累计收入（已记录金额高优先）、临保存量（积压多优先）
  assert(rowTexts(peopleDefault,'group-people')[0].includes('管理七部'));
  assert(rowTexts(peopleDefault,'movement')[0].includes('管理七部'));
  const finDefault=createPresentation(ownerData,{...ownerState,tab:'finance'}).main;
  const cashRows=rowTexts(finDefault,'economics');
  assert.equal(cashRows.length,4);
  const topEcon=[...source.financeArchive.economics].filter(x=>x.income!=null).sort((a,b)=>b.income-a.income)[0];
  assert(cashRows[0].includes(topEcon.name) && !cashRows[0].includes('未记录'));
  assert(cashRows.at(-1).includes('示例物流园区-062') && cashRows.at(-1).includes('未记录'));
  const managerFinance=createPresentation(projectDashboard(source,manager),{...state,tab:'finance'});
  assert.equal(rowTexts(managerFinance.main,'economics').length,1);
  assert(!managerFinance.header.heading.includes('问智客'));
  assert(!managerFinance.signals.some(s=>s.id==='cashdue'||s.id==='cashdemo'));
  assert(managerFinance.detail('detail',{name:'示例物流园区-062',kind:'economics',group:'管理二部'}).html.includes('未记录'));
  const deptWithoutEconomics=createPresentation(ownerData,{...ownerState,isOwner:false,scope:'管理一部',tab:'finance'});
  assert(deptWithoutEconomics.main.includes('暂无本组项目的累计收支记录'));
  const tempDefault=createPresentation(ownerData,{...ownerState,tab:'temporary'}).main;
  assert(tempDefault.includes('data-action="sort"')&&tempDefault.includes('th-sort-btn'));
});

test('1A/2A/3A/4A 交互与信息架构重构契约：异常徽标、配置表联动、真实财务置顶、帕累托原位拆解与子视图保活',()=>{
  const findById=(node,id)=>{if(node.attrs?.some(a=>a.name==='id'&&a.value===id))return node;for(const c of node.childNodes||[]){const hit=findById(c,id);if(hit)return hit}return null};
  const findAll=(node,tag)=>{const out=[];if(node.tagName===tag)out.push(node);for(const c of node.childNodes||[])out.push(...findAll(c,tag));return out};
  const textOf=node=>node.nodeName==='#text'?node.value:(node.childNodes||[]).map(textOf).join('');
  const ownerData=projectDashboard(source,{...owner,departments:source.departments.map(d=>d.name)});
  const ownerState={...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name)};

  // 2A: 一级页签携带语义化异常徽标及悬浮口径提示卡，上周视图提示固定盘点边界
  const ownerPeople=createPresentation(ownerData,{...ownerState,tab:'people'});
  assert(ownerPeople.header.tabs.includes('class="tab-badge')&&ownerPeople.header.tabs.includes('待核42项')&&ownerPeople.header.tabs.includes('复现7项')&&ownerPeople.header.tabs.includes('未结451项')&&ownerPeople.header.tabs.includes('未收2507万')&&ownerPeople.header.tabs.includes('class="tab-badge-tip"'));
  const priorPeople=createPresentation(ownerData,{...ownerState,tab:'people',week:'prior'}).main;
  assert(priorPeople.includes('class="period-boundary-bar"')&&priorPeople.includes('固定时点快照'));

  // 3A-1: 老板视角人员配置条形图拆分筛选按钮(configdept)与下钻按钮(department)，筛选后右表收敛并显示清除条
  assert(ownerPeople.main.includes('data-action="configdept"')&&ownerPeople.main.includes('class="cfg-drill-btn"'));
  const filteredCfg=createPresentation(ownerData,{...ownerState,tab:'people',configDeptFilter:'管理七部'}).main;
  const cfgRows=findAll(findById(parseFragment(filteredCfg),'configuration'),'tbody').flatMap(tb=>findAll(tb,'tr'));
  assert(cfgRows.length>0&&cfgRows.every(tr=>textOf(tr).includes('管理七部')));
  assert(filteredCfg.includes('data-action="clearconfigdept"'));

  // 2A + 3A-3: 财务以真实 ERP 项目累计收支（含可视化对照）替代演示垫资面板；切到非管理二部时左图显式口径边界提示
  const finHtml=createPresentation(ownerData,{...ownerState,tab:'finance',financeDeptFilter:'管理一部'}).main;
  assert(!finHtml.includes('id="cash-progress"'),'mock cash-progress must be removed in favor of real ERP economics');
  assert(finHtml.includes('id="economics"')&&finHtml.includes('class="econ-bar-wrap"'),'real ERP economics panel with visual bars must render');
  assert(finHtml.indexOf('id="economics"')<finHtml.indexOf('id="cash-alerts"'),'real ERP economics must precede alerts');
  assert(finHtml.includes('class="scope-hint-banner"')&&finHtml.includes('管理一部'));
  const topEcon=[...source.financeArchive.economics].filter(x=>x.income!=null).sort((a,b)=>b.income-a.income)[0];
  const econDetail=createPresentation(ownerData,{...ownerState,tab:'finance'}).detail('detail',{name:topEcon.name,kind:'economics',group:topEcon.department}).html;
  assert(econDetail.includes('class="econ-detail-chart"')&&econDetail.includes((topEcon.income/1e6).toFixed(2)));

  // 3A-4 + 3A-5: 督导检查类别帕累托原位展开拆解卡；长保下钻保留 longView 参数
  const insCat=createPresentation(ownerData,{...ownerState,tab:'long',longView:'inspection',inspectionCategory:'岗位职责'}).main;
  assert(insCat.includes('id="inline-category-breakdown"')&&insCat.includes('data-action="categoryitems"'));
  assert(insCat.includes('longView=inspection'));
});

test('周报阅知与合规预警全宽均衡布局且焦点锚点不破坏 Grid 列排布',async()=>{
  const findById=(node,id)=>{if(node.attrs?.some(a=>a.name==='id'&&a.value===id))return node;for(const c of node.childNodes||[]){const hit=findById(c,id);if(hit)return hit}return null};
  const ownerData=projectDashboard(source,{...owner,departments:source.departments.map(d=>d.name)});
  const ownerState={...state,isOwner:true,scope:'全公司',departments:ownerData.departments.map(d=>d.name)};

  // 1. 老板视角：#ack 与 #alerts 不再被塞进不对称的 dual-grid-panels，#ack 内两表左右等宽分栏，#alerts 4 列均衡
  const ownerPeopleHtml=createPresentation(ownerData,{...ownerState,tab:'people'}).main;
  assert(!ownerPeopleHtml.includes('class="dual-grid-panels"'),'#ack and #alerts should render as full-width panels');
  const ownerTree=parseFragment(ownerPeopleHtml);
  const ackPanel=findById(ownerTree,'ack');
  const alertsPanel=findById(ownerTree,'alerts');
  assert(ackPanel&&alertsPanel,'expected both #ack and #alerts panels');
  assert(ownerPeopleHtml.includes('viz-split equal-split')&&ownerPeopleHtml.includes('各部门阅知率排行')&&ownerPeopleHtml.includes('未读主职部门明细'));
  assert(ownerPeopleHtml.includes('class="chips four-col"'));

  // 2. 经理视角：6 项预警采用 3 列均衡卡片
  const mgrPeopleHtml=createPresentation(projectDashboard(source,manager),{...state,tab:'people'}).main;
  assert(mgrPeopleHtml.includes('class="chips three-col"'));

  // 3. Markup 锚点聚焦容器元素时，.focus-target 必须插入容器内部而非同级兄弟，避免在 Grid 容器内多出一个网格项
  globalThis.__testParseFragment=parseFragment;
  const markupBuild=await build({
    entryPoints:['src/app/weekly-dashboard/markup.tsx'],
    bundle:true,
    write:false,
    platform:'node',
    format:'esm',
    jsx:'automatic',
    plugins:[{name:'markup-test-stub',setup(p){
      p.onResolve({filter:/^(react|react\/jsx-runtime|parse5)$/},args=>({path:args.path,namespace:'stub'}));
      p.onLoad({filter:/^react$/,namespace:'stub'},()=>({contents:`
        export const Fragment=Symbol('Fragment');
        export const createElement=(type,props,...children)=>({type,props:{...(props||{}),children:children.length===1?children[0]:children}});
        export const memo=fn=>({type:fn});
        export const useRef=v=>({current:v});
        export const useCallback=fn=>fn;
        export const useMemo=fn=>fn();
      `}));
      p.onLoad({filter:/^react\/jsx-runtime$/,namespace:'stub'},()=>({contents:`
        export const Fragment=Symbol('Fragment');
        export const jsx=(type,props,key)=>({type,props,key});
        export const jsxs=(type,props,key)=>({type,props,key});
      `}));
      p.onLoad({filter:/^parse5$/,namespace:'stub'},()=>({contents:`export const parseFragment=globalThis.__testParseFragment;`}));
    }}],
  });
  const { Markup }=await import('data:text/javascript;base64,'+Buffer.from(markupBuild.outputFiles[0].text).toString('base64'));
  const tree=Markup.type({
    html:'<div class="dual-grid-panels"><section id="ack" class="panel"><h2>阅知</h2></section><section id="alerts" class="panel"><h2>预警</h2></section></div>',
    options:{action:()=>{},change:()=>{},focus:{id:'ack',sequence:3}},
  });
  const gridNode=tree.props.children[0];
  assert.equal(gridNode.type,'div');
  assert.equal(gridNode.props.className,'dual-grid-panels');
  const gridChildren=Array.isArray(gridNode.props.children)?gridNode.props.children:[gridNode.props.children];
  assert.equal(gridChildren.length,2,'grid must still have exactly 2 direct children when focused');
  assert.equal(gridChildren[0].type,'section');
  assert.equal(gridChildren[0].props.id,'ack');
  assert.equal(gridChildren[1].type,'section');
  assert.equal(gridChildren[1].props.id,'alerts');
  const ackChildren=Array.isArray(gridChildren[0].props.children)?gridChildren[0].props.children:[gridChildren[0].props.children];
  assert.equal(ackChildren[0].props.className,'focus-target','focus-target must be placed inside focused container');
});

