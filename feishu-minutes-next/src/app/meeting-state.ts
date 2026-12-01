import { useEffect, useRef, useState } from 'react';
import { showToast } from '@77-zhike/app-sdk/client';
import { personalConnectionTemporarilyUnavailable, requiresPersonalConnection } from '../personal-connection-errors';
import type importMinute from '../server/functions/import-minute.server';
import type reserveMeeting from '../server/functions/reserve-meeting.server';

export type Target = Pick<Parameters<typeof importMinute>[0], 'object' | 'recordId'>;
export type ImportResult = Awaited<ReturnType<typeof importMinute>>;
export type ReserveResult = Awaited<ReturnType<typeof reserveMeeting>>;
export type ReservationPage = Extract<ReserveResult, { kind: 'list' }>;
export type ScheduledMeeting = ReservationPage['items'][number];
export type Reservation = { topic: string; endsAt: string };
export type BookingDraft = { topic: string; period: '30' | '60' | 'custom'; customEnd: string; attempt?: Reservation };

export function errorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return error instanceof Error ? error.message : '';
}

export function connectionNotice(code: string) {
  if (code === personalConnectionTemporarilyUnavailable) {
    return { title: '个人飞书连接暂不可用', detail: '请稍后重试当前操作。', retryable: true };
  }
  if (requiresPersonalConnection(code)) {
    return { title: '个人飞书连接暂不可用', detail: '在飞书 App 的「连接」页完成个人级连接，再回到当前记录继续。' };
  }
  if (code === 'feishu_member_link_required') {
    return { title: '飞书连接与已匹配账号不一致', detail: '请联系工作区管理员核对成员匹配，再回到当前记录。' };
  }
}

export function useMeetingRequest(errorMessage: (code: string) => string) {
  const active = useRef(true);
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function run(task: (isActive: () => boolean) => Promise<void>, onError?: (code: string) => boolean) {
    if (running.current || !active.current) return;
    running.current = true;
    setPending(true);
    setError('');
    try {
      await task(() => active.current);
    } catch (cause) {
      const code = errorCode(cause);
      if (active.current && !onError?.(code)) {
        setError(code || 'meeting_request_failed');
        const connection = connectionNotice(code);
        void showToast({ tone: 'error', message: connection ? `${connection.title}。${connection.detail}` : errorMessage(code) })
          .catch(() => {});
      }
    } finally {
      running.current = false;
      if (active.current) setPending(false);
    }
  }
  return { pending, error, run, clearError: () => setError('') };
}

const meetingDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
});
const meetingTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const meetingDay = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short' });

export function formatMeetingTime(value: string, mode: 'date' | 'date-time' | 'deadline' = 'date-time') {
  const date = new Date(/^\d{4}[.-]\d{2}[.-]\d{2} \d{2}:\d{2}$/.test(value)
    ? value.replaceAll('.', '-').replace(' ', 'T') + ':00+08:00' : value);
  if (!Number.isFinite(date.getTime())) return value;
  const parts = meetingDate.formatToParts(date);
  const month = parts.find(part => part.type === 'month')?.value;
  const dayOfMonth = parts.find(part => part.type === 'day')?.value;
  const day = `${month} 月 ${dayOfMonth} 日`;
  if (mode === 'date') return day;
  const label = mode === 'deadline' && meetingDay.format(date) === meetingDay.format(Date.now()) ? '今天' : day;
  return `${label} ${meetingTime.format(date)}`;
}

export function displayMeetingNo(value: string) {
  return value.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
}
