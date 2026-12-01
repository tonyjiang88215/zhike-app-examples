import { useCallback, useRef, useState } from 'react';
import { showDialog } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { QuoteSuggestion } from '../../domain/assistant.js';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { evidenceText, reviewAttention } from '../quoteReview.js';
import { QuoteProposalEvidence } from './QuoteProposalEvidence.js';
import { quoteSuggestionStyles } from './quoteSuggestionStyles.js';
import evidenceStyles from '../ai-proposal.css?inline';
import styles from '../quote-check.css?inline';

type Props = { patch: QuoteSuggestion; input: QuoteInput; catalog: QuoteCatalog; stale: boolean; readOnly: boolean; disabled: boolean };
const statusLabels = { pass: '有依据', pending: '待确认', conflict: '存在冲突' } as const;

/** 检查只消费工具结果快照，不进入报价候选、选择采用或客户文档。 */
export function QuoteCheckResult(props: Props) {
  const latest = useRef(props); latest.current = props;
  const opening = useRef(false), [fault, setFault] = useState('');
  const open = useCallback(() => {
    if (latest.current.disabled || opening.current) return;
    const snapshot = structuredClone(latest.current);
    opening.current = true; setFault('');
    void showDialog({ title: '报价检查', size: 'wide', Dialog: ({ hideDialog }) => <NativeDOM label="报价检查详情" styles={styles + evidenceStyles}><QuoteCheckDetails {...snapshot} close={hideDialog}/></NativeDOM> })
      .catch(cause => setFault(cause instanceof Error ? cause.message : '检查结果暂时无法打开，请重试。'))
      .finally(() => { opening.current = false; });
  }, []);
  const checks = props.patch.checks ?? [], conflicts = checks.filter(check => check.status === 'conflict').length;
  const pending = reviewAttention(props.patch).filter(item => item.status === 'pending').length;
  return <NativeDOM label="报价检查摘要" styles={quoteSuggestionStyles}><article className="quote-result" aria-label="独立报价检查">
    <strong>报价检查</strong><p>{checks.length ? `本轮核对 ${checks.length} 项` : '需求与范围核对结果'}{[conflicts ? `${conflicts} 项存在冲突` : '', pending ? `${pending} 项待确认` : ''].filter(Boolean).map(value => ` · ${value}`).join('')}</p>
    {(props.stale || props.readOnly) && <p className="result-status">{props.stale ? '历史检查 · 报价或目录已变化' : '历史检查 · 仅供查看'}</p>}
    {fault && <p role="alert">{fault}</p>}
    <button type="button" disabled={props.disabled} onClick={open}>查看检查结果</button>
  </article></NativeDOM>;
}

function QuoteCheckDetails({ patch, input, catalog, stale, readOnly, close }: Props & { close(): void }) {
  const readable = evidenceText(input, catalog), checks = patch.checks ?? [];
  const extra = reviewAttention(patch).filter(item => !checks.some(check => check.detail.trim() === item.detail.trim()));
  return <section className="quote-check" aria-label="报价检查结果">
    <p className="quote-check-context">检查快照{checks.length ? ` · 本轮核对 ${checks.length} 项` : ''}</p>
    <p className="quote-check-notice" role="status">{stale ? '历史检查：报价或目录已变化，请重新检查；以下保留原检查记录。' : readOnly ? '历史检查，仅供查看。以下结论基于生成时的报价资料。' : '以下结论基于生成时的报价资料，仅覆盖本轮列出的项目，不代表整份报价已审核。'}</p>
    {!!checks.length && <section className="quote-check-records" aria-label="检查记录">{checks.map((check, index) => <article key={index}>
      <header><h3>{readable(check.label)}</h3><span>{statusLabels[check.status]}</span></header><p>{readable(check.detail)}</p><blockquote>{readable(check.source)}</blockquote>
    </article>)}</section>}
    {!!extra.length && <section className="quote-check-questions" aria-label="补充待确认事项"><h3>还需确认</h3><ul>{extra.map((item, index) => <li key={index}>{readable(item.detail)}</li>)}</ul></section>}
    <QuoteProposalEvidence patch={{ facts: patch.facts, matches: patch.matches }} input={input} catalog={catalog} stale={stale} changing={false}/>
    <div className="quote-check-return"><button type="button" onClick={close}>返回对话</button></div>
  </section>;
}
