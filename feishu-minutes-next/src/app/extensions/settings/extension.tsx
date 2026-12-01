import React, { useEffect, useRef, useState } from 'react';
import { defineFrontendExtension, showDialog, showToast, type DialogProps, type SettingsExtensionProps } from '@77-zhike/app-sdk/client';
import { useForm } from '@77-zhike/app-sdk/forms';
import { Button, Divider, Icon, NativeDOM, Stack, TextBlock, TypographyCaption, TypographyTitle } from '@77-zhike/app-sdk/ui';
import bindMembers from '../../../server/functions/bind-members.server';
import readWorkspaceSettings from '../../../server/functions/read-workspace-settings.server';
import configureWorkspace from '../../../server/functions/configure-workspace.server';
import setupMeetingEvents from '../../../server/functions/setup-meeting-events.server';

type SettingsState = Awaited<ReturnType<typeof readWorkspaceSettings>>;
type Member = SettingsState['members'][number];
type Directory = Extract<Awaited<ReturnType<typeof bindMembers>>, { kind: 'directory' }>;

const feedback = (message: string, tone: 'success' | 'error' = 'error') => {
  void showToast({ message, tone }).catch(() => {});
};

const styles = `
  .settings { display: grid; gap: 24px; }
  .panel { overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
  .bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 14px 16px; }
  h3, p { margin: 0; }
  h3 { font-size: .9375rem; font-weight: 600; }
  .muted { color: var(--muted-foreground); font-size: .8125rem; line-height: 1.5; }
  .copy { display: grid; gap: 4px; }
  .metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0 16px 12px; }
  .metrics div { display: grid; gap: 4px; padding: 8px 12px; border-radius: var(--radius); background: var(--muted); }
  .metrics dt, .metrics small { color: var(--muted-foreground); font-size: .75rem; }
  .metrics dd { margin: 0; font-size: 1.25rem; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.25; }
  .metrics small { margin-inline-start: 4px; font-weight: 400; }
  .scroll { overflow: auto; }
  table { width: 100%; min-width: 560px; border-collapse: collapse; }
  th, td { padding: 9px 16px; text-align: start; border-top: 1px solid var(--border); font-size: .875rem; }
  th { color: var(--muted-foreground); font-size: .8125rem; font-weight: 600; background: var(--muted); }
  .person { display: flex; align-items: center; gap: 8px; }
  .avatar { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--muted); color: var(--muted-foreground); }
  .chip { display: inline-block; border-radius: 999px; padding: 2px 8px; font-size: .75rem; background: var(--muted); color: var(--muted-foreground); }
  .chip--active { background: var(--accent); color: var(--accent-foreground); }
  button { border: 1px solid var(--border); border-radius: var(--radius); padding: 6px 10px; background: var(--background); color: var(--foreground); font: inherit; font-size: .8125rem; cursor: pointer; }
  button:hover:not(:disabled) { background: var(--muted); }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
  button:disabled { opacity: .55; cursor: default; }
  .inline { border-color: transparent; background: transparent; color: var(--primary); }
  .icon-button { display: inline-grid; place-items: center; width: 32px; height: 32px; padding: 0; }
`;

