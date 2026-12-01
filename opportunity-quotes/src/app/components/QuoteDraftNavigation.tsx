import { useCallback, useRef } from 'react';
import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { QuoteTask } from '../../domain/quote-task.js';
import styles from '../quote-plans.css?inline';

function DraftButton({ name, active, disabled, choose }: { name: string; active: boolean; disabled: boolean; choose(): void }) {
  const action = useRef({ disabled, choose }); action.current = { disabled, choose };
  const click = useCallback(() => { if (!action.current.disabled) action.current.choose(); }, []);
  return <button type="button" aria-label={`编辑${name}`} aria-pressed={active} disabled={disabled} onClick={click}>{name}</button>;
}
export function QuoteDraftNavigation({ task, disabled, choose }: { task: QuoteTask; disabled: boolean; choose(id: string): void }) {
  return <NativeDOM label="配套报价切换" styles={styles}><section className="quote-plans task-draft-tabs"><nav aria-label="配套报价">{task.quotes.map((ref, index) => <DraftButton key={ref.id} name={task.quotes.filter(item => item.name === ref.name).length > 1 ? `${ref.name}（第${index + 1}份）` : ref.name} active={task.activeId === ref.id} disabled={disabled} choose={() => choose(ref.id)}/>)}</nav></section></NativeDOM>;
}
