export type QuoteTextPart = { kind: 'same' | 'remove' | 'add'; text: string };
/** 展示选择只依据文本长度与改动量，不推断业务含义；parts始终保留两侧完整原文。 */
export function quoteTextReview(before: string, after: string): { layout: 'inline' | 'stacked'; parts: QuoteTextPart[] } {
  const parts = quoteTextDifference(before, after);
  const changed = parts.reduce((size, part) => size + (part.kind === 'same' ? 0 : part.text.length), 0);
  return { layout: before && after && Math.max(before.length, after.length) >= 120 && changed >= 80 ? 'stacked' : 'inline', parts };
}
/** 只比较文字，不推断商业含义；长条款限制比较开销，两侧原文始终可恢复。 */
export function quoteTextDifference(before: string, after: string): QuoteTextPart[] {
  const tokenize = (text: string) => text.match(/[\p{Script=Han}]|[\p{L}\p{N}_]+|[^\p{L}\p{N}_]/gu) ?? [];
  const a = tokenize(before), b = tokenize(after), parts: QuoteTextPart[] = [];
  const append = (kind: QuoteTextPart['kind'], text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text; else parts.push({ kind, text });
  };
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  append('same', a.slice(0, start).join(''));
  const n = endA - start, m = endB - start;
  if (n * m > 200000) {
    append('remove', a.slice(start, endA).join('')); append('add', b.slice(start, endB).join(''));
  } else {
    const width = m + 1, lengths = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] = a[start + i] === b[start + j] ? 1 + lengths[(i + 1) * width + j + 1]! : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) { append('same', a[start + i++]!); j++; }
      else if (i < n && (j === m || lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!)) append('remove', a[start + i++]!);
      else append('add', b[start + j++]!);
    }
  }
  append('same', a.slice(endA).join(''));
  // 单个相同汉字不足以分隔两次替换，合并后避免出现“包不含现场用户培训”的碎片。
  const readable: QuoteTextPart[] = [];
  let removed = '', added = '';
  const flush = () => { if (removed) readable.push({ kind: 'remove', text: removed }); if (added) readable.push({ kind: 'add', text: added }); removed = ''; added = ''; };
  for (const [index, part] of parts.entries()) {
    if (part.kind === 'same' && index > 0 && index < parts.length - 1 && /^[\p{Script=Han}]$/u.test(part.text)) { removed += part.text; added += part.text; }
    else if (part.kind === 'same') { flush(); readable.push(part); }
    else if (part.kind === 'remove') removed += part.text;
    else added += part.text;
  }
  flush();
  return readable;
}
