import { useEffect, useRef, useState } from 'react';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { formatMoney, publicDocument } from '../domain/quote.js';
import type { LoadedQuote, VersionPage } from '../domain/storage.js';
import { CustomerDocument } from './components/CustomerDocument.js';
import { quoteRpc, quoteErrorMessage } from './quoteRpc.js';
import { afterEvent } from './afterEvent.js';
import documentStyles from './workbench.css?inline';
import tabStyles from './opportunity-quotes.css?inline';

const date = (value: string) => new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
/** 商机 Tab 只读列表与客户件；完整编辑由商机动作进入独立 Page。 */
export function OpportunityQuotesTab({ opportunityId }: { opportunityId: string }) {
  const [page, setPage] = useState<VersionPage | null>(null);
  const [loaded, setLoaded] = useState<LoadedQuote | null>(null);
  const [busy, setBusy] = useState(false), [fault, setFault] = useState('');
  const lock = useRef(false), generation = useRef(0);
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setFault('');
    const current = generation.current;
    try { await action(); } catch (error) { if (current === generation.current) setFault(quoteErrorMessage(error)); }
    finally { if (current === generation.current) setBusy(false); lock.current = false; }
  };
  const refresh = (more = false) => run(async () => {
    const current = generation.current;
    const result = await quoteRpc<VersionPage>('listOpportunity', { opportunityId, ...(more && page?.nextCursor ? { cursor: page.nextCursor } : {}) });
    if (current === generation.current) setPage(previous => more && previous ? { items: [...previous.items, ...result.items], nextCursor: result.nextCursor } : result);
  });
  const open = (recordId: string) => run(async () => {
    const current = generation.current;
    const result = await quoteRpc<LoadedQuote>('load', recordId);
    if (result.version.opportunityId !== opportunityId) throw new Error('该报价不属于当前商机，请刷新列表后重试。');
    // 客户件会卸载触发按钮，等 SDK 事件应答完成后再切换。
    afterEvent(() => { if (current === generation.current) setLoaded(result); });
  });
  useEffect(() => { void refresh(); return () => { generation.current++; }; }, []);
  return <NativeDOM label="商机报价单" styles={`${documentStyles}\n${tabStyles}`}><section className="opportunity-quotes" aria-label="商机报价单"><fieldset className="workspace-controls" disabled={busy}>
    {loaded ? <><header className="quote-tab-toolbar"><button type="button" className="tab-back" onClick={() => afterEvent(() => { setLoaded(null); setFault(''); })}>返回报价列表</button><span>保存于 {date(loaded.version.savedAt)}</span></header><CustomerDocument document={publicDocument(loaded.snapshot)} saved /></>
      : <><header className="quote-tab-toolbar"><span>已保存报价</span><button type="button" className="tab-refresh" onClick={() => { void refresh(); }} aria-label="刷新报价">{busy ? '读取中…' : '刷新'}</button></header>
        {fault && <div className="tab-error" role="alert"><strong>报价读取未完成</strong><p>{fault}</p>{!page && <button type="button" className="outline" onClick={() => { void refresh(); }}>重新加载</button>}</div>}
        {!page && !fault ? <p className="tab-loading" role="status">正在读取报价记录…</p>
          : page?.items.length ? <><div className="tab-register"><div className="tab-columns"><span>报价名称 / 保存日期</span><span>含税金额</span><span /></div>{page.items.map(version => <article key={version.recordId}><div><strong>{version.title}</strong><p><time>{date(version.savedAt)}</time>{version.state !== 'ready' && <span> · 保存未完成</span>}</p></div><strong className="tab-amount">{formatMoney(version.totalCents, version.currency)}</strong><button type="button" className="tab-view" disabled={version.state !== 'ready'} onClick={() => { void open(version.recordId); }} aria-label={`查看报价 ${version.title}`}>查看报价</button></article>)}</div>{page.nextCursor && <button type="button" className="outline tab-more" onClick={() => { void refresh(true); }}>加载更多报价</button>}<p className="tab-help">需要编辑或比较方案？在商机更多动作中选择“管理报价”。</p></>
          : page && <div className="tab-empty"><svg viewBox="0 0 32 40" width="32" height="40" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M20 2H4a2 2 0 0 0-2 2v32a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V12L20 2Z" /><path d="M20 2v10h10M9 20h14M9 26h14M9 32h8" /></svg><h3>暂无报价单</h3><p>在商机更多动作中选择“新建报价”，<br />保存后即可在这里查看客户报价与历史版本。</p></div>}
      </>}
  </fieldset></section></NativeDOM>;
}
