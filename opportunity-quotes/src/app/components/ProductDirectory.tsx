import { useState } from 'react';
import { SearchInput, FilterSelect } from '@77-zhike/app-sdk/ui';
import type { CatalogState } from '../../domain/catalog.js';
import { presetLabels } from '../../domain/presets.js';
import { presetOptions } from '../quoteForm.js';

export function ProductDirectory({ state, disabled, manage }: { state: CatalogState; disabled: boolean; manage(): void }) {
  const [query, setQuery] = useState(''), [mode, setMode] = useState('all');
  const items = state.catalog.items.filter(item => (mode === 'all' || item.mode === mode) && `${item.line.name} ${item.line.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="product-directory"><div className="directory-tools"><SearchInput label="搜索产品与服务" value={query} onValueChange={setQuery} disabled={disabled} /><FilterSelect label="目录分类" value={mode} onValueChange={setMode} options={[{ value: 'all', label: '全部目录' }, ...presetOptions]} /><button type="button" className="outline" disabled={disabled} onClick={manage}>维护目录</button></div><div className="directory-list">{items.map(item => <article key={item.line.id}><div><strong>{item.line.name}</strong><p>{item.line.description}</p><small>{presetLabels[item.mode]} · {item.line.kind === 'monthly' ? '月度计费' : item.line.kind === 'tier' ? '阶梯价格' : '按数量计价'}</small></div><div><strong>{new Intl.NumberFormat('zh-CN', { style: 'currency', currency: item.currency }).format(Number(item.line.price))}</strong><small>未税 / {item.line.unit}{item.line.kind === 'monthly' ? ' / 月' : ''}</small></div></article>)}</div>{!items.length && <div className="quote-empty"><h2>{query || mode !== 'all' ? '没有匹配的产品与服务' : '产品与服务目录待配置'}</h2><p>{query || mode !== 'all' ? '调整关键词或分类继续查找。' : '管理员维护并启用目录后，销售即可选入报价。'}</p></div>}<p className="table-caption">共 {items.length} 项 · 目录更新只影响之后选入的明细，已有报价保留本次价格。</p></section>;
}
