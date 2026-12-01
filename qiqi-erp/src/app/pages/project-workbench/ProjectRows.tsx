import React, { useState, type ReactNode } from 'react';
import { Button } from '../../native-ui.js';

/** 限制单次远端树大小；完整读取的来源在页面内分页，不截断为完整结论。 */
export function ProjectRows<T>({ items, label, render, size = 12 }: { items: T[]; label: string; render: (item: T) => ReactNode; size?: number }) {
  const [page, setPage] = useState(0), last = Math.max(0, Math.ceil(items.length / size) - 1), current = Math.min(page, last);
  return <>{items.slice(current * size, (current + 1) * size).map(render)}{last > 0 && <div className="pw-pagination"><small>{label}共 {items.length} 条 · 第 {current + 1} / {last + 1} 页</small><div><Button variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>上页{label}</Button><Button variant="outline" disabled={current === last} onClick={() => setPage(current + 1)}>下页{label}</Button></div></div>}</>;
}
