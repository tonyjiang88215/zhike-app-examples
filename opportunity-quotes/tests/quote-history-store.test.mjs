import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadDomain} from './helpers/domain.mjs';
const {QuoteHistoryStore}=await loadDomain('src/server/quote-history-store.ts');
const saved={version:{recordId:'saved_1',title:'接口项目',savedAt:'2026-10-01T01:00:00.000Z',opportunityId:'opp'},snapshot:{document:{context:{customer:{accountId:'account'}}}}};
const store={load:async id=>{assert.equal(id,'saved_1');return saved;},ancestry:async()=>[saved.version]};
test('同一版本链不同会话并发确认通过平台CAS合并，不覆盖前一条登记',async()=>{
 const values=new Map(),kvValues=new Map();let conflicts=0;
 const shared={memberId:()=> 'member_a',kv:{get:async key=>kvValues.get(key)??null,set:async(key,value)=>kvValues.set(key,value)},getSetting:async key=>structuredClone(values.get(key)??{revision:0,value:null}),setSetting:async(key,value,expected)=>{await new Promise(resolve=>setTimeout(resolve,1));const previous=values.get(key)??{revision:0};if(previous.revision!==expected){conflicts++;throw new Error('revision_conflict');}values.set(key,{revision:expected+1,value});}};
 const a=new QuoteHistoryStore(store,{...shared,scenario:'quote:a'},null),b=new QuoteHistoryStore(store,{...shared,scenario:'quote:b'},null);
 const details={recordId:'saved_1',recipient:'张经理',channel:'微信',occurredOn:'2026-10-19',period:'day'};
 const pa=await a.read({operation:'prepareSent',details}),pb=await b.read({operation:'prepareSent',details:{...details,recipient:'李经理'}});
 await Promise.all([a.confirm({id:pa.id,details:pa.details}),b.confirm({id:pb.id,details:pb.details})]);
 assert.ok(conflicts>0);assert.equal((await a.records('saved_1')).length,2);
});
