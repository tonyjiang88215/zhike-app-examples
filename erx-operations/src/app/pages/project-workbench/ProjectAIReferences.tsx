import {WorkbenchSearch as SearchInput} from '../../workbench-search.js';
import React, { useState } from 'react';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { useProjectEvent } from './useProjectEvent.js';
import { Button, Icon } from '../../native-ui.js';
import type { ProjectWorkbench } from '../../../shared/project-workbench.js';
import { projectChatSources } from '../../../shared/project-chat.js';
import baseStyles from './project-workbench.css?inline';
import styles from './project-ai.css?inline';
import refinementStyles from './project-refinement.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';

export function ProjectAIReferences({ value, canSend, choose }: { value: ProjectWorkbench; canSend: boolean; choose(id: string): Promise<void> }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [busy, setBusy] = useState(false);
  const queryChange = useProjectEvent((value: string) => setQuery(value));
  const items = projectChatSources(value, query);
  const handleKeyDown = useProjectEvent((event: { key: string }) => { if (event.key === 'Escape') setOpen(false); });
  return <NativeDOM label="项目资料选择" styles={baseStyles + styles+refinementStyles+hoverStyles}><div className="pw-ai-reference-picker" onKeyDown={handleKeyDown}>
    <Button variant="ghost" disabled={!canSend || busy} label={open ? '关闭资料选择' : '添加资料'} onClick={() => setOpen(!open)}><Icon name={open ? 'x' : 'plus'} />{open ? '关闭资料选择' : '添加资料'}</Button>
    {open && <section className="pw-ai-reference-options" aria-label="项目资料候选">
      <h3>添加项目资料</h3><p>选择一项作为下一问背景，替换当前引用；不会自动发送。</p>
      <SearchInput label="搜索项目资料" placeholder="搜索阶段、任务、汇报或成果…" value={query} onValueChange={queryChange} />
      {value.tasks.status !== 'ready' && <p>任务资料暂不可读，仍可引用可读的阶段和汇报。</p>}
      <div className="pw-ai-reference-list">{items.slice(0, 60).map(item => <Button key={item.id} variant="ghost" label={`引用${item.label}`} disabled={!canSend || busy} onClick={async () => {
        setBusy(true); try { await choose(item.id); setOpen(false); setQuery(''); } finally { setBusy(false); }
      }}><Icon name={item.kind === 'stage' ? 'folder' : 'file-text'} /><span><strong>{item.label}</strong><small>{item.description}</small></span></Button>)}
      {!items.length && <p>没有匹配的资料，试试阶段名、任务名或负责人。</p>}</div>
      {items.length > 60 && <p>当前显示前60项，共{items.length}项；输入名称缩小范围。</p>}
    </section>}
  </div></NativeDOM>;
}
