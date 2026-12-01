import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const code=await build({entryPoints:['src/server/semantic-review.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {reviewSemantics}=await import(`data:text/javascript;base64,${Buffer.from(code.outputFiles[0].contents).toString('base64')}`);
const state={sources:[{id:'s',kind:'customer',title:'客户需求',text:'预算暂估50万元，待确认。'}]};
const review={checks:[{evidence:[{sourceId:'s',quote:state.sources[0].text}]}],decisions:[]};
const result=choice=>({request_id:'decision-test',probability_kind:'estimated_uncalibrated',answers:{support:{type:'choice',choice}}});
test('一次调用公共接口，使用当前已核对的来源，不新增配置或自行调模型',async()=>{
 const calls=[];await reviewSemantics(state,[{title:'方案',content:'预算仍待确认。'}],review,{request:async(...args)=>{calls.push(args);return result('supported');}});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'/systemone');assert.equal(calls[0][2].state.evidence[0].text,state.sources[0].text);
});
test('改写确定程度、资料不足或依赖失败不能默认通过',async()=>{
 for(const response of [result('changed'),result('insufficient'),{answers:{}}])await assert.rejects(reviewSemantics(state,[{title:'方案',content:'预算已确认50万元。'}],review,{request:async()=>response}));
 await assert.rejects(reviewSemantics(state,[{title:'方案',content:'预算已确认。'}],review,{request:async()=>{throw Error('unavailable');}}));
});
test('接口超限时拒绝，不截断依据或拆成多次付费调用',async()=>{
 let calls=0;await assert.rejects(reviewSemantics(state,[{title:'方案',content:'很'.repeat(12000)}],review,{request:async()=>{calls++;return result('supported');}}));assert.equal(calls,0);
});
