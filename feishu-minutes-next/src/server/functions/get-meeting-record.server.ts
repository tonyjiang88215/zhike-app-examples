import { loadTarget, type Target } from '../crm.js';

type MeetingRecordResult =
  | { kind: 'record'; name: string; accountName: string }
  | { kind: 'unavailable' };

/** Record Action 只交付记录引用，显示名仍由当前成员的 Open API 权限决定。 */
export default async function getMeetingRecord(input: Target): Promise<MeetingRecordResult> {
  try {
    const { target, account } = await loadTarget(input);
    return { kind: 'record', name: target.displayLabel, accountName: account.displayLabel };
  } catch (cause) {
    if (cause instanceof Error && 'status' in cause && (cause.status === 403 || cause.status === 404)) {
      return { kind: 'unavailable' };
    }
    throw cause;
  }
}
