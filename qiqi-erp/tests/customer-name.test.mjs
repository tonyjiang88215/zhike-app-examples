import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {routeOpenApi} from './helpers/runtime-sdk.mjs';
import {ZHIKE_OPEN_API_BASE} from '../src/server/platform-endpoints.ts';
import {gqlListResult,v1Ok} from './helpers/graphql-mock.mjs';

const built=await build({entryPoints:['src/server/customer-name.ts'],bundle:true,write:false,format:'esm',platform:'node',
  alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {syncCustomerName,reverseCustomerName}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const handlerBuilt=await build({entryPoints:['src/app/webhooks/qiqi-customer.webhook.ts'],bundle:true,write:false,format:'esm',platform:'node',
  alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {handleQiqiCustomer:handler}=await import('data:text/javascript;base64,'+Buffer.from(handlerBuilt.outputFiles[0].text).toString('base64'));

function fixture({linked=true,localName='智客名称',erpName='企企名称'}={}) {
  const state={linked,localName,erpName,erpWrites:0,localWrites:0,store:new Map()};
  globalThis.qiqiRuntimeTest={
    get:async key=>state.store.get(key)??null,
    set:async(key,value)=>state.store.set(key,value),
    delete:async key=>state.store.delete(key),
    createLinkSet:async()=>({id:'customers'}),
    lookupLink:async()=>{
      if(!state.linked)throw{status:404,code:'not_found'};
      return {id:'link1',setId:'customers',localId:'local1',externalId:'erp1'};
    },
  };
  globalThis.fetch=async(url,init={})=>{
    const platform=await routeOpenApi(url,init);if(platform)return platform;
    if(String(url).endsWith('/self'))return Response.json({workspaceId:'tenant1',clientId:'own-client'});
    if(String(url).includes('/idps/userinfo'))return Response.json({tenant_id:'tenant1',tenant_name:'test'});
    if(String(url).includes('/erx/api/v1/graphql')) {
      return v1Ok(gqlListResult([{id:'erp1',name:state.erpName}]));
    }
    if(String(url).endsWith('/erx/api/v1/objects/Customer/erp1')) {
      assert.equal(init.method,'PATCH');
      const request=JSON.parse(init.body);
      assert.deepEqual(request.data,{name:state.localName});
      state.erpWrites++;state.erpName=state.localName;
      return v1Ok({id:'erp1'});
    }
    assert.equal(String(url),`${ZHIKE_OPEN_API_BASE}/objects/accounts/records/local1`);
    if(init.method==='PATCH') {
      assert.match(init.headers['Idempotency-Key'],/^invocation:[a-f0-9]{64}$/);
      state.localWrites++;state.localName=JSON.parse(init.body).values.name;
    }
    return Response.json({recordId:'local1',values:{name:state.localName}});
  };
  return state;
}

test('智客客户名称按既有 Link 更新 ERP 并回读，相同值不写',async()=>{
  const state=fixture();
  assert.deepEqual(await syncCustomerName('local1','invocation-1'),{changed:true});
  assert.equal(state.erpName,'智客名称');assert.equal(state.erpWrites,1);
  assert.deepEqual(await syncCustomerName('local1','invocation-2'),{changed:false});
  assert.equal(state.erpWrites,1);
});

test('ERP 客户名称按既有 Link 更新智客并回读，相同值不写',async()=>{
  const state=fixture();
  assert.deepEqual(await reverseCustomerName('erp1','tenant1','invocation-1'),{changed:true});
  assert.equal(state.localName,'企企名称');assert.equal(state.localWrites,1);
  assert.deepEqual(await reverseCustomerName('erp1','tenant1','invocation-2'),{changed:false});
  assert.equal(state.localWrites,1);
});

test('任一方向缺少 Link 都不按名称猜测或创建',async()=>{
  const state=fixture({linked:false});
  assert.deepEqual(await syncCustomerName('local1','invocation-1'),{ignored:'unmapped_customer'});
  assert.deepEqual(await reverseCustomerName('erp1','tenant1','invocation-2'),{ignored:'unmapped_customer'});
  assert.equal(state.erpWrites,0);assert.equal(state.localWrites,0);
});

test('完整 Handler 分派智客和 ERP 名称更新，并由同值检查收敛回流',async()=>{
  const state=fixture();
  state.store.set('webhook:w1',JSON.stringify({secret:'zhike-secret'}));
  const localBody=JSON.stringify({webhookId:'w1',events:[{eventType:'record.updated',
    id:{workspaceId:'tenant1',objectSlug:'accounts',recordId:'local1',fieldSlug:'name'},actor:{type:'user',id:'member1'}}]});
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('zhike-secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const localSignature='v1='+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(localBody))).toString('hex');
  const localRequest=new Request('https://test.invalid/hook',{method:'POST',headers:{'x-zhike-webhook-id':'w1',
    'x-zhike-signature':localSignature,'idempotency-key':'delivery-1'},body:localBody});
  assert.equal((await handler(localRequest,{invocationId:'invocation-1',attemptId:'attempt-1'})).status,200);
  assert.equal(state.erpName,'智客名称');assert.equal(state.erpWrites,1);

  const subscription={tenant:'tenant1',callbackUrl:'https://test.invalid/hook',verifyToken:'erp-secret'};
  state.store.set('qiqi:customer-subscription:v1',JSON.stringify(subscription));
  state.erpName='企企改名';
  const erpBody=JSON.stringify({tenantId:'tenant1',objectName:'Customer',objectId:'erp1',operation:'update'});
  const digest=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(subscription.callbackUrl
    +JSON.stringify({'Tenant-Id':'tenant1'})+erpBody+subscription.verifyToken));
  const erpRequest=new Request(subscription.callbackUrl,{method:'POST',headers:{'Tenant-Id':'tenant1',
    signature:Buffer.from(digest).toString('hex')},body:erpBody});
  assert.equal((await handler(erpRequest,{invocationId:'invocation-2',attemptId:'attempt-2'})).status,200);
  assert.equal(state.localName,'企企改名');assert.equal(state.localWrites,1);
});
