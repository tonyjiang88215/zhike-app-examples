import type { Link } from '../zhike-open-api.js';

/** 智客目录拥有行；关联只按稳定 ID，外部查询失败不能清除绑定。 */
export function mappingRows(locals: { id: string; label: string }[], setId: string | null,
  links: readonly Readonly<Link>[], external: ReadonlyMap<string, string> | null) {
  const bindings = new Map(links.map(link => [link.localId, link]));
  if (bindings.size !== links.length || links.some(link => link.setId !== setId)) throw new Error('mapping_identity_mismatch');
  return locals.map(local => {
    const binding = bindings.get(local.id) ?? null;
    const externalLabel = !binding ? '未绑定' : external === null ? `${binding.externalId}（读取失败）` : external.get(binding.externalId) ?? `${binding.externalId}（已缺失）`;
    return { localId: local.id, localLabel: local.label, binding: binding ? { ...binding } : null, externalLabel };
  });
}
