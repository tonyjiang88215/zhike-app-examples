import React, { useCallback, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Icon } from './native-ui.js';
export type PreviewRow = readonly [label: string, value: ReactNode];

/** 摘要与主动作分离；hover不跨Worker发事件，焦点/点按可固定，Esc关闭。 */
export function EntityPreview({ title, rows, children, action, actionLabel = '查看详情' }: { title: string; rows: readonly PreviewRow[]; children: ReactNode; action?: () => void; actionLabel?: string }) {
  const id = `wb-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [pinned, setPinned] = useState(false), [dismissed, setDismissed] = useState(false);
  const focus = useCallback(() => setDismissed(false), []);
  const close = useCallback(() => { setPinned(false); setDismissed(true); }, []);
  const toggle = useCallback(() => { setDismissed(false); setPinned(value => !value); }, []);
  const blur = useCallback(() => { setPinned(false); setDismissed(false); }, []);
  const keyDown = useCallback((event: {key:string}) => { if(event.key==='Escape') close(); }, [close]);
  return <span className={`wb-preview${pinned ? ' is-pinned' : ''}${dismissed ? ' is-dismissed' : ''}`} style={{ '--wb-anchor': `--${id}` } as CSSProperties}
    onFocus={focus} onBlur={blur} onKeyDown={keyDown}>
    <span className="wb-preview-label">{children}</span>
    <button type="button" className="native-button ghost wb-preview-toggle" aria-label={`查看${title}摘要`} aria-expanded={pinned} aria-controls={id} onClick={toggle}><Icon name="info" /></button>
    <span className="wb-preview-card" id={id} role="group" aria-label={`${title}摘要`}><strong>{title}</strong><dl>{rows.map(([label, value]) => <span key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></span>)}</dl>{action && <span className="wb-preview-footer"><Button variant="link" onClick={action}>{actionLabel}<Icon name="arrow-up-right" /></Button></span>}</span>
  </span>;
}

export function Hint({ label, children }: { label: string; children: ReactNode }) {
  const id = `hint-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [pinned, setPinned] = useState(false), [dismissed, setDismissed] = useState(false);
  const focus=useCallback(()=>setDismissed(false),[]),blur=useCallback(()=>{setPinned(false);setDismissed(false);},[]);
  const toggle=useCallback(()=>{setDismissed(false);setPinned(value=>!value);},[]);
  const keyDown=useCallback((event:{key:string})=>{if(event.key==='Escape'){setPinned(false);setDismissed(true);}},[]);
  return <span className={`wb-hint${pinned ? ' is-pinned' : ''}${dismissed ? ' is-dismissed' : ''}`} style={{ '--wb-anchor': `--${id}` } as CSSProperties}>
    <button type="button" className="native-button ghost wb-hint-toggle" aria-label={label} aria-describedby={id} aria-expanded={pinned}
      onFocus={focus} onBlur={blur} onClick={toggle} onKeyDown={keyDown}><Icon name="info" /></button>
    <span className="wb-hint-body" role="tooltip" id={id}>{children}</span>
  </span>;
}
