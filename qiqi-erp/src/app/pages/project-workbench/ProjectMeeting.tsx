import React, { useEffect, useRef, useState } from 'react';
import { openAssistant } from '@77-zhike/app-sdk/client';
import { Button, Icon } from '../../native-ui.js';
import { MeetingPurpose, MeetingChoice, MeetingNote } from './ProjectMeetingFields.js';
import { ProjectRows } from './ProjectRows.js';
import prepareDiscussion from '../../../server/functions/prepare-project-discussion.server';
import { type ProjectAudience, type ProjectEvidence, type ProjectWorkbench } from '../../../shared/project-workbench.js';
import { reviewPeriodWindow, reviewScopeName, scopedProjectReviewItems, type ProjectReviewScope } from '../../../shared/project-review.js';

export function ProjectMeeting({ value, scope, close, open, source, closeSource, dirty }: {
  value: ProjectWorkbench; scope: ProjectReviewScope; close: () => void; open: (id: string) => void;
  source: ProjectEvidence | null; closeSource: () => void; dirty: (value: boolean) => void;
}) {
  const all = scopedProjectReviewItems(value, scope), [audience, setAudience] = useState<ProjectAudience>('internal');
  const [selected, setSelected] = useState<string[]>(all.filter(item => item.recordDate !== null).slice(0, 6).map(item => item.id)), [note, setNote] = useState('');
  const [pending, setPending] = useState(false), [error, setError] = useState(''), [opened, setOpened] = useState(false);
  const alive = useRef(true), version = useRef(0), busy = useRef(false);
  const sourceTrigger = useRef<string | null>(null), previousSource = useRef(false), [returnFocus, setReturnFocus] = useState<string | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { dirty(Boolean(note.trim())); }, [note, dirty]);
  useEffect(() => { if (previousSource.current && !source) setReturnFocus(sourceTrigger.current); previousSource.current = Boolean(source); }, [source]);
  const choices = all.filter(item => audience === 'internal' || !item.internalOnly);
  const ids = selected.filter(id => choices.some(item => item.id === id));
  const includedKinds = [...new Set(choices.filter(item => ids.includes(item.id)).map(item => item.kind))];
  const change = () => { version.current++; setError(''); setOpened(false); };
  const ask = async () => {
    if (busy.current || !ids.length) return;
    busy.current = true; setPending(true); setError(''); setOpened(false); const revision = version.current;
    try {
      const request = await prepareDiscussion({ projectId: value.project.id, audience, stage: scope.stage, period: scope.period, selectedIds: ids, note: audience === 'internal' ? note : '' });
      if (!alive.current || revision !== version.current) return;
      await openAssistant(request);
      if (alive.current && revision === version.current) setOpened(true);
    } catch (cause) {
      if (alive.current && revision === version.current) {
        const message = cause instanceof Error ? cause.message : '';
        setError(message.includes('project_context_budget_exceeded') ? '所选资料超过智客背景容量，请减少议题后重试。' : message.includes('project_selection_changed') || message.includes('project_review_') ? '项目阶段、日期或可读范围已变化，请关闭准备区并刷新项目后重新选择。' : '暂时无法准备或打开智客，请重试；仍失败时请刷新项目核对可读范围。');
      }
    } finally { busy.current = false; if (alive.current) setPending(false); }
  };
  const window = reviewPeriodWindow(scope.period, value.asOfDate);
  return <aside className="pw-meeting" aria-label={source ? '来源回查' : '准备项目复盘'}><div className={`pw-meeting-form${source ? ' is-source-open' : ''}`} aria-hidden={Boolean(source)}><header><div><h2>准备项目复盘</h2><p>{value.project.name}</p></div><Button variant="ghost" label="关闭复盘准备" onClick={close} autoFocus><Icon name="x" /></Button></header>
    <div className="pw-meeting-coverage"><strong>{reviewScopeName(value, scope.stage)} · {({ '7d': '最近7天', '30d': '最近30天', all: '全部记录' })[scope.period]}</strong><span>{window.from ? `${window.from}—${window.to}` : `截至 ${window.to} 的全部已读日期`}</span><Button variant="link" onClick={close}>返回调整范围</Button></div>
    <div className="pw-meeting-body"><p className="pw-caption">期间只筛有日期记录。原计划与累计状态另列；无日期须单独勾选。不含项目收支明细。</p>
    <MeetingPurpose value={audience} change={next => { change(); setAudience(next); }} />
    <fieldset><legend>带入讨论的议题 · 已选 {ids.length} 项</legend><small>{includedKinds.length ? includedKinds.join(' · ') : '请先选择本次要讨论的依据'}</small>{<ProjectRows key={audience} items={choices} label="议题" render={item => <article className="pw-meeting-choice" key={item.id}><MeetingChoice label={item.title} checked={ids.includes(item.id)} disabled={!ids.includes(item.id) && ids.length >= 24} change={checked => { change(); setSelected(current => checked ? [...new Set([...current, item.id])] : current.filter(id => id !== item.id)); }} /><small>{item.kind}{item.recordDate ? ` · ${item.recordDate}` : item.recordDate === null ? ' · 不归入所选期间' : ' · 原计划或累计状态'}</small><p>{item.fact}</p>{item.refs.map(id => <Button key={id} variant="link" autoFocus={!source && returnFocus === `${item.id}:${id}`} onClick={() => { setReturnFocus(null); sourceTrigger.current = `${item.id}:${id}`; open(id); }}>核对依据<Icon name="arrow-up-right" /></Button>)}</article>} />}{!choices.length && <p>当前没有可用于此用途的议题，请刷新项目核对来源。</p>}</fieldset>
    {audience === 'internal' ? <MeetingNote value={note} change={next => { change(); setNote(next); }} /> : <p className="pw-availability">客户用途仅带入结构化交付依据，剔除内部工时、成本、汇报原文与未核实补充。生成后仍需人工审阅再发送。</p>}
    </div><footer className="pw-meeting-action"><Button pending={pending} disabled={!ids.length} onClick={ask}><Icon name="sparkles" />{pending ? '重读项目并准备背景…' : '交给智客准备'}</Button><small>在智客发送问题生成{audience === 'internal' ? '复盘议程' : '客户进展草稿'}，再核对和修改。</small>{error && <p role="alert" className="pw-availability">{error}</p>}{opened && <p role="status">背景已交给智客，请在面板中发送问题。</p>}</footer>
  </div>{source && <div className="pw-meeting-source-view"><header><div><h2>{source.label}</h2><small>{source.internalOnly ? '内部来源' : '项目来源'} · {source.id}</small></div><Button variant="ghost" label="关闭来源回查" onClick={closeSource} autoFocus><Icon name="x" /></Button></header><div className="pw-meeting-body"><pre>{source.text}</pre><p>此处为本次 ERP 读取投影，未读取字段与后续变化不包含在内。</p></div><Button variant="outline" onClick={closeSource}>返回复盘准备</Button></div>}</aside>;
}
