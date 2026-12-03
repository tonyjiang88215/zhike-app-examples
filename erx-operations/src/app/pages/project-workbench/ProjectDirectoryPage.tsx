import React, { useEffect, useState } from 'react';
import type { PageProps } from '@77-zhike/app-sdk/client';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import readDirectory from '../../../server/functions/read-project-directory.server';
import type { ProjectDirectory as Directory } from '../../../shared/project-workbench.js';
import { ProjectDirectory, type ProjectFilter } from './ProjectDirectory.js';
import { readDirectoryView, readTimelineView } from './project-navigation.js';
import styles from './project-workbench.css?inline';
import refinementStyles from './project-refinement.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';
import ganttStyles from './project-gantt.css?inline';
import { ganttTooltipStyles } from './ProjectGantt.js';

export function ProjectDirectoryPage({ params, enter, active, report }: PageProps & { enter(id: string): void; active: boolean; report?():void }) {
  const [query, setQuery] = useState((params.query ?? '').slice(0, 80));
  const [filter, setFilter] = useState<ProjectFilter>(() => ['week', 'late', 'missing', 'effort'].includes(params.filter ?? '') ? params.filter as ProjectFilter : 'all');
  const [offset, setOffset] = useState(() => { const n = Number(params.offset ?? 0); return Number.isInteger(n) && n >= 0 && n <= 10000 && n % 30 === 0 ? n : 0; });
  const [view, setView] = useState(() => readDirectoryView(params.directory)), [timeline, setTimeline] = useState(() => readTimelineView(params.timeline));
  const [directory, setDirectory] = useState<Directory | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setError(''); setDirectory(null);
    readDirectory({ offset }).then(value => { if (active) setDirectory(value); })
      .catch(() => { if (active) setError('项目目录未能读取，请核对企企 ERP 连接、人员绑定和数据权限后重试。'); });
    return () => { active = false; };
  }, [offset, attempt]);
  const refresh = () => { setDirectory(null); setAttempt(n => n + 1); };
  return <NativeDOM label="项目工作台" styles={styles + ganttStyles + ganttTooltipStyles + refinementStyles + hoverStyles}><main className="pw-root pw-directory"><div className="pw-workspace"><div className="pw-main-content">
    {error ? <section className="pw-error" role="alert"><Icon name="shield-alert" /><h2>项目目录暂不可用</h2><p>{error}</p><Button variant="outline" onClick={refresh}>重新读取</Button></section> : directory ? <ProjectDirectory report={report} active={active} value={directory} query={query} filter={filter} changeQuery={setQuery} changeFilter={setFilter} enter={enter} page={setOffset} view={view.view} sort={view.sort} group={view.group} refresh={refresh} changeView={value => setView(v => ({ ...v, view: value }))} changeSort={sort => setView(v => ({ ...v, sort }))} changeGroup={group => setView(v => ({ ...v, group }))} timeline={timeline} changeTimeline={setTimeline} /> : <div className="pw-loading" role="status"><h2>正在读取项目目录…</h2><p>读取当前 ERP 用户可见的项目和阶段。</p></div>}
  </div></div></main></NativeDOM>;
}
