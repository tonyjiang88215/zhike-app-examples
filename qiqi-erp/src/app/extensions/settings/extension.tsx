import React, { useEffect, useMemo, useState } from 'react';
import { defineFrontendExtension, showDialog } from '@77-zhike/app-sdk/client';
import { type OptionsProvider } from '@77-zhike/app-sdk/forms';
import { Banner, Button, Card, LoadingState, LookupCell, Stack, Switch, Table, TableBody, TableCell, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger, TextBlock } from '@77-zhike/app-sdk/ui';
import readSyncStatus from '../../../server/functions/read-sync-status.server';
import setupSync from '../../../server/functions/setup-sync.server';
import disableSync from '../../../server/functions/disable-sync.server';
import readMappings from '../../../server/functions/read-mappings.server';
import saveMapping from '../../../server/functions/save-mapping.server';
import removeMapping from '../../../server/functions/remove-mapping.server';
import mappingOptions from '../../../server/functions/mapping-options.server';
import readCustomerMappings from '../../../server/functions/read-customer-mappings.server';
import saveCustomerMapping from '../../../server/functions/save-customer-mapping.server';
import removeCustomerMapping from '../../../server/functions/remove-customer-mapping.server';
import customerMappingOptions from '../../../server/functions/customer-mapping-options.server';
import localCustomerOptions from '../../../server/functions/local-customer-options.server';
import { mappingFeedback, type MappingResource } from '../../mapping-feedback.js';
import { syncFeedback } from '../../sync-feedback.js';
import { MemberRuleDialog } from '../../member-rule-dialog.js';
import { TeamRuleDialog } from '../../team-rule-dialog.js';
import { CustomerSyncSetupDialog } from '../../customer-sync-setup-dialog.js';
import readPreprojectSettings from '../../../server/functions/read-preproject-settings.server';
import savePreprojectSettings from '../../../server/functions/save-preproject-settings.server';
import preprojectOptions from '../../../server/functions/preproject-options.server';
import type { PreprojectConfig } from '../../../server/erp/preproject-config.js';
import type { PreprojectOptionKind } from '../../../server/erp/preproject-options.js';
import { preprojectFeedback } from '../../preproject-feedback.js';
import { CustomerOperationsSettings } from '../../customer-operations-settings.js';

import { ProjectApiVerification } from '../../project-api-verification.js';

type Kind = 'member' | 'team';
type Section = Kind | 'customer' | 'project' | 'operations' | 'api-verification';
type Page = Awaited<ReturnType<typeof readMappings>>;
const message = (error: unknown, resource?: MappingResource) => mappingFeedback(error, resource).message;

function MappingPage({ kind }: { kind: Kind }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const options: OptionsProvider = useMemo(() => ({
    search: async input => {
      const result = await mappingOptions({ kind, query: input.query, ...(input.cursor == null ? {} : { cursor: input.cursor }) });
      return { items: result.items, nextCursor: result.nextCursor };
    },
    getOption: async value => (await mappingOptions({ kind, id: value })).option,
  }), [kind]);

  useEffect(() => {
    let active = true;
    readMappings({ kind }).then(value => { if (active) { setPage(value); setError(''); } },
      error => { if (active) setError(message(error, kind)); });
    return () => { active = false; };
  }, [kind, attempt]);

  const title = kind === 'member' ? '人员对应关系' : '部门对应关系';
  const description = kind === 'member'
    ? '将智客成员与企企 ERP 人员一一对应，供客户负责人和联系人同步使用。'
    : '将智客团队与企企 ERP 部门一一对应，供组织归属同步使用。';
  if (!page) return <Card title={title} description={description}><Stack gap="medium">
    {error ? <><Banner tone="error">{error}</Banner><Button onClick={() => setAttempt(attempt + 1)}>重新读取</Button></>
      : <LoadingState label={`正在读取${title}…`} />}
  </Stack></Card>;

  return <Card title={title} description={description}><Stack gap="large">
    {error ? <Banner tone="error">{error}</Banner> : null}
    <Stack direction="row"><Button variant="outline" onClick={() => {
      const Dialog = kind === 'member' ? MemberRuleDialog : TeamRuleDialog;
      void showDialog({ title: kind === 'member' ? '按规则匹配人员' : '按名称匹配部门',
        Dialog: props => <Dialog {...props} onRefresh={() => setAttempt(value => value + 1)} /> })
        .catch(reason => setError(message(reason, kind)));
    }}>按规则匹配</Button></Stack>
    <Table label={kind === 'member' ? '人员映射' : '部门映射'}>
      <TableHeader><TableRow><TableCell>{kind === 'member' ? '智客人员' : '智客团队'}</TableCell><TableCell>{kind === 'member' ? '企企 ERP 人员' : '企企 ERP 部门'}</TableCell></TableRow></TableHeader>
      <TableBody>{page.items.map(row => <TableRow key={row.localId}>
        <TableCell>{row.localLabel}</TableCell><TableCell><LookupCell value={row.binding?.externalId ?? null} label={row.externalLabel} options={options} clearable
          onCommit={async ({ value }) => {
            try {
              if (!value) {
                if (row.binding) await removeMapping({ kind, setId: row.binding.setId, linkId: row.binding.id, expectedRevision: row.binding.revision });
                setPage(current => current && ({ ...current, items: current.items.map(item => item.localId === row.localId ? { ...item, binding: null, externalLabel: '未绑定' } : item) }));
                return;
              }
              const binding = await saveMapping({ kind, localId: row.localId, externalId: value,
                target: { environmentKey: page.context.environmentKey, externalTenantId: page.context.externalTenantId },
                ...(row.binding ? { stored: { setId: row.binding.setId, linkId: row.binding.id, expectedRevision: row.binding.revision } } : {}) });
              setPage(current => current && ({ ...current, items: current.items.map(item => item.localId === row.localId ? { ...item, binding, externalLabel: value } : item) }));
            } catch (error) {
              const feedback = mappingFeedback(error, kind);
              return { ok: false as const, message: feedback.message, retryable: !feedback.outcomeUnknown };
            }
          }} /></TableCell>
      </TableRow>)}</TableBody>
    </Table>
    {!page.items.length ? <TextBlock>当前智客目录没有可显示的数据。</TextBlock> : null}
  </Stack></Card>;
}