const pickerStyles = `
  .directory { width: min(38rem, calc(100vw - 5.5rem)); }
  .picker-panel { border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
  .picker-body { display: grid; gap: 12px; padding: 12px; }
  .person, .status { display: flex; align-items: center; gap: 8px; }
  .member { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) auto; align-items: center; gap: 8px; padding: 8px 12px;
    border-bottom: 1px solid var(--border); border-radius: var(--radius) var(--radius) 0 0; background: var(--muted); font-size: .875rem; overflow-wrap: anywhere; }
  .muted { color: var(--muted-foreground); font-size: .8125rem; line-height: 1.5; }
  .intro { margin: 0 0 12px; }
  .search { box-sizing: border-box; width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--input); border-radius: var(--radius);
    background: var(--background); color: var(--foreground); font: inherit; font-size: .875rem; }
  :is(.search, .candidate):focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
  .results { display: grid; gap: 8px; max-height: min(22rem, 42vh); overflow: auto; }
  h3 { margin: 0 0 4px; font-size: .8125rem; font-weight: 600; }
  .results ul { margin: 0; padding: 0; list-style: none; }
  .candidate { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 44px; padding: 6px 8px;
    border: 1px solid transparent; border-radius: var(--radius); background: transparent; color: var(--foreground); text-align: start; font: inherit; font-size: .875rem; cursor: pointer; }
  .candidate:not(:disabled):hover, .candidate--suggestion { background: var(--muted); }
  .candidate[aria-pressed=true], .candidate[aria-pressed=true]:hover {
    border-color: var(--primary); background: color-mix(in oklab, var(--primary) 8%, var(--card)); }
  .candidate:disabled { cursor: default; color: var(--muted-foreground); }
  .person, .identity { min-width: 0; }
  .identity { display: grid; gap: 2px; overflow-wrap: anywhere; }
  .avatar { display: inline-grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: var(--radius); background: var(--muted); color: var(--muted-foreground); }
  .status { flex: none; }
  .badge { padding: 2px 8px; border-radius: var(--radius); background: var(--muted); color: var(--muted-foreground); font-size: .75rem; white-space: nowrap; }
  .member .badge { background: var(--card); }
  .badge--selected { background: var(--accent); color: var(--accent-foreground); }
  .hint { margin: 0; padding: 4px 0; }
  .more, .dialog-actions { display: flex; justify-content: flex-end; }
  .dialog-actions { gap: 8px; padding: 8px 12px; border-top: 1px solid var(--border); }
  .dialog-actions button, .more button { padding: 6px 12px; border: 1px solid var(--border); border-radius: var(--radius);
    background: var(--background); color: var(--foreground); font: inherit; font-size: .8125rem; cursor: pointer; }
  .dialog-actions .save { border-color: transparent; background: var(--primary); color: var(--primary-foreground); }
  .more button { border-color: transparent; background: transparent; color: var(--primary); }
  :is(.dialog-actions, .more) button:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
  :is(.dialog-actions, .more) button:disabled { opacity: .55; cursor: default; }
  @media (max-width: 640px) { .directory { width: 100%; } }
`;

function MemberMatchSummary({ total, matched }: { total: number; matched: number }) {
  return <dl className="metrics" aria-label="成员匹配统计">
    {[{ label: '全部', count: total }, { label: '已匹配', count: matched }, { label: '待匹配', count: total - matched }]
      .map(({ label, count }) => <div key={label}><dt>{label}</dt><dd>{count}<small>人</small></dd></div>)}
  </dl>;
}

