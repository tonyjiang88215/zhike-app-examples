import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { sampleCatalog } from './helpers/catalog.mjs';
import { input } from './helpers/platform.mjs';
const { QuoteActions } = await loadDomain('src/server/quote-actions.ts');
const { createSnapshot } = await loadDomain();
function fixture(catalogOverride) {
 const first = { version: {recordId:'q1', title:'原报价',opportunityId:'opp1',savedAt:'2026-10-01T00:00:00.000Z',state:'ready'}, snapshot:createSnapshot(input()) };
 const second = {version:{...first.version, recordId:'q2',title:'新报价'},snapshot:createSnapshot({...input(),lines:input().lines.map(line=>({...line,quantity:'3'}))})};
 const calls=[];
 const store={load:async id=>{calls.push(['load',id]);if(!['q1','q2'].includes(id))throw Error('不可见');return structuredClone(id==='q1'?first:second);},ancestry:async id=>[first.version,...id==='q2'?[second.version]:[]],list:async(...args)=>{calls.push(['list',...args]);return{items:[first.version],nextCursor:null};}};
 const history={records:async()=>[],read:async()=>{throw Error('not used');}};
 const actions=new QuoteActions({store,history,catalog:async()=>({catalog:catalogOverride??{schemaVersion:1,confirmed:true,items:[]},revision:1}),catalogQuery:async()=>({items:[],nextCursor:null,basis:{catalogRevision:1}}),scope:async subject=>subject?.object==='accounts'?['opp1']:undefined});
 return{actions,calls,first,second,store,history};
}
test('独立读取不依赖页面并产生快照basis，试算确定性金额且不改变原报价',async()=>{
 const {actions,first}=fixture();const saved=await actions.read({operation:'read',recordId:'q1'});
 assert.equal(saved.basis.recordId,'q1');assert.match(saved.basis.snapshotFingerprint,/^[a-f0-9]{64}$/);
 const simulation=await actions.simulate({recordId:'q1',basis:saved.basis,adjustments:{changes:[{action:'update',lineId:first.snapshot.input.lines[0].id,quantity:'3'}]}});
 assert.equal(simulation.status,'ready');assert.notEqual(simulation.totalCents,first.snapshot.totals.total);assert.equal(first.snapshot.input.lines[0].quantity,input().lines[0].quantity);assert.equal(simulation.saved,false);assert.equal(simulation.destination,undefined);
 await assert.rejects(()=>actions.simulate({recordId:'q1',basis:{...saved.basis,snapshotFingerprint:'0'.repeat(64)},adjustments:{tax:'0'}}),/基准/);
});
test('客户列表在查询前传入商机范围，准确读取跨客户失败且不下载快照',async()=>{
 const{actions,calls}=fixture();await actions.read({operation:'list',subject:{object:'accounts',recordId:'a1'}});assert.deepEqual(calls[0],['list',undefined,undefined,['opp1']]);
 await assert.rejects(()=>actions.read({operation:'read',recordId:'q1',subject:{object:'opportunities',recordId:'other'}}),/范围/);assert.equal(calls.some(call=>call[0]==='load'),false);
});
test('前版沿真实来源链定位；缺少已发登记不得以最近保存替代',async()=>{
 const{actions}=fixture();const result=await actions.compare({currentRecordId:'q2',baseline:'previous'});assert.equal(result.status,'ready');assert.equal(result.comparison.right.id,'q1');assert.equal(result.comparison.left.id,'q2');
 assert.equal((await actions.compare({currentRecordId:'q2',baseline:'sent'})).status,'missing-sent');
});

for(const mode of ['equipment','distribution','project','recurring'])test(`${mode} 新方案复用真实目录与原始计价内核，无页面任务或隐形草稿`,async()=>{
 const catalog={...sampleCatalog(),confirmed:true};const item=catalog.items.find(item=>item.mode===mode);const{actions}=fixture(catalog);
 const result=await actions.simulate({mode,currency:'CNY',basis:{catalogRevision:1},adjustments:{tax:'0',changes:[{action:'add',catalogItemId:item.line.id,quantity:item.line.quantity}]}});
 assert.equal(result.saved,false);assert.equal(result.snapshot.input.lines.length,1);assert.equal(result.snapshot.input.lines[0].catalogItemId,item.line.id);assert.equal(result.snapshot.input.lines[0].price,item.line.price);assert.equal(result.snapshot.totals.total,result.totalCents);
 assert.ok(BigInt(result.totalCents)>0n);await assert.rejects(()=>actions.simulate({mode,currency:'CNY',basis:{catalogRevision:1},adjustments:{changes:[{action:'add',catalogItemId:'invented',quantity:'1'}]}}),/目录/);
});

test('版本链历史曾切换商机时，当前范围不得泄露旧版或已发候选',async()=>{
 const{actions,store,history,first,second}=fixture();store.ancestry=async()=>[{...first.version,opportunityId:'other'},second.version];
 await assert.rejects(()=>actions.read({operation:'versions',recordId:'q2',subject:{object:'opportunities',recordId:'opp1'}}),/范围/);
 history.records=async()=>[{id:'sent1',recordId:'q1',status:'active',recipient:'旧客户',occurredOn:'2026-10-01',period:'day'}];
 await assert.rejects(()=>actions.compare({currentRecordId:'q2',baseline:'sent',subject:{object:'opportunities',recordId:'opp1'}}),/范围/);
});
