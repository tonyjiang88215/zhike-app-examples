import { listMembers, listTeams, listLinks } from '../zhike-open-api.js';
import { mappingRows } from '../mappings/rows.js';
import { allPages } from '../mappings/pages.js';
import { mappingRuntime, type MappingKind } from '../mappings/runtime.js';
import { runtimeDirectory } from '../erp/runtime.js';

export default async function (input: { kind: MappingKind }) {
  const started = Date.now();
  const service = mappingRuntime(input.kind);
  const directory = runtimeDirectory();

  // 智客目录与连接上下文互不依赖，先并发发出，避免白等一轮。
  const localsStarted = Date.now();
  const localsPromise = allPages(async cursor => {
    const query = { limit: 100, ...(cursor === undefined ? {} : { cursor }) };
    const page = input.kind === 'member' ? await listMembers(query) : await listTeams(query);
    return { items: page.items.map(row => ({ id: row.id, label: 'displayName' in row ? row.displayName : row.name })), nextCursor: page.nextCursor };
  });

  const contextStarted = Date.now();
  const context = await directory.getContext();
  const contextMs = Date.now() - contextStarted;
  // 复用刚读到的上下文：此前 discover 会自己再读一次同一个 userinfo。
  const discoverStarted = Date.now();
  const set = await service.discover(context);
  const discoverMs = Date.now() - discoverStarted;
  if (set && (set.externalTenantId !== context.externalTenantId || set.environmentKey !== context.environmentKey)) throw new Error('mapping_connection_changed');

  const linksStarted = Date.now();
  const links = set ? await allPages(cursor => listLinks(set.id, { limit: 100, ...(cursor === undefined ? {} : { cursor }) })) : [];
  const linksMs = Date.now() - linksStarted;

  const locals = await localsPromise;
  const localsMs = Date.now() - localsStarted;

  // 只为已绑定的那几条取外部名称：按 ID 批量读取，不再全量扫描 ERP 目录。
  const externalStarted = Date.now();
  const wanted = [...new Set(links.map(link => link.externalId))];
  let external: Map<string, string> | null = new Map();
  if (wanted.length) {
    try {
      const entities = input.kind === 'member' ? await directory.getPeople(wanted) : await directory.getDepartments(wanted);
      external = new Map([...entities].map(([id, entity]) => [id, entity.name]));
    } catch (error) {
      const failure = error as { message?: unknown; status?: unknown };
      console.error('qiqi_mapping_external_read_failed', { kind: input.kind,
        code: typeof failure.message === 'string' && /^[a-z0-9_]{1,100}$/.test(failure.message)
          ? failure.message : 'qiqi_directory_read_failed',
        status: typeof failure.status === 'number' ? failure.status : undefined });
      external = null;
    }
  }
  const externalMs = Date.now() - externalStarted;

  console.warn('qiqi_mapping_read_timing', { kind: input.kind, totalMs: Date.now() - started,
    localsTotal: locals.length, linksTotal: links.length, externalWanted: wanted.length, set: set?.id ?? null,
    contextMs, discoverMs, linksMs, localsMs, externalMs });
  return { context, setId: set?.id ?? null, items: mappingRows(locals, set?.id ?? null, links, external) };
}
