import React, { useEffect, useState } from 'react';
import { Banner, Button, EmptyState, LoadingState, Stack } from '@77-zhike/app-sdk/ui';
import { CustomerBusinessDetail, type BusinessSelection } from './customer-business-detail.js';
import { Button as NativeButton, Stack as NativeStack } from './native-ui.js';
import { businessFeedback } from './business-feedback.js';
import { readCustomerBusinessSnapshot, type CustomerBusinessSnapshot } from './customer-business-query.js';
import { erpRecordFeedback, openQiqiRecord } from './qiqi-record-link-ui.js';

function BusinessDetails({
  value,
  busy,
  onReload,
  tools,
  view,
  onViewChange,
}: {
  view: BusinessSelection;
  onViewChange: (value: BusinessSelection) => void;
  value: CustomerBusinessSnapshot;
  busy: boolean;
  onReload: () => Promise<void>;
  tools: React.ReactNode;
}) {
  const [pendingRecordKey, setPendingRecordKey] = useState('');
  const [navigationError, setNavigationError] = useState('');

  const recordButton = (
    input: {
      objectType: 'ArContract' | 'Project' | 'Receipt' | 'Timesheet';
      objectId: string;
      billTypeId: string | null;
      label: string;
    },
    native = true,
  ) => {
    const recordKey = `${input.objectType}:${input.objectId}`;
    const RecordButton = native ? NativeButton : Button;
    return (
      <RecordButton
        variant="link"
        pending={pendingRecordKey === recordKey}
        disabled={Boolean(pendingRecordKey)}
        onClick={async () => {
          setNavigationError('');
          setPendingRecordKey(recordKey);
          try {
            await openQiqiRecord({
              objectType: input.objectType,
              objectId: input.objectId,
              label: input.label,
            });
          } catch (error) {
            if (!(error instanceof Error) || error.message !== 'runtime_external_navigation_cancelled') {
              setNavigationError(erpRecordFeedback(error));
            }
          } finally {
            setPendingRecordKey('');
          }
        }}
      >
        {input.label}
      </RecordButton>
    );
  };

  return (
    <CustomerBusinessDetail
      value={value}
      busy={busy}
      onReload={onReload}
      recordLink={(input, native = true) => recordButton(input, native)}
      navigationError={navigationError}
      tools={tools}
      view={view}
      onViewChange={onViewChange}
    />
  );
}

/** 纯 ERX 客户四页签经营穿透面板（直接以企企 ERP customerId 为主键实时读取）。 */
export function ErxCustomerPenetration({ customerId }: { customerId: string }) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'ready'; value: CustomerBusinessSnapshot }
    | { status: 'error'; message: string }
  >({ status: 'loading' });
  const [selection, setSelection] = useState<BusinessSelection & { customerId: string }>({
    customerId,
    projectId: null,
    section: 'overview',
  });

  const load = async (forceRefresh = false) => {
    setState({ status: 'loading' });
    try {
      const value = await readCustomerBusinessSnapshot({
        object: 'erp_customer',
        recordId: customerId,
        forceRefresh,
        includeFinancial: true,
      });
      setState({ status: 'ready', value });
    } catch (error) {
      setState({ status: 'error', message: businessFeedback(error) });
    }
  };

  useEffect(() => {
    setSelection({ customerId, projectId: null, section: 'overview' });
    void load(false);
  }, [customerId]);

  if (state.status === 'loading') {
    return <LoadingState label="正在读取企企客户四维经营明细…" />;
  }

  if (state.status === 'error') {
    return (
      <Stack gap="small">
        <Banner tone="error">{state.message}</Banner>
        <Button variant="outline" onClick={() => void load(true)}>
          重新读取客户经营明细
        </Button>
      </Stack>
    );
  }

  if (state.value.dataVisibility === 'not-visible') {
    return (
      <EmptyState
        title="当前成员无权读取该企企客户明细"
        description="企企 ERP 按当前登录自然人的数据权限返回结果，未能读取该客户的合同、项目或财务记录。"
      />
    );
  }

  return (
    <BusinessDetails
      value={state.value}
      busy={false}
      onReload={() => load(true)}
      view={selection.customerId === customerId ? selection : { projectId: null, section: 'overview' }}
      onViewChange={next => setSelection({ ...next, customerId })}
      tools={
        <NativeStack direction="row" gap="small">
          <NativeButton variant="outline" onClick={() => void load(true)}>
            刷新客户明细
          </NativeButton>
        </NativeStack>
      }
    />
  );
}
