import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createGuestRuntime} from '../../../integration-app-runtime/src/client-ui/guest.js';
import {applyTreePatch,emptyTree} from '../../../integration-app-runtime/src/client-ui/index.js';

const built=await build({stdin:{contents:`import React,{useState} from 'react';import {NativeDOM} from '@77-zhike/app-sdk/ui';import {EntityPreview,Hint} from './src/app/workbench-ui';import {Button} from './src/app/native-ui';import {ProjectAIReferences} from './src/app/pages/project-workbench/ProjectAIReferences';const sourceValue={project:{stages:{status:'ready',data:[{id:'s1',name:'设计',plannedStart:null,plannedFinish:null}]}},tasks:{status:'ready',data:[]},reports:{status:'ready',data:[]},deliverables:{status:'ready',data:[]}};export function Page(){const [count,setCount]=useState(0);return <><NativeDOM label="摘要交互"><EntityPreview title="项目甲" rows={[["负责人","甲"],["金额",null]]} action={()=>setCount(n=>n+1)} actionLabel="打开项目详情"><Button variant="link" onClick={()=>setCount(n=>n+1)}>项目甲</Button></EntityPreview><Hint label="金额口径">毛利直接读取报表。</Hint><p>打开次数{count}</p></NativeDOM><ProjectAIReferences value={sourceValue as any} canSend={true} choose={async()=>{}}/></>}`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'cjs',platform:'browser',target:'es2016',external:['react','@77-zhike/app-sdk/*'],plugins:[{name:'css',setup(p){p.onResolve({filter:/\.css\?inline$/},a=>({path:resolve(a.resolveDir,a.path.slice(0,-7)),namespace:'css'}));p.onLoad({filter:/.*/,namespace:'css'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));}}],jsx:'transform',tsconfigRaw:{compilerOptions:{jsx:'react'}}});
async function fixture(){
 let tree=emptyTree();const errors=[];
 const guest=createGuestRuntime(modules=>{const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(n=>modules[n],m,m.exports);return{extensions:{page:{type:'page',name:'交互验证',order:1,variant:'full',showHeader:false,Page:m.exports.Page}}};},message=>{if(message.type==='ui_patch')tree=applyTreePatch(tree,message.patch);if(message.type==='extension_error')errors.push(message);});
 const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));assert.deepEqual(errors,[]);};
 const nodes=()=>Object.values(tree.nodes),text=n=>n?[n.props.text??'',...n.children.map(id=>text(tree.nodes[id]))].join(''):'';
 const button=label=>{const node=nodes().find(n=>n.type==='button'&&(n.props['aria-label']===label||text(n)===label));assert.ok(node,label);return node;};
 const dispatch=async(n,event,args=[])=>{await guest.dispatch('view',n.props[event].callbackId,args);await settle();};
 guest.mount('view','page',{params:{}});await settle();return{guest,nodes,text,button,dispatch};
}
test('摘要固定和Esc关闭不截获主动作，详情保持独立且仅执行一次',async()=>{
 const f=await fixture();try{
  await f.dispatch(f.button('查看项目甲摘要'),'onClick');assert.equal(f.button('查看项目甲摘要').props['aria-expanded'],true);
  const root=f.nodes().find(n=>n.type==='span'&&n.props.className?.startsWith('wb-preview')&&n.props.onKeyDown);
  await f.dispatch(root,'onKeyDown',[{key:'Escape'}]);assert.equal(f.button('查看项目甲摘要').props['aria-expanded'],false);
  assert.ok(f.nodes().find(n=>n.props.className?.includes('wb-preview is-dismissed')));
  await f.dispatch(f.button('查看项目甲摘要'),'onClick');await f.dispatch(f.button('打开项目详情'),'onClick');
  assert.ok(f.nodes().some(n=>n.type==='p'&&f.text(n)==='打开次数1'));
 }finally{f.guest.unmount('view');}
});
test('Tooltip焦点重绘保持点击回调，点按及Esc可恢复，主内容不被改写',async()=>{
 const f=await fixture();try{
  const trigger=f.button('金额口径');await f.dispatch(trigger,'onClick');await f.dispatch(f.button('金额口径'),'onKeyDown',[{key:'Escape'}]);
  const old=f.button('金额口径');await f.dispatch(old,'onFocus');await f.dispatch(old,'onClick');
  assert.equal(f.button('金额口径').props['aria-expanded'],true);
  assert.ok(f.nodes().some(n=>n.props.role==='tooltip'&&f.text(n)==='毛利直接读取报表。'));
  assert.ok(f.nodes().some(n=>n.type==='p'&&f.text(n)==='打开次数0'));
 }finally{f.guest.unmount('view');}
});


test('资料筛选重绘后在途Esc仍关闭资料选择，不发送消息或更改引用',async()=>{
 const f=await fixture();try{
  const root=f.nodes().find(n=>n.props.className==='pw-ai-reference-picker');assert.ok(root);
  await f.dispatch(f.button('添加资料'),'onClick');
  const search=f.nodes().find(n=>n.type==='input'&&n.props.role==='searchbox');assert.ok(search);
  await f.dispatch(search, 'onInput', [{currentTarget:{value:'设计'}}]);
  await f.dispatch(root,'onKeyDown',[{key:'Escape'}]);
  assert.equal(f.nodes().some(n=>n.props['aria-label']==='项目资料候选'),false);
  assert.ok(f.button('添加资料'));
 }finally{f.guest.unmount('view');}
});
