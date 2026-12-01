import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const built=await build({entryPoints:['src/server/read-customer-business-action.ts'],bundle:true,write:false,format:'cjs',platform:'neutral',plugins:[{name:'customer-action-ports',setup(p){
  p.onResolve({filter:/\/(business-view|zhike-open-api|read-customer-business\.server)\.js$|^@77-zhike\/app-sdk\/server$/},a=>({path:a.path.split('/').at(-1),external:true}));
}}]});
function fixture(change=false){
  let revision=1,reads=0,verifications=0;
  const modules={
    server:{},
    'business-view.js':{readCustomerBusinessCacheScope:async()=>({identity:[revision],customerId:'c1',verify:async()=>{verifications++;}})},
    'zhike-open-api.js':{getRecord:async()=>({objectSlug:'accounts',recordId:'a1',displayLabel:'客户甲',values:{}})},
    'read-customer-business.server.js':async()=>{reads++;if(change)revision++;return{recordId:'a1',accountName:'客户甲',dataVisibility:'visible',asOfDate:'2026-10-21',contractAmount:100,receivedAmount:0,outstandingAmount:100,overdueAmount:0,invoicedAmount:0,projectCount:1,contractCount:1,currencyCode:'CNY',contracts:[],note:''};},
  };
  const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(name=>{assert.ok(modules[name],name);return modules[name];},module,module.exports);
  return{read:module.exports.readCustomerBusinessAction,state:()=>({reads,verifications})};
}
test('客户经营出口复用Link身份核验，读取期间Link变更不交旧金额',async()=>{
  const stable=fixture();const result=await stable.read({subject:{object:'accounts',recordId:'a1'}});
  assert.equal(result.status,'ready');assert.equal(result.contractAmount,100);assert.deepEqual(stable.state(),{reads:1,verifications:2});
  const changed=fixture(true);await assert.rejects(changed.read({subject:{object:'accounts',recordId:'a1'}}),/customer_scope_changed/);
  assert.equal(changed.state().reads,1);
});
