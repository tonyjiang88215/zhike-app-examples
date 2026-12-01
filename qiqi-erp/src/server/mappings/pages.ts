/** 只有完整读取成功才交付；拒绝重复游标和超量，避免截断数据伪装成全量。 */
export async function allPages<T>(load: (cursor?: string) => Promise<{ items: readonly T[]; nextCursor: string | null }>): Promise<T[]> {
  const items: T[] = [], seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await load(cursor);
    items.push(...page.items);
    if (items.length > 5000) throw new Error('mapping_directory_too_large');
    if (page.nextCursor === null) return items;
    if (seen.has(page.nextCursor) || seen.size >= 100) throw new Error('mapping_invalid_cursor');
    seen.add(page.nextCursor); cursor = page.nextCursor;
  } while (true);
}
