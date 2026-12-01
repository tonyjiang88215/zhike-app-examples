import { OperatingEconomicsSettings } from './operating-economics-settings.js';
import React, { useEffect, useState } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Banner, Button, Card, LoadingState, Stack, Typography } from '@77-zhike/app-sdk/ui';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
import readIndex from '../server/functions/read-operating-index.server';
import saveIndex from '../server/functions/save-operating-record-index.server';
import readErpSource from '../server/functions/read-operating-erp-source.server';
import saveErpSource from '../server/functions/save-operating-erp-source.server';
import { OperatingSnapshotSettings } from './operating-snapshot-settings.js';
import { CustomerBusinessCacheSettings } from './customer-business-cache-settings.js';
import { DirectorFieldSettings } from './director-field-settings.js';

function ErpSourceEditor() {
  const [state, setState] = useState<Awaited<ReturnType<typeof readErpSource>> | null>(null);
  const [notice, setNotice] = useState(''), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const form = useForm({ schema: { fields: { config: { type: 'string', label: 'ERP 来源与客户编码关联配置', required: true, maxLength: 10000 } } }, initialValues: { config: '' } });
  useEffect(() => {
    let active = true; setState(null); setError(''); setNotice('');
    readErpSource().then(value => { if (active) setState(value); }, () => { if (active) setError('无法读取 ERP 配置，请检查管理员权限。'); });
    return () => { active = false; };
  }, [attempt]);
  return <Stack gap="medium">
    <Typography.Body variant="strong">ERP 客户经营来源</Typography.Body>
    <Typography.Caption>使用已发布的外部来源。保存前核对读取权限、字段和客户编码；仅保存关联引用，金额读取已发布数据；全量更新使用高级维护入口。</Typography.Caption>
    {error ? <Banner tone="error">{error}</Banner> : !state ? <LoadingState label="正在读取 ERP 来源配置…" /> : <Stack gap="small">
      <Typography.Body>{state.sourceId ? `已关联 ${state.customerCount} 个客户。` : '尚未配置 ERP 客户经营来源。'}</Typography.Body>
      <form.Form onSubmit={async values => {
        setNotice('');
        try {
          const result = await saveErpSource({ config: JSON.parse(values.config) as JsonValue, expectedRevision: state.revision });
          setState(result); setNotice('ERP 来源与客户关联已核对并保存。');
          return { ok: true };
        } catch {
          return { ok: false, code: 'operating_erp_not_saved', message: '未能保存。请核对 App 的来源及字段读取权限、客户编码关联；发生配置冲突时重新读取。' };
        }
      }}><form.TextArea name="config" /><form.SubmitButton>核对来源并保存</form.SubmitButton></form.Form>
    </Stack>}
    {notice ? <Banner tone="success">{notice}</Banner> : null}
    <Button variant="outline" onClick={() => setAttempt(v => v + 1)}>重新读取 ERP 配置</Button>
  </Stack>;
}

function IndexEditor({ initial }: { initial: Awaited<ReturnType<typeof readIndex>> }) {
  const [state, setState] = useState(initial), [notice, setNotice] = useState('');
  const form = useForm({ schema: { fields: { index: { type: 'string', label: '经营记录关联配置', required: true, maxLength: 10000 } } }, initialValues: { index: '' } });
  return <Stack gap="medium">
    <Typography.Body>{`已配置 ${state.customerCount} 个客户的经营记录。`}</Typography.Body>
    <Typography.Caption>由数据导入工具生成关联配置。仅保存客户与已有经营记录的对应关系，不创建记录，不改变企企客户或人员映射。</Typography.Caption>
    <form.Form onSubmit={async values => {
      setNotice('');
      try {
        const index: JsonValue = JSON.parse(values.index);
        const result = await saveIndex({ index, expectedRevision: state.revision });
        setState(result); setNotice('关联配置已保存。');
        return { ok: true };
      } catch {
        return { ok: false, code: 'operating_index_not_saved', message: '未能确认保存。请核对文件内容、记录读取权限和客户关联；配置冲突时先重新读取。' };
      }
    }}>
      <form.TextArea name="index" />
      <form.SubmitButton>核对关联并保存</form.SubmitButton>
    </form.Form>
    {notice ? <Banner tone="success">{notice}</Banner> : null}
  </Stack>;
}

export function CustomerOperationsSettings() {
  const [state, setState] = useState<Awaited<ReturnType<typeof readIndex>> | null>(null);
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null); setError('');
    readIndex().then(value => { if (active) setState(value); }, () => { if (active) setError('配置仅供管理员读取，请检查权限后重试。'); });
    return () => { active = false; };
  }, [attempt]);
  return <Card title="客户经营记录"><Stack gap="medium">
    <OperatingEconomicsSettings />
    <CustomerBusinessCacheSettings />
    {error ? <Banner tone="error">{error}</Banner> : null}
    {state ? <IndexEditor key={attempt} initial={state} /> : !error ? <LoadingState label="正在读取配置…" /> : null}
    <Button variant="outline" onClick={() => setAttempt(value => value + 1)}>重新读取（放弃未提交配置）</Button>
    <ErpSourceEditor />
    <OperatingSnapshotSettings />
    <DirectorFieldSettings />
  </Stack></Card>;
}
