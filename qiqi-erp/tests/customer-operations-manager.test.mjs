import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const compiled = await build({entryPoints:['src/app/pages/customer-operations/manager-model.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {managerProjection,filterManagementCustomers,initialManagementFilter,sourceContractStatus}=await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
const customer=(id,extra={})=>({id,name:id,events:[],sourceStates:{note:'ready',task:'ready',activity:'ready'},opportunities:[],opportunityStatus:'ready',quoteStatus:'ready',truth:{status:'ready',currentState:null,facts:[],ongoingStates:[],contactDynamics:[]},...extra});
test('经营议题只消费结构化事实，普通笔记不解析；笔记403不清除事实',()=>{
 const note={kind:'note',id:'n',title:'任意标题',date:'2026-10-10',body:'客户成功目标：首次上线后二期续约'};
 const c=customer('首次签约客户',{events:[note]});
 assert.deepEqual(managerProjection(c).themes,['records']);assert.equal(managerProjection(c).headline,null);assert.equal(managerProjection(c).note.id,'n');
 const fact={title:'验收材料待补签',evidenceSummary:'客户财务要求提供签字页',evidenceRefs:['r']};
 const truth={status:'partial',currentState:{text:'付款批次待确认',evidenceRefs:['s']},facts:[fact],ongoingStates:[],contactDynamics:[]};
 const p=managerProjection({...c,truth,sourceStates:{...c.sourceStates,note:'denied'}});
 assert.equal(p.headline,'付款批次待确认');assert.deepEqual(p.evidenceRefs,['s']);assert.equal(p.note,undefined);assert.deepEqual(p.themes,['facts']);
 assert.equal(managerProjection({...c,truth,contextLoading:true}).headline,null);
});
test('搜索与资料类型保持交集，无资料和零金额客户可查',()=>{
 const a=customer('合生',{opportunities:[{id:'o'}]}),b=customer('思源'),c=customer('首次合作',{events:[{kind:'note',id:'n',title:'普通笔记',date:null}]});
 const erp=new Map([['合生',{customerCode:'A',contractGross:100}],['思源',{customerCode:'B',contractGross:0}]]);
 assert.deepEqual(filterManagementCustomers([a,b,c],erp,{...initialManagementFilter,query:'A',theme:'commercial'}).map(c=>c.id),['合生']);
 assert.deepEqual(filterManagementCustomers([a,b,c],erp,{...initialManagementFilter,theme:'uncovered'}).map(c=>c.id),['思源']);
 assert.equal(filterManagementCustomers([a,b,c],erp,{...initialManagementFilter,query:'不存在'}).length,0);
 assert.deepEqual(filterManagementCustomers([a,b,c],erp,initialManagementFilter).map(c=>c.id),['合生','思源','首次合作']);assert.equal(erp.get('思源').contractGross,0);
});
test('到期读法保留原始天数，无日期不编造',()=>{
 assert.equal(sourceContractStatus('2026-12-3183天后到期'),'2026-12-31 · 快照时距到期 83 天');assert.equal(sourceContractStatus('无合同'),'无合同');assert.equal(sourceContractStatus(null),'尚未提供');
});

const portfolioBuild = await build({entryPoints:['src/app/pages/customer-operations/portfolio-model.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {portfolioProjection,partitionPortfolio,metricValue,customerTone}=await import(`data:text/javascript;base64,${Buffer.from(portfolioBuild.outputFiles[0].text).toString('base64')}`);
test('CO-005:正值面积与集中度正确，零/缺失/负值分别保留，不当利润或风险',()=>{
 const items=['a','b','c','zero','unknown','negative'].map(id=>customer(id));
 const erp=new Map([['a',{contractGross:60,outstanding:5,projectCount:2}],['b',{contractGross:30,outstanding:0,projectCount:1}],['c',{contractGross:10,outstanding:null,projectCount:0}],['zero',{contractGross:0}],['negative',{contractGross:-10}]]);
 const result=portfolioProjection(items,erp,'contract');
 assert.equal(result.total,100);assert.equal(result.topShare,1);
 assert.deepEqual(result.zero.map(c=>c.id),['zero']);assert.deepEqual(result.unknown.map(c=>c.id),['unknown']);assert.deepEqual(result.negative.map(c=>c.id),['negative']);
 const tiles=partitionPortfolio(result.positive);
 for(const tile of tiles) {assert.ok(Math.abs(tile.width*tile.height/10000-tile.value/result.total)<1e-10);assert.ok(tile.x>=0&&tile.y>=0&&tile.x+tile.width<=100.000001&&tile.y+tile.height<=100.000001);}
 for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++){const a=tiles[i],b=tiles[j];assert.ok(Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)<1e-8||Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)<1e-8);}
 assert.equal(metricValue(erp.get('b'),'outstanding'),0);assert.equal(metricValue(erp.get('c'),'outstanding'),null);
 assert.equal(portfolioProjection(items,new Map(),'projects').topShare,null);
 assert.equal(customerTone('a'),customerTone('a'));
});
