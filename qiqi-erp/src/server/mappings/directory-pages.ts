/**
 * 完整读取企企 offset 目录；任何计数、游标或残页异常都拒绝交付，避免用截断数据生成映射建议。
 * 首批确认固定 100 条步长后，剩余页面最多四路并发，兼顾完整性与 Runner 时限。
 */
export async function allDirectoryPages<T>(load: (input: { offset: number; limit: number }) => Promise<{
  items: T[]; total: number; nextOffset: number | null;
}>): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;
  let total: number | null = null;
  for (let pageNumber = 0; pageNumber < 50; pageNumber += 1) {
    const page = await load({ offset, limit: 100 });
    if (total !== null && page.total !== total) throw new Error('mapping_directory_changed');
    total = page.total;
    if (total > 5000 || items.length + page.items.length > 5000) throw new Error('mapping_directory_too_large');
    items.push(...page.items);
    if (page.nextOffset === null) {
      if (items.length !== total) throw new Error('mapping_invalid_cursor');
      return items;
    }
    if (page.nextOffset <= offset || page.nextOffset !== items.length) throw new Error('mapping_invalid_cursor');
    if (pageNumber === 0 && page.items.length === 100) {
      const pageCount = Math.ceil(total / 100);
      for (let start = 1; start < pageCount; start += 4) {
        const offsets = Array.from({ length: Math.min(4, pageCount - start) }, (_, index) => (start + index) * 100);
        const pages = await Promise.all(offsets.map(next => load({ offset: next, limit: 100 })));
        for (const [index, current] of pages.entries()) {
          const next = offsets[index];
          if (next === undefined) throw new Error('mapping_invalid_cursor');
          const expectedLength = Math.min(100, total - next);
          const expectedCursor = next + expectedLength < total ? next + expectedLength : null;
          if (current.total !== total) throw new Error('mapping_directory_changed');
          if (current.items.length !== expectedLength || current.nextOffset !== expectedCursor) throw new Error('mapping_invalid_cursor');
          items.push(...current.items);
        }
      }
      if (items.length !== total) throw new Error('mapping_invalid_cursor');
      return items;
    }
    offset = page.nextOffset;
  }
  throw new Error('mapping_directory_too_large');
}