function MemberPicker({ member, currentName, hideDialog, onSave }: DialogProps & {
  member: Member;
  currentName?: string;
  onSave(): Promise<void>;
}) {
  const [keyword, setKeyword] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Directory['items']>([]);
  const [next, setNext] = useState<Directory['next']>(null);
  const [selected, setSelected] = useState<string | null>(member.openId);
  const [busy, setBusy] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const requestedKeyword = useRef('');
  const requestVersion = useRef(0);
  const load = async (value: string, cursor?: NonNullable<Directory['next']>) => {
    const version = ++requestVersion.current;
    const isCurrent = () => requestVersion.current === version && requestedKeyword.current === value;
    setBusy(true);
    setLoadFailed(false);
    try {
      const result = await bindMembers({ action: 'directory', memberId: member.id, query: value, ...(cursor ? { cursor } : {}) });
      if (!isCurrent() || result.kind !== 'directory') return;
      setItems(current => [...new Map([...(cursor ? current : []), ...result.items].map(person => [person.openId, person])).values()]);
      setNext(result.next);
      setQuery(value);
    } catch {
      if (!isCurrent()) return;
      setLoadFailed(true);
      feedback('暂时无法读取飞书通讯录，请稍后重试。');
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    if (keyword) {
      // 通过 App 运行时的 Promise 恢复视图上下文，再调用服务端函数。
      void new Promise<void>(resolve => { timer = setTimeout(resolve, 300); }).then(() => {
        if (!cancelled) return load(keyword);
      });
    } else {
      void load(keyword);
    }
    return () => { cancelled = true; clearTimeout(timer); requestVersion.current++; };
  }, [keyword, member.id]);
  const save = async () => {
    if (!selected || selected === member.openId) return;
    setBusy(true);
    try {
      await bindMembers({ action: 'save', memberId: member.id, openId: selected, expectedOpenId: member.openId });
      await onSave();
      hideDialog();
    } catch {
      feedback('匹配未保存。请确认该账号未被其他成员使用，并刷新后重试。');
    } finally {
      setBusy(false);
    }
  };
  const suggestions = items.filter(person => person.suggested && !person.occupied);
  const others = items.filter(person => !person.suggested || person.occupied);
  const renderCandidate = (person: Directory['items'][number], suggested = false) => <li key={person.openId}>
    <button type="button" className={`candidate${suggested ? ' candidate--suggestion' : ''}`} aria-pressed={selected === person.openId}
      disabled={busy || person.occupied} onClick={() => setSelected(person.openId)}>
      <span className="person"><span className="avatar" aria-hidden="true">{person.name.slice(0, 1)}</span>
        <span className="identity"><strong>{person.name}</strong>{person.department && <span className="muted">{person.department}</span>}</span>
      </span>
      <span className="status">
        {person.occupied ? <span className="badge">已匹配其他成员</span>
          : selected === person.openId && <span className="badge badge--selected">已选中</span>}
      </span>
    </button>
  </li>;
  return <NativeDOM label="选择飞书账号" styles={pickerStyles}>
    <div className="directory">
      <p className="intro muted">从建议中选，或搜索飞书成员。</p>
      <div className="picker-panel">
        <div className="member">
          <strong>{member.displayName}</strong>
          <span className="muted">{currentName ?? (member.openId ? '已绑定飞书账号' : '尚未匹配飞书账号')}</span>
          <span className="badge">{member.openId ? '已匹配' : '待匹配'}</span>
        </div>
        <div className="picker-body">
          <input className="search" type="search" aria-label="搜索飞书成员" placeholder="搜索姓名、部门、手机号或邮箱" value={keyword}
            onChange={event => {
              const value = event.target.value;
              if (requestedKeyword.current === value) return;
              requestedKeyword.current = value;
              setKeyword(value);
              setBusy(true);
            }} />
          <div className="results" aria-busy={busy}>
            {suggestions.length > 0 && <section aria-label="匹配建议"><h3>匹配建议</h3><ul>{suggestions.map(person => renderCandidate(person, true))}</ul></section>}
            <section aria-label="飞书成员"><h3>飞书成员</h3>
              {others.length > 0 && <ul>{others.map(person => renderCandidate(person))}</ul>}
              {!items.length && !loadFailed && <p className="hint muted" role="status">{busy ? '正在加载…'
                : next ? '这一页没有找到相关成员。' : '找不到同事？请检查飞书应用的可用范围。'}</p>}
            </section>
          </div>
          {(loadFailed || next) && <div className="more"><button type="button" disabled={busy}
            onClick={() => load(loadFailed ? keyword : query, loadFailed ? undefined : next ?? undefined)}>{loadFailed ? '重试' : '加载更多'}</button></div>}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={hideDialog}>取消</button>
          <button type="button" className="save" disabled={busy || !selected || selected === member.openId} onClick={save}>保存匹配</button>
        </div>
      </div>
    </div>
  </NativeDOM>;
}

