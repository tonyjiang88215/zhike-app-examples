import test from 'node:test';
import assert from 'node:assert/strict';
import {deleteContactPair} from '../src/server/contact-delete-flow.ts';
function fixture() {
  const state={source:false,target:true,writes:0};
  const ports={sourceExists:async()=>state.source,targetExists:async()=>state.target,deleteTarget:async()=>{state.writes++;state.target=false;}};
  return {state,ports};
}
test('删除配对目标并回读，重复通知不重复删除',async()=>{
  const f=fixture();assert.deepEqual(await deleteContactPair(f.ports),{deleted:true});
  assert.deepEqual(await deleteContactPair(f.ports),{deleted:false});assert.equal(f.state.writes,1);
});
test('源记录仍存在时不执行迟到删除',async()=>{
  const f=fixture();f.state.source=true;assert.deepEqual(await deleteContactPair(f.ports),{ignored:'source_still_exists'});assert.equal(f.state.writes,0);
});
test('读取、权限或删除故障不能当作删除成功',async()=>{
  for(const operation of ['sourceExists','targetExists','deleteTarget']) {
    const f=fixture();f.ports[operation]=async()=>{throw new Error('unavailable');};
    await assert.rejects(deleteContactPair(f.ports),/unavailable/);assert.equal(f.state.target,true);
  }
});
test('删除响应成功但对象仍存在必须失败',async()=>{
  const f=fixture();f.ports.deleteTarget=async()=>{};await assert.rejects(deleteContactPair(f.ports),/readback_failed/);
});
