import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const hostRequire=createRequire(new URL('../../../front/apps/core/package.json',import.meta.url));
const {Window}=await import(hostRequire.resolve('happy-dom'));
const window=new Window();
for(const key of ['window','document','HTMLElement','HTMLInputElement','Element','Node','Event','InputEvent','CompositionEvent'])globalThis[key]=key==='window'?window:window[key];
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const React=hostRequire('react'),{createRoot}=hostRequire('react-dom/client'),{act}=React;
const bundle=await build({entryPoints:['src/app/workbench-search.tsx'],bundle:true,write:false,format:'cjs',platform:'browser',external:['react','@77-zhike/app-sdk/ui'],jsx:'transform',tsconfigRaw:{compilerOptions:{jsx:'react'}}});
const module={exports:{}};
new Function('require','module','exports',bundle.outputFiles[0].text)(name=>name==='react'?React:{Icon:()=>null},module,module.exports);
const {WorkbenchSearch}=module.exports;

test('组合输入期间远端回显不覆盖浏览器草稿，提交后中文、清空和再次输入完整',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container),received=[];
 let redraw;function Page(){const [value,setValue]=React.useState(''),[tick,setTick]=React.useState(0);redraw=()=>setTick(v=>v+1);return React.createElement('div',{'data-tick':tick},React.createElement(WorkbenchSearch,{label:'搜索',value,onValueChange:next=>{received.push(next);setValue(next);}}));}
 await act(()=>root.render(React.createElement(Page)));const input=container.querySelector('input');
 const inputValue=async(value,composing)=>{await act(()=>{input.value=value;input.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:composing?'insertCompositionText':'insertText',isComposing:composing,data:value}));});};
 await act(()=>input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));
 await inputValue('bei',true);await inputValue('北京',true);
 // 浏览器已有下一段草稿，但上一帧远端值仍是“北京”；一次无关重绘不能抹掉草稿。
 input.value='北京gong';await act(()=>redraw());assert.equal(input.value,'北京gong');assert.equal(container.querySelector('input'),input);
 await inputValue('北京共绩科技',false);await act(()=>input.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'北京共绩科技'})));
 assert.equal(input.value,'北京共绩科技');assert.equal(received.at(-1),'北京共绩科技');
 await inputValue('',false);await inputValue('项目甲',false);assert.equal(input.value,'项目甲');assert.equal(received.at(-1),'项目甲');
 await act(()=>root.unmount());container.remove();
});

test('外部清除条件会清空输入，普通回显不重建焦点和选区',async()=>{
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);let set;
 function Page(){const [value,update]=React.useState('初始客户');set=update;return React.createElement(WorkbenchSearch,{label:'搜索',value,onValueChange:update});}
 await act(()=>root.render(React.createElement(Page)));let input=container.querySelector('input');input.focus();
 await act(()=>{input.value='北京';input.dispatchEvent(new window.InputEvent('input',{bubbles:true}));});input.setSelectionRange(1,1);
 await act(()=>set('北京'));assert.equal(container.querySelector('input'),input);assert.equal(input.selectionStart,1);
 await act(()=>set(''));input=container.querySelector('input');assert.equal(input.value,'');
 await act(()=>root.unmount());container.remove();
});
