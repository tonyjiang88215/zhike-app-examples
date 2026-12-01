import React, { useEffect, useRef, useState } from 'react';
import { Destinations } from '@77-zhike/app-sdk/client';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Button, Link, Icon } from '../../native-ui.js';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import readReviews from '../../../server/functions/read-operating-reviews.server';
import saveReview from '../../../server/functions/save-operating-review.server';
import { emptyReview, reviewDecisions, validateReviewValues, type ReviewValues, type SavedReview } from '../../../shared/operating-review.js';
import { cooperationEvents, type Cooperation, type ManagementRole } from './lifecycle-model.js';
import { CooperationBasis, CustomerBackground } from './LifecycleCooperation.js';
import { SourceButton, type OpenPanel } from './records.js';
import { dateLabel, recordDisplayText } from './view-model.js';

type ReviewPage = Awaited<ReturnType<typeof readReviews>>;
type Draft = { values: ReviewValues; submissionId: string; fingerprint?: string };
export type ReviewCache = { reviews: Map<string, ReviewPage>; drafts: Map<string, Draft> };

function DraftMirror({ values, change }: { values: Readonly<ReviewValues>; change: (value: ReviewValues) => void }) {
  const callback = useRef(change); callback.current = change;
  const fingerprint = JSON.stringify(values);
  useEffect(() => { callback.current(JSON.parse(fingerprint) as ReviewValues); }, [fingerprint]);
  return null;
}

function ReviewEditor({ initial, mirror, save }: { initial: ReviewValues; mirror: (value: ReviewValues) => void; save: (value: ReviewValues) => Promise<boolean> }) {
  const form = useForm({ schema: { fields: {
    decision: { type: 'enum', label: '客户总体安排', required: true, options: Object.entries(reviewDecisions).map(([value, label]) => ({ value, label })) },
    conclusion: { type: 'string', label: '安排、例外与复查条件', required: true, maxLength: 4000, messages: { required: '请记录本次安排，并说明既有合作例外与重新判断条件。' } },
    goal: { type: 'string', label: '本项合作目标', maxLength: 1500 },
    support: { type: 'string', label: '需要的管理支持', maxLength: 1500 },
    next: { type: 'string', label: '下一次行动或对话', maxLength: 1500 },
    due: { type: 'plainDate', label: '计划复查日期' },
  } }, initialValues: initial });
  return <form.Form onSubmit={async values => await save(validateReviewValues(values)) ? { ok: true } : { ok: false, code: 'review_not_saved', message: '未能确认保存。输入已保留，请核对笔记权限与本项合作来源后重试。' }}><form.WithState selection={{ values: true, submitting: true }}>{state => <>
    <DraftMirror values={state.values as ReviewValues} change={mirror} />
    <div className="lifecycle-review-form"><form.Select name="decision" disabled={state.submitting} /><form.TextArea name="conclusion" disabled={state.submitting} placeholder="说明总体安排、需要继续履行的已有义务，以及重新判断的依据和时间。" /><form.TextArea name="goal" disabled={state.submitting} placeholder="客户希望取得什么结果？尚未确认的内容如实记录。" /><form.TextArea name="support" disabled={state.submitting} /><form.TextArea name="next" disabled={state.submitting} /><form.PlainDateInput name="due" disabled={state.submitting} /><form.SubmitButton disabled={state.submitting}>保存本次复盘</form.SubmitButton></div>
  </>}</form.WithState></form.Form>;
}

function ReviewEntry({ value, customer }: { value: SavedReview; customer: OperatingDossier }) {
  return <article className="lifecycle-review-saved"><div className="lifecycle-section-heading"><h3>{reviewDecisions[value.decision]}</h3><span className="manager-meta">{new Date(value.savedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}{value.author ? ` · ${value.author}` : ''}</span></div><p>{value.conclusion}</p><dl className="lifecycle-review-values">{([['本项合作目标', value.goal], ['管理支持', value.support], ['下一次行动或对话', value.next], ['计划复查日期', value.due ? dateLabel(value.due) : '未约定']] as const).map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text || '尚未记录'}</dd></div>)}</dl><Link destination={Destinations.record({ object: 'accounts', recordId: customer.id })}>在客户资料查看复盘笔记 <Icon name="arrow-up-right" /></Link></article>;
}

