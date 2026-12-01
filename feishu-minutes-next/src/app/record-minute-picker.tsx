import React, { useEffect, useState } from 'react';
import { requiresPersonalConnection } from '../personal-connection-errors';
import recordMinutes from '../server/functions/record-minutes.server';
import { MeetingFrame, MeetingRow, Notice, type MeetingRecord } from './meeting-layout';
import { formatMeetingTime, useMeetingRequest, type Target } from './meeting-state';

type Result = Awaited<ReturnType<typeof recordMinutes>>;
type Page = Extract<Result, { kind: 'list' }>;
type Archived = Extract<Result, { kind: 'saved' }>;

export function RecordMinutePicker({ target, record, onBack, onPersonal, onArchived, onConnect, onPending }: {
  target: Target; record: MeetingRecord; onBack(): void; onPersonal(): void;
  onArchived(result: Archived, ref: string): void; onConnect(): void;
  onPending(ref: string, isActive: () => boolean): Promise<void>;
}) {
  const [page, setPage] = useState<Page>();
  const [needsReview, setNeedsReview] = useState(false);
  const request = useMeetingRequest(() => '暂时无法读取会议资料，请重试。');

  async function load(before?: NonNullable<Page['nextBefore']>) {
    const result = await recordMinutes({ ...target, action: 'list', ...(before ? { before } : {}) });
    if (result.kind === 'list') setPage(previous => before && previous
      ? { ...result, items: [...new Map([...previous.items, ...result.items].map(item => [item.ref, item])).values()] }
      : result);
  }

  const requireConnection = (code: string) => {
    if (!requiresPersonalConnection(code)) return false;
    onConnect();
    return true;
  };
  const refresh = () => request.run(async () => { await load(); }, requireConnection);
  useEffect(() => { void refresh(); }, []);

  function select(ref: string) {
    return request.run(async active => {
      const result = await recordMinutes({ ...target, action: 'use', ref });
      if (!active()) return;
      setNeedsReview(result.kind === 'needs_review');
      if (result.kind === 'saved') onArchived(result, ref);
      else if (result.kind === 'pending') await onPending(ref, active);
    }, requireConnection);
  }

  return <MeetingFrame record={record} back={{ label: '返回飞书会议', onClick: onBack, footerLabel: '返回' }}>
    <div className="meeting-list-title"><h3>当前记录关联的会议</h3>
      <button className="ghost" type="button" disabled={request.pending} onClick={onPersonal}>我的妙记</button>
    </div>
    {request.pending && <p role="status" className="muted">正在读取会议资料…</p>}
    {needsReview && <Notice title="归档结果待核对" detail="请先查看原记录的附件，或请管理员核对这次工作流的回执。" />}
    {page?.items.length ? <ul className="meeting-list meeting-list--minutes" aria-label="当前记录关联的妙记">
      {page.items.map(item => <li key={item.ref}><MeetingRow title={item.title} icon="file-text"
        detail={formatMeetingTime(item.startedAt)} action={item.archived ? '查看已保存附件' : item.needsReview ? '待核对' : '待归档'}
        disabled={request.pending} onClick={() => select(item.ref)} /></li>)}
    </ul> : page && <Notice title="暂无关联的妙记" detail="从这条记录预约的会议，录制就绪后会显示在这里。" />}
    <div className="meeting-row">
      {(request.error || page) && <button className="ghost" type="button" disabled={request.pending} onClick={refresh}>刷新</button>}
      {page?.nextBefore && <button className="ghost" type="button" disabled={request.pending}
        onClick={() => request.run(() => load(page.nextBefore ?? undefined), requireConnection)}>加载更多</button>}
    </div>
  </MeetingFrame>;
}
