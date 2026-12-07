import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { routeOpenApi } from './helpers/runtime-sdk.mjs';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { gqlListResult, v1Ok } from './helpers/graphql-mock.mjs';
const built = await build({entryPoints:['src/server/contact.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const { syncContact } = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('编译后的 syncContact 无客户字段也完成主档创建，不查询客户集合', async () => {
  let contact = null;
  let saved = null;
  globalThis.qiqiRuntimeTest = {
    createLinkSet: async input => { assert.equal(input.key, 'qiqi-contacts'); return {id:'contacts'}; },
    createLink: async (setId, pair) => saved = {id:'link',revision:1,setId,...pair},
    listLinkSets: async () => ({nextCursor:null,items:[{id:'members',ownerKind:'app',ownerRefId:'current-app',status:'active',localType:{kind:'member'},externalType:'User',externalTenantId:'tenant1',environmentKey:ERP_ENVIRONMENT_KEY,externalSystemKey:'qiqi-erp',key:'qiqi-personnel'}]}),
    lookupLink: async (setId) => {
      if (setId === 'members') return {setId,localId:'owner1',externalId:'erp-owner'};
      if (saved) return saved;
      throw {status:404,code:'not_found'};
    },
  };
  globalThis.fetch = async (url, init) => {
    const platform = await routeOpenApi(url, init); if (platform) return platform;
    if (String(url).includes('/records/')) return Response.json({values:{name:'独立联系人',owner_id:'owner1'}});
    if (String(url).includes('/idps/userinfo')) return Response.json({tenant_id:'tenant1',tenant_name:'test'});
    const request = JSON.parse(init.body);
    if (String(url).endsWith('/erx/api/v1/objects/PublicContact')) {
      assert.equal(init.method, 'POST');
      assert.equal(request.saveAsDraft, false);
      contact = {id:'person1',...request.data};
      return v1Ok({id:contact.id});
    }
    assert.ok(String(url).endsWith('/erx/api/v1/graphql'));
    return v1Ok(gqlListResult(contact?[contact]:[]));
  };
  const result = await syncContact('local1','create','invocation1');
  assert.equal(result.erpId,'person1');
  assert.equal(saved.externalId,'person1');
  assert.equal(Object.hasOwn(contact, 'email'), false);
  assert.deepEqual(result.relationIds,[]);
});
