import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundled = await build({
  entryPoints: ['src/app/customer-business-query.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{ name: 'ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/client$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /read-customer-business\.server$/ }, () => ({ path: 'business', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'sdk'
      ? 'export const getCurrentUser = () => globalThis.customerBusinessQueryTest.user;'
      : 'export default input => globalThis.customerBusinessQueryTest.read(input);' }));
  } }],
});
const { readCustomerBusinessSnapshot, invalidateCustomerBusinessMemory } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

test('经营快照合并同成员请求、隔离不同成员，并让强制刷新贯穿服务端', async () => {
  let reads = 0;
  const inputs = [];
  globalThis.customerBusinessQueryTest = {
    user: { workspaceMemberId: 'member-1' },
    read: async input => {
      inputs.push(input);
      return { recordId: input.recordId, reads: ++reads };
    },
  };
  try {
    const [first, concurrent] = await Promise.all([
      readCustomerBusinessSnapshot({ object: 'accounts', recordId: 'account-query-test' }),
      readCustomerBusinessSnapshot({ object: 'accounts', recordId: 'account-query-test' }),
    ]);
    assert.equal(first, concurrent);
    assert.equal(reads, 1);

    const cached = await readCustomerBusinessSnapshot({ object: 'accounts', recordId: 'account-query-test' });
    assert.equal(cached, first);
    assert.equal(reads, 1);

    globalThis.customerBusinessQueryTest.user = { workspaceMemberId: 'member-2' };
    const otherUser = await readCustomerBusinessSnapshot({ object: 'accounts', recordId: 'account-query-test' });
    assert.equal(otherUser.reads, 2);

    const refreshed = await readCustomerBusinessSnapshot({
      object: 'accounts', recordId: 'account-query-test', forceRefresh: true,
    });
    assert.equal(refreshed.reads, 3);
    assert.equal(inputs.at(-1).forceRefresh, true);
  } finally {
    delete globalThis.customerBusinessQueryTest;
  }
});


test('完整快照在摘要和明细间复用，强刷同时废弃两种旧缓存',async()=>{
 invalidateCustomerBusinessMemory();let reads=0;const inputs=[];
 globalThis.customerBusinessQueryTest={user:{workspaceMemberId:'member-full'},read:async input=>{inputs.push(input);return{recordId:input.recordId,financialSnapshot:{version:++reads}};}};
 try{
  const s=await readCustomerBusinessSnapshot({object:'accounts',recordId:'full-a'});
  const d=await readCustomerBusinessSnapshot({object:'accounts',recordId:'full-a',includeFinancial:true});assert.equal(d,s);assert.equal(reads,1);
  await readCustomerBusinessSnapshot({object:'accounts',recordId:'full-a',includeFinancial:true,forceRefresh:true});
  const current=await readCustomerBusinessSnapshot({object:'accounts',recordId:'full-a'});assert.equal(current.financialSnapshot.version,2);assert.equal(reads,2);assert.equal(inputs.at(-1).forceRefresh,true);
 }finally{invalidateCustomerBusinessMemory();delete globalThis.customerBusinessQueryTest;}
});


test('并发完整快照跨入口合并；强刷后迟到的旧摘要不能恢复旧缓存',async()=>{
 invalidateCustomerBusinessMemory();let release,reads=0;
 globalThis.customerBusinessQueryTest={user:{workspaceMemberId:'member-race'},read:async input=>{reads++;if(reads===1)return new Promise(r=>{release=r;});return{recordId:input.recordId,financialSnapshot:{version:2}};}};
 try{
  const old=readCustomerBusinessSnapshot({object:'accounts',recordId:'race-a'});
  await readCustomerBusinessSnapshot({object:'accounts',recordId:'race-a',includeFinancial:true,forceRefresh:true});release({recordId:'race-a',financialSnapshot:{version:1}});await old;
  const current=await readCustomerBusinessSnapshot({object:'accounts',recordId:'race-a'});assert.equal(current.financialSnapshot.version,2);assert.equal(reads,2);
 }finally{invalidateCustomerBusinessMemory();delete globalThis.customerBusinessQueryTest;}
});
