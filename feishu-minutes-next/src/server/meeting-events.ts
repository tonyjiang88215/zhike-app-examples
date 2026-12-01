import { kv } from '@77-zhike/app-sdk/server';
import { hash } from './crm.js';
import { object, verifyFeishuDelivery, type EventVerificationConfig } from './event-protocol.js';
import { minuteToken } from './feishu.js';
import { relayRecordingReady } from './recording-workflow.js';
import { reservationNumberKey, type ReservationBinding } from './reservations.js';

export const eventConfigurationKey = 'feishu-meeting-event-configuration';
const meetingEventTypes = new Set([
  'vc.meeting.meeting_started_v1',
  'vc.meeting.meeting_ended_v1',
  'vc.meeting.recording_ready_v1',
]);

function meetingTime(value: unknown) {
  return typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) * 1000 : null;
}

export async function handleMeetingEvent(request: Request): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const settings = await kv.get(eventConfigurationKey);
  if (!settings) return new Response(null, { status: 503 });
  const config: EventVerificationConfig = JSON.parse(settings);
  let delivery: Awaited<ReturnType<typeof verifyFeishuDelivery>>;
  try {
    delivery = await verifyFeishuDelivery(new Uint8Array(await request.arrayBuffer()), request.headers, config);
  } catch {
    return new Response(null, { status: 401 });
  }
  if (delivery.kind === 'challenge') return Response.json({ challenge: delivery.challenge });
  if (!meetingEventTypes.has(delivery.eventType)) return Response.json({ code: 0 });
  const isRecording = delivery.eventType === 'vc.meeting.recording_ready_v1';

  let meeting: Record<string, unknown>;
  let openId: unknown;
  try {
    meeting = object(delivery.event.meeting);
    openId = object(object(meeting.owner).id).open_id;
  } catch { return Response.json({ code: 0 }); }
  const { id: meetingId, meeting_no: meetingNo } = meeting;
  // 实测录制就绪可能将 API 预约标为 0；只有开始或结束事件可以建立会议实例归属。
  const matchesSource = meeting.meeting_source === 4 || (isRecording && meeting.meeting_source === 0);
  if (!matchesSource || typeof meetingId !== 'string' || !/^\d{1,30}$/.test(meetingId)
    || typeof meetingNo !== 'string' || !/^\d{9}$/.test(meetingNo) || typeof openId !== 'string') {
    return Response.json({ code: 0 });
  }
  const numberKey = await reservationNumberKey(config.tenantKey, openId, meetingNo);
  const reservationKey = await kv.get(numberKey);
  if (!reservationKey || await kv.get(`${numberKey}:ambiguous`)) return Response.json({ code: 0 });
  const rawBinding = await kv.get(reservationKey);
  if (!rawBinding) return Response.json({ code: 0 });
  const binding: ReservationBinding = JSON.parse(rawBinding);
  if (binding.tenantKey !== config.tenantKey || (binding.openId !== openId && binding.recordingOwner?.openId !== openId)
    || binding.meetingNo !== meetingNo) {
    return Response.json({ code: 0 });
  }

  const startedAt = meetingTime(meeting.start_time);
  const endedAt = meetingTime(meeting.end_time);
  if (!isRecording && (startedAt === null || startedAt < binding.createdAt - 1000 || startedAt > Date.parse(binding.endsAt))) {
    return Response.json({ code: 0 });
  }
  if (await kv.get(`${reservationKey}:cancelled`)) return Response.json({ code: 0 });
  if (delivery.eventType === 'vc.meeting.meeting_ended_v1' && (endedAt === null || startedAt === null || endedAt < startedAt)) {
    return Response.json({ code: 0 });
  }
  if (!isRecording) await kv.setIfAbsent(`${reservationKey}:started`, 'true');
  let source: string | undefined;
  if (isRecording && typeof delivery.event.url === 'string') {
    try { source = minuteToken(delivery.event.url); } catch { /* 录制就绪也可能没有可用妙记链接。 */ }
  }
  const key = `feishu-meeting-event:${await hash(JSON.stringify([config.tenantKey, delivery.eventId]))}`;
  const receipt = JSON.stringify({
    reserveId: isRecording ? null : binding.reserveId, meetingId, type: delivery.eventType, startedAt, endedAt,
    ...(source ? { source } : {}),
  });
  const saved = await kv.setIfAbsent(key, receipt);
  // 相同事件可在部分写入后重试，同 ID 不同事实不能改写已有归属或来源。
  if (!saved && await kv.get(key) !== receipt) return Response.json({ code: 0 });

  // 飞书录制完成事件可能早于会议开始/结束投递，且不含预约 ID。
  const instanceRef = await hash(JSON.stringify([config.tenantKey, meetingId]));
  const instanceKey = `feishu-meeting-instance:${instanceRef}`;
  if (!isRecording && !await kv.setIfAbsent(instanceKey, reservationKey) && await kv.get(instanceKey) !== reservationKey) {
    await kv.setIfAbsent(`${instanceKey}:conflict`, 'true');
  }
  if (source) {
    // 待查的妙记只按真实会议实例保存。多份不同来源保留冲突，交给后续流程核对。
    const sourceKey = `${instanceKey}:source`;
    if (!await kv.setIfAbsent(sourceKey, source) && await kv.get(sourceKey) !== source) {
      await kv.setIfAbsent(`${sourceKey}:conflict`, 'true');
    }
  }
  if (delivery.eventType === 'vc.meeting.meeting_ended_v1') {
    const endedKey = `${instanceKey}:ended`;
    const ended = JSON.stringify({ reserveId: binding.reserveId, startedAt, endedAt });
    if (!await kv.setIfAbsent(endedKey, ended) && await kv.get(endedKey) !== ended) {
      await kv.setIfAbsent(`${instanceKey}:conflict`, 'true');
    }
  }
  if (saved) console.info('已接收飞书会议事件', { type: delivery.eventType });
  if ((source || delivery.eventType === 'vc.meeting.meeting_ended_v1') && !await relayRecordingReady(instanceRef)) {
    return new Response(null, { status: 503 });
  }
  return Response.json({ code: 0 });
}
