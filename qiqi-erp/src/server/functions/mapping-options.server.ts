import { runtimeDirectory } from '../erp/runtime.js';
import { mappingRuntime, type MappingKind } from '../mappings/runtime.js';

export default async function (input: { kind: MappingKind; query?: string; cursor?: string; id?: string }) {
  const started = Date.now();
  mappingRuntime(input.kind);
  const directory = runtimeDirectory();
  const label = (item: { id: string; name: string; code: string | null }) => ({ value: item.id, label: `${item.name}${item.code ? ` · ${item.code}` : ''}` });
  if (input.id !== undefined) {
    const item = await (input.kind === 'member' ? directory.getPerson(input.id) : directory.getDepartment(input.id));
    console.warn('qiqi_mapping_options_timing', { kind: input.kind, mode: 'resolve', totalMs: Date.now() - started, found: !!item });
    return { option: item ? label(item) : null, items: [], nextCursor: null };
  }
  const options = { query: input.query, offset: input.cursor === undefined ? 0 : Number(input.cursor), limit: input.kind === 'member' ? 50 : 20 };
  const page = await (input.kind === 'member' ? directory.listLoginPeople(options) : directory.listDepartments(options));
  // ERP 单次 /v2/list 是这条链路里最贵的一跳（实测数百毫秒），下单次搜索的耗时和规模都记下来。
  console.warn('qiqi_mapping_options_timing', { kind: input.kind, mode: 'search', totalMs: Date.now() - started,
    hasQuery: !!options.query, offset: options.offset, items: page.items.length, hasMore: page.nextOffset !== null });
  return { option: null, items: page.items.map(label), nextCursor: page.nextOffset === null ? null : String(page.nextOffset) };
}
