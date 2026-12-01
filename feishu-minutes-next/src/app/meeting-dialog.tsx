import React, { useEffect, useRef, useState } from 'react';
import { showDialog, showToast } from '@77-zhike/app-sdk/client';
import { Icon, Link } from '@77-zhike/app-sdk/ui';
import { personalConnectionTemporarilyUnavailable, requiresPersonalConnection } from '../personal-connection-errors';
import getMeetingRecord from '../server/functions/get-meeting-record.server';
import connectPersonalMinutes from '../server/functions/connect-personal-minutes.server';
import importMinute from '../server/functions/import-minute.server';
import recordMinutes from '../server/functions/record-minutes.server';
import reserveMeeting from '../server/functions/reserve-meeting.server';
import { MeetingDialogShell, MeetingFrame, MeetingRow, Notice, type MeetingRecord } from './meeting-layout';
import { CancelReservation, FindReservation, ReservationForm, ReservationList } from './meeting-reservation';
import {
  connectionNotice, displayMeetingNo, formatMeetingTime, useMeetingRequest,
  type BookingDraft, type ImportResult, type Reservation, type ReserveResult, type ScheduledMeeting, type Target,
} from './meeting-state';
import { MinutePicker, type MinutePickerState } from './minute-picker';
import { RecordMinutePicker } from './record-minute-picker';

type ImportOrigin = 'recent' | 'link' | 'record-minutes';
type ConnectionReturn = ImportOrigin | 'reserve';
type ImportSource = { source: string; recordingRef?: never } | { recordingRef: string; source?: never };
type Preview = Extract<ImportResult, { kind: 'preview' }>;
type Saved = Extract<ImportResult, { kind: 'saved' }>;
type Reserved = Extract<ReserveResult, { kind: 'reserved' }>;
type Step =
  | { kind: 'home' | 'record-minutes' | 'recent' | 'link' | 'reserve' | 'reservations' | 'find-reserve' }
  | { kind: 'connect'; returnTo: ConnectionReturn }
  | { kind: 'confirm-import'; selection: ImportSource; origin: ImportOrigin; preview: Preview }
  | { kind: 'cancel-reserve'; meeting: ScheduledMeeting }
  | { kind: 'imported'; result: Saved; recordingRef?: string }
  | { kind: 'reserved'; result: Reserved; booking: Reservation }
  | { kind: 'verify-reserve'; code: string };

type Session = {
  reservationConnected?: boolean;
  record?: MeetingRecord;
  booking?: BookingDraft;
  picker: MinutePickerState;
  link: string;
  unconfirmedCancellation?: string;
};

const titles: Record<Step['kind'], string | undefined> = {
  home: undefined, 'record-minutes': '导入妙记', recent: '我的妙记', link: '粘贴妙记链接', reserve: undefined,
  connect: '连接飞书',
  'confirm-import': '确认导入', reservations: '我的预约', 'cancel-reserve': '取消预约',
  'find-reserve': '用会议号找回', imported: '转写已归档', reserved: '会议已创建', 'verify-reserve': '核对预约结果',
};

export async function runMeetingDialogs(target: Target) {
  await showDialog({ title: '飞书会议', size: 'content', Dialog: ({ hideDialog }) =>
    <MeetingDialogFlow target={target} close={hideDialog} /> });
}

type Advance = (next?: Step) => void;

