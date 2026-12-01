import { useCallback, useRef, useState } from 'react';
import { confirm, navigate, Destinations } from '@77-zhike/app-sdk/client';
import { SearchInput } from '@77-zhike/app-sdk/ui';
import { formatMoney } from '../../domain/quote.js';
import type { useQuoteWorkspace } from '../useQuoteWorkspace.js';
import type { Preset } from '../../domain/presets.js';
import { type SceneTemplate } from '../../domain/templates.js';
import { presetLabels } from '../../domain/presets.js';
import { QuoteModeIcon } from './QuoteModeIcon.js';
import { afterEvent } from '../afterEvent.js';

type Workspace = ReturnType<typeof useQuoteWorkspace>;
export const quoteModes = [
  { mode: 'equipment', name: '设备报价', rule: '产品与配套费用', scene: '设备、配件、安装与调试', detail: '按数量计价，配套服务单列' },
  { mode: 'distribution', name: '分销报价', rule: '数量与阶梯价格', scene: '标准产品、批量采购与物料', detail: '起订量、整单档价或分段计价' },
  { mode: 'project', name: '项目报价', rule: '成果固定价与人天估算', scene: '咨询、设计、开发与实施', detail: '明确服务范围，安排阶段付款' },
  { mode: 'recurring', name: '周期报价', rule: '月费与合同周期', scene: '运维、运营与持续服务', detail: '月费按周期计算，接入费单列' },
];
export function QuoteHome({ workspace, hasDraft, resume, open, trial, template }: { workspace: Workspace; hasDraft: boolean; resume(): void; open(recordId: string): void; trial(mode: Preset): void; template(template: SceneTemplate): void }) {
  const current = useRef(workspace); current.current = workspace;
  const refresh = useCallback(() => { void current.current.refresh(); }, []);
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false), [query, setQuery] = useState(''), [navigationFault, setNavigationFault] = useState('');
  const chooseOpportunity = () => { void workspace.search(''); afterEvent(() => setChoosing(true)); };
  const enterOpportunity = async (recordId: string) => {
    if (hasDraft && !await confirm({ title: '离开当前草稿？', description: '当前修改尚未保存。', confirmLabel: '离开草稿' })) return;
    try { await navigate(Destinations.record({ object: 'opportunities', recordId })); }
    catch { setNavigationFault('商机暂时无法打开，请重试。'); }
  };
  return <section className="quote-home" aria-label={workspace.opportunityId ? '商机报价单' : '我的报价'}>

    {hasDraft && <div className="draft-resume"><div><strong>有一份未保存的报价</strong><p>继续完成明细与商业条件。</p></div><button type="button" className="outline" onClick={resume}>继续编辑</button></div>}
    {choosing && <section className="home-opportunity-picker" aria-label="选择商机"><div className="quote-list-heading"><div><h2>选择商机</h2><p>进入商机详情，在更多动作中发起新报价。</p></div><button type="button" className="outline" onClick={() => setChoosing(false)}>收起</button></div><div className="home-opportunity-search"><SearchInput label="搜索商机" value={query} disabled={workspace.busy} onValueChange={setQuery} /><button type="button" className="outline" disabled={workspace.busy} onClick={() => { void workspace.search(query); }}>查询商机</button></div>{workspace.choices.length ? <div className="home-opportunity-results">{workspace.choices.map(choice => <button type="button" key={choice.recordId} onClick={() => { void enterOpportunity(choice.recordId); }}><strong>{choice.displayLabel}</strong><span>进入商机</span></button>)}</div> : <p className="home-picker-empty">{workspace.busy ? '正在读取商机…' : '没有可选商机，请先在商机管理中创建或确认访问权限。'}</p>}{navigationFault && <p role="alert">{navigationFault}</p>}</section>}
    <div className="quote-register-panel"><div className="quote-list-heading"><div><h2>{workspace.opportunityId ? '报价记录' : '我的报价'}</h2><p>查看已保存版本，继续编辑或比较方案。</p></div><div className="home-list-actions">{workspace.connected && <button type="button" className="outline" onClick={refresh}>刷新报价</button>}</div></div>
    {workspace.setupRequired ? <div className="home-empty"><h3>准备好你的企业报价目录</h3><p>启用报价功能，配置产品、服务与报价方资料，即可从商机开始报价。</p><button type="button" className="primary" onClick={() => { void workspace.initialize(); }}>启用报价功能</button></div>
      : !workspace.connected ? <div className="home-empty" aria-live="polite"><h3>{workspace.busy ? '正在读取报价' : '报价暂时无法读取'}</h3><p>{workspace.busy ? '正在加载已保存版本与企业目录。' : workspace.fault || '请重试，或联系工作区管理员检查应用配置。'}</p><button type="button" className="outline" hidden={workspace.busy} disabled={workspace.busy} onClick={refresh}>重新加载</button></div>
      : workspace.page.items.length ? <><div className="quote-register"><div className="quote-register-labels"><span>报价名称 / 关联商机</span><span>保存日期</span><span>含税金额</span><span>操作</span></div>{workspace.page.items.map(version => <article key={version.recordId}><div><strong>{version.title}</strong><p>{version.opportunityName || '未关联商机'}{version.state !== 'ready' && ' · 保存未完成'}</p></div><time dateTime={version.savedAt}>{new Date(Date.parse(version.savedAt) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)}</time><strong className="register-amount">{formatMoney(version.totalCents, version.currency)}</strong><button type="button" className="outline" disabled={version.state !== 'ready'} onClick={() => { if (hasDraft && pendingOpen !== version.recordId) setPendingOpen(version.recordId); else { setPendingOpen(null); open(version.recordId); } }}>{pendingOpen === version.recordId ? '放弃修改并打开' : '打开报价'}</button></article>)}</div>{workspace.page.nextCursor && <div className="home-list-footer"><button type="button" className="outline" onClick={() => { void workspace.refresh(true); }}>加载更多报价</button></div>}</>
      : <div className="home-empty"><div className="home-document-mark" aria-hidden="true"><span /><span /><span /></div><h3>{workspace.opportunityId ? '为这条商机建立第一份报价' : '把下一份报价，做得清晰专业'}</h3><p>{workspace.opportunityId ? '从需求开始准备报价，已保存的版本会出现在这里。' : '从“开始报价”描述需求，或在资源中选择手动录入。关联商机后可正式保存。'}</p>{!workspace.opportunityId && <><button type="button" className="home-opportunity-link" onClick={chooseOpportunity}>从商机发起正式报价</button></>}<div className="home-entry-path"><span>商机详情</span><span>更多动作</span><strong>新建报价</strong></div></div>}
    <footer className="home-register-note"><span>{workspace.connected ? workspace.catalog.catalog.confirmed ? `企业目录已就绪 · ${workspace.catalog.catalog.items.length} 项产品与服务` : '企业目录待配置' : '企业目录状态待读取'}</span><span>保存时保留本次价格与商业条件</span></footer></div>
    {workspace.connected && workspace.fault && <p className="error-notice" role="alert">{workspace.fault}</p>}
    {workspace.connected && !workspace.catalog.catalog.confirmed && <p className="setup-note">请管理员在“报价设置”中维护企业目录，再保存正式报价。</p>}
  </section>;
}