const externalCustomerOptions = (localId?: string | null): OptionsProvider => ({
  search: async input => {
    const result = await customerMappingOptions({ query: input.query, ...(localId ? { localId } : {}),
      ...(input.cursor == null ? {} : { cursor: input.cursor }) });
    return { items: result.items, nextCursor: result.nextCursor };
  },
  getOption: async value => (await customerMappingOptions({ id: value, ...(localId ? { localId } : {}) })).option,
});

function CustomerMappingPage() {
  const [page, setPage] = useState<Awaited<ReturnType<typeof readCustomerMappings>> | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [localId, setLocalId] = useState<string | null>(null);
  const [localLabel, setLocalLabel] = useState('选择智客客户');
  const [externalId, setExternalId] = useState<string | null>(null);
  const [externalLabel, setExternalLabel] = useState('选择企企 ERP 客户');
  const [saving, setSaving] = useState(false);
  const externalOptions = useMemo(() => externalCustomerOptions(localId), [localId]);
  const localOptions: OptionsProvider = useMemo(() => ({
    search: async input => {
      const result = await localCustomerOptions({ query: input.query, ...(input.cursor == null ? {} : { cursor: input.cursor }) });
      return { items: result.items, nextCursor: result.nextCursor };
    },
    getOption: async value => (await localCustomerOptions({ id: value })).option,
  }), []);

  useEffect(() => {
    let active = true;
    readCustomerMappings().then(value => { if (active) { setPage(value); setError(''); } },
      error => { if (active) setError(message(error, 'customer')); });
    return () => { active = false; };
  }, [attempt]);

  if (!page) return <Card title="客户对应关系"><Stack gap="medium">
    {error ? <><Banner tone="error">{error}</Banner><Button onClick={() => setAttempt(attempt + 1)}>重新读取</Button></>
      : <LoadingState label="正在读取客户对应关系…" />}
  </Stack></Card>;

  return <Card title="客户对应关系"><Stack gap="medium">
    {error ? <Banner tone="error">{error}</Banner> : null}
    <Table label="客户对应关系">
      <TableHeader><TableRow><TableCell>智客客户</TableCell><TableCell>企企 ERP 客户</TableCell><TableCell>操作</TableCell></TableRow></TableHeader>
      <TableBody><TableRow>
        <TableCell><LookupCell value={localId} label={localLabel} options={localOptions} clearable
          onCommit={async ({ value }) => {
            setLocalId(value);
            setLocalLabel(value ? (await localCustomerOptions({ id: value })).option?.label ?? value : '选择智客客户');
            setExternalId(null); setExternalLabel('选择企企 ERP 客户');
          }} /></TableCell>
        <TableCell><LookupCell value={externalId} label={externalLabel} options={externalOptions} clearable
          onCommit={async ({ value }) => {
            setExternalId(value);
            setExternalLabel(value ? (await customerMappingOptions({ id: value, ...(localId ? { localId } : {}) })).option?.label ?? value : '选择企企 ERP 客户');
          }} /></TableCell>
        <TableCell><Button disabled={!localId || !externalId || saving} onClick={async () => {
          if (!localId || !externalId || saving) return;
          setSaving(true);
          try {
            await saveCustomerMapping({ localId, externalId, target: page.context });
            setLocalId(null); setLocalLabel('选择智客客户');
            setExternalId(null); setExternalLabel('选择企企 ERP 客户');
            setPage(null); setAttempt(value => value + 1); setError('');
          } catch (error) { setError(mappingFeedback(error, 'customer').message); }
          finally { setSaving(false); }
        }}>{saving ? '正在保存…' : '添加'}</Button></TableCell>
      </TableRow>{page.items.map(row => <TableRow key={row.localId}>
        <TableCell>{row.localLabel}</TableCell><TableCell><LookupCell value={row.binding?.externalId ?? null}
          label={row.externalLabel} options={externalCustomerOptions(row.localId)} clearable onCommit={async ({ value }) => {
            try {
              if (!value) {
                if (row.binding) await removeCustomerMapping({ setId: row.binding.setId, linkId: row.binding.id,
                  expectedRevision: row.binding.revision });
                setPage(current => current && ({ ...current, items: current.items.filter(item => item.localId !== row.localId) }));
                return;
              }
              const binding = await saveCustomerMapping({ localId: row.localId, externalId: value,
                target: page.context, ...(row.binding ? { stored: { setId: row.binding.setId,
                  linkId: row.binding.id, expectedRevision: row.binding.revision } } : {}) });
              const option = await customerMappingOptions({ id: value, localId: row.localId });
              setPage(current => current && ({ ...current, items: current.items.map(item => item.localId === row.localId
                ? { ...item, binding, externalLabel: option.option?.label ?? value } : item) }));
            } catch (error) {
              const feedback = mappingFeedback(error, 'customer');
              return { ok: false as const, message: feedback.message, retryable: !feedback.outcomeUnknown };
            }
          }} /></TableCell><TableCell />
      </TableRow>)}</TableBody>
    </Table>
    {!page.items.length ? <TextBlock>尚未建立客户对应关系。</TextBlock> : null}
  </Stack></Card>;
}

