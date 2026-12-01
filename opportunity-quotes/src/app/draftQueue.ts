import type { QuoteDraft } from '../domain/draft.js';
type Payload = Omit<QuoteDraft, 'schemaVersion' | 'updatedAt' | 'revision' | 'revisionReceipt'>;
/** 单页面请求顺序固定；写入期间只保留最新待写版本，不承诺多标签 CAS。 */
export function createDraftQueue(write: (payload: Payload) => Promise<QuoteDraft>) {
  type Entry = { payload: Payload; resolve(value: QuoteDraft): void; reject(error: unknown): void };
  const pending: Entry[] = [];
  let running = false, completion: Promise<void> = Promise.resolve();
  const pump = async () => {
    if (running) return;
    running = true;
    try { while (pending.length) { const current = pending.shift()!; try { current.resolve(await write(current.payload)); } catch (error) { current.reject(error); } } }
    finally { running = false; }
  };
  const enqueue = (payload: Payload): Promise<QuoteDraft> => new Promise((resolve, reject) => {
    const queued = pending.find(entry => entry.payload.quoteId === payload.quoteId && entry.payload.conversationScenario === payload.conversationScenario);
    if (queued) { queued.payload = payload; const priorResolve = queued.resolve, priorReject = queued.reject; queued.resolve = result => { priorResolve(result); resolve(result); }; queued.reject = error => { priorReject(error); reject(error); }; }
    else pending.push({ payload, resolve, reject });
    if (!running) completion = pump();
  });
  return Object.assign(enqueue, { flush: async () => { let pending; do { pending = completion; await pending; } while (pending !== completion); } });
}
