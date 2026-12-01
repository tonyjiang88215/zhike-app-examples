import React, { useState } from 'react';
import { defineFrontendExtension, type RecordComponentProps } from '@77-zhike/app-sdk/client';
import { Banner, Button, Card, EmptyState, Grid, LoadingState, Stack, TextBlock, Typography } from '@77-zhike/app-sdk/ui';
import savePreproject from '../../../server/functions/save-opportunity-preproject.server';
import { preprojectFeedback } from '../../preproject-feedback.js';
import { QiqiProjectLink } from '../../preproject-ui.js';
import { expenseMoney, useProjectCost } from '../../project-cost-ui.js';

function PreprojectSection({ object, recordId }: RecordComponentProps) {
  const { value, error, busy, load } = useProjectCost({ object, recordId });
  const [actionError, setActionError] = useState('');
  const [linking, setLinking] = useState(false);
  return <Stack gap="medium">
    <Stack direction="row" gap="small" align="center" justify="between">
      <Stack direction="row" gap="small" align="center">
        {value?.project ? <QiqiProjectLink project={value.project} /> : null}
      </Stack>
      <Button variant="ghost" icon="refresh-cw" iconOnly label="刷新预立项" pending={busy} onClick={() => load(true)} />
    </Stack>
    {actionError ? <Banner tone="warning">{actionError}</Banner> : null}
    {busy ? <LoadingState label="正在读取项目报销费用…" /> : error ? <Banner tone="warning">{error}</Banner>
      : !value?.project ? <EmptyState title="尚未预立项" description="通过商机更多菜单中的“预立项”创建并关联后，在这里查看报销费用汇总。" />
      : <Stack gap="medium">
        {!value.linked && value.project.billStatus === 'BillStatus.draft' ? <Button pending={linking} onClick={async () => {
          setLinking(true); setActionError('');
          try {
            await savePreproject({ object: 'opportunities', recordId, name: value.name, planStartDate: '', planEndDate: '' });
            await load(true);
          } catch (failure) { setActionError(preprojectFeedback(failure)); }
          finally { setLinking(false); }
        }}>完成商机与预立项关联</Button> : null}
        {value.categories.length ? <Grid maxColumns={3} minColumnWidth="small" gap="medium">
          {value.categories.map(category => <Card key={`${category.categoryId}:${category.currencyCode}`} variant="subtle">
            <Stack gap="small">
              <Typography.Caption>{category.categoryName}</Typography.Caption>
              <Typography.Title variant="standard" level={3}>{expenseMoney(category.effectiveAmount, category.currencyCode)}</Typography.Title>
              <Typography.Caption>已生效成本</Typography.Caption>
              <Typography.Caption>{`待生效 ${expenseMoney(category.pendingAmount, category.currencyCode)} · ${category.count} 条明细`}</Typography.Caption>
            </Stack>
          </Card>)}
        </Grid> : <EmptyState title="暂无可计入的报销费用" description="当前个人可见范围内，没有已生效或待生效的项目报销明细。" />}
        <Typography.Caption>{value.scope}</Typography.Caption>
        {value.excludedCount ? <TextBlock>{`${value.excludedCount} 条草稿、退回、撤回或其他未生效明细未计入合计，可在项目成本页签查看。`}</TextBlock> : null}
      </Stack>}
  </Stack>;
}

export default defineFrontendExtension({ key: 'qiqi-opportunity-preproject', type: 'record-section',
  label: '预立项', objects: ['opportunities'], Section: PreprojectSection });
