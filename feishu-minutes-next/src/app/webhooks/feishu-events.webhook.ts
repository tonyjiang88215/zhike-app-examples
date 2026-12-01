import { handleMeetingEvent } from '../../server/meeting-events.js';

export const webhook = {
  methods: ['POST'],
  requestHeaders: ['x-lark-request-timestamp', 'x-lark-request-nonce', 'x-lark-signature'],
} as const;

export default async function feishuEvents(request: Request): Promise<Response> {
  return handleMeetingEvent(request);
}
