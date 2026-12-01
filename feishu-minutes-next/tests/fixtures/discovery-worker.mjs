import { parentPort, workerData } from 'node:worker_threads';

const outstanding = new Map();
let sequence = 0;
parentPort.on('message', ({ id, value, error }) => {
  const pending = outstanding.get(id);
  if (!pending) return;
  outstanding.delete(id);
  if (error) pending.reject(new Error(error));
  else pending.resolve(value);
});

function capability(method, ...args) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    outstanding.set(id, { resolve, reject });
    parentPort.postMessage({ type: 'capability', id, method, args });
  });
}

globalThis.__feishuNewDiscovery = {
  kv: Object.fromEntries(['get', 'set', 'delete', 'setIfAbsent'].map(method =>
    [method, (...args) => capability(`kv.${method}`, ...args)])),
  list: (...args) => capability('list', ...args),
  async request(...args) {
    const { scanRef, response } = await capability('request', ...args);
    return { scanRef, response: new Response(response.body, response) };
  },
  recheck: (...args) => capability('recheck', ...args),
  setting: (...args) => capability('setting', ...args),
};
globalThis.fetch = async (url, init) => {
  const multipart = init?.body instanceof FormData
    ? await Promise.all([...init.body].map(async ([name, value]) => [name, typeof value === 'string' ? value : { name: value.name, type: value.type, bytes: await value.arrayBuffer() }])) : undefined;
  const response = await capability('fetch', url, { ...init, body: multipart ? undefined : init?.body, multipart, signal: undefined });
  return new Response(response.body, response);
};
Date.now = () => workerData.now;

try {
  const { dispatchServerInvocation } = await import(workerData.bundleUrl);
  const result = await dispatchServerInvocation(workerData.invocation);
  parentPort.postMessage({ type: 'finished', result });
} catch (error) {
  parentPort.postMessage({ type: 'failed', error: error.message });
}
