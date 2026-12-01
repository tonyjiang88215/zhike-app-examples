import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const compiled=await build({entryPoints:['src/server/customer-operations/commercial.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/customer-operations-sdk.mjs')}});
const {readCommercial}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const original=globalThis.fetch;afterEach(()=>{globalThis.fetch=original;});
const slug='quotes_'+'a'.repeat(32);
const fields=['name','quote_member_id','quote_state','quote_total_cents','quote_currency','quote_saved_at','quote_valid_until','quote_opportunity_id','quote_source_id'];
const schema=(objectSlug,batch=false)=>({object:{objectSlug,origin:objectSlug==='opportunities'?'system':'custom'},fields:objectSlug==='opportunities'?[{fieldSlug:'stage',options:[{value:'qualified',label:'需求确认'}]}]:fields.map(fieldSlug=>({fieldSlug,recordReadable:true,valueType:'text',recordFilterOperators:batch?['eq','in']:['eq']}))});
const opportunity=(id,account)=>({objectSlug:'opportunities',recordId:id,displayLabel:id,values:{id,account_id:account,stage:'qualified',amount:55000,close_date:'2026-11-27',description:'范围待共同确认', requirement_summary:'已有需求原文', decision_process:'采购流程待核实',lifecycle_status:id==='o1'?'open':id==='o2'?'won':'invalid'}});
const quote=(id,opp,member='m1',state='ready')=>({objectSlug:slug,recordId:id,displayLabel:id,values:{name:id,quote_member_id:member,quote_opportunity_id:opp,quote_state:state,quote_total_cents:'5500000',quote_currency:'CNY',quote_saved_at:'2026-10-11T01:00:00Z',quote_valid_until:'2026-11-11',quote_source_id:''}});
function fixture(options={}) {
 const calls=[];globalThis.fetch=async(url,init={})=>{
 const path=new URL(url).pathname,body=init.body?JSON.parse(init.body):null;calls.push({path,body});
 if(path.endsWith('/objects'))return Response.json({items:[{objectSlug:slug,origin:'custom'},...(options.ambiguous?[{objectSlug:'quotes_'+'b'.repeat(32),origin:'custom'}]:[])]});
 if(path.endsWith('/objects/opportunities'))return Response.json(schema('opportunities'));
 if(path.endsWith('/objects/'+slug)||path.endsWith('/objects/quotes_'+'b'.repeat(32)))return Response.json(schema(path.split('/').at(-1),options.batch));
 if(path.endsWith('/opportunities/records/query'))return Response.json({items:[opportunity('o1','a1'),opportunity('o2','a2'),opportunity('outside','a3')],nextCursor:null});
 if(path.endsWith('/'+slug+'/records/query')) {
 assert.deepEqual(body.filter.$and.find(f=>f.field==='quote_member_id'),{field:'quote_member_id',operator:'eq',value:'m1'});
 if(options.denied)return Response.json({code:'insufficient_scope'},{status:403});
 const opp=body.filter.$and.find(f=>f.field==='quote_opportunity_id').value;
 if(Array.isArray(opp))return Response.json({items:opp.map(id=>quote('q-'+id,options.wrongOpportunity?'outside':id,options.wrongMember?'m2':'m1')),nextCursor:null});
 return Response.json({items:[quote(opp==='o1'?'q1':'q2',options.wrongOpportunity?'outside':opp,options.wrongMember?'m2':'m1',opp==='o1'?'ready':'pending')],nextCursor:null}); }
 throw Error('unexpected '+path);
 };return calls;
}
test('客户商机与可信成员报价，金额分保持精确且保存状态不当成交',async()=>{
 const calls=fixture(),result=await readCommercial(['a1','a2']);assert.equal(result.opportunityStatus,'ready');assert.equal(result.quoteStatus,'ready');
 assert.deepEqual(result.byCustomer.get('a1').map(o=>o.id),['o1']);assert.equal(result.byCustomer.get('a1')[0].stage,'需求确认');assert.equal(result.byCustomer.get('a1')[0].businessContext.requirement,'已有需求原文');assert.equal(result.byCustomer.get('a1')[0].businessContext.decisionProcess,'采购流程待核实');
 assert.equal(result.byCustomer.get('a1')[0].quotes[0].totalCents,'5500000');assert.equal(result.byCustomer.get('a2')[0].quotes[0].state,'pending');
 assert.equal(calls.some(c=>c.path.includes('/files')),false);
});
test('报价跨成员或错误商机拒绝整个来源，商机保留',async()=>{
 for(const options of [{wrongMember:true},{wrongOpportunity:true}]) {fixture(options);const result=await readCommercial(['a1','a2']);assert.equal(result.quoteStatus,'unavailable');assert.equal(result.byCustomer.get('a1')[0].quotes.length,0);assert.equal(result.opportunityStatus,'ready');}
});
test('报价403保留商机，目录歧义不接管也不查询报价',async()=>{
 fixture({denied:true});assert.equal((await readCommercial(['a1','a2'])).quoteStatus,'denied');
 const calls=fixture({ambiguous:true});assert.equal((await readCommercial(['a1','a2'])).quoteStatus,'unavailable');assert.equal(calls.some(c=>c.path.includes(slug+'/records')),false);
});

test('有in能力时一次批量读取已校验商机报价，保持成员与商机双重校验',async()=>{
 const calls=fixture({batch:true}),result=await readCommercial(['a1','a2']);
 const reads=calls.filter(c=>c.path.includes(slug+'/records/query'));
 assert.equal(reads.length,1);assert.deepEqual(reads[0].body.filter.$and[1],{field:'quote_opportunity_id',operator:'in',value:['o1','o2']});
 assert.equal(result.quoteStatus,'ready');assert.equal(result.byCustomer.get('a2')[0].quotes[0].id,'q-o2');
 fixture({batch:true,wrongOpportunity:true});assert.equal((await readCommercial(['a1','a2'])).quoteStatus,'unavailable');
});
test('首页商业摘要不发现报价对象，不查询报价记录',async()=>{
 const calls=fixture(),result=await readCommercial(['a1','a2'],{quotes:false});
 assert.equal(result.opportunityStatus,'ready');assert.equal(calls.some(c=>c.path.endsWith('/objects')),false);
 assert.equal(calls.some(c=>c.path.includes(slug)),false);
});

test('选客商机Query等待时阶段目录与候选配置已开始读取，不追加串行往返', async () => {
 const calls = fixture(); const fetch = globalThis.fetch; let release;
 globalThis.operatingTest = { getSetting: async () => ({ value: null }) };
 globalThis.fetch = async (url, init) => { if (new URL(url).pathname.endsWith('/opportunities/records/query')) await new Promise(resolve => { release = resolve; }); return fetch(url, init); };
 const pending = readCommercial(['a1'], { quotes: false });
 for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
 try { assert.ok(calls.some(c => c.path.endsWith('/objects/opportunities'))); } finally { release(); await pending; delete globalThis.operatingTest; }
});

test('商机生命周期只读取公开枚举，不从自定义阶段猜测', async () => { fixture(); const result = await readCommercial(['a1','a2'], { quotes: false }); assert.equal(result.byCustomer.get('a1')[0].lifecycle, 'open'); assert.equal(result.byCustomer.get('a2')[0].lifecycle, 'won'); });
