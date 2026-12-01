import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Button, Icon, Link, UserConnectionButton } from '@77-zhike/app-sdk/ui';
import { requiresPersonalConnection } from '../personal-connection-errors';
import reserveMeeting from '../server/functions/reserve-meeting.server';
import { MeetingDialogShell, MeetingFrame, Notice, type MeetingRecord } from './meeting-layout';
import {
  connectionNotice, displayMeetingNo, formatMeetingTime, useMeetingRequest,
  type BookingDraft, type Reservation, type ReservationPage, type ScheduledMeeting, type Target,
} from './meeting-state';

const periods = [['30', '30 分钟'], ['60', '1 小时'], ['custom', '自定义']] as const;
const reservationStatus: Record<ScheduledMeeting['status'], string> = {
  scheduled: '可入会', started: '已开过', cancelled: '已取消', expired: '已过期', history: '历史预约',
};

const reservationDetail = {
  started: '飞书会议', cancelled: '入会链接已失效', expired: '入会链接已过期', history: '飞书会议',
};
type RecordProps = { target: Target; record: MeetingRecord; onBack(): void };

export function ReservationForm({ record, draft, onBack, onReserve, onUnconfirmed, onConnect, connectionRequired, active = true }: {
  active?: boolean;
  connectionRequired?: boolean;
  record: MeetingRecord;
  draft: BookingDraft;
  onBack(): void;
  onReserve(input: Reservation, active: () => boolean): Promise<void>;
  onUnconfirmed(code: string): void;
  onConnect(): void;
}) {
  const [period, setPeriod] = useState(draft.period);
  const [connected, setConnected] = useState(connectionRequired !== true);
  const [authorizationFlow, setAuthorizationFlow] = useState(connectionRequired === true);
  const connectionCompleted = useCallback(() => setConnected(true), []);
  useEffect(() => {
    setConnected(connectionRequired !== true);
    if (connectionRequired) setAuthorizationFlow(true);
  }, [connectionRequired]);
  const request = useMeetingRequest(code => code === 'invalid_meeting_time' ? '请选择晚于当前时间的截止时间。'
    : code === 'reservation_cancelled' ? '这场预约已取消，请调整主题或有效期。' : '请检查会议主题后再试。');
  const form = useForm({ schema: { fields: {
    topic: { type: 'string', label: '会议主题', maxLength: 100 },
    endsAt: { type: 'dateTime', label: '有效截止时间' },
  } }, initialValues: { topic: draft.topic, endsAt: draft.customEnd || null } });

  function submit(values: { topic: string; endsAt: string | null }) {
    const topic = values.topic.trim();
    draft.topic = values.topic;
    const endsAt = draft.period === 'custom'
      ? values.endsAt
      : (draft.attempt?.topic === topic ? draft.attempt.endsAt : undefined)
        ?? new Date(Date.now() + Number(draft.period) * 60_000).toISOString();
    return request.run(async active => {
      if (!topic) throw new Error('meeting_topic_invalid');
      if (!endsAt || !Number.isFinite(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.now()) {
        throw new Error('invalid_meeting_time');
      }
      draft.attempt = { topic, endsAt };
      await onReserve(draft.attempt, active);
    }, code => {
      if (requiresPersonalConnection(code)) {
        setConnected(false);
        setAuthorizationFlow(true);
        return true;
      }
      if (connectionNotice(code) || code === 'invalid_meeting_time' || code === 'meeting_topic_invalid'
        || code === 'reservation_cancelled') return false;
      onUnconfirmed(code);
      return true;
    });
  }

  return <form.Form onSubmit={submit}><MeetingDialogShell title="预约会议" footer={<>
    <Button variant="outline" disabled={request.pending} onClick={onBack}>返回</Button>
    {authorizationFlow && active && <UserConnectionButton label="连接飞书并继续"
      onConnected={connectionCompleted} onFallback={onConnect} disabled={connected || request.pending} />}
    {connected && <form.SubmitButton disabled={request.pending}>
      {request.pending ? '正在创建…' : '创建飞书会议'}
    </form.SubmitButton>}
  </>}><MeetingFrame record={record}>
    <div className="meeting-field meeting-field--topic"><form.TextInput name="topic" disabled={request.pending} /></div>
    <fieldset className="meeting-period">
      <legend>入会链接有效期</legend>
      <div className="meeting-pills">{periods.map(([key, label]) => <button key={key} type="button"
        className={period === key ? 'selected' : ''} aria-pressed={period === key}
        disabled={request.pending} onClick={() => {
          if (draft.period === key) return;
          draft.period = key;
          draft.attempt = undefined;
          setPeriod(key);
          request.clearError();
        }}>{label}</button>)}</div>
      {period === 'custom' && <div className="meeting-field meeting-field--date">
        <form.DateTimeInput name="endsAt" disabled={request.pending} />
      </div>}
      <p className="muted">{period === 'custom' ? '请选择晚于当前时间的截止时间。'
        : '链接创建后立即可用，到期后无法用它入会。'}</p>
    </fieldset>
    <div className="meeting-row meeting-recording-note">
      <span className="meeting-icon" aria-hidden="true"><Icon name="video" /></span>
      <div className="meeting-row__text"><h3>自动录制已开启</h3>
        <p className="muted">你可以在飞书会议中管理录制。自动归档开启后，会议记录将保存到当前记录。</p>
      </div>
    </div>
  </MeetingFrame></MeetingDialogShell></form.Form>;
}

export function ReservationList({ target, record, onBack, onFind, onCancel, checking }: RecordProps & {
  onFind(): void; onCancel(meeting: ScheduledMeeting): void; checking?: string;
}) {
  const [page, setPage] = useState<ReservationPage>();
  const [lastRequest, setLastRequest] = useState<number>();
  const request = useMeetingRequest(() => '暂时无法读取预约，请重试。');
  function load(before?: number) {
    return request.run(async active => {
      setLastRequest(before);
      const result = await reserveMeeting({ ...target, action: 'list', ...(before ? { before } : {}) });
      if (result.kind !== 'list' || !active()) return;
      setPage(previous => before && previous
        ? { ...result, items: [...new Map([...previous.items, ...result.items].map(item => [item.reserveId, item])).values()] }
        : result);
    });
  }
  useEffect(() => { void load(); }, []);

  const unresolved = checking && (!page || page.items.some(item => item.reserveId === checking && item.status === 'scheduled'));
  const connection = connectionNotice(request.error);

  return <MeetingFrame record={record} back={{ label: '返回飞书会议', onClick: onBack, footerLabel: '返回' }}>
    <div className="meeting-list-toolbar">
      <button className="ghost" type="button" onClick={onFind}>用会议号找回</button>
    </div>
    {unresolved && <Notice title="请核对取消结果" detail="目前还无法确认是否取消。请刷新列表，或到飞书查看会议状态。" alert />}
    {request.pending && <p className="muted" role="status">正在读取预约…</p>}
    {page && page.items.length === 0 && <Notice title="你还没有在这条记录发起预约" />}
    {page && page.items.length > 0 && <ul className="meeting-list meeting-bookings" aria-label="我的预约">
      {page.items.map(meeting => <li className="meeting-booking" key={meeting.reserveId}>
        <div className="meeting-row">
          <span className="meeting-icon" aria-hidden="true"><Icon name="video" /></span>
          <div className="meeting-row__text">
            <div className="meeting-title-row"><h3>{meeting.topic}</h3>
              <span className={meeting.status === 'scheduled' ? 'meeting-badge meeting-badge--scheduled' : 'meeting-badge'}>
                {reservationStatus[meeting.status]}
              </span>
            </div>
            <p className="muted">{meeting.status === 'scheduled'
              ? `${displayMeetingNo(meeting.meetingNo)} · ${formatMeetingTime(meeting.endsAt, 'deadline')} 前可入会`
              : [meeting.createdAt ? formatMeetingTime(new Date(meeting.createdAt).toISOString(), 'date') : '', reservationDetail[meeting.status]]
                .filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {meeting.status === 'scheduled' && <div className="meeting-row meeting-booking-actions">
          <div className="meeting-actions primary"><Link href={`https://vc.feishu.cn/j/${meeting.meetingNo}`}>进入会议</Link></div>
          <button type="button" className="ghost" disabled={request.pending || checking === meeting.reserveId}
            onClick={() => onCancel(meeting)}>取消预约</button>
        </div>}
      </li>)}
    </ul>}
    {request.error && (!connection || connection.retryable) && <div><button type="button" disabled={request.pending}
      onClick={() => load(lastRequest)}>重试</button></div>}
    {unresolved && !request.error && <div><button type="button" disabled={request.pending}
      onClick={() => load()}>刷新预约</button></div>}
    {page?.nextBefore && <div><button type="button" className="ghost" disabled={request.pending}
      onClick={() => load(page.nextBefore ?? undefined)}>更早的预约</button></div>}
  </MeetingFrame>;
}

export function FindReservation({ target, record, onBack, onFound }: RecordProps & { onFound(): void }) {
  const [value, setValue] = useState('');
  const request = useMeetingRequest(() => '未找到预约。请核对会议号，并确认这是你在当前记录发起的会议。');
  const normalized = value.replace(/\s/g, '');
  const valid = /^\d{9}$/.test(normalized);
  const submit = () => request.run(async active => {
    if (!valid) return;
    const result = await reserveMeeting({ ...target, action: 'find', meetingNo: normalized });
    if (active() && result.kind === 'found') onFound();
  });
  return <MeetingFrame record={record} submit={submit}
    back={{ label: '返回我的预约', onClick: onBack, disabled: request.pending, footerLabel: '返回我的预约' }}
    footer={<button type="submit" className="primary" disabled={!valid || request.pending}>
      {request.pending ? '正在查找…' : '查找预约'}
    </button>}>
    <label className="meeting-field meeting-field--number">
      飞书会议号
      <input type="tel" value={value} maxLength={16} placeholder="输入 9 位会议号"
        disabled={request.pending} onChange={event => setValue(event.target.value)} />
    </label>
    <div className="meeting-card meeting-desktop">
      <h3>只查找我在这条记录发起的会议</h3>
      <p className="muted">请先到飞书核对会议号。找回后，它会重新出现在「我的预约」。</p>
    </div>
    <p className="muted meeting-mobile">只查找你在这条记录发起的预约。找回后会出现在「我的预约」。</p>
  </MeetingFrame>;
}

export function CancelReservation({ target, record, meeting, onBack, onCancelled, onUnconfirmed }: RecordProps & {
  meeting: ScheduledMeeting;
  onCancelled(): void;
  onUnconfirmed(): void;
}) {
  const request = useMeetingRequest(() => '暂时无法取消预约，请稍后重试。');
  const submit = () => request.run(async active => {
    const result = await reserveMeeting({ ...target, action: 'cancel', reserveId: meeting.reserveId });
    if (active() && result.kind === 'cancelled') onCancelled();
  }, code => {
    if (connectionNotice(code)) return false;
    onUnconfirmed();
    return true;
  });
  return <MeetingFrame record={record}
    footer={<>
      <button type="button" disabled={request.pending} onClick={onBack}>保留预约</button>
      <button type="button" className="primary" disabled={request.pending} onClick={submit}>
        {request.pending ? '正在取消…' : '确认取消预约'}
      </button>
    </>}>
    <Notice icon="triangle-alert" title={`取消「${meeting.topic}」？`} detail="取消成功后，原入会链接将失效。" />
    <p className="muted">如果会议已开始，请到飞书查看当前状态。</p>
  </MeetingFrame>;
}
