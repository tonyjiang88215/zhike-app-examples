import React, { useEffect, useMemo, useState } from 'react';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import { Banner, Button, LoadingState, Stack } from '@77-zhike/app-sdk/ui';
import { useForm, type OptionsProvider } from '@77-zhike/app-sdk/forms';
import customerSyncOptions from '../server/functions/customer-sync-options.server';
import readCustomerSyncSettings from '../server/functions/read-customer-sync-settings.server';
import saveCustomerSyncSettings from '../server/functions/save-customer-sync-settings.server';
import setupSync from '../server/functions/setup-sync.server';
import { syncFeedback } from './sync-feedback.js';

type Snapshot = Awaited<ReturnType<typeof readCustomerSyncSettings>>;

export function CustomerSyncSetupDialog({
  hideDialog,
  onComplete,
}: DialogProps & { onComplete: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    readCustomerSyncSettings().then(value => {
      if (active) {
        setSnapshot(value);
      }
    }, reason => { if (active) setError(syncFeedback(reason).message); });
    return () => { active = false; };
  }, []);

  if (!snapshot) return <Stack gap="medium">
    {error ? <Banner tone="error">{error}</Banner> : <LoadingState label="正在读取企企客户分类…" />}
    <Button variant="outline" onClick={hideDialog}>取消</Button>
  </Stack>;

  return <CustomerSyncSetupForm initialSnapshot={snapshot} hideDialog={hideDialog} onComplete={onComplete} />;
}

function CustomerSyncSetupForm({
  initialSnapshot, hideDialog, onComplete,
}: DialogProps & { initialSnapshot: Snapshot; onComplete: () => void }) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [pending, setPending] = useState(false);
  const form = useForm({
    schema: { fields: { categoryCode: { type: 'string', label: '客户分类', required: true } } },
    initialValues: { categoryCode: initialSnapshot.config.customerCategoryCode },
  });
  const options: OptionsProvider = useMemo(() => ({
    search: async input => {
      const value = await customerSyncOptions({ query: input.query });
      return { items: value.items, nextCursor: value.nextCursor };
    },
    getOption: async value => (await customerSyncOptions({ code: value })).option ?? null,
  }), []);

  return <form.Form onSubmit={async values => {
    if (pending) return;
    setPending(true);
    try {
      const saved = await saveCustomerSyncSettings({
        config: { ...snapshot.config, customerCategoryCode: values.categoryCode },
        expectedRevision: snapshot.revision,
      });
      setSnapshot(saved);
      await setupSync();
      onComplete();
      hideDialog();
    } catch (reason) {
      return { ok: false as const, code: 'customer_sync_setup_failed', message: syncFeedback(reason).message };
    }
    finally { setPending(false); }
  }}><Stack gap="medium">
    <form.Combobox name="categoryCode" options={options} />
    <Stack direction="row" gap="small">
      <Button variant="outline" disabled={pending} onClick={hideDialog}>取消</Button>
      <form.SubmitButton disabled={pending}>{pending ? '正在启用…' : '保存并启用'}</form.SubmitButton>
    </Stack>
  </Stack></form.Form>;
}
