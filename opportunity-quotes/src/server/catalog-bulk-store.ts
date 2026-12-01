import { importRowText } from './catalog-presentation.js';
import type { CatalogRecordPorts } from './catalog-record-store.js';
import { CatalogRecordStore } from './catalog-record-store.js';
import { CatalogRecordsError, PlatformPayloadTooLargeError, itemFromPriceValues, type ImportReview } from '../domain/catalog-records.js';
import { specificationDefinitions, type SpecificationDefinition } from '../domain/catalog-specifications.js';
export type ColumnMapping = { kind: 'column' | 'constant'; column?: string; value?: string | number | boolean; valueType?: 'text' | 'decimal' | 'number' | 'boolean'; blank?: 'reject' | 'omit' };
export type BulkPlan = { source: { attachmentId: string; sha256: string; sheetName: string; firstRow: number; lastRow: number }; fields: Record<string, ColumnMapping>; specifications?: SpecificationDefinition[] };
type Pending = { id: string; requestKey: string; plan: BulkPlan; fingerprint: string; description: string; products: string; preview: string; prices?: string; validated: number; productDigest?: string; previewDigest?: string; approved?: boolean; backgroundDependency?: boolean; stopped?: boolean; definitions: SpecificationDefinition[] };
export type BulkView = { id: string; description: string; total: number; prepared: number; approved: boolean; stopped: boolean; phase: 'preparing' | 'review' | 'products' | 'prices' | 'completed'; products: ImportReview; prices: ImportReview; definitions: SpecificationDefinition[] };
async function hash(value: unknown) { const json = JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item); return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json)))).map(value => value.toString(16).padStart(2, '0')).join(''); }
const id = (value: string) => { if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new CatalogRecordsError('导入引用无效。'); return value; };
/** 只保存有界映射和任务引用；行、证据、执行进度均归平台ImportJob。 */
export class CatalogBulkStore {
  constructor(private ports: CatalogRecordPorts) {}
  private key(value: string) { return `catalog-bulk:${id(this.ports.memberId())}:${id(value)}`; }
  private async save(value: Pending) { await this.ports.kv.set(this.key(value.id), JSON.stringify(value)); }
  private async pending(value: string): Promise<Pending> {
    const raw = await this.ports.kv.get(this.key(value));
    if (!raw) throw new CatalogRecordsError('本次导入不存在或无权查看。');
    const pending: Pending = JSON.parse(raw);
    // 不可逆的用户决定单独保存，避免另一页的旧轮询覆盖确认或停止。
    pending.stopped = pending.stopped || !!await this.ports.kv.get(this.key(`${value}_stopped`));
    pending.approved = pending.approved || !!await this.ports.kv.get(this.key(`${value}_approved`));
    return pending;
  }
  private async read(importId: string, after = 0, limit = 10): Promise<ImportReview> {
    try { return await this.ports.personalRequest<ImportReview>(`/data-imports/${id(importId)}?after=${after}&limit=${limit}`); }
    catch (error) {
      if (!(error instanceof PlatformPayloadTooLargeError) || limit === 1) throw error;
      return this.read(importId, after, Math.max(1, Math.floor(limit / 2)));
    }
  }
  async prepare(requestKey: string, description: string, plan: BulkPlan) {
    await this.ports.requireAdmin();
    if (!requestKey || requestKey.length > 70 || !description || description.length > 500 || !plan || Object.keys(plan).some(key => !['source', 'fields', 'specifications'].includes(key)) || JSON.stringify(plan).length > 12000) throw new CatalogRecordsError('请先核对文件范围和字段含义。');
    if (!plan.source || Object.keys(plan.source).some(key => !['attachmentId', 'sha256', 'sheetName', 'firstRow', 'lastRow'].includes(key)) || !/^[A-Za-z0-9_-]{1,26}$/.test(plan.source.attachmentId) || !/^[a-f0-9]{64}$/.test(plan.source.sha256) || !plan.source.sheetName || plan.source.sheetName.length > 200 || !Number.isSafeInteger(plan.source.firstRow) || !Number.isSafeInteger(plan.source.lastRow) || plan.source.firstRow < 1 || plan.source.lastRow > 200000 || plan.source.lastRow < plan.source.firstRow || plan.source.lastRow - plan.source.firstRow >= 100000) throw new CatalogRecordsError('请从真实附件确认工作表和完整数据范围。');
    const catalog = new CatalogRecordStore(this.ports), binding = (await catalog.binding())?.binding;
    if (!binding || binding.state !== 'active') throw new CatalogRecordsError('请先启用企业目录。');
    const existing = await catalog.specifications(), proposed = specificationDefinitions(plan.specifications ?? []);
    for (const definition of proposed) {
      if (plan.fields?.[definition.fieldSlug]?.kind !== 'column') throw new CatalogRecordsError(`「${definition.label}」还没有对应的资料列，未生成核对。`);
      const previous = existing.find(item => item.fieldSlug === definition.fieldSlug);
      if (previous && JSON.stringify(previous) !== JSON.stringify(definition)) throw new CatalogRecordsError('规格含义或单位与已有命名提示不同，请先核对。');
    }
    // 本文件的参数含义随本次核对冻结，不要求先维护共享参数字典。
    const definitions = specificationDefinitions([...existing.filter(item => plan.fields?.[item.fieldSlug]), ...proposed.filter(item => !existing.some(old => old.fieldSlug === item.fieldSlug))]);
    const allowed = ['name', 'code', 'description', 'unit', 'currency', 'category', 'default_quantity', 'unit_price', 'pricing_mode', 'free', 'tier_minimum', 'tier_threshold', 'tier_above_price', ...definitions.map(item => item.fieldSlug)];
    if (!plan.fields || Object.keys(plan.fields).some(key => !allowed.includes(key)) || Object.values(plan.fields).some(mapping => !mapping || !['column', 'constant'].includes(mapping.kind))) throw new CatalogRecordsError('整表导入仅接受已知目录属性的列或常量映射。');
    for (const required of ['name', 'description', 'unit', 'currency', 'category', 'default_quantity', 'unit_price', 'pricing_mode', 'free']) if (!plan.fields[required]) throw new CatalogRecordsError(`资料尚未确定${({ name: '名称', description: '规格范围', unit: '计价单位', currency: '币种', category: '报价分类', default_quantity: '默认数量', unit_price: '未税单价', pricing_mode: '计费方式', free: '免费规则' } as Record<string,string>)[required]}。`);
    for (const [field, mapping] of Object.entries(plan.fields)) {
      if ((field === 'unit_price' || field.startsWith('spec_')) && mapping.kind !== 'column') throw new CatalogRecordsError('价格和规格必须对应原文件中的资料列；统一更正请通过带原消息依据的逐项核对完成。');
    }
    const fingerprint = await hash({ plan, description, definitions });
    const key = `flow_${(await hash({ requestKey, products: binding.productsSlug })).slice(0, 32)}`;
    const previous = await this.ports.kv.get(this.key(key));
    if (previous) { if ((JSON.parse(previous) as Pending).fingerprint !== fingerprint) throw new CatalogRecordsError('本次资料已变更，请重新整理核对。'); return this.view(key); }
    const products = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', { objectSlug: binding.productsSlug, requestKey: `${requestKey}:bulk-products`, sourceDescription: description });
    const preview = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', { objectSlug: binding.pricesSlug, requestKey: `${requestKey}:bulk-preview`, sourceDescription: description });
    const pending: Pending = { id: key, requestKey, plan, fingerprint, description, products: products.importId, preview: preview.importId, validated: 0, definitions, backgroundDependency: true };
    await this.save(pending);
    return this.view(key);
  }
  async view(value: string, after = 0): Promise<BulkView> {
    if (!Number.isSafeInteger(after) || after < 0) throw new CatalogRecordsError('核对页码不正确。');
    const pending = await this.pending(value), products = await this.read(pending.products, 0, 1);
    let prices = await this.read(pending.prices ?? pending.preview, after);
    // 大字段可能迫使平台响应缩小批次；补足当前页再交付预览，不能跳过中间行。
    while (prices.rows.length < 10 && prices.nextAfter !== null) {
      const next = await this.read(pending.prices ?? pending.preview, prices.nextAfter, 10 - prices.rows.length);
      if (!next.rows.length) throw new CatalogRecordsError('目录分页内容不完整，请重新读取。');
      prices = { ...next, rows: [...prices.rows, ...next.rows] };
    }
    if (pending.backgroundDependency && products.state !== 'preparing' && products.state !== 'cancelled') { pending.approved = true; pending.prices = pending.preview; }
    const total = pending.plan.source.lastRow - pending.plan.source.firstRow + 1;
    return { id: pending.id, description: pending.description, total, prepared: pending.validated, approved: !!pending.approved, stopped: !!pending.stopped, definitions: pending.definitions, products: { ...products, rows: [] }, prices,
      phase: pending.prices && prices.state === 'completed' ? 'completed' : pending.prices && products.state === 'completed' ? 'prices' : pending.approved ? 'products' : pending.validated === total && !!pending.previewDigest ? 'review' : 'preparing' };
  }
  private fields(pending: Pending, products: boolean): Record<string, unknown> {
    // 字段的技术类型由 App 合同决定；不要求模型把表格数字另猜成金额字符串。
    const decimalFields = new Set(['unit_price', 'default_quantity', 'tier_minimum', 'tier_threshold', 'tier_above_price']);
    const fields: Record<string, unknown> = { ...Object.fromEntries(Object.entries(pending.plan.fields).map(([field, mapping]) => [field, { ...mapping,
      valueType: decimalFields.has(field) ? 'decimal' : field === 'free' ? 'boolean' : pending.definitions.find(spec => spec.fieldSlug === field)?.type ?? 'text',
    }])), catalog_key: { kind: 'row_key' } };
    const specifications = pending.definitions.filter(item => fields[item.fieldSlug]);
    if (specifications.length) {
      fields.specifications_json = { kind: 'json', value: { version: 1, items: specifications.map(definition => {
        const mapping = pending.plan.fields[definition.fieldSlug]!;
        if (mapping.kind === 'column') return { ...definition, value: { $cell: { column: mapping.column, valueType: definition.type, sourceKey: definition.fieldSlug } } };
        return { ...definition, value: mapping.value };
      }) } };
      for (const definition of specifications) delete fields[definition.fieldSlug];
    }
    if (products) return Object.fromEntries(Object.entries(fields).filter(([key]) => ['name', 'code', 'description', 'unit', 'catalog_key', 'specifications_json'].includes(key)));
    return { ...fields, enabled: { kind: 'constant', value: true, valueType: 'boolean' } };
  }
  private async materialize(importId: string, pending: Pending, fields: Record<string, unknown>, after: number, limit: number) {
    return this.ports.personalRequest<ImportReview>(`/data-imports/${id(importId)}/materialize`, 'POST', { source: pending.plan.source, fields, after, limit });
  }
  async step(value: string) {
    await this.ports.requireAdmin();
    const pending = await this.pending(value); if (pending.stopped) return this.view(value);
    if (pending.backgroundDependency && (await this.view(value)).approved) return this.view(value);
    const total = pending.plan.source.lastRow - pending.plan.source.firstRow + 1;
    if (!pending.approved) {
      if (pending.validated < total) {
        const after = pending.validated, limit = Math.min(50, total - after);
        const products = await this.materialize(pending.products, pending, this.fields(pending, true), after, limit);
        const productCount = (products.preparation?.prepared ?? products.total) - after;
        const preview = await this.materialize(pending.preview, pending, this.fields(pending, false), after, Math.min(limit, productCount));
        const count = (preview.preparation?.prepared ?? preview.total) - after;
        if (count < 1 || count > limit) throw new CatalogRecordsError('整表准备进度不完整，请重试本批。');
        let checked = 0;
        while (checked < count) {
          const page = await this.read(pending.preview, after + checked, count - checked);
          if (!page.rows.length || page.rows.length > count - checked) throw new CatalogRecordsError('整表核对内容不完整，请重试本批。');
          for (const row of page.rows) {
            if (row.ordinal !== after + checked + 1) throw new CatalogRecordsError('整表核对行顺序不完整，请重新读取。');
            itemFromPriceValues(row.values, pending.definitions); checked++;
          }
        }
        pending.validated += count; await this.save(pending);
      }
      if (pending.validated === total) {
        const products = await this.read(pending.products), preview = await this.read(pending.preview);
        if (!products.confirmationDigest || !preview.confirmationDigest) throw new CatalogRecordsError('资料尚未准备完整。');
        pending.productDigest = products.confirmationDigest; pending.previewDigest = preview.confirmationDigest; await this.save(pending);
      }
      return this.view(value);
    }
    if (pending.backgroundDependency) return this.view(value);
    const product = await this.read(pending.products);
    if (product.state === 'preparing') {
      if (product.confirmationDigest !== pending.productDigest) throw new CatalogRecordsError('产品核对内容已改变，未提交。');
      await this.ports.personalRequest(`/data-imports/${id(pending.products)}/submit`, 'POST', { confirmed: true, confirmationDigest: pending.productDigest });
      return this.view(value);
    }
    if (product.state !== 'completed') return this.view(value);
    const preview = await this.read(pending.preview);
    if (preview.confirmationDigest !== pending.previewDigest) throw new CatalogRecordsError('原价格核对内容已改变，已保存产品保留，未写入价格。');
    if (!pending.prices) {
      const binding = (await new CatalogRecordStore(this.ports).binding())!.binding;
      const prices = await this.ports.personalRequest<ImportReview>('/data-imports', 'POST', { objectSlug: binding.pricesSlug, requestKey: `${pending.requestKey}:bulk-prices`, sourceDescription: pending.description });
      pending.prices = prices.importId; await this.save(pending);
    }
    const price = await this.read(pending.prices);
    if ((await this.pending(value)).stopped) {
      await this.ports.personalRequest(`/data-imports/${id(pending.prices)}/cancel`, 'POST');
      return this.view(value);
    }
    if (price.state === 'preparing') {
      if (price.preparation?.nextAfter !== null) {
        await this.materialize(pending.prices, pending, { ...this.fields(pending, false), product: { kind: 'receipt', importId: pending.products } }, price.preparation?.nextAfter ?? 0, 20);
      } else {
        if (!price.confirmationDigest) throw new CatalogRecordsError('标准价尚未准备完整。');
        await this.ports.personalRequest(`/data-imports/${id(pending.prices)}/submit`, 'POST', { confirmed: true, confirmationDigest: price.confirmationDigest });
      }
    }
    return this.view(value);
  }
  async confirm(value: string, productDigest: string, previewDigest: string) {
    await this.ports.requireAdmin();
    const pending = await this.pending(value), view = await this.view(value);
    if (!pending.backgroundDependency && !pending.approved) throw new CatalogRecordsError('这份旧核对尚未准备后台连续执行，请让助手重新整理文件后确认。');
    if (view.stopped || !['review', 'products', 'prices', 'completed'].includes(view.phase) || productDigest !== pending.productDigest || previewDigest !== pending.previewDigest || view.products.confirmationDigest !== productDigest || view.prices.confirmationDigest !== previewDigest) throw new CatalogRecordsError('核对内容已变化，请刷新后再确认。');
    if (pending.backgroundDependency) {
      await this.ports.personalRequest(`/data-imports/${id(pending.products)}/submit`, 'POST', {
        confirmed: true, confirmationDigest: productDigest,
        continuation: { importId: pending.preview, confirmationDigest: previewDigest, relationField: 'product' },
      });
      pending.prices = pending.preview;
    }
    pending.approved = true;
    await this.ports.kv.set(this.key(`${value}_approved`), 'true');
    await this.save(pending); return pending.backgroundDependency ? this.view(value) : this.step(value);
  }

