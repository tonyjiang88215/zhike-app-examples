import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { runMeetingDialogs } from '../../meeting-dialog';

export default defineFrontendExtension({
  key: 'reserve-feishu-meeting',
  type: 'record-action',
  label: '飞书会议',
  icon: 'video',
  objects: ['accounts', 'opportunities'],
  async onTrigger({ object, recordId }) {
    if (object === 'accounts' || object === 'opportunities') {
      await runMeetingDialogs({ object, recordId });
    }
  },
});
