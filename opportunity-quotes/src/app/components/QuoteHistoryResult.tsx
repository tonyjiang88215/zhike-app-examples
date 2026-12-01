import { confirm } from '@77-zhike/app-sdk/client';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { NativeDOM, type ToolResultView } from '@77-zhike/app-sdk/ui';
import type { SentDetails, SentRecord, VersionComparison, VersionReference } from '../../domain/quote-history.js';
import { formatMoney } from '../../domain/quote.js';
import { quoteRpc } from '../quoteRpc.js';
import styles from '../quote-history.css?inline';

export type RegistrationProposal = { kind: 'registration'; id: string; reference: VersionReference; details: SentDetails };
export const QuoteHistoryContext = createContext<{ disabled: boolean; pendingId?: string; invoke<T>(action: string, request: unknown): Promise<T>; edit(proposal: RegistrationProposal): Promise<void>; view(recordId: string): Promise<void>; compare(recordId: string): Promise<void> } | null>(null);
export function historyResult(value: unknown): Record<string, unknown> | null {
  try { const result = value as { data?: unknown }; return result && Array.isArray(result.data) && result.data.every(item => typeof item === 'string') ? JSON.parse(result.data.join('')) : null; } catch { return null; }
}
export function ComparisonContent({ report }: { report: VersionComparison }) {
  const important = report.insights.filter(row => row.importance === 'important');
  const difference = (id: string, interpretation?: string) => {
    const change = report.changes.find(row => row.id === id); if (!change) return null;
    return <section className="history-difference" key={id}><h4>{change.label}</h4>{interpretation && <p>{interpretation}</p>}<details><summary>查看修改前后原文</summary><dl><dt>{report.right.label}</dt><dd>{change.before}</dd><dt>{report.left.label}</dt><dd>{change.after}</dd></dl></details></section>;
  };
  return <article className="history-report"><p className="history-reference">{report.left.label}<br/>对照 {report.right.label}</p><p>{report.deltaCents === null ? `口径不同，仅并列核对：${report.reasons.join('、')}` : BigInt(report.deltaCents) === 0n ? report.changes.length ? '含税总价未变，但报价内容发生了变化。' : '含税总价及本次结构化内容一致。' : `含税金额 ${formatMoney(report.rightTotalCents, report.currency)} → ${formatMoney(report.leftTotalCents, report.currency)}（${BigInt(report.deltaCents) > 0n ? '+' : '−'}${formatMoney(String(BigInt(report.deltaCents) < 0n ? -BigInt(report.deltaCents) : BigInt(report.deltaCents)), report.currency)}）`}</p>
    {report.source && <p className="history-source">已发依据：{report.source.recipient} · {report.source.channel} · {report.source.occurredOn} · 手动登记</p>}
    {important.length > 0 && <><h3>{important.length} 项建议重点核对</h3>{important.map(row => difference(row.changeId, row.reason))}<p className="history-source">AI根据本次差异解读，需结合实际商务约定核对。</p></>}
    <details open={!important.length}><summary>全部差异（{report.changes.length}）</summary>{report.changes.length ? report.changes.map(row => difference(row.id, report.insights.find(item => item.changeId === row.id)?.reason)) : <p>本次结构化内容未发现差异。</p>}</details><p className="history-source">这是比较当时的结果，后续修改不会改写这里的原文。</p>
  </article>;
}
export function QuoteHistoryResult(view: ToolResultView) {
  const history = useContext(QuoteHistoryContext), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [resolved, setResolved] = useState(''), [voided,setVoided]=useState<ReadonlySet<string>>(new Set());
  const value = historyResult(view.result); if (!value) return null;
  const run = async (action: () => Promise<void>) => { if (busy || history?.disabled || view.readOnly) return; setBusy(true); setNotice(''); try { await action(); } catch (cause) { setNotice(cause instanceof Error ? cause.message : '操作未完成，请重试。'); } finally { setBusy(false); } };
  let content: ReactNode = null;
  if (value.kind === 'comparison') content = <ComparisonContent report={value as unknown as VersionComparison}/>;
  if (value.kind === 'registration') {
    const proposal = value as unknown as RegistrationProposal, p = proposal.details;
    const disabled = !history || history.disabled || busy || view.readOnly || !!resolved || !!history.pendingId && history.pendingId !== proposal.id;
    content = <article className="history-registration"><h3>核对已发信息</h3><p>{proposal.reference.label}</p><dl><dt>收件人</dt><dd>{p.recipient}</dd><dt>渠道</dt><dd>{p.channel}</dd><dt>发送时间</dt><dd>{p.occurredOn} {({day:'仅日期',morning:'上午',afternoon:'下午',evening:'晚上'})[p.period]}</dd></dl><p className="history-source">业务员手动登记；确认后记录已发生的发送，不会发送文件或验证送达。</p>
    {resolved ? <p role="status">{resolved}</p> : <div className="history-actions"><button type="button" disabled={disabled} onClick={() => run(async () => { const receipt = await history!.invoke<SentRecord>('sentConfirm', { id: proposal.id, details: p }); setResolved(receipt.status === 'void' ? '这条登记已撤销' : '已确认登记，可用于“上次发客户”的比较'); })}>确认登记</button><button type="button" disabled={disabled} onClick={() => run(() => history!.edit(proposal))}>修改信息</button><button type="button" disabled={disabled} onClick={() => run(async () => { await history!.invoke('sentCancel',{id:proposal.id}); setResolved('已取消，没有新增登记'); })}>取消登记</button></div>}</article>;
  }
  if (value.kind === 'sent') {
    const rows = (value.records as SentRecord[]).map(row=>voided.has(row.id)?{...row,status:'void' as const}:row);
    content = <article><h3>已发给客户的登记</h3>{rows.length ? rows.map(row => <section className="history-difference" key={row.id}><strong>{row.versionLabel}</strong><p>{row.recipient} · {row.channel} · {row.occurredOn}<br/>{row.status === 'void' ? '已撤销，保留痕迹' : '已确认 · 手动登记'}</p><div className="history-actions"><button type="button" disabled={!history || busy} onClick={() => history?.view(row.recordId)}>查看版本</button>{row.status === 'active' && <button type="button" disabled={!history || view.readOnly || busy} onClick={() => run(async () => { if (await confirm({title:'撤销这条发送登记？',description:'保留原记录和撤销痕迹；撤销后不再作为上次已发的比较依据。',confirmLabel:'撤销登记'})) { await history!.invoke('sentRevoke',{recordId:row.recordId,id:row.id}); setVoided(previous=>new Set([...previous,row.id]));setNotice('已撤销，不再作为上次已发的比较依据。'); } })}>撤销登记</button>}</div></section>) : <p>还没有已发登记。可以直接选择已保存版本比较，不必先登记。</p>}</article>;
  }
  if (value.kind === 'lineage' || value.kind === 'versions') {
    const rows = value.items as (VersionReference & { recordId?: string; title?: string; savedAt?: string })[];
    content = <article><h3>{value.kind === 'lineage' ? '已保存版本' : '找到的报价'}</h3>{rows.length ? rows.map(row => <section className="history-difference" key={row.id ?? row.recordId}><strong>{row.label ?? row.title}</strong><p>{row.savedAt}</p><div className="history-actions"><button type="button" disabled={!history || busy} onClick={() => history?.view(row.id ?? row.recordId!)}>查看内容</button><button type="button" disabled={!history || view.readOnly || history.disabled || busy} onClick={() => run(() => history!.compare(row.id ?? row.recordId!))}>与当前报价比较</button></div></section>) : <p>当前范围没有找到已保存报价。</p>}{value.nextCursor ? <p>还有更多结果，可让助手继续查找。</p> : null}</article>;
  }
  if (value.kind === 'saved') content = <article><h3>{(value.reference as VersionReference).label}</h3><button type="button" onClick={() => history?.view((value.reference as VersionReference).id)}>查看只读版本</button></article>;
  return content ? <NativeDOM label="版本与已发协作" styles={styles}><div className="quote-history-result">{content}{notice && <p role="status">{notice}</p>}</div></NativeDOM> : null;
}
