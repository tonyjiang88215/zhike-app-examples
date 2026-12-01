import React, { useEffect, useRef, useState } from 'react';
import {
  openExternalUrl,
  type RecordComponentProps,
} from '@77-zhike/app-sdk/client';
import { Banner, Button, EmptyState, LoadingState, Stack } from '@77-zhike/app-sdk/ui';
import { CustomerBusinessDetail, type BusinessSelection } from './customer-business-detail.js';
import { Button as NativeButton, Stack as NativeStack } from './native-ui.js';
import createQiqiRecordUrl from '../server/functions/create-qiqi-record-url.server';
import { businessFeedback } from './business-feedback.js';
import { useCustomerBusinessSummary, type BusinessSummary } from './customer-business-summary.js';

type Summary = BusinessSummary;
function BusinessDetails({ value, busy, onReload, tools,view,onViewChange }: {view:BusinessSelection;onViewChange:(value:BusinessSelection)=>void; value: Summary; busy: boolean; onReload: () => Promise<void>; tools: React.ReactNode }) {
  const [pendingRecordKey, setPendingRecordKey] = useState('');
  const [navigationRequest, setNavigationRequest] = useState<{ id: number; url: string } | null>(null);
  const navigationSequence = useRef(0);
  const startedNavigationId = useRef<number | null>(null);
  const [navigationError, setNavigationError] = useState('');
  useEffect(() => {
    if (!navigationRequest || startedNavigationId.current === navigationRequest.id) return;
    startedNavigationId.current = navigationRequest.id;
    void (async () => {
      try {
        await openExternalUrl(navigationRequest.url);
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message !== 'runtime_external_navigation_cancelled') {
          setNavigationError(businessFeedback(error));
        }
      } finally {
        setNavigationRequest(current => current?.id === navigationRequest.id ? null : current);
        setPendingRecordKey('');
      }
    })();
  }, [navigationRequest]);
  const recordButton = (input: {
    objectType: 'ArContract' | 'Project' | 'Receipt' | 'Timesheet';
    objectId: string;
    billTypeId: string | null;
    label: string;
  }, native = false) => {
    const recordKey = `${input.objectType}:${input.objectId}`;
    const RecordButton = native ? NativeButton : Button;
    return <RecordButton variant="link" pending={pendingRecordKey === recordKey}
      disabled={Boolean(pendingRecordKey)} onClick={() => {
      setNavigationError('');
      setPendingRecordKey(recordKey);
      void createQiqiRecordUrl({
        objectType: input.objectType,
        objectId: input.objectId,
        billTypeId: input.billTypeId,
      }).then(result => {
        setNavigationRequest({ id: ++navigationSequence.current, url: result.url });
      }, error => {
        setNavigationError(businessFeedback(error));
        setPendingRecordKey('');
      });
    }}>{input.label}</RecordButton>;
  };
  return <CustomerBusinessDetail value={value} busy={busy} onReload={onReload}
    recordLink={recordButton} navigationError={navigationError} tools={tools} view={view} onViewChange={onViewChange} />;
}

export function CustomerBusinessView({ object, recordId }: RecordComponentProps) {
  const { state, reload } = useCustomerBusinessSummary(object, recordId,false,true);
  const [selection,setSelection]=useState<BusinessSelection&{recordId:string}>({recordId,projectId:null,section:'overview'});
  const view:BusinessSelection=selection.recordId===recordId?selection:{projectId:null,section:'overview'};
  const busy = state.status === 'loading';
  const tools = <NativeStack direction="row" gap="small" align="center">
    <NativeButton key="reload" variant="ghost" label={state.status === 'error' ? '重新读取' : '刷新客户经营'} pending={busy} onClick={reload}>↻</NativeButton>
  </NativeStack>;
  return <Stack gap="small">
    {state.status !== 'ready' ? <Stack direction="row" justify="end"><Button variant="ghost" icon="refresh-cw" iconOnly label={state.status === 'error' ? '重新读取' : '刷新客户经营'} pending={busy} onClick={reload} /></Stack> : null}
    {state.status === 'loading' ? <LoadingState label="正在读取当前客户的经营数据…" />
      : state.status === 'ready' ? <BusinessDetails key={`${object}:${recordId}`} value={state.value} busy={false} onReload={reload} tools={tools} view={view} onViewChange={next=>setSelection({...next,recordId})} />
      : <Stack gap="medium">
        <Banner tone="error" title="经营数据读取失败">{state.message}</Banner>
        <EmptyState title="暂时无法读取客户经营数据" description="请检查当前企企人员的数据权限和客户映射后重试。" />
      </Stack>}
  </Stack>;
}