function MeetingDialogFlow({ target, close }: { target: Target; close(): void }) {
  const [session] = useState<Session>(() => ({
    picker: { query: '', input: '', result: null, scrollTop: 0 }, link: '',
  }));
  const [step, setStep] = useState<Step>({ kind: 'home' });
  const current = useRef<Step | undefined>(step);
  useEffect(() => () => { current.current = undefined; }, []);

  function advance(next?: Step) {
    if (current.current !== step) return;
    if (next?.kind === 'reserve' && session.record) {
      session.booking ??= { topic: session.record.name.slice(0, 100), period: '60',
        customEnd: new Date(Date.now() + 3_600_000).toISOString() };
    }
    current.current = next;
    if (next) setStep(next);
    else close();
  }

  return <>
    {step.kind !== 'reserve' && <MeetingDialogShell title={titles[step.kind]}>
      <MeetingStep key={step.kind} target={target} step={step} session={session} advance={advance} />
    </MeetingDialogShell>}
    {/* 返回时保留宿主表单的草稿，主题无需通过逐字事件同步。 */}
    {session.booking && session.record && <div style={{ display: step.kind === 'reserve' ? 'block' : 'none' }}>
      <ReservationForm record={session.record} draft={session.booking} onBack={() => advance({ kind: 'home' })}
        active={step.kind === 'reserve'}
        connectionRequired={session.reservationConnected !== true}
        onConnect={() => advance({ kind: 'connect', returnTo: 'reserve' })}
        onUnconfirmed={code => advance({ kind: 'verify-reserve', code })}
        onReserve={async (fields: Reservation, active) => {
          if (current.current !== step || step.kind !== 'reserve') return;
          const result = await reserveMeeting({ ...target, ...fields, action: 'reserve', confirmed: true });
          if (active() && current.current === step && result.kind === 'reserved') {
            session.booking = undefined;
            advance({ kind: 'reserved', result, booking: fields });
          }
        }} />
    </div>}
  </>;
}

function Home({ target, session, advance }: { target: Target; session: Session; advance: Advance }) {
  const [record, setRecord] = useState(session.record);
  const label = target.object === 'accounts' ? '客户' : '商机';
  const request = useMeetingRequest(() => `暂时无法读取当前${label}，请重试。`);
  function load() {
    return request.run(async active => {
      const names = await getMeetingRecord(target);
      if (!active()) return;
      if (names.kind === 'unavailable') {
        await showToast({ tone: 'error', message: '当前记录已不可访问。' }).catch(() => {});
        if (active()) advance();
        return;
      }
      session.record = { label, name: names.name, accountName: names.accountName };
      setRecord(session.record);
    });
  }
  useEffect(() => { if (!session.record) void load(); }, []);

  const start = (kind: 'reserve' | 'record-minutes') => request.run(async active => {
    const state = await connectPersonalMinutes({ ...target, send: false });
    if (!active()) return;
    if (kind === 'reserve') {
      session.reservationConnected = state.kind === 'connected';
      advance({ kind });
    } else advance(state.kind === 'connected' ? { kind } : { kind: 'connect', returnTo: kind });
  });

  return <MeetingFrame record={record} footer={<button className="meeting-desktop" type="button" onClick={() => advance()}>关闭</button>}>
    {record ? <>
      <ul className="meeting-list meeting-list--entries" aria-label="飞书会议操作">
        <li><MeetingRow title="预约会议"
          detail="创建入会链接，开启自动归档后可保存会议记录。"
          icon="calendar-plus" featured disabled={request.pending} onClick={() => start('reserve')} /></li>
        <li><MeetingRow title="导入妙记" detail="选择当前记录关联的妙记，或导入我的妙记。"
          icon="file-text" disabled={request.pending} onClick={() => start('record-minutes')} /></li>
      </ul>
      <div className="meeting-follow-up">
        <MeetingRow title="我的预约" detail="查看、进入或取消我在这条记录发起的会议"
          mobileDetail="查看我在当前记录发起的会议。"
          icon="clock" action="查看预约" onClick={() => advance({ kind: 'reservations' })} />
      </div>
    </> : request.error ? <div className="meeting-section">
      <div className="meeting-row">
        <button type="button" onClick={() => advance()}>返回原记录</button>
        <button type="button" className="ghost" onClick={load}>重试</button>
      </div>
    </div> : <p role="status" className="muted">正在读取当前{label}…</p>}
  </MeetingFrame>;
}

