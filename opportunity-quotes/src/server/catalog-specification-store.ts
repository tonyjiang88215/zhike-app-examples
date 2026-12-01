import { CatalogSpecificationsError, specificationDefinitions, type SpecificationDefinition } from '../domain/catalog-specifications.js';
import type { CatalogRecordPorts } from './catalog-record-store.js';
import type { CatalogBinding } from '../domain/catalog-records.js';
const key = 'quote_catalog_specifications_v1';
/** 可选的参数命名提示；产品值使用 App JSON，不创建逐参数平台字段。 */
export class CatalogSpecificationStore {
  constructor(private ports: CatalogRecordPorts) {}
  async definitions() { return specificationDefinitions((await this.ports.getSetting(key)).value ?? []); }
  async proposal(input: unknown) {
    const definitions = specificationDefinitions(input), existing = await this.definitions();
    if (!definitions.length) throw new CatalogSpecificationsError('请先说明需要识别的规格。');
    specificationDefinitions([...existing, ...definitions.filter(item => !existing.some(old => old.fieldSlug === item.fieldSlug))]);
    for (const definition of definitions) {
      const old = existing.find(item => item.fieldSlug === definition.fieldSlug);
      if (old && JSON.stringify(old) !== JSON.stringify(definition)) throw new CatalogSpecificationsError('已有规格的含义或单位不同，请复用原定义或另行核对。');
    }
    return { definitions, existing };
  }
  async confirm(binding: CatalogBinding, input: unknown) {
    await this.ports.requireAdmin();
    const { definitions } = await this.proposal(input);
    const setting = await this.ports.getSetting(key), current = specificationDefinitions(setting.value ?? []);
    const merged = specificationDefinitions([...current, ...definitions.filter(item => !current.some(old => old.fieldSlug === item.fieldSlug))]);
    for (const definition of definitions) {
      const old = current.find(item => item.fieldSlug === definition.fieldSlug);
      if (old && JSON.stringify(old) !== JSON.stringify(definition)) throw new CatalogSpecificationsError('规格已被其他管理员更改，请重新核对。');
    }
    await this.ports.setSetting(key, merged, setting.revision);
    return { pending: false, definitions: merged };
  }
}
