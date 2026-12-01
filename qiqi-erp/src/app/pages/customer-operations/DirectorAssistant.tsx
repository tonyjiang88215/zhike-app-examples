import React, { useEffect, useRef, useState } from 'react';
import { openAssistant } from '@77-zhike/app-sdk/client';
import { Button, Icon } from '../../native-ui.js';
import { DiscussionError, discussionQuestions, type DiscussionKind, type PreparedOperatingDiscussion } from './assistant-context.js';

export function DirectorAssistant({ kind, prepare, disabled = false }: {
  kind: DiscussionKind; prepare: () => Promise<PreparedOperatingDiscussion>; disabled?: boolean;
}) {
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const [coverage, setCoverage] = useState('');
  const busy = useRef(false), alive = useRef(true), current = useRef(prepare); current.current = prepare;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const ask = async () => {
    if (busy.current || disabled) return;
    busy.current = true; setPending(true); setError(''); const build = current.current;
    try {
      const request = await build();
      if (!alive.current) return;
      if (build !== current.current) { setError('资料刚有更新，请再次点击，使用当前已读资料开始讨论。'); return; }
      setCoverage(request.coverageNotice ?? '');
      await openAssistant({ scenario: request.scenario, context: request.context, ...(request.title ? { title: request.title } : {}) });
    } catch (cause) {
      if (alive.current && build === current.current) setError(cause instanceof DiscussionError ? cause.message : '暂时无法打开智客，请重试。当前经营资料仍保留。');
    } finally { busy.current = false; if (alive.current) setPending(false); }
  };
  return <div className="co-assistant"><Button variant="outline" pending={pending} disabled={disabled} onClick={ask}><Icon name="messages-square" />{pending ? '正在打开…' : kind === 'portfolio' ? '分析当前客户组合' : kind === 'customer' ? 'AI 客户复盘' : 'AI 合作复盘'}</Button>
    <details><summary>可讨论的问题</summary><div className="co-assistant-guide"><ul>{discussionQuestions[kind].map(q => <li key={q}>{q}</li>)}</ul><p>{kind === 'portfolio' ? '使用全目录的经营短摘、合作与资金摘要、管理记录索引；详细依据进入客户或合作后讨论。不额外加载明细。' : '使用本页已读资料，未展开的来源不包含在内。'}打开后发送问题开始讨论；建议需由管理者核实。</p><p>再次打开会延续原讨论。资料更新后，请在智客面板点击“新建对话”使用最新背景。</p></div></details>
    {coverage && <details><summary>概况与来源索引</summary><div className="co-assistant-guide"><p role="status">{coverage}</p></div></details>}
    {error && <p className="director-warning" role="alert">{error}</p>}
  </div>;
}