function MeetingStep({ target, step, session, advance }: {
  target: Target; step: Step; session: Session; advance: Advance;
}) {
  const record = session.record;
  if (step.kind === 'home' || !record) return <Home target={target} session={session} advance={advance} />;

  const home = () => advance({ kind: 'home' });
  const reservations = () => advance({ kind: 'reservations' });
  const recorded = () => advance({ kind: 'record-minutes' });
  const recent = () => advance({ kind: 'recent' });
  const openLink = () => advance({ kind: 'link' });
  const preview = async (origin: ImportOrigin, selection: ImportSource, active = () => true) => {
    const result = await importMinute({ ...target, ...selection, action: 'preview' });
    if (active() && result.kind === 'preview') advance({ kind: 'confirm-import', selection, origin, preview: result });
  };

  switch (step.kind) {
    case 'record-minutes':
      return <RecordMinutePicker target={target} record={record} onBack={home} onPersonal={recent}
        onConnect={() => advance({ kind: 'connect', returnTo: 'record-minutes' })}
        onPending={(recordingRef, active) => preview('record-minutes', { recordingRef }, active)}
        onArchived={(result, recordingRef) => advance({ kind: 'imported', result,
          ...(result.notificationPending ? { recordingRef } : {}),
        })} />;
    case 'recent':
      return <MinutePicker target={target} record={record} state={session.picker}
        onBack={recorded} onLink={openLink} onSelect={source => preview('recent', { source })}
        onConnect={() => advance({ kind: 'connect', returnTo: 'recent' })} />;
    case 'connect':
      return <PersonalMinutesAuthorization target={target} record={record} onBack={home} onConnected={() => {
        session.picker.result = null;
        if (step.returnTo === 'reserve') session.reservationConnected = true;
        advance({ kind: step.returnTo });
      }} />;
    case 'link':
      return <LinkForm record={record} session={session} onBack={recent} onPreview={source => preview('link', { source })}
        onConnect={() => advance({ kind: 'connect', returnTo: 'link' })} />;
    case 'confirm-import':
      return <ConfirmImport target={target} record={record} step={step} advance={advance} />;
    case 'reservations':
      return <ReservationList target={target} record={record} onBack={home} checking={session.unconfirmedCancellation}
        onFind={() => advance({ kind: 'find-reserve' })} onCancel={meeting => advance({ kind: 'cancel-reserve', meeting })} />;
    case 'find-reserve':
      return <FindReservation target={target} record={record} onBack={reservations} onFound={reservations} />;
    case 'cancel-reserve':
      return <CancelReservation target={target} record={record} meeting={step.meeting} onBack={reservations}
        onCancelled={reservations} onUnconfirmed={() => {
          session.unconfirmedCancellation = step.meeting.reserveId;
          reservations();
        }} />;
    case 'verify-reserve': {
      const created = step.code === 'reservation_activity_pending' || step.code === 'reservation_activity_reconciliation_required';
      return <MeetingFrame record={record} back={{ label: '返回预约会议',
        onClick: () => advance({ kind: 'reserve' }) }}
        footer={<button type="button" className="primary" onClick={reservations}>查看我的预约</button>}>
        <Notice title={created ? '飞书会议已创建，预约动态待核对' : '暂时无法确认是否创建成功'}
          detail={created ? '可以从「我的预约」打开会议。' : '请先在「我的预约」或飞书里核对。'} alert />
        <p className="muted">保留这次填写的主题和有效期。回到表单前先确认是否已有同一场会议。</p>
        <hr className="meeting-rule" />
        <div className="meeting-section"><h2>本次填写</h2><p>{session.booking?.topic}</p>
          {session.booking?.attempt && <p className="muted">入会链接有效至 {formatMeetingTime(session.booking.attempt.endsAt)}</p>}
        </div>
      </MeetingFrame>;
    }
    case 'imported':
      return <ImportedMeeting target={target} record={record} step={step} onDone={() => advance()} />;
    case 'reserved':
      return <MeetingFrame record={record} back={{ label: '返回飞书会议', onClick: home }} footer={<>
        <button className="meeting-desktop" type="button" onClick={reservations}>我的预约</button>
        <div className="meeting-actions primary"><Link href={step.result.url}>打开飞书会议</Link></div>
      </>}>
        <div className="meeting-desktop"><Notice title={step.booking.topic}
          detail={`入会链接已生效 · ${formatMeetingTime(step.booking.endsAt, 'deadline')} 前可加入。`} /></div>
        <div className="meeting-mobile"><Notice icon="check" title="入会链接已生效"
          detail={`${formatMeetingTime(step.booking.endsAt, 'deadline')} 前可加入。`} /></div>
        <dl className="meeting-card">
          <div className="meeting-list-title"><dt>飞书会议号</dt><dd><strong>{displayMeetingNo(step.result.meetingNo)}</strong></dd></div>
          <hr className="meeting-rule" /><div><dt>入会链接</dt><dd className="meeting-selectable">{step.result.url}</dd></div>
        </dl>
        <div className="meeting-mobile"><MeetingRow title="查看我的预约"
          detail="稍后也能从这条记录进入会议。" icon="clock" onClick={reservations} /></div>
      </MeetingFrame>;
  }
}

