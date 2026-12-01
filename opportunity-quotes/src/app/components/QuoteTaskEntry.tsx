import { useCallback, useMemo, useRef, useState } from 'react';
import { Button, Icon, LoadingState, NativeDOM, Stack } from '@77-zhike/app-sdk/ui';
import type { QuoteDraft } from '../../domain/draft.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { calculateDraftPricing, formatMoney } from '../../domain/quote.js';
import { QuoteTaskHeader } from './QuoteTaskHeader.js';
import styles from '../task-entry.css?inline';


export function QuoteEntryHeading({ opportunity, catalog }: { opportunity?: string; catalog?: QuoteCatalog }) {
  return <NativeDOM label="报价入口介绍" styles={styles}><div className="quote-entry-intro"><div><h2>准备一份新报价</h2><p>{opportunity ? `为“${opportunity}”整理需求，核对范围、价格与商务条件。` : '把客户的需求交给报价搭档，从范围、价格到商务条件，一起核对。'}</p></div>{catalog?.confirmed && <span className="quote-entry-ready"><Icon name="circle-check" size="small"/>企业目录已就绪</span>}{catalog && !catalog.confirmed && <p className="quote-entry-catalog" role="status">企业目录尚未启用，可先整理需求，正式报价前需完善目录。</p>}</div></NativeDOM>;
}

export function QuoteEntryContext({ draft, disabled, resume, openRecords }: { draft?: QuoteDraft; disabled: boolean; resume(): void; openRecords?(): void }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded(value => !value), []);
  const latest = useRef({ disabled, resume, openRecords }); latest.current = { disabled, resume, openRecords };
  const openRecent = useCallback(() => { if (!latest.current.disabled) latest.current.resume(); }, []);
  const showRecords = useCallback(() => { if (!latest.current.disabled) latest.current.openRecords?.(); }, []);
  const amount = useMemo(() => {
    if (!draft?.input.lines.length) return '';
    try { return formatMoney(calculateDraftPricing(draft.input).total, draft.input.currency); }
    catch { return ''; }
  }, [draft?.input]);
  const updated = draft ? new Date(draft.updatedAt) : null;
  const updatedLabel = updated && Number.isFinite(updated.getTime()) ? new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' }).format(updated) : '';
  return <NativeDOM label="报价入口辅助" styles={styles}><div className="quote-entry-context">
    <div className="quote-entry-reference"><div className="quote-entry-support"><small>先帮你整理报价，确认无误后再保存。</small><button type="button" className="quote-entry-disclosure" aria-expanded={expanded} onClick={toggle}>{expanded ? '收起示例' : '看看怎么描述需求'}<Icon name={expanded ? 'chevron-up' : 'chevron-down'} size="small"/></button></div>{expanded && <div className="quote-entry-reference-content"><ul className="quote-entry-examples" aria-label="需求描述示例"><li>“客户要采购20台笔记本，预算12万元，希望下个月交付。”</li><li>“给客户做一次系统接口集成，预计3人天，请帮我整理报价。”</li><li>“客户只说想升级系统，具体需求还没确定，先帮我理清要问什么。”</li></ul><p className="quote-entry-hint">像平时和同事沟通一样说就好，不清楚的信息可以后面再补。</p></div>}</div>
    {draft && <section className="quote-entry-recent" aria-label="继续最近工作"><header><h3>继续最近工作</h3>{openRecords && <button type="button" disabled={disabled} onClick={showRecords}>查看报价记录<Icon name="arrow-right" size="small"/></button>}</header><div className="quote-entry-recent-row"><div className="quote-entry-file" aria-hidden="true"><Icon name="file-text" size="medium"/></div><div className="quote-entry-recent-details"><strong>{draft.input.title || '未命名报价'}</strong><div className="quote-entry-recent-meta"><span>{draft.revision ? draft.revision.obsolete ? '修订已失效，需重新核对' : '有待核对修改' : '工作草稿'}</span>{updatedLabel && <small>{updatedLabel} 更新</small>}</div></div>{amount && <div className="quote-entry-amount"><strong>{amount}</strong><small>含税试算</small></div>}<button type="button" disabled={disabled} onClick={openRecent}>打开报价<Icon name="arrow-right" size="small"/></button></div></section>}
  </div></NativeDOM>;
}

/** 入口读取中与失败时都保持任务语境，不回退到报价记录页。 */
export function QuoteEntryStartup({ opportunity, loading, setupRequired, error, retry, initialize }: { opportunity?: string; loading: boolean; setupRequired: boolean; error: string; retry(): void; initialize(): void }) {
  // 读取切换时保留动作节点与回调，Host调用仍在当前事件作用域内发起。
  const actions = useRef({ retry, initialize }); actions.current = { retry, initialize };
  const reload = useCallback(() => { actions.current.retry(); }, []);
  const enable = useCallback(() => { actions.current.initialize(); }, []);
  return <Stack gap="none" style={{ height: '100%', minHeight: 0 }}>
    <QuoteTaskHeader entry disabled/>
    <Stack gap="medium" style={{ width: '100%', maxWidth: '940px', marginLeft: 'auto', marginRight: 'auto', padding: 'clamp(32px, 6vh, 64px) 24px 32px' }}>
      <QuoteEntryHeading opportunity={opportunity}/>
      {loading && <LoadingState label="正在准备报价…"/>}
      <Stack gap="medium" style={{ display: loading ? 'none' : 'flex' }}>
        <NativeDOM label="报价入口状态" styles={styles}><p className="quote-entry-status" role={setupRequired ? 'status' : 'alert'}>{setupRequired ? '启用报价功能后，即可开始准备报价。' : error || '报价资料暂时无法读取，请重试。'}</p></NativeDOM>
        <Stack direction="row"><Button variant="outline" disabled={loading} onClick={setupRequired ? enable : reload}>{setupRequired ? '启用报价功能' : '重新加载'}</Button></Stack>
      </Stack>
    </Stack>
  </Stack>;
}
