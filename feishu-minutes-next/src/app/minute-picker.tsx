import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '@77-zhike/app-sdk/ui';
import { requiresPersonalConnection } from '../personal-connection-errors';
import listMinutes from '../server/functions/search-minutes.server';
import { MeetingFrame, MeetingRow, Notice, type MeetingRecord } from './meeting-layout';
import { formatMeetingTime, useMeetingRequest, type Target } from './meeting-state';

type Page = Awaited<ReturnType<typeof listMinutes>>;

export type MinutePickerState = {
  query: string;
  input: string;
  result: Page | null;
  scrollTop: number;
};

export function MinutePicker({ target, record, state, onBack, onLink, onSelect, onConnect }: {
  target: Target;
  record: MeetingRecord;
  state: MinutePickerState;
  onBack(): void;
  onLink(): void;
  onSelect(source: string): Promise<void>;
  onConnect(): void;
}) {
  const [result, setResult] = useState(state.result);
  const [input, setInput] = useState(state.input);
  const [attempt, setAttempt] = useState<{ query: string; page?: string }>();
  const [previewFailed, setPreviewFailed] = useState(false);
  const request = useMeetingRequest(() => '暂时无法读取妙记。请重试，或检查飞书的查看和导出权限。');
  const restore = useRef(state.scrollTop ? { id: 1, top: state.scrollTop } : undefined);
  const { pending, error } = request;

  function search(query: string, page?: string) {
    return request.run(async active => {
      setAttempt({ query, page });
      setPreviewFailed(false);
      const next = await listMinutes({ ...target, query, ...(page ? { page } : {}) });
      if (!active()) return;
      const items = page && state.result
        ? [...new Map([...state.result.items, ...next.items].map(item => [item.source, item])).values()]
        : next.items;
      state.query = query;
      state.result = { ...next, items };
      setResult(state.result);
    }, code => {
      if (!requiresPersonalConnection(code)) return false;
      onConnect();
      return true;
    });
  }

  useEffect(() => { if (!state.result) void search(state.query); }, []);

  const items = [...(result?.items ?? [])].sort((left, right) =>
    (right.startedAt ?? '').replaceAll('.', '-').localeCompare((left.startedAt ?? '').replaceAll('.', '-')));
  const openLink = (className: string) =>
    <button className={className} type="button" disabled={pending} onClick={onLink}>粘贴妙记链接</button>;

  return <MeetingFrame record={record} back={{ label: '返回会议妙记', onClick: onBack, footerLabel: '返回' }}
    viewport={{ request: restore.current, onViewportChange: snapshot => {
      if (snapshot.reason === 'scroll' || snapshot.reason === 'command') state.scrollTop = snapshot.scrollTop;
    } }}>
    <form className="meeting-search" onSubmit={() => search(input.trim())}>
      <div className="meeting-search-group">
        <label className="meeting-field meeting-field--search meeting-search-field">
          <span aria-hidden="true"><Icon name="search" size="small" /></span>
          <input type="search" aria-label="搜索最近一周的妙记" value={input} maxLength={50}
            placeholder="搜索最近一周的妙记" onChange={event => {
              state.input = event.target.value;
              setInput(state.input);
            }} />
        </label>
        <button type="submit" className="meeting-search-submit" disabled={pending}>搜索</button>
      </div>
      {openLink('meeting-link-desktop')}
    </form>
    {(!result || result.items.length > 0 || error) &&
      <div className="meeting-list-title"><h2>最近一周</h2>{openLink('ghost meeting-link-mobile')}</div>}
    {error && !previewFailed && attempt && <div><button type="button" disabled={pending}
      onClick={() => search(attempt.query, attempt.page)}>重试</button></div>}
    {pending && <p className="muted" role="status">{previewFailed ? '正在读取转写…' : '正在读取妙记…'}</p>}
    {items.length > 0 && <ul className="meeting-list meeting-list--minutes" aria-label="妙记结果">
      {items.map(item => <li key={item.source}><MeetingRow title={item.label}
        detail={[item.startedAt && formatMeetingTime(item.startedAt), item.duration].filter(Boolean).join(' · ')}
        icon="file-text" action="预览" disabled={pending}
        onClick={() => request.run(async () => {
          setPreviewFailed(true);
          await onSelect(item.source);
        }, code => {
          if (!requiresPersonalConnection(code)) return false;
          onConnect();
          return true;
        })} /></li>)}
    </ul>}
    {!pending && !error && result && !items.length && <div className="meeting-section">
      <Notice title={state.query ? '没有找到匹配的妙记' : '最近一周还没有妙记'}
        detail="试试其他关键词，或粘贴你有权限的妙记链接。" />
      <div className="meeting-row">{state.query && <button type="button" onClick={() => {
        state.input = '';
        setInput('');
        return search('');
      }}>清空搜索</button>}{openLink('meeting-link-mobile')}</div>
    </div>}
    {result?.nextPage && <div><button type="button" className="ghost" disabled={pending}
      onClick={() => search(state.query, result.nextPage ?? undefined)}>加载更多</button></div>}
  </MeetingFrame>;
}