function CustomerSyncPage() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof readSyncStatus>> | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    readSyncStatus().then(value => { if (active) { setStatus(value); setError(''); } },
      reason => { if (active) setError(syncFeedback(reason).message); });
    return () => { active = false; };
  }, [attempt]);

  return <Stack gap="medium"><Card title="客户同步"><Stack gap="medium">
    {status ? <Switch label="启用客户双向同步" checked={status.enabled} pending={pending}
      onCheckedChange={async checked => {
        if (pending) return;
        if (checked) {
          void showDialog({ title: '启用客户同步',
            Dialog: props => <CustomerSyncSetupDialog {...props}
              onComplete={() => setAttempt(value => value + 1)} /> })
            .catch(reason => setError(syncFeedback(reason).message));
          return;
        }
        setPending(true); setError('');
        try {
          await disableSync();
          setStatus(await readSyncStatus());
        } catch (reason) {
          setError(syncFeedback(reason).message);
          try { setStatus(await readSyncStatus()); } catch { /* 保留可见错误，允许重新读取 */ }
        } finally { setPending(false); }
      }} /> : error ? <Button onClick={() => setAttempt(value => value + 1)}>重新读取</Button>
      : <LoadingState label="正在读取同步状态…" />}
    {error ? <Banner tone="error">{error}</Banner> : null}
    {status?.state === 'degraded' ? <Banner tone="warning">{status.message}</Banner> : null}
    {status?.enabled ? <Button variant="outline" onClick={() => {
      void showDialog({ title: '客户同步配置', Dialog: props => <CustomerSyncSetupDialog {...props}
        onComplete={() => setAttempt(value => value + 1)} /> })
        .catch(reason => setError(syncFeedback(reason).message));
    }}>客户分类</Button> : null}
  </Stack></Card>
    <CustomerMappingPage />
  </Stack>;
}

const projectProperties: OptionsProvider = {
  search: async input => ({ items: [
    { value: 'ProjectProperties.research', label: '研究' },
    { value: 'ProjectProperties.develop', label: '开发' },
    { value: 'ProjectProperties.other', label: '其他' },
  ].filter(option => !input.query || option.label.includes(input.query)), nextCursor: null }),
  getOption: async value => [
    { value: 'ProjectProperties.research', label: '研究' },
    { value: 'ProjectProperties.develop', label: '开发' },
    { value: 'ProjectProperties.other', label: '其他' },
  ].find(option => option.value === value) ?? null,
};

