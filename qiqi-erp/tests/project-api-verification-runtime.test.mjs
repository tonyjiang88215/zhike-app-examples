import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout} from 'node:timers/promises';
import {createGuestRuntime} from '../../../integration-app-runtime/src/client-ui/guest.js';
import {applyTreePatch,emptyTree} from '../../../integration-app-runtime/src/client-ui/index.js';
const require=createRequire(new URL('../package.json',import.meta.url));const {build}=require('esbuild');
const compiled=await build({entryPoints:[new URL('../src/app/project-api-verification.tsx',import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'browser',external:['react','@77-zhike/app-sdk/*'],jsx:'transform',tsconfigRaw:{compilerOptions:{jsx:'react'}},plugins:[{name:'server',setup(p){p.onResolve({filter:/\.server$/},()=>({path:'verify',namespace:'fixture'}));p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:"import {invokeServerFunction} from '@77-zhike/app-sdk/runtime'; export default (...args)=>invokeServerFunction('verify',args);"}));}}]});
test('验证表单在真实受控运行时中可输入并调用，只读结果可展示',async()=>{
 let tree=emptyTree();const errors=[],calls=[];
 const guest=createGuestRuntime(modules=>{const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>modules[name],m,m.exports);return {extensions:{verify:{type:'settings',component:m.exports.ProjectApiVerification}}};},m=>{if(m.type==='ui_patch'){try{tree=applyTreePatch(tree,m.patch);}catch(e){errors.push(e.message);}}if(m.type==='extension_error')errors.push(m);},{async invokeServerFunction(entry,args){calls.push({entry,args});return {readAt:'2026-10-18',project:{id:'p1'},report:{rows:[['XM001',42]]}};}});
 const until=async f=>{const end=Date.now()+1500;while(!f()&&Date.now()<end)await setTimeout(10);assert.ok(f(),JSON.stringify(errors));};
 const byLabel=label=>Object.values(tree.nodes).find(n=>n.props.label===label);
 try{guest.mount('verify','verify');await until(()=>byLabel('项目 ID 或编码（逗号分隔，最多20个）'));
 await guest.dispatch('verify',byLabel('项目 ID 或编码（逗号分隔，最多20个）').props.onValueChange.callbackId,['p1， p2']);
 await guest.dispatch('verify',byLabel('报表方案 ID').props.onValueChange.callbackId,['r1']);
 await until(()=>Object.values(tree.nodes).some(n=>n.type==='Button'&&!n.props.disabled));
 const b=Object.values(tree.nodes).find(n=>n.type==='Button');await guest.dispatch('verify',b.props.onClick.callbackId,[]);
 await until(()=>Object.values(tree.nodes).some(n=>n.type==='Json'));
 assert.deepEqual(calls,[{entry:'verify',args:[{projectIds:['p1','p2'],reportDefinitionId:'r1',reportCriteriaJson:''}]}]);assert.deepEqual(errors,[]);
 }finally{guest.unmount('verify');}
});