function Settings(props: SettingsExtensionProps) {
  const [state, setState] = useState<SettingsState | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [failure, setFailure] = useState(false);
  const { appId, workspaceId, productOrigin } = props;
  const connectionPageLocation = appId && workspaceId && productOrigin && productOrigin.startsWith('https://')
    ? { appId, workspaceId, productOrigin } : undefined;
  const readSettings = async () => {
    const next = await readWorkspaceSettings(connectionPageLocation ? { connectionPageLocation } : {});
    setState(next);
    if (next.configured) {
      const result = await bindMembers({ action: 'names' }).catch(() => null);
      if (result?.kind === 'names') setNames(result.names);
    }
  };
  const loadSettings = async () => {
    setFailure(false);
    try { await readSettings(); }
    catch {
      setFailure(true);
      feedback('暂时无法读取飞书会议设置，请重试。');
    }
  };
  useEffect(() => { void loadSettings(); }, []);
  const run = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await task(); }
    catch { feedback('操作未完成，请检查飞书应用的连接和权限后重试。'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const checkMatches = async () => {
    const preview = await bindMembers({ action: 'preview' });
    if (preview.kind !== 'preview') return;
    const rows = preview.rows.flatMap(row => row.status === 'ready' && row.openId ? [{ memberId: row.memberId, openId: row.openId }] : []);
    if (rows.length) await bindMembers({ action: 'bind', rows });
    await readSettings();
    feedback('成员匹配已刷新。', 'success');
  };
  const openPicker = (member: Member) => showDialog({ title: '编辑成员匹配', size: 'content', Dialog: dialog =>
    <MemberPicker {...dialog} member={member} currentName={member.openId ? names[member.openId] : undefined}
      onSave={() => readSettings()} /> });
  const openConfiguration = () => showDialog({ title: '飞书接入配置', Dialog: Configuration });
  if (!state) return failure ? <Button variant="outline" onClick={loadSettings}>重试</Button> : <TextBlock>正在读取设置…</TextBlock>;
  const matched = state.members.filter(member => member.openId).length;
  return <NativeDOM label="飞书会议设置" styles={styles}>
    <div className="settings">
      <section className="panel" aria-label="接入配置"><div className="bar">
        <div className="copy"><h3>接入配置</h3><p className="muted">{state.configured
          ? '飞书应用已接入，可管理成员与会议事件。'
          : '先保存飞书应用信息，再匹配成员或配置会议事件。'}</p></div>
        <button type="button" onClick={() => openConfiguration().then(() => readSettings()).catch(() => feedback('暂时无法打开接入配置。'))}>配置</button>
      </div></section>
      {state.configured ? <section className="panel" aria-label="成员匹配">
        <div className="bar"><h3>成员匹配</h3>
        <button type="button" className="icon-button" disabled={busy} aria-label="刷新成员匹配" title="刷新成员匹配" onClick={() => run(checkMatches)}>
          <Icon name="refresh-cw" size="small" />
        </button></div>
        <MemberMatchSummary total={state.members.length} matched={matched} />
        <div className="scroll"><table>
          <thead><tr><th scope="col">智客成员</th><th scope="col">飞书账号</th><th scope="col">匹配状态</th>
            <th scope="col">操作</th></tr></thead>
          <tbody>{state.members.map(member => <tr key={member.id}>
            <td><span className="person"><span className="avatar" aria-hidden="true">{member.displayName.slice(0, 1)}</span>{member.displayName}</span></td>
            <td>{member.openId ? names[member.openId] ?? '已绑定账号' : '—'}</td>
            <td><span className={member.openId ? 'chip chip--active' : 'chip'}>{member.openId ? '已匹配' : '待匹配'}</span></td>
            <td><button type="button" className="inline" disabled={busy} aria-label={`${member.openId ? '编辑' : '匹配'}${member.displayName}的飞书账号`}
              onClick={() => openPicker(member).catch(() => feedback('暂时无法打开成员匹配。'))}>{member.openId ? '编辑' : '匹配'}</button></td>
          </tr>)}</tbody>
        </table></div>
      </section> : null}
    </div>
  </NativeDOM>;
}

function Configuration() {
  const [appId, setAppId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    setFailed(false);
    try { setAppId((await configureWorkspace({})).appId); }
    catch {
      setFailed(true);
      feedback('暂时无法读取飞书应用信息，请重试。');
    }
  };
  useEffect(() => { void load(); }, []);
  if (failed) return <Button variant="outline" onClick={load}>重试</Button>;
  return appId === null ? <TextBlock>正在读取应用信息…</TextBlock> : <ConfigurationForms appId={appId} />;
}

const configurationStyles = `
  .hint { margin: 0; color: var(--muted-foreground); font-size: .8125rem; line-height: 1.5; }
  .result { display: grid; gap: 8px; padding: 12px; border-radius: var(--radius); background: var(--muted); }
  .address { box-sizing: border-box; width: 100%; min-width: 0; padding: 8px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--background); color: var(--foreground); font: inherit; font-size: .8125rem; resize: vertical; }
  .address:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
`;

function ConfigurationForms({ appId }: { appId: string }) {
  const [savedAppId, setSavedAppId] = useState(appId);
  const workspace = useForm({ schema: { fields: {
    appId: { type: 'string', label: '飞书 App ID', required: true },
  } }, initialValues: { appId } });
  return <Stack gap="large">
    <Stack gap="small">
      <TypographyTitle level={3} variant="extraSmall">飞书应用</TypographyTitle>
      <TypographyCaption>先在「连接」保存 App Secret，再填写同一个飞书应用的 App ID。</TypographyCaption>
      <workspace.Form onSubmit={async values => {
        try {
          setSavedAppId((await configureWorkspace(values)).appId);
          feedback('飞书应用已保存。', 'success');
        } catch { feedback('保存失败，请核对 App ID 和「连接」中的 App Secret。'); }
      }}><Stack gap="small">
        <workspace.TextInput name="appId" placeholder="cli_…" />
        <Stack direction="row" justify="end"><workspace.SubmitButton>保存应用</workspace.SubmitButton></Stack>
      </Stack></workspace.Form>
    </Stack>
    <Divider />
    <Stack gap="small">
      <TypographyTitle level={3} variant="extraSmall">会议事件</TypographyTitle>
      {savedAppId ? <EventConfiguration key={savedAppId} appId={savedAppId} />
        : <TypographyCaption>保存飞书应用后，就可以配置会议事件。</TypographyCaption>}
      <TypographyCaption>开启自动归档后，会议记录将保存到预约关联的客户或商机。</TypographyCaption>
    </Stack>
  </Stack>;
}

function EventConfiguration({ appId }: { appId: string }) {
  const [url, setUrl] = useState('');
  const events = useForm({ schema: { fields: {
    verificationToken: { type: 'string', label: 'Verification Token', required: true },
    encryptKey: { type: 'string', label: 'Encrypt Key（选填）' },
  } }, initialValues: { verificationToken: '', encryptKey: '' } });
  return <Stack gap="small">
    <TypographyCaption>从飞书开放平台「事件与回调」的加密策略中复制以下信息。未开启加密时，Encrypt Key 留空。</TypographyCaption>
    <events.Form onSubmit={async values => {
      try {
        setUrl((await setupMeetingEvents({ appId, ...values, encryptKey: values.encryptKey ?? '' })).url);
        feedback('会议事件配置已保存。', 'success');
      } catch { feedback('保存失败，请核对飞书开放平台的加密策略后重试。'); }
    }}><Stack gap="small">
      <events.TextInput name="verificationToken" type="password" />
      <events.TextInput name="encryptKey" type="password" />
      <Stack direction="row" justify="end"><events.SubmitButton>保存事件配置</events.SubmitButton></Stack>
    </Stack></events.Form>
    {url && <NativeDOM label="事件接收地址" styles={configurationStyles}><div className="result">
      <strong>事件接收地址</strong>
      <p className="hint">复制地址，粘贴到飞书「事件订阅」的请求地址并保存。</p>
      <textarea className="address" aria-label="事件接收地址" readOnly rows={2} value={url} />
    </div></NativeDOM>}
  </Stack>;
}

export default defineFrontendExtension({ key: 'settings', type: 'settings', component: Settings });
