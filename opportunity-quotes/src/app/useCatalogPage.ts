import { useCallback, useEffect, useRef, useState } from 'react';
import type { CatalogEntry, CatalogPage } from '../domain/catalog-records.js';
import { catalogRpc } from './catalogRpc.js';

export const catalogPageSize = 100;
export const catalogRecordId = (entry: CatalogEntry) => entry.recordId;
type Status = 'active' | 'all' | 'disabled';
type Page = CatalogPage & { query: string; status: Status; number: number; key: string };
/** 页码仅映射本次查询已经取得的cursor；不猜游标，也不预加载全部目录。 */
export function useCatalogPage() {
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null, query: '', status: 'active', number: 1, key: 'catalog:0' });
  const [loading, setLoading] = useState(false);
  const epoch = useRef(0), scope = useRef(0), book = useRef<{ query: string; status: Status; cursors: (string | undefined)[]; key: string } | null>(null);
  useEffect(() => () => { epoch.current++; }, []);
  const read = useCallback(async (query: string, status: Status = 'active', number = 1) => {
    const previous = book.current;
    const same = previous?.query === query && previous.status === status;
    const cursors = same ? previous.cursors : [undefined];
    if (!Number.isSafeInteger(number) || number < 1 || number > cursors.length || number > 1 && !cursors[number - 1]) throw new Error('该批目录尚未读取，请从首批重新检索。');
    const ticket = ++epoch.current; setLoading(true);
    try {
      const cursor = cursors[number - 1];
      const result = await catalogRpc<CatalogPage>('page', { query, status, ...(cursor ? { cursor } : {}) });
      if (epoch.current !== ticket) return;
      const key = same ? previous.key : `catalog:${++scope.current}`;
      book.current = { query, status, key, cursors: [...cursors.slice(0, number), ...(result.nextCursor ? [result.nextCursor] : [])] };
      setPage({ ...result, query, status, number, key });
    } finally { if (epoch.current === ticket) setLoading(false); }
  }, []);
  return { page, loading, read };
}
