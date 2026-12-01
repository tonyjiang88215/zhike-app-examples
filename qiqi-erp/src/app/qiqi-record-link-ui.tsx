import React from 'react';
import { openExternalUrl } from '@77-zhike/app-sdk/client';
import { Button, Stack, TextBlock } from '@77-zhike/app-sdk/ui';
import createQiqiRecordUrl from '../server/functions/create-qiqi-record-url.server';
import { preprojectFeedback } from './preproject-feedback.js';

type RecordLinkProps = {
  objectType: 'Project' | 'Reimburse';
  objectId: string;
  billTypeId: string | null;
  label: string;
};

export async function openQiqiRecord(input: RecordLinkProps) {
  // 一次性 code 只在点击时签发，随后交给宿主打开新页签。
  const { url } = await createQiqiRecordUrl({ objectType: input.objectType,
    objectId: input.objectId, billTypeId: input.billTypeId });
  await openExternalUrl(url);
}

export function QiqiRecordLink(props: RecordLinkProps) {
  const [opening, setOpening] = React.useState(false);
  const [error, setError] = React.useState('');
  return <Stack gap="extraSmall">
    <Button variant="link" pending={opening} onClick={async () => {
      setOpening(true); setError('');
      try { await openQiqiRecord(props); }
      catch (failure) {
        if (!(failure instanceof Error) || failure.message !== 'runtime_external_navigation_cancelled') {
          setError(preprojectFeedback(failure));
        }
      } finally { setOpening(false); }
    }}>{props.label}</Button>
    {error ? <TextBlock>{error}</TextBlock> : null}
  </Stack>;
}
