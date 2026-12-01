import React from 'react';
import {
  type DialogProps,
} from '@77-zhike/app-sdk/client';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Banner, Button, LoadingState, Stack, TextBlock } from '@77-zhike/app-sdk/ui';
import readPreproject from '../server/functions/read-opportunity-preproject.server';
import savePreproject from '../server/functions/save-opportunity-preproject.server';
import { preprojectFeedback } from './preproject-feedback.js';
import { openQiqiRecord, QiqiRecordLink } from './qiqi-record-link-ui.js';

export type PreprojectSnapshot = Awaited<ReturnType<typeof readPreproject>>;
export type Preproject = NonNullable<PreprojectSnapshot['project']>;

export async function openQiqiProject(project: Preproject) {
  await openQiqiRecord({
    objectType: 'Project',
    objectId: project.id,
    billTypeId: project.billTypeId,
    label: project.code,
  });
}

export function QiqiProjectLink({ project, label = project.code }: {
  project: Preproject;
  label?: string;
}) {
  return <QiqiRecordLink objectType="Project" objectId={project.id} billTypeId={project.billTypeId} label={label} />;
}

function ExistingPreprojectDialog({ hideDialog, initial }: DialogProps & {
  initial: PreprojectSnapshot;
}) {
  const project = initial.project!;
  return <Stack gap="medium">
    <TextBlock>{`客户：${initial.customerName}`}</TextBlock>
    <TextBlock>{`预立项：${project.name}`}</TextBlock>
    <Stack direction="row" gap="small" align="center" wrap>
      <TextBlock>项目编号：</TextBlock>
      <QiqiProjectLink project={project} />
    </Stack>
    <TextBlock>{`状态：${project.billStatus === 'BillStatus.draft' ? '草稿' : '已进入企企后续流程'}`}</TextBlock>
    <Button variant="outline" onClick={hideDialog}>关闭</Button>
  </Stack>;
}

function CreatePreprojectDialog({ hideDialog, recordId, initial, onCreated }: DialogProps & {
  recordId: string;
  initial: PreprojectSnapshot;
  onCreated: (value: Preproject) => void;
}) {
  const form = useForm({ schema: { fields: {
    name: { type: 'string', label: '预立项名称', required: true, maxLength: 256 },
    planStartDate: { type: 'plainDate', label: '计划开始日期', required: true },
    planEndDate: { type: 'plainDate', label: '计划结束日期', required: true },
  } }, initialValues: { name: initial.name, planStartDate: null, planEndDate: null } });
  return <Stack gap="medium">
    <TextBlock>{`客户：${initial.customerName}`}</TextBlock>
    <form.Form onSubmit={async values => {
      try {
        const project = await savePreproject({ object: 'opportunities', recordId, name: values.name,
          planStartDate: values.planStartDate ?? '', planEndDate: values.planEndDate ?? '' });
        onCreated(project);
        hideDialog();
        return { ok: true as const };
      } catch (error) {
        return { ok: false as const, code: 'preproject_save_failed', message: preprojectFeedback(error) };
      }
    }}>
      <form.TextInput name="name" />
      <form.PlainDateInput name="planStartDate" />
      <form.PlainDateInput name="planEndDate" />
      <Stack direction="row" gap="small"><form.SubmitButton>保存草稿</form.SubmitButton>
        <Button variant="outline" onClick={hideDialog}>取消</Button></Stack>
    </form.Form>
  </Stack>;
}

export function PreprojectDialog(props: DialogProps & {
  recordId: string;
  initial?: PreprojectSnapshot;
  onCreated: (value: Preproject) => void;
}) {
  const [snapshot, setSnapshot] = React.useState(props.initial ?? null);
  const [error, setError] = React.useState('');
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (props.initial) return;
    let active = true;
    setSnapshot(null);
    setError('');
    void readPreproject({ object: 'opportunities', recordId: props.recordId }).then(
      result => { if (active) setSnapshot(result); },
      failure => { if (active) setError(preprojectFeedback(failure)); },
    );
    return () => { active = false; };
  }, [props.recordId, props.initial, attempt]);
  if (error) return <Stack gap="medium">
    <Banner tone="warning">{error}</Banner>
    <Stack direction="row" gap="small">
      <Button onClick={() => setAttempt(value => value + 1)}>重新读取</Button>
      <Button variant="outline" onClick={props.hideDialog}>关闭</Button>
    </Stack>
  </Stack>;
  if (!snapshot) return <Stack gap="medium">
    <LoadingState label="正在查询是否已有预立项…" />
    <Button variant="outline" onClick={props.hideDialog}>取消</Button>
  </Stack>;
  return snapshot.project
    ? <ExistingPreprojectDialog {...props} initial={snapshot} />
    : <CreatePreprojectDialog {...props} initial={snapshot} />;
}
