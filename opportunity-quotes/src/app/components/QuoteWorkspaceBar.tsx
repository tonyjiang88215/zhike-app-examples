import { useCallback, useState, type ReactNode } from 'react';
import { SearchInput } from '@77-zhike/app-sdk/ui';
import type { useQuoteWorkspace } from '../useQuoteWorkspace.js';

type Workspace = ReturnType<typeof useQuoteWorkspace>;
export function QuoteWorkspaceBar({ workspace, changed, saveControl, disabled, saveHint, amount, completeDelivery, viewControls, pageActions }: { disabled: boolean; workspace: Workspace; changed: boolean; saveControl: ReactNode; saveHint: string; amount: string; completeDelivery?: () => void; viewControls?: ReactNode; pageActions?: ReactNode }) {
  const [query, setQuery] = useState(''), [selecting, setSelecting] = useState(false);
  const [details, setDetails] = useState(false);
  const toggleDetails = useCallback(() => setDetails(value => !value), []);
  const toggleSelecting = useCallback(() => setSelecting(value => !value), []);
  const matches = workspace.searchedQuery === query.trim() ? workspace.choices : [];
  return <section className="workspace-bar" aria-label="报价版本与商机">
    <div className="workspace-row"><div className="workspace-identity"><p role="status">{workspace.loaded ? changed ? '有未保存的修改' : '已保存版本' : workspace.opportunity ? '未保存报价' : '试算 · 尚未关联商机'}</p>{workspace.opportunity && <><strong>{workspace.documentContext?.customer?.name ?? (workspace.documentContext ? '商机尚未关联客户' : '客户资料尚未读取')}</strong><button type="button" className="quiet" aria-expanded={details} disabled={disabled} onClick={toggleDetails}>商机与客户</button></>}</div><div className="save-actions">{viewControls}{pageActions && <details className="quote-extra-actions"><summary>更多</summary>{pageActions}</details>}{!workspace.opportunity ? <button type="button" className="primary" disabled={disabled || !workspace.connected} onClick={toggleSelecting}>关联商机</button> : completeDelivery ? <button type="button" className="primary" disabled={disabled} onClick={completeDelivery}>补充交付安排</button> : saveControl}{saveHint && <small>{saveHint}</small>}</div></div>
    {workspace.opportunity && details && <div className="customer-source"><div><span>关联商机</span><strong>{workspace.opportunity.displayLabel}</strong></div><div className="workspace-actions">{!workspace.opportunityId && <button type="button" className="quiet" disabled={disabled} onClick={toggleSelecting}>{selecting ? '取消更换' : '更换商机'}</button>}<button type="button" className="quiet" disabled={disabled} onClick={() => { void workspace.updateContext(); }}>更新客户抬头</button></div></div>}
    <div className="mobile-quote-total"><span>含税报价金额</span><strong>{amount}</strong></div>
    {!workspace.opportunityId && selecting && <section className="opportunity-picker" aria-label="关联商机选择"><div className="opportunity-picker-head"><h3>关联商机</h3><button type="button" className="quiet" disabled={disabled} onClick={() => setSelecting(false)}>取消选择</button></div><SearchInput label="查找关联商机" placeholder="输入商机名称，直接选择搜索结果" value={query} disabled={disabled} onValueChange={async value => { setQuery(value); await workspace.search(value); }} /><div className="opportunity-results">{matches.map(item => <button type="button" key={item.recordId} aria-label={`关联 ${item.displayLabel}`} disabled={disabled || workspace.searching} onClick={async () => { if (await workspace.selectOpportunity(item)) setSelecting(false); }}><strong>{item.displayLabel}</strong><span>选择商机</span></button>)}</div><p className="muted" role="status">{workspace.searching ? '正在查找商机…' : !query.trim() ? '关联后保留当前明细与价格，客户抬头自动读取。' : workspace.searchedQuery !== query.trim() ? '正在准备搜索…' : !matches.length ? '没有找到匹配商机，请调整名称。' : '选择后即可核对客户信息并保存。'}</p></section>}
    {!workspace.connected && <p className="setup-note">{workspace.fault || '正在读取报价配置…'}</p>}
    {workspace.fault && workspace.connected && <div className="error-notice" role="alert"><p>{workspace.fault} 当前报价输入已保留。</p></div>}
    {workspace.notice && workspace.notice !== '已恢复上次输入。' && <p className="workspace-notice" role="status">{workspace.notice}</p>}
  </section>;
}
