import { useCallback, useRef, type ReactNode } from 'react';
import { Button, Divider, NativeDOM, Stack } from '@77-zhike/app-sdk/ui';
import styles from '../task-view.css?inline';
import entryStyles from '../task-entry.css?inline';

/** SDK控件与NativeDOM标题平级；菜单由Host弹层承载，不进入局部绘制容器。 */
export function QuoteTaskHeader({ resources, actions, entry = false, entryNavigation, reviewing = false, status, openAssistant, newQuote, disabled }: { resources?: ReactNode; actions?: ReactNode; entry?: boolean; entryNavigation?: { records(): void; products(): void }; reviewing?: boolean; status?: ReactNode; openAssistant?: () => void; newQuote?: () => void; disabled: boolean }) {
  const latest = useRef({ entryNavigation, disabled }); latest.current = { entryNavigation, disabled };
  const records = useCallback(() => { if (!latest.current.disabled) latest.current.entryNavigation?.records(); }, []);
  const products = useCallback(() => { if (!latest.current.disabled) latest.current.entryNavigation?.products(); }, []);
  if (entry) return <Stack gap="none" style={{ flexShrink: 0 }}><Stack direction="row" align="center" gap="small" style={{ padding: '0 clamp(12px, 2vw, 24px)', minHeight: '64px' }}>
    <Stack style={{ flexGrow: 1, minWidth: 0 }}><NativeDOM label="报价任务导航" styles={entryStyles}><header className="quote-entry-navigation"><h1 className="quote-entry-brand">报价搭档</h1><nav aria-label="报价入口"><span className="quote-entry-active" aria-current="page">新报价</span>{entryNavigation && <button type="button" disabled={disabled} onClick={records}>报价记录</button>}</nav>{entryNavigation && <button className="quote-entry-products" type="button" disabled={disabled} onClick={products}>产品与服务</button>}</header></NativeDOM></Stack>{resources}
  </Stack><Divider/></Stack>;
  return <Stack gap="none" style={{ flexShrink: 0 }}><Stack direction="row" align="center" justify="between" gap="small" wrap style={{ padding: '8px 16px' }}>
    <Stack direction="row" align="center" gap="small" wrap style={{ flexGrow: 1, flexBasis: '120px', minWidth: 0 }}><Stack style={{ width: '80px', flexShrink: 0 }}><NativeDOM label="报价任务" styles={styles}><h1 className="task-header-title">报价搭档</h1></NativeDOM></Stack>{status}</Stack>
    <Stack direction="row" gap="extraSmall" align="center" wrap>
      {!reviewing && actions}
      <Stack direction="row" gap="none" align="center">
        {openAssistant && <Button variant="ghost" icon="panel-right-open" iconOnly label="打开助手" onClick={openAssistant}/>}
        {newQuote && <Button variant="ghost" icon="plus" iconOnly label="新报价" disabled={disabled} onClick={newQuote}/>}
        {resources}
      </Stack>
    </Stack>
  </Stack>{reviewing && <Stack style={{ padding: '0 16px 8px' }}>{actions}</Stack>}<Divider/></Stack>;
}