  async resume(value: string) {
    await this.ports.requireAdmin();
    const pending = await this.pending(value);
    if (!(await this.view(value)).approved || pending.stopped) throw new CatalogRecordsError('只能继续已确认且未停止的任务。');
    const product = await this.read(pending.products);
    const target = product.state === 'completed' ? pending.prices ?? pending.preview : pending.products, review = await this.read(target);
    if (review.state !== 'interrupted') return this.view(value);
    await this.ports.personalRequest(`/data-imports/${id(target)}/resume`, 'POST', { confirmed: true, confirmationDigest: review.confirmationDigest });
    return this.view(value);
  }
  async stop(value: string) {
    await this.ports.requireAdmin();
    const pending = await this.pending(value); pending.stopped = true;
    await this.ports.kv.set(this.key(`${value}_stopped`), 'true');
    await this.save(pending);
    for (const importId of [pending.products, pending.preview, ...(pending.prices ? [pending.prices] : [])]) await this.ports.personalRequest(`/data-imports/${id(importId)}/cancel`, 'POST');
    return this.view(value);
  }
  async fieldText(value: string, rowKey: string, fieldSlug: string) {
    const pending = await this.pending(value), number = Number(rowKey.replace(/^row_/, ''));
    if (!/^row_[0-9]+$/.test(rowKey) || !Number.isSafeInteger(number) || number < pending.plan.source.firstRow || number > pending.plan.source.lastRow) throw new CatalogRecordsError('导入行引用不正确。');
    return importRowText(await this.read(pending.prices ?? pending.preview, number - pending.plan.source.firstRow, 1), rowKey, fieldSlug);
  }
  async source(value: string, rowKey: string, fieldSlug: string) {
    const pending = await this.pending(value);
    const storageField = fieldSlug.startsWith('spec_') ? 'specifications_json' : fieldSlug;
    const result = await this.ports.personalRequest<{ status: string; evidence?: { kind?: string; items?: Record<string, { evidence: unknown }> } }>(`/data-imports/${id(pending.preview)}/rows/${id(rowKey)}/sources/${id(storageField)}`);
    if (storageField === fieldSlug || result.status !== 'available') return result;
    const evidence = result.evidence?.items?.[fieldSlug]?.evidence;
    return evidence ? { ...result, fieldSlug, evidence } : { status: 'not_recorded' };
  }
}
