import { createClientApp } from 'quote-client';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';

// 开发夹具：真实 Guest 与 App 在 Worker 内运行，不模拟安装权限或 Record 成功。
const guest = createGuestRuntime(createClientApp, message => {
  if (message.type === 'ui_patch') postMessage(message);
});
self.addEventListener('message', async ({ data }) => {
  try {
    if (data.type === 'mount') guest.mount('quote-preview', 'quotation');
    else if (data.type === 'dispatch') {
      const value = await guest.dispatch('quote-preview', data.callbackId, data.args, String(data.id));
      postMessage({ type: 'result', id: data.id, value });
    }
  } catch (error) { postMessage({ type: 'failure', id: data.id, message: error instanceof Error ? error.message : '预览失败' }); }
});
