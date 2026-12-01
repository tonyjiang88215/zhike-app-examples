import { afterEvent } from '../afterEvent.js';
import { useCallback, useState } from 'react';
import { SearchInput } from '@77-zhike/app-sdk/ui';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import type { CanvasEditing } from './QuoteCanvasLine.js';
export function QuoteCanvasAdd({ input, catalog, editing, disabled }: { input: QuoteInput; catalog: QuoteCatalog; editing: CanvasEditing; disabled: boolean }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [error, setError] = useState('');
  const inputQuery = useCallback((value: string) => setQuery(value), []);
  const items = catalog.items.filter(item => item.currency === input.currency && `${item.line.name} ${item.line.description}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).sort((a, b) => Number(b.mode === input.mode) - Number(a.mode === input.mode));
  return <section className="quote-canvas-add" aria-label="增加报价内容"><button type="button" className="quote-context-action" disabled={disabled} onClick={() => setOpen(value => !value)} aria-expanded={open}>添加报价项</button>{open && <div className="quote-catalog-inline"><SearchInput label="搜索可加入的目录项目" value={query} placeholder="搜索产品、型号或服务" disabled={disabled} onValueChange={inputQuery}/>{!catalog.confirmed ? <p>企业目录尚未启用，请先完善目录。</p> : items.length ? <ul>{items.map(item => <li key={item.line.id}><button type="button" disabled={disabled} aria-label={`加入目录项目 ${item.line.name}`} onClick={() => afterEvent(() => { try { if (!editing.change) throw new Error('请先采用此报价，再添加明细。'); editing.change({ kind: 'add', catalogItemId: item.line.id }); setOpen(false); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : '未能加入，请核对后重试。'); } })}><span>{item.line.name}</span><small>{item.line.price} {input.currency} / {item.line.unit}</small></button></li>)}</ul> : <p>没有匹配项目，可更换关键词或从完整编辑器添加临时明细。</p>}{error && <p role="alert">{error}</p>}</div>}</section>;
}