export function LifecycleReview({ customer, item, role, snapshot, open, relations, cache }: { customer: OperatingDossier; item: Cooperation; role: ManagementRole; snapshot?: ErpCustomerSnapshot; open: OpenPanel; relations: () => void; cache: ReviewCache }) {
  const [pane, setPane] = useState<'conclusion' | 'evidence' | 'history'>('conclusion');
  const [history, setHistory] = useState<ReviewPage | null>(cache.reviews.get(item.key) ?? null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [more, setMore] = useState(false);
  const [editing, setEditing] = useState(cache.drafts.has(item.key)), [notice, setNotice] = useState(''), [saving, setSaving] = useState(false);
  const live = useRef(true), readingMore = useRef(false), submitting = useRef(false);
  const scope = { recordId: customer.id, cooperation: item.ref };
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    let active = true; setError('');
    const cached = cache.reviews.get(item.key);
    if (cached) setHistory(cached);
    else readReviews(scope).then(value => { if (active) { cache.reviews.set(item.key, value); setHistory(value); } }, () => { if (active) setError('本项复盘笔记未能读取，请核对来源与笔记权限后重试。'); });
    return () => { active = false; };
  }, [item.key, attempt, cache]);
  const mirror = (values: ReviewValues) => {
    const draft = cache.drafts.get(item.key);
    if (!draft || JSON.stringify(draft.values) !== JSON.stringify(values)) cache.drafts.set(item.key, { ...draft, values, submissionId: draft?.submissionId ?? crypto.randomUUID() });
  };
  const save = async (values: ReviewValues) => {
    if (submitting.current) return false;
    const previousDraft = cache.drafts.get(item.key), fingerprint = JSON.stringify(values);
    const draft = { values: previousDraft?.values ?? values, fingerprint, submissionId: previousDraft?.fingerprint === fingerprint ? previousDraft.submissionId : crypto.randomUUID() };
    cache.drafts.set(item.key, draft);
    submitting.current = true; setSaving(true); setNotice('');
    try {
      const saved = await saveReview({ ...scope, values: { ...values }, submissionId: draft.submissionId });
      // 切换后已提交请求仍可完成；回调不覆盖新页面，也不清除后续编辑的草稿。
      const previous = cache.reviews.get(item.key);
      const next = { items: [saved, ...(previous?.items ?? []).filter(value => value.noteId !== saved.noteId)], nextCursor: previous?.nextCursor ?? null, unrecognized: previous?.unrecognized ?? 0 };
      if (previous) cache.reviews.set(item.key, next);
      if (cache.drafts.get(item.key)?.submissionId === draft.submissionId && JSON.stringify(cache.drafts.get(item.key)?.values) === JSON.stringify(draft.values)) cache.drafts.delete(item.key);
      if (live.current) { if (previous) setHistory(next); else { cache.reviews.delete(item.key); setAttempt(value => value + 1); } setEditing(false); setNotice('本次复盘已保存为管理笔记。'); }
      return true;
    } catch { return false; }
    finally { submitting.current = false; if (live.current) setSaving(false); }
  };
  const loadMore = async () => {
    if (!history?.nextCursor || readingMore.current) return;
    readingMore.current = true; setMore(true); setError('');
    try { const value = await readReviews({ ...scope, cursor: history.nextCursor }); if (live.current) { const next = { ...value, items: [...history.items, ...value.items.filter(row => !history.items.some(old => old.noteId === row.noteId))], unrecognized: history.unrecognized + value.unrecognized }; cache.reviews.set(item.key, next); setHistory(next); } }
    catch { if (live.current) setError('更早的复盘未能读取，请重试；已读内容保留。'); }
    finally { readingMore.current = false; if (live.current) setMore(false); }
  };
  const records = cooperationEvents(customer, item).scoped.filter(event => event.kind === 'note');
  return <div className="lifecycle-review">
    <div className="lifecycle-section-heading"><div><h2>复盘这项合作</h2><p>{role === 'sales' ? '核对客户目标与购买条件，决定下一次投入。' : '核对承诺与客户成果，明确需要的管理支持。'}</p></div><span className="lifecycle-scope-chip">{item.ref.kind === 'project' ? '既有项目' : '商机'} · 单项复盘</span></div><h3 className="lifecycle-review-item-title">{item.title}</h3>
    <nav className="lifecycle-review-pane-tabs mobile-only" aria-label="合作复盘内容">{([['conclusion', '复盘结论'], ['evidence', '合作依据'], ['history', '复盘历史']] as const).map(([id, label]) => <Button variant="ghost" key={id} className={id === pane ? 'selected' : ''} onClick={() => setPane(id)}>{label}</Button>)}</nav>
    <div className="lifecycle-review-columns"><aside className={`lifecycle-review-evidence ${pane === 'evidence' ? '' : 'lifecycle-phone-hidden'}`}><CooperationBasis customer={customer} item={item} open={open} /><div className="lifecycle-review-relation-link"><p>谁能核验成果、承诺或签署，不能只根据职位判断。</p><Button variant="link" onClick={relations}>核对双方关系与支持</Button></div><CustomerBackground customer={customer} snapshot={snapshot} open={open} /></aside>
      <section className={`lifecycle-review-conclusion ${pane === 'conclusion' ? '' : 'lifecycle-phone-hidden'}`}><h3>客户总体安排，保留合作例外</h3><p>记录经理判断，明确哪些既有义务继续履行、何时重新判断。每次保存新增一条复盘笔记。</p>
        {notice && <p role="status">{notice}</p>}{error && <div className="availability" role="alert"><p>{error}</p><Button variant="outline" onClick={() => { cache.reviews.delete(item.key); setAttempt(value => value + 1); }}>重试本项复盘</Button></div>}
        {editing ? <ReviewEditor initial={cache.drafts.get(item.key)?.values ?? emptyReview()} mirror={mirror} save={save} /> : <>{history?.items[0] ? <ReviewEntry value={history.items[0]} customer={customer} /> : <p className="manager-meta">{history ? '尚未记录本项管理复盘。' : error ? '来源未核验，新增记录保存时会再次核对本项合作。' : '正在读取本项复盘…'}</p>}<Button onClick={() => { setEditing(true); setPane('conclusion'); setNotice(''); }}>{cache.drafts.has(item.key) ? '继续本页草稿' : '记录本次复盘'}</Button></>}
        {editing && <Button variant="ghost" disabled={saving} onClick={() => setEditing(false)}>保留草稿并收起</Button>}<p className="manager-meta">草稿仅在当前页面保留；保存经理笔记不代表客户接受。</p>
      </section></div>
    <section className={`lifecycle-review-history ${pane === 'history' ? '' : 'lifecycle-phone-hidden'}`}><div className="lifecycle-section-heading"><h3>本项复盘历史</h3></div>{history?.items.map((value, index) => <div key={value.noteId} className={index === 0 ? 'mobile-only' : ''}><ReviewEntry value={value} customer={customer} /></div>)}{history && !history.items.length && <p className="manager-meta">尚无可读的本项复盘。</p>}{history?.unrecognized ? <p className="manager-meta">{history.unrecognized} 条原生笔记已变更格式，请在客户资料查阅；未转成复盘字段。</p> : null}{history?.nextCursor && <Button variant="outline" disabled={more} onClick={loadMore}>{more ? '正在读取…' : '读取更早的复盘'}</Button>}
      <div className="lifecycle-section-heading"><h3>明确关联本项的其他笔记</h3></div>{customer.sourceStates.note !== 'ready' ? <p className="availability">笔记来源未能完整读取，请刷新后重试。</p> : records.length ? records.map(event => <article className="lifecycle-related-record" key={event.id}><div><strong>{recordDisplayText(event.title)}</strong><span>{dateLabel(event.date)}</span></div><SourceButton open={open} panel={{ kind: 'event', customer, event }}>查看笔记</SourceButton></article>) : <p className="manager-meta">客户级记录保留为整体背景，不当作本项合作依据。</p>}
    </section>
  </div>;
}
