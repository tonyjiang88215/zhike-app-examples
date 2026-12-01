import React, { useEffect, useRef, useState } from 'react';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Banner, Button, LoadingState, Stack, Typography } from '@77-zhike/app-sdk/ui';
import readMaintenance from '../server/functions/read-operating-snapshot-maintenance.server';
import configure from '../server/functions/configure-operating-snapshot.server';
import refreshSnapshot from '../server/functions/refresh-operating-snapshot.server';

type Maintenance = Awaited<ReturnType<typeof readMaintenance>>;
export function OperatingSnapshotSettings() {
  const [expanded, setExpanded] = useState(false);
  return <Stack gap="small"><Button variant="link" onClick={() => setExpanded(value => !value)}>{expanded ? '收起高级维护' : '高级维护'}</Button>{expanded && <SnapshotMaintenance />}</Stack>;
}
function SnapshotMaintenance() {
  const [state, setState] = useState<Maintenance | null>(null), [error, setError] = useState(''), [running, setRunning] = useState(false), [attempt, setAttempt] = useState(0);
  const [request, setRequest] = useState<{ existing: string | null } | null>(null);
  const live = useRef(true), pause = useRef(false), executing = useRef(false);
  const form = useForm({ schema: { fields: { sourceId: { type: 'string', label: '经营快照来源 ID', required: true, maxLength: 100 } } }, initialValues: { sourceId: '' } });
  useEffect(() => {
    live.current = true; setError('');
    readMaintenance().then(value => { if (live.current) setState(value); }, () => { if (live.current) setError('维护状态未能读取，请核对管理员权限后重试。'); });
    return () => { live.current = false; pause.current = true; };
  }, [attempt]);
  const run = (existing: string | null) => {
    if (executing.current) return; executing.current = true; pause.current = false; setRunning(true); setError('');
    setRequest({ existing });
  };
  // 按钮事件及时结束；逐步维护由存活页面承载，不占用宿主的单次事件期限。
  useEffect(() => {
    if (!request) return;
    void (async () => {
      try {
        let value = request.existing ? await readMaintenance() : await refreshSnapshot({ action: 'begin' });
        if (live.current) setState(value);
        const id = request.existing ?? value.refresh!.id;
        while (live.current && !pause.current && value.refresh?.status !== 'complete') {
          value = await refreshSnapshot({ action: 'continue', runId: id });
          if (live.current) setState(value);
        }
      } catch {
        if (live.current) { setError('本轮未能完成，尚未切换为新批次。请重新读取维护状态，核对来源、人员映射与数据权限后继续；未完成候选可放弃重建。'); try { setState(await readMaintenance()); } catch { /* 保留当前可确认状态，不提示成功。 */ } }
      } finally { executing.current = false; if (live.current) { setRunning(false); setRequest(null); } }
    })();
    return () => { pause.current = true; };
  }, [request]);
  const job = state?.refresh, pending = job && ['running', 'failed'].includes(job.status);
  return <Stack gap="medium"><Typography.Body variant="strong">经营快照维护</Typography.Body><Typography.Caption>按已批准客户范围重新读取企企数据，整批核验后启用。日常页面继续读取上次完整快照。</Typography.Caption>
    {error && <Banner tone="error">{error}</Banner>}
    {!state ? <LoadingState label="正在读取维护状态…" /> : <>
      <Typography.Body>{state.publishedAt ? `${state.customerCount} 位客户 · 上次完整更新 ${new Date(state.publishedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}` : '尚无可用的完整经营快照。'}</Typography.Body>
      {!state.sourceId && <form.Form onSubmit={async values => {
        try { setState(await configure({ sourceId: values.sourceId.trim(), expectedRevision: state.revision })); setError(''); return { ok: true }; }
        catch { return { ok: false, code: 'snapshot_source_not_configured', message: '未能核对来源。请检查该来源的 App 导入绑定、29 个字段结构及读取授权。' }; }
      }}><form.TextInput name="sourceId" /><form.SubmitButton>核对经营快照来源</form.SubmitButton></form.Form>}
      {job && <Typography.Body>{job.status === 'complete' ? '整批核验完成，新快照已启用。' : job.status === 'cancelled' ? '本轮已放弃，上次完整快照保留。' : `${job.phase === 'collect' ? '读取并入库' : '整批核验'} · ${job.completed}/${job.total} 位客户${job.busy ? ' · 当前请求处理中' : job.status === 'failed' ? ' · 待恢复' : ''}`}</Typography.Body>}
      <Stack direction="row" gap="small" wrap>
        {state.sourceId && !pending && <Button disabled={running} onClick={() => run(null)}>全量更新经营快照</Button>}
        {pending && !running && <Button disabled={job.busy} onClick={() => run(job.id)}>继续本轮更新</Button>}
        {running && <Button variant="outline" onClick={() => { pause.current = true; }}>本步完成后暂停</Button>}
        {pending && !running && <Button variant="outline" onClick={async () => { setError(''); try { setState(await refreshSnapshot({ action: 'cancel', runId: job.id })); } catch { setError('未能确认放弃，请重新读取状态。'); } }}>放弃本轮候选</Button>}
      </Stack>
    </>}
    <Button variant="outline" disabled={running} onClick={() => setAttempt(value => value + 1)}>重新读取维护状态</Button>
    <Typography.Caption>关闭此入口后不继续发起下一步；已提交数据与进度保留。全量更新不修改客户、商机、经营记录或复盘笔记。</Typography.Caption>
  </Stack>;
}
