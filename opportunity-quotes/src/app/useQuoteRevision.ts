import { quoteDraftVersion } from '../domain/assistant.js';
import { afterEvent } from './afterEvent.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuoteRevision } from '../domain/quote-revision.js';
import type { QuoteDraft } from '../domain/draft.js';
import { quoteRpc } from './quoteRpc.js';

/** 仅保存待核对工作；队列串行，恢复绝不调用采用。 */
export function useQuoteRevision({ scenario, quoteId, enabled, restore }: { scenario: string; quoteId: string; enabled: boolean; restore(value: QuoteRevision): void }) {
  const [status, setStatus] = useState(''), [loading, setLoading] = useState(enabled), [failed, setFailed] = useState(false);
  const latest = useRef({ scenario, quoteId, enabled, restore }); latest.current = { scenario, quoteId, enabled, restore };
  const owner = useRef(0), sequence = useRef(0), chain = useRef<Promise<unknown>>(Promise.resolve());
  const retryWrite = useRef<(() => Promise<unknown>) | null>(null);
  const queue = useCallback((write: () => Promise<unknown>) => {
    const ticket = ++sequence.current, generation = owner.current; retryWrite.current = write;
    setStatus('修订保存中…'); setFailed(false);
    const result = chain.current.catch(() => {}).then(write);
    chain.current = result;
    void result.then(() => { if (ticket === sequence.current && generation === owner.current) { retryWrite.current = null; setStatus('修订已保存'); setFailed(false); } }, () => { if (ticket === sequence.current && generation === owner.current) { setStatus('修订保存失败，请保留页面'); setFailed(true); } });
    return result;
  }, []);
  const flush = useCallback(async () => { let pending; do { pending = chain.current; await pending; } while (pending !== chain.current); }, []);
  const save = useCallback((revision: QuoteRevision, target = latest.current.quoteId) => {
    const scope = latest.current.scenario;
    void queue(() => quoteRpc('revisionPut', { scenario: scope, quoteId: target, revision })).catch(() => {});
  }, [queue]);
  const load = useCallback(async () => {
    const snapshot = latest.current, generation = ++owner.current, before = sequence.current;
    if (!snapshot.enabled) { setLoading(false); return; }
    setLoading(true); setFailed(false);
    try {
      const draft = await quoteRpc<QuoteDraft | null>('draftGet', snapshot.quoteId ? { scenario: snapshot.scenario, quoteId: snapshot.quoteId } : undefined);
      if (owner.current !== generation || sequence.current !== before) return;
      if (draft?.conversationScenario === snapshot.scenario && (draft.quoteId ?? '') === snapshot.quoteId && draft.revision) { snapshot.restore(draft.revision); setStatus('修订已保存'); }
      else setStatus('');
    } catch { if (owner.current === generation) { setStatus('修订读取失败，请重试'); setFailed(true); } }
    finally { if (owner.current === generation) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => { owner.current++; }; }, [scenario, quoteId, enabled, load]);
  const resolve = useCallback(async (action: 'revisionAdopt' | 'revisionDismiss', operationKey: string, all = false) => {
    await flush();
    const snapshot = latest.current;
    let draft: QuoteDraft;
    try { draft = await quoteRpc<QuoteDraft>(action, { scenario: snapshot.scenario, quoteId: snapshot.quoteId, operationKey, ...(action === 'revisionAdopt' ? { all } : {}) }); }
    catch (cause) {
      // 只回读已明确发起的操作，不重放；响应丢失不能让旧页面覆盖已采用报价。
      const recovered = await quoteRpc<QuoteDraft | null>('draftGet', snapshot.quoteId ? { scenario: snapshot.scenario, quoteId: snapshot.quoteId } : undefined).catch(() => null);
      if (!recovered || recovered.conversationScenario !== snapshot.scenario || (recovered.quoteId ?? '') !== snapshot.quoteId || recovered.revision || recovered.revisionReceipt?.operationKey !== operationKey || recovered.revisionReceipt.action !== action || recovered.revisionReceipt.inputVersion !== await quoteDraftVersion(recovered.input)) throw cause;
      draft = recovered;
    }
    setStatus(''); return draft;
  }, [flush]);
  const retry = useCallback(() => afterEvent(() => { if (retryWrite.current) void queue(retryWrite.current).catch(() => {}); else void load(); }), [queue, load]);
  return { status, loading, failed, save, flush, resolve, retry };
}
