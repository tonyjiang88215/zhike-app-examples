import { DescriptionList, Icon } from '@77-zhike/app-sdk/ui';
import type { QuotePage } from '../QuoteWorkbench.js';
import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

export function QuoteNavigation({ page, disabled, go, compact = false, children }: { children?: ReactNode; compact?: boolean; page: QuotePage; disabled: boolean; go(page: QuotePage, params?: Record<string, string>): void }) {
  const latest = useRef({ go, disabled }); latest.current = { go, disabled };
  const actions = useMemo(() => {
    const navigate = (target: QuotePage, params?: Record<string, string>) => { if (latest.current.disabled) throw new Error('报价正在更新，请稍后重试。'); latest.current.go(target, params); };
    return {
      home: () => navigate('quotation'), current: () => navigate('trial'), records: () => navigate('quotation', { intent: 'records' }),
      manual: () => navigate('quotation', { intent: 'manual' }), templates: () => navigate('templates'),
      products: () => navigate('products'), settings: () => navigate('quote-settings'),
    };
  }, []);
  if (compact) return <DescriptionList><DescriptionList.Menu>
    {children}
    <DescriptionList.Menu.Item label="报价记录" icon="files" onSelect={actions.records}/>
    <DescriptionList.Menu.Item label="产品与服务" icon="package" onSelect={actions.products}/>
    <DescriptionList.Menu.Item label="模板库" icon="layout-template" onSelect={actions.templates}/>
    <DescriptionList.Menu.Item label="报价设置" icon="settings-2" onSelect={actions.settings}/>
  </DescriptionList.Menu></DescriptionList>;
  const links = <nav className="app-top-navigation" aria-label="报价搭档导航"><strong>报价搭档</strong><div>
    <button type="button" disabled={disabled} onClick={actions.home}>开始报价</button>
    <button type="button" disabled={disabled} onClick={actions.records}>报价记录</button>
    <button type="button" disabled={disabled} onClick={actions.current}>当前报价</button>
    <button type="button" disabled={disabled} onClick={actions.manual}>手动录入</button>
    <button type="button" aria-current={page === 'templates' ? 'page' : undefined} disabled={disabled} onClick={actions.templates}>模板库</button>
    <button type="button" aria-current={page === 'products' ? 'page' : undefined} disabled={disabled} onClick={actions.products}>产品与服务</button>
    </div><button type="button" className="app-settings-link" aria-current={page === 'quote-settings' ? 'page' : undefined} disabled={disabled} onClick={actions.settings}><span className="navigation-icon" aria-hidden="true"><Icon name="settings-2" size="small" /></span>报价设置</button></nav>;
  return links;
}
