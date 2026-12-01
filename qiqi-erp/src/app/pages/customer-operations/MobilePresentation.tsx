import React, { useState, type ReactNode } from 'react';
import { NativeDOM, SearchInput } from '@77-zhike/app-sdk/ui';
import type { DialogProps } from '@77-zhike/app-sdk/client';
import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import { matchesQuery, money } from './view-model.js';
import baseStyles from './manager-base.css?inline';
import styles from './mobile.css?inline';

/** 手机按阅读层次展开；桌面始终保留原来的完整内容。 */
export function MobileMore({ children, initial, label }: { children: ReactNode[]; initial: number; label: string }) {
  const [expanded, setExpanded] = useState(false);
  return <>{children.slice(0, initial)}{children.length > initial && <><div className="mobile-more-items" data-expanded={expanded}>{children.slice(initial)}</div><button className="native-button outline mobile-only mobile-more-button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? `收起${label}` : `展开其余 ${children.length - initial} 项${label}`}</button></>}</>;
}

export function CustomerSwitchDialog({ hideDialog, items, erp, currentId, choose }: DialogProps & {
  items: OperatingDossier[]; erp: Map<string, ErpCustomerSnapshot>; currentId: string; choose: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const rows = items.filter(c => matchesQuery(c.name, erp.get(c.id)?.customerCode, query)).sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId));
  return <NativeDOM label="选择复盘客户" styles={baseStyles + styles}><div className="mobile-customer-picker">
    <button className="native-button ghost mobile-reader-close" onClick={hideDialog}>取消切换</button>
    <div className="mobile-picker-search"><SearchInput label="查找复盘客户" placeholder="客户名称 / ERP 编码" value={query} onValueChange={setQuery} /></div>
    <p className="manager-meta">当前定位范围 {items.length} 位客户</p>
    <div className="mobile-picker-list">{rows.map(c => <button key={c.id} aria-pressed={c.id === currentId} onClick={() => { choose(c.id); hideDialog(); }}><strong>{c.name}</strong><span>{c.id === currentId ? '当前复盘客户' : `来源合同金额 ${money(erp.get(c.id)?.contractGross)}`}</span></button>)}</div>
    {!rows.length && <p role="status">没有匹配客户，请调整查找条件。</p>}
  </div></NativeDOM>;
}
