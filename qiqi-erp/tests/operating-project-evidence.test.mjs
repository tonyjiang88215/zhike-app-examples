import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/server/operating-project-evidence.ts'],bundle:true,write:false,format:'cjs',platform:'neutral',external:['@77-zhike/app-sdk/server'],plugins:[{name:'read-ports',setup(p){p.onResolve({filter:/project-workbench\/assistant\.js$|operating-economics-cache\.js$/},a=>({path:a.path.split('/').at(-1),external:true}));}}]});
function fixture(){const calls=[],deps={
 '@77-zhike/app-sdk/server':{defineTool:v=>v},
 'assistant.js':{readAssistantProject:async input=>{calls.push(input);return {projectId:'p1',projectName:'亏损项目',stage:input.stage,stageName:'全部阶段',period:'all',audience:'internal',readAt:'2026-10-19T00:00:00Z',asOfDate:'2026-10-19',to:'2026-10-19',coverage:{stages:'ready',tasks:'ready',reports:'ready',deliverables:'ready'},sources:[{id:'project',label:'项目依据',text:'项目原文'}],totalSources:1,undatedExcluded:0};}},
 'operating-economics-cache.js':{readOperatingEconomics:async()=>({status:'ready',epoch:'e',capturedAt:'2026-10-18T00:00:00Z',expiresAt:'2026-10-25T00:00:00Z',currencyCode:'CNY',completed:1,total:1,items:[{id:'p1',code:'XM1',name:'亏损项目',customerId:null,accountId:null,income:100,cost:10,grossProfit:-5,received:0,progressRate:0.8}]})},
};const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>{assert.ok(deps[name],name);return deps[name];},m,m.exports);return {tool:{execute:m.exports.readOperatingProjectEvidence},calls};}
test('FIT-OA-001 会计归因链：经营项目概况不混入不同口径财务，finance只读同批利润报表',async()=>{
 const f=fixture();await f.tool.execute({projectId:'p1',stage:'all',period:'all',section:'overview'});assert.equal(f.calls[0].section,'execution');
 const r=await f.tool.execute({projectId:'p1',stage:'all',period:'all',section:'finance'});assert.equal(f.calls[1].section,'execution');
 assert.equal(r.sources[0].id,'research:finance');assert.ok(r.sources[0].text.includes('报表毛利-5'));assert.equal(r.totalSources,1);assert.equal(r.nextOffset,undefined);
 assert.equal(f.calls.some(c=>c.section==='finance'),false);
 await assert.rejects(f.tool.execute({projectId:'p1',stage:'all',period:'all',section:'finance',sourceIds:['contract:forged']}),/source_invalid/);
});
