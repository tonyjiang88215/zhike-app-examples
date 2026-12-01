import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { NativeDOMAdapter, NativeDOMElement } from '../../../front/apps/core/src/modules/integration/apps/extensions/components/NativeDOMAdapter';

// 仅组装预览桥；DOM、ShadowRoot 和输入事件复用宿主实际实现，不复制修改 SDK。
const worker = new Worker('./worker.js', { type: 'module' });
let sequence = 0;
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
function dispatch(callbackId: string, args: unknown[]) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ type: 'dispatch', id, callbackId, args });
  });
}
worker.addEventListener('message', ({ data }) => {
  if (data.type === 'result' || data.type === 'failure') {
    const callback = pending.get(data.id); pending.delete(data.id);
    if (data.type === 'failure') callback?.reject(new Error(data.message)); else callback?.resolve(data.value);
  }
});
function Preview() {
  const [tree, setTree] = useState(emptyTree), [fault, setFault] = useState('');
  useEffect(() => {
    const receive = ({ data }: MessageEvent) => {
      if (data.type === 'ui_patch') setTree(previous => applyTreePatch(previous, data.patch));
      if (data.type === 'failure') setFault(data.message);
    };
    const failure = (event: ErrorEvent) => setFault(event.message);
    worker.addEventListener('message', receive); worker.addEventListener('error', failure);
    worker.postMessage({ type: 'mount' });
    return () => { worker.removeEventListener('message', receive); worker.removeEventListener('error', failure); };
  }, []);
  function render(id: string): React.ReactNode {
    const node = tree.nodes[id];
    if (node.type === 'TextValue') return node.props.text;
    const props = { node, view: { dispatch }, children: node.children.map(render) };
    if (node.type === 'NativeDOM') return <NativeDOMAdapter key={id} {...props} />;
    return <NativeDOMElement key={id} {...props} />;
  }
  const needsProductHost = Object.values(tree.nodes).some(node => ['Form', 'FilterSelect', 'SearchInput'].includes(node.type));
  if (needsProductHost) return <main style={{ padding: 32 }}><h1>SDK 表单验证</h1><p>输入控件由产品宿主管理，请进入已安装的报价 App 检查交互。</p><p>此离线桥不模拟表单、安装权限或保存结果。</p><a href="http://localhost:3001/web/apps/01M4MHBEQTKR6XJBQ60F07C6K3/quotation">打开本地报价搭档</a></main>;
  return <>{fault ? <p role="alert">{fault}</p> : tree.roots.length ? tree.roots.map(render) : <p>正在载入报价工作台…</p>}</>;
}
createRoot(document.getElementById('preview')!).render(<Preview />);
