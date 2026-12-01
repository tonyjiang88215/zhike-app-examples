import { getExternalImportSchema, queryExternalRecords, submitExternalBatch, type ExternalImportSchema, type ExternalRecordQuery, type ExternalRecordPage } from '../zhike-open-api.js';
import { SNAPSHOT_FIELDS } from './snapshot-model.js';

type SourceField = ExternalImportSchema['fields'][number] & { label?: string };
/** 原生导入页生成 fieldKey；文件列名作为初次核对的字段语义，查询仍使用正式 slug 与字段授权。 */
export function snapshotFieldMapping(schema: ExternalImportSchema) {
  const fields = new Map<string, SourceField>();
  for (const field of schema.fields) {
    const key = Object.hasOwn(SNAPSHOT_FIELDS, field.fieldKey) ? field.fieldKey : field.label;
    if (!key || !Object.hasOwn(SNAPSHOT_FIELDS, key) || fields.has(key)) throw new Error('operating_snapshot_schema_invalid');
    fields.set(key, field);
  }
  if (fields.size !== Object.keys(SNAPSHOT_FIELDS).length) throw new Error('operating_snapshot_schema_invalid');
  return fields;
}

/** 每次 Server Function 使用一个适配器，来源结构只核对一次；不写持久缓存。 */
export function snapshotSourceAdapter() {
  const schemas = new Map<string, Promise<{ original: ExternalImportSchema; fields: Map<string, SourceField> }>>();
  const load = (sourceId: string) => {
    let pending = schemas.get(sourceId);
    if (!pending) { pending = getExternalImportSchema(sourceId).then(original => ({ original, fields: snapshotFieldMapping(original) })); schemas.set(sourceId, pending); }
    return pending;
  };
  return {
    async schema(sourceId: string): Promise<ExternalImportSchema> {
      const { original, fields } = await load(sourceId);
      return { ...original, fields: [...fields].map(([key, field]) => ({ ...field, fieldKey: key })) };
    },
    async query(sourceId: string, input: ExternalRecordQuery): Promise<ExternalRecordPage> {
      const { fields } = await load(sourceId);
      const actual = (key: string) => { const field = fields.get(key); if (!field) throw new Error('operating_snapshot_field_unavailable'); return field.fieldKey; };
      const page = await queryExternalRecords(sourceId, { ...input, fields: input.fields?.map(actual), filters: input.filters?.map(filter => ({ ...filter, field: actual(filter.field) })), sorts: input.sorts?.map(sort => ({ ...sort, field: actual(sort.field) })) });
      return { ...page, fields: page.fields.map(field => ({ ...field, fieldSlug: [...fields].find(([, source]) => source.fieldKey === field.fieldSlug)?.[0] ?? field.fieldSlug })), items: page.items.map(row => ({ ...row, values: Object.fromEntries([...fields].map(([key, field]) => [key, row.values[field.fieldKey]])) })) };
    },
    async publish(sourceId: string, input: Parameters<typeof submitExternalBatch>[1]) {
      const { fields } = await load(sourceId);
      return submitExternalBatch(sourceId, { ...input, rows: input.rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => { const field = fields.get(key); if (!field) throw new Error('operating_snapshot_field_unavailable'); return [field.fieldKey, value]; }))) });
    },
  };
}