function erpOptions(kind: PreprojectOptionKind, billTypeId?: string): OptionsProvider {
  return {
    search: async input => {
      const result = await preprojectOptions({ kind, query: input.query, ...(billTypeId ? { billTypeId } : {}) });
      return { items: result.items, nextCursor: result.nextCursor };
    },
    getOption: async value => (await preprojectOptions({ kind, id: value,
      ...(billTypeId ? { billTypeId } : {}) })).option ?? null,
  };
}

function preprojectFields(billTypeId: string): Array<{
  key: Exclude<keyof PreprojectConfig, 'enabled' | 'webEditTemplateId'>;
  label: string;
  options: OptionsProvider;
}> { return [
  { key: 'billTypeId', label: '单据类型', options: erpOptions('billType') },
  { key: 'businessTypeId', label: '业务类型', options: erpOptions('businessType', billTypeId) },
  { key: 'categoryId', label: '项目分类', options: erpOptions('category') },
  { key: 'projectProperties', label: '项目属性', options: projectProperties },
  { key: 'ownerDeptId', label: '负责部门', options: erpOptions('department') },
]; }

function ProjectSettingsPage() {
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof readPreprojectSettings>> | null>(null);
  const [draft, setDraft] = useState<PreprojectConfig | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    readPreprojectSettings().then(value => {
      if (active) { setSnapshot(value); setDraft(value.config); setError(''); }
    }, reason => { if (active) setError(preprojectFeedback(reason)); });
    return () => { active = false; };
  }, [attempt]);

  if (!snapshot || !draft) return <Card title="商机预立项"><Stack gap="medium">
    {error ? <><Banner tone="error">{error}</Banner><Button onClick={() => setAttempt(value => value + 1)}>重新读取</Button></>
      : <LoadingState label="正在读取预立项配置…" />}
  </Stack></Card>;

  return <Card title="商机预立项"><Stack gap="medium">
    <Switch label="启用商机预立项" checked={draft.enabled} pending={pending}
      onCheckedChange={checked => setDraft(current => current && ({ ...current, enabled: checked }))} />
    {draft.enabled ? <Table label="预立项标准字段配置">
      <TableBody>{preprojectFields(draft.billTypeId).map(field => <TableRow key={field.key}>
        <TableCell>{field.label}</TableCell>
        <TableCell><LookupCell value={draft[field.key] || null} options={field.options} clearable
          onCommit={async ({ value }) => setDraft(current => current && ({ ...current, [field.key]: value ?? '',
            ...(field.key === 'billTypeId' && value !== current.billTypeId ? { businessTypeId: '' } : {}) }))} /></TableCell>
      </TableRow>)}</TableBody>
    </Table> : null}
    {error ? <Banner tone="error">{error}</Banner> : null}
    <Stack direction="row"><Button disabled={pending} onClick={async () => {
      if (pending) return;
      setPending(true); setError('');
      try {
        const value = await savePreprojectSettings({ config: draft, expectedRevision: snapshot.revision });
        setSnapshot(value); setDraft(value.config);
      } catch (reason) { setError(preprojectFeedback(reason)); }
      finally { setPending(false); }
    }}>{pending ? '正在保存…' : '保存配置'}</Button></Stack>
  </Stack></Card>;
}

function Settings() {
  const [section, setSection] = useState<Section>('customer');
  return <Tabs value={section} onValueChange={value => {
    if (value === 'customer' || value === 'team' || value === 'member' || value === 'project' || value === 'operations' || value === 'api-verification') setSection(value);
  }}>
    <TabsList label="企企集成设置">
      <TabsTrigger value="customer">客户同步</TabsTrigger>
      <TabsTrigger value="team">部门映射</TabsTrigger>
      <TabsTrigger value="member">人员映射</TabsTrigger>
      <TabsTrigger value="project">项目协同</TabsTrigger>
      <TabsTrigger value="api-verification">接口验证</TabsTrigger><TabsTrigger value="operations">客户经营</TabsTrigger>
    </TabsList>
    <TabsContent value="customer"><CustomerSyncPage /></TabsContent>
    <TabsContent value="team"><MappingPage kind="team" /></TabsContent>
    <TabsContent value="member"><MappingPage kind="member" /></TabsContent>
    <TabsContent value="project"><ProjectSettingsPage /></TabsContent>
    <TabsContent value="operations"><CustomerOperationsSettings /></TabsContent>
    <TabsContent value="api-verification"><ProjectApiVerification /></TabsContent>
  </Tabs>;
}

export default defineFrontendExtension({ key: 'settings', type: 'settings', component: Settings });
