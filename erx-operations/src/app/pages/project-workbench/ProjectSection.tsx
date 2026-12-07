import React, { useEffect, useState, type ReactNode } from 'react';
import { Button, Icon } from '../../native-ui.js';

/** 明细首次展开才加载；收起只隐藏，保留筛选、分页和已读取的单据。 */
export function ProjectSection({ id, title, caption, expanded, toggle, children, action, focus = 0 }: {
  id: string; title: string; caption?: string; expanded: boolean; toggle: () => void; children: ReactNode; action: string; focus?: number;
}) {
  const [visited, setVisited] = useState(expanded);
  useEffect(() => { if (expanded) setVisited(true); }, [expanded]);
  return <section className="pd-section" aria-label={title}>
    <header className="pd-disclosure"><h2 aria-label={title}><Button key={focus} autoFocus={focus > 0} variant="ghost" label={`${expanded ? '收起' : '展开'}${action}`} aria-expanded={expanded} aria-controls={id} onClick={toggle}><span className="pd-disclosure-title"><span>{title}</span>{caption && <small>{caption}</small>}</span><span className="pd-disclosure-action">{expanded ? '收起' : '展开明细'}<Icon name={expanded ? 'chevron-up' : 'chevron-down'} /></span></Button></h2></header>
    <div id={id} style={{ display: expanded ? 'block' : 'none' }}>{(expanded || visited) && children}</div>
  </section>;
}
