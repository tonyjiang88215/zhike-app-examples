import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { routeOpenApi } from './helpers/runtime-sdk.mjs';
const built = await build({entryPoints:['src/server/idempotency.ts'],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')}});
const {writeKey, invocationLinks} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
test('重试复用执行 ID；不同执行、操作、记录必须分开且不超过 Header 长度', async () => {
 const first = await writeKey('invocation-1','create','record-1');
 assert.equal(first, await writeKey('invocation-1','create','record-1'));
 for(const args of [['invocation-2','create','record-1'],['invocation-1','update','record-1'],['invocation-1','create','record-2']]) assert.notEqual(first, await writeKey(...args));
 assert.match(first,/^invocation:[a-f0-9]{64}$/);
 await assert.rejects(writeKey('','create'), /invocation_id_required/);
});
test('批次中 Link 重试保持 Key，不同对象分开，集合与 Link 分开', async () => {
 const calls=[];
 globalThis.qiqiRuntimeTest={createLinkSet:async(...args)=>{calls.push(args);return{id:'set1'};},createLink:async(...args)=>{calls.push(args);return{};}};
 globalThis.fetch=async(url,init={})=>{const response=await routeOpenApi(url,init);if(response)return response;throw new Error('unexpected_request');};
 const links=invocationLinks('invocation-1');
 await links.createLinkSet({key:'customers',externalTenantId:'tenant',externalType:'Customer'});
 await links.createLink('set1',{localId:'r1',externalId:'e1'});
 await links.createLink('set1',{localId:'r1',externalId:'e1'});
 await links.createLink('set1',{localId:'r2',externalId:'e2'});
 assert.equal(calls[1][2].idempotencyKey,calls[2][2].idempotencyKey);
 assert.notEqual(calls[1][2].idempotencyKey,calls[3][2].idempotencyKey);
 assert.notEqual(calls[0][1].idempotencyKey,calls[1][2].idempotencyKey);
});