function ImportedMeeting({ target, record, step, onDone }: {
  target: Target; record: MeetingRecord; step: Extract<Step, { kind: 'imported' }>; onDone(): void;
}) {
  const [accepted, setAccepted] = useState(false);
  const request = useMeetingRequest(() => '通知暂未受理，原附件已保存。');
  const ref = step.recordingRef;
  const retry = () => request.run(async active => {
    if (!ref) return;
    const result = await recordMinutes({ ...target, action: 'notify', ref });
    if (result.kind !== 'notification' || !result.accepted) throw new Error('notification_unavailable');
    if (active()) setAccepted(true);
  });

  return <MeetingFrame record={record} footer={<>
    {ref && !accepted && <button type="button" className="ghost" disabled={request.pending} onClick={retry}>
      {request.pending ? '正在提交…' : '重试提交通知'}
    </button>}
    <button type="button" className="primary" onClick={onDone}>完成</button>
  </>}>
    <Notice title="完整转写已保存" detail={accepted ? '归档通知已受理。'
      : `回到当前${record.label}的「附件」，可打开原件或发起 AI 协助。`} />
    {step.result.notificationPending && !accepted && <p className="muted">通知暂未受理，可重试提交。</p>}
    <div className="meeting-card meeting-row">
      <Icon name="file-text" /><div className="meeting-row__text"><h3>{step.result.fileName}</h3>
        <p className="muted">保存位置 · {step.result.targetName} / 附件</p>
      </div>
    </div>
  </MeetingFrame>;
}

function PersonalMinutesAuthorization({ target, record, onBack, onConnected }: {
  target: Target; record: MeetingRecord; onBack(): void; onConnected(): void;
}) {
  const [connection, setConnection] = useState<{
    links: { url: string; mobileUrl: string } | null; canSend: boolean;
  }>();
  const request = useMeetingRequest(() => '暂时无法查询连接或发送提醒，请从飞书 App 的连接页继续。');
  function check(send: boolean) {
    return request.run(async active => {
      const result = await connectPersonalMinutes({ ...target, send });
      if (!active()) return;
      if (result.kind === 'connected') { onConnected(); return; }
      setConnection(result);
      if (result.kind === 'sent') {
        await showToast({ tone: 'success', message: '已发送连接提醒。' }).catch(() => {});
      }
    });
  }
  useEffect(() => { void check(false); }, []);
  const temporaryNotice = request.error === personalConnectionTemporarilyUnavailable ? connectionNotice(request.error) : undefined;
  return <MeetingFrame record={record} back={{ label: '返回飞书会议', onClick: onBack, footerLabel: '返回' }}
    footer={<button type="button" className="primary" disabled={request.pending} onClick={() => check(false)}>
      {temporaryNotice ? '重试' : '我已连接'}
    </button>}>
    {temporaryNotice ? <Notice {...temporaryNotice} alert /> : <>
      <Notice title="连接个人飞书" detail="在飞书 App 的「连接」页完成个人级连接，再回到当前记录继续。" />
      <div className="meeting-row">
        {connection?.links && <>
          <div className="meeting-actions meeting-desktop"><Link href={connection.links.url}>连接飞书</Link></div>
          <div className="meeting-actions meeting-mobile"><Link href={connection.links.mobileUrl}>连接飞书</Link></div>
        </>}
        {connection?.canSend && <button type="button" className="ghost" disabled={request.pending}
          onClick={() => check(true)}>发送飞书提醒</button>}
      </div>
    </>}
  </MeetingFrame>;
}

