import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const compiled = await build({ entryPoints: ['src/app/customer-business-cache-settings.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'private-functions', setup(plugin) {
  plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'fixture' }));
  plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
} }] });

test('客户缓存刷新事件及时结束，KV预热成功后才提示完整完成',async()=>{
 let tree=emptyTree(),release,acknowledged=false;const calls=[],errors=[];
 const state={revision:0,epoch:null,ttlDays:7,startedAt:null,finishedAt:null,customers:[{id:'a',label:'客户A'}],completedCount:0,totalCount:0};
 const guest=createGuestRuntime(modules=>{const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>modules[name],module,module.exports);return{extensions:{settings:{type:'settings',component:module.exports.CustomerBusinessCacheSettings}}};},m=>{if(m.type==='ui_patch')tree=applyTreePatch(tree,m.patch);if(m.type==='extension_error')errors.push(m);},{async invokeServerFunction(entry,args){
 calls.push(args[0]);const action=args[0].action;
 if(action==='begin'){state.epoch='epoch-a';state.revision=1;state.totalCount=1;}
 if(action==='warm'){await new Promise(r=>{release=r;});state.completedCount=1;state.revision=2;}
 if(action==='finish'){assert.equal(args[0].expectedRevision,2);state.finishedAt='2026-10-14T00:00:00Z';}
 return structuredClone(state);
 }});
 const text=n=>n?[n.props.text??n.props.label??'',...n.children.map(id=>text(tree.nodes[id]))].join(''):'';
 const button=label=>Object.values(tree.nodes).find(n=>n.type==='Button'&&text(n).includes(label));
 const until=async c=>{const deadline=Date.now()+2000;while(!c()&&Date.now()<deadline)await setTimeout(5);assert.ok(c());};
 try {guest.mount('maintenance','settings');await until(()=>button('刷新当前人员缓存')&&!button('刷新当前人员缓存').props.disabled);
 const dispatch=guest.dispatch('maintenance',button('刷新当前人员缓存').props.onClick.callbackId,[]).then(()=>{acknowledged=true;});await until(()=>release);await setTimeout(30);assert.equal(acknowledged,true);
 assert.equal(calls.some(c=>c.action==='finish'),false);release();await dispatch;await until(()=>Object.values(tree.nodes).some(n=>text(n).includes('已完成 1 位客户')));assert.deepEqual(errors,[]);
 }finally{release?.();guest.unmount('maintenance');}
});

test('正式Guest等待下一客户期间可暂停，不继续ERP读取或误报完整完成',async()=>{
 let tree=emptyTree();const calls=[],errors=[];
 const state={revision:0,epoch:null,ttlDays:7,startedAt:null,finishedAt:null,nextAllowedAt:null,customers:[{id:'a',label:'客户A'},{id:'b',label:'客户B'}],completedCount:0,totalCount:2};
 const guest=createGuestRuntime(modules=>{const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(name=>modules[name],module,module.exports);return{extensions:{settings:{type:'settings',component:module.exports.CustomerBusinessCacheSettings}}};},m=>{if(m.type==='ui_patch')tree=applyTreePatch(tree,m.patch);if(m.type==='extension_error')errors.push(m);},{async invokeServerFunction(entry,args){
 const action=args[0].action;calls.push(action);if(action==='begin'){state.epoch='epoch-a';state.revision=1;}if(action==='warm'){state.completedCount=1;state.revision=2;state.nextAllowedAt=new Date(Date.now()+60000).toISOString();}return structuredClone(state);
 }});
 const text=n=>n?[n.props.text??n.props.label??'',...n.children.map(id=>text(tree.nodes[id]))].join(''):'';
 const button=label=>Object.values(tree.nodes).find(n=>n.type==='Button'&&text(n).includes(label));
 const until=async c=>{const deadline=Date.now()+2500;while(!c()&&Date.now()<deadline)await setTimeout(5);assert.ok(c());};
 try{guest.mount('paced','settings');await until(()=>button('刷新当前人员缓存')&&!button('刷新当前人员缓存').props.disabled);
 await guest.dispatch('paced',button('刷新当前人员缓存').props.onClick.callbackId,[]);await until(()=>Object.values(tree.nodes).some(n=>text(n).includes('等待下一位客户')));
 await guest.dispatch('paced',button('本位客户完成后暂停').props.onClick.callbackId,[]);await until(()=>Object.values(tree.nodes).some(n=>text(n).includes('已暂停，已更新客户的缓存保留')));
 assert.equal(calls.filter(a=>a==='warm').length,1);assert.equal(calls.includes('finish'),false);assert.deepEqual(errors,[]);
 }finally{guest.unmount('paced');}
});