function LinkForm({ record, session, onBack, onPreview, onConnect }: {
  record: MeetingRecord; session: Session; onBack(): void; onPreview(source: string): Promise<void>; onConnect(): void;
}) {
  const [source, setSource] = useState(session.link);
  const request = useMeetingRequest(code => code === 'feishu_minute_source_invalid' ? '请填写有效的飞书妙记链接。'
    : '暂时无法读取转写。请检查链接及飞书的查看和导出权限。');
  const connection = connectionNotice(request.error);
  const submit = () => request.run(async () => { if (source.trim()) await onPreview(source.trim()); }, code => {
    if (!requiresPersonalConnection(code)) return false;
    onConnect();
    return true;
  });
  return <MeetingFrame record={record} submit={submit}
    back={{ label: '返回妙记列表', onClick: onBack, disabled: request.pending,
      footerLabel: '返回妙记列表', showFooterOnMobile: Boolean(request.error) }}
    footer={<button type="submit" className="primary" disabled={!source.trim() || request.pending}>
      {request.pending ? '正在读取转写…' : request.error && (!connection || connection.retryable) ? '重新预览' : '预览转写'}
    </button>}>
    <div className="meeting-section meeting-desktop"><h2>复制飞书妙记的分享链接</h2>
      <p className="muted">可以补录七天以前的会议，或导入别人分享给你的妙记。</p>
    </div>
    <label className="meeting-field meeting-field--link">
      妙记链接
      <input type="url" value={source} maxLength={2048} placeholder="https://企业.feishu.cn/minutes/…"
        disabled={request.pending} onChange={event => {
          session.link = event.target.value;
          setSource(session.link);
          request.clearError();
        }} />
    </label>
    <p className="muted meeting-desktop">你在飞书需要有查看和导出转写的权限。</p>
    {!request.error && <p className="muted meeting-mobile">可导入较早的妙记，也可使用别人分享给你的链接。请确认你在飞书里有查看和导出权限。</p>}
  </MeetingFrame>;
}

function ConfirmImport({ target, record, step, advance }: {
  target: Target; record: MeetingRecord; step: Extract<Step, { kind: 'confirm-import' }>; advance: Advance;
}) {
  const request = useMeetingRequest(code => {
    if (code === 'archive_confirmation_required') return '转写已更新，请重新预览。';
    if (code === 'archive_reconciliation_required') return '这份妙记有一笔未确认的历史导入，请先核对当前记录的附件。';
    return '暂时无法确认是否保存。请检查当前记录的附件后重试。';
  });
  const { preview, selection, origin } = step;
  const stale = request.error === 'archive_confirmation_required';
  const submit = () => request.run(async active => {
    if (stale) {
      const refreshed = await importMinute({ ...target, ...selection, action: 'preview' });
      if (active() && refreshed.kind === 'preview') advance({ ...step, preview: refreshed });
      return;
    }
    const result = await importMinute({ ...target, ...selection, action: 'save', confirmation: preview.confirmation, confirmed: true });
    if (active() && result.kind === 'saved') advance({
      kind: 'imported', result, ...(selection.recordingRef && result.notificationPending ? { recordingRef: selection.recordingRef } : {}),
    });
  }, code => {
    if (!requiresPersonalConnection(code)) return false;
    advance({ kind: 'connect', returnTo: origin });
    return true;
  });

  return <MeetingFrame record={{ ...record, name: preview.targetName, accountName: preview.accountName }} submit={submit}
    back={{ label: origin === 'link' ? '返回修改链接' : '返回妙记列表', onClick: () => advance({ kind: origin }),
      disabled: request.pending, footerLabel: '返回' }}
    footer={<button type="submit" className="primary" disabled={request.pending}>
      {request.pending ? '正在处理…' : stale ? '重新预览' : `保存到当前${record.label}`}
    </button>}>
    <div className="meeting-card">
      <h2>{preview.title}</h2>
      <p className="muted">{preview.recordingTime ? `${formatMeetingTime(preview.recordingTime.startsAt)} · ` : ''}飞书妙记</p>
      <hr className="meeting-rule" /><h3>转写节选</h3>
      <div className="meeting-clip" aria-label="转写节选"><p>{preview.preview.slice(0, 1000)}</p></div>
      <p className="muted">保存时会归档完整转写。</p>
    </div>
  </MeetingFrame>;
}
