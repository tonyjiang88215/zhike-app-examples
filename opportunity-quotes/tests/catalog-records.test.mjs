import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
const { CatalogRecordStore } = await loadDomain('src/server/catalog-record-store.ts');
const { entryFromRecord, priceValues, productValues, catalogSelectionRevision, catalogReferenceSnapshot, catalogReviewItem } = await loadDomain('src/domain/catalog-records.ts');
const item = (name = '接口集成') => ({ mode: 'project', currency: 'CNY', free: false, line: { id: 'service_1', name, description: '按确认接口清单实施', unit: '人天', quantity: '1', price: '2600.00', discount: '0', kind: 'once', included: true } });
test('正式Record的规格 JSON 保留类型和原文，不创建逐参数字段', () => {
  const specifications = [{ fieldSlug: 'spec_voltage', label: '电压', type: 'number', unit: 'V', value: 24 }, { fieldSlug: 'spec_protocol', label: '协议', type: 'text', value: 'Modbus RTU' }];
  const values = priceValues({ ...item(), specifications }, 'product1');
  assert.equal(values.spec_voltage, undefined);
  const entry = entryFromRecord({ recordId: 'price1', revision: 1, values });
  assert.deepEqual(entry.item.specifications, specifications);
  assert.throws(() => entryFromRecord({ recordId: 'price1', revision: 1, values: { ...values, specifications_json: 'broken' } }));
});

function fixture() {
  const settings = new Map(), objects = new Map(), kv = new Map(), calls = [], imports = new Map(); let admin = true, sequence = 0;
  const request = async (path, method = 'GET', body) => {
    calls.push({ path, method, body });
    if (path === '/objects') { const schema = { object: { objectSlug: body.objectSlug, origin: 'custom' }, fields: [] }; objects.set(body.objectSlug, { schema, records: [] }); return schema; }
    if (path.startsWith('/data-imports')) {
      if (path === '/data-imports') { const prior = [...imports.values()].find(v => v.key === body.requestKey); if (prior) return structuredClone(prior); const draft = { key: body.requestKey, importId: `snap_${++sequence}`, objectSlug: body.objectSlug, sourceDescription: body.sourceDescription, state: 'preparing', total: 0, rows: [], receipts: [], nextAfter: null, confirmationDigest: 'a'.repeat(64) }; imports.set(draft.importId, draft); return structuredClone(draft); }
      const [, , id, action] = path.split('/'); const draft = imports.get(id.split('?')[0]);
      if (action === 'rows' && method === 'GET') {
        const [, , , , rowKey, , field] = path.split('/');
        const source = draft.rows.find(row => row.rowKey === rowKey)?.sourceRef?.fields?.[field];
        return source ? { status: 'available', evidence: source.kind === 'group' ? { kind: 'group', items: Object.fromEntries(Object.entries(source.references).map(([key, ref]) => [key, { reference: ref, evidence: { kind: ref.kind, quote: ref.quote, verification: 'source_verified' } }])) } : { kind: source.kind, quote: source.quote, verification: 'source_verified' } } : { status: 'not_recorded' };
      }
      if (action === 'rows' && method === 'POST') { draft.rows = body.rows; draft.total = body.rows.length; }
      if (action === 'materialize') {
        const end = Math.min(body.after + body.limit, body.source.lastRow - body.source.firstRow + 1);
        for (let offset = body.after; offset < end; offset++) {
          const number = offset + body.source.firstRow;
          if (draft.rows.some(row => row.ordinal === offset + 1)) continue;
          const cellValue = (column, type = 'text') => { const value = column === 'A' ? `合成商品${number}` : '2600'; return type === 'number' ? Number(value) : value; };
          const jsonValue = value => Array.isArray(value) ? value.map(jsonValue) : value && typeof value === 'object' ? value.$cell ? cellValue(value.$cell.column, value.$cell.valueType) : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, jsonValue(child)])) : value;
          const values = Object.fromEntries(Object.entries(body.fields).map(([field, mapping]) => [field, mapping.kind === 'json' ? JSON.stringify(jsonValue(mapping.value)) : mapping.kind === 'constant' ? mapping.value : mapping.kind === 'receipt' ? `product_${number}` : mapping.kind === 'row_key' ? `item_${number}` : cellValue(mapping.column, mapping.valueType)]));
          draft.rows.push({ rowKey: `row_${number}`, ordinal: offset+1, operation: 'create', values, sourceRef: {} });
        }
        draft.total = draft.rows.length;
        draft.preparation = { prepared: end, total: body.source.lastRow-body.source.firstRow+1, nextAfter: end < body.source.lastRow-body.source.firstRow+1 ? end : null };
        draft.confirmationDigest = draft.preparation.nextAfter === null ? 'a'.repeat(64) : null;
      }
      if (action === 'submit') { draft.state = 'pending'; if (body.continuation) imports.get(body.continuation.importId).state = 'pending'; }
      if (action === 'cancel') draft.state = 'cancelled';
      if (method === 'GET' && !action) {
        const params = new URLSearchParams(id.split('?')[1] ?? '');
        const after = Number(params.get('after') ?? 0), limit = Number(params.get('limit') ?? 50);
        const rows = draft.rows.filter(row => row.ordinal > after).slice(0, limit);
        return { ...structuredClone(draft), rows: structuredClone(rows), nextAfter: rows.length && rows.at(-1).ordinal < draft.total ? rows.at(-1).ordinal : null };
      }
      return structuredClone(draft);
    }
    const [, , slug, resource, action] = path.split('/'); const object = objects.get(slug);
    if (!object) throw Object.assign(new Error('missing'), { status: 404 });
    if (!resource) return structuredClone(object.schema);
    if (resource === 'retrieval') {
      object.retrieval ??= { revision: 1, fields: [] };
      if (method === 'PUT') { assert.equal(body.expectedRevision, object.retrieval.revision); object.retrieval = { revision: object.retrieval.revision + 1, fields: structuredClone(body.fields) }; }
      return structuredClone(object.retrieval);
    }
    if (resource === 'fields') { object.schema.fields.push({ ...body, valueType: body.dataType, recordReadable: true }); return structuredClone(object.schema); }
    if (resource === 'records' && action === 'search') {
      assert.equal(body.mode, 'hybrid');
      const rows = object.records.filter(record => ['name', 'code', 'description'].some(field => String(record.values[field] ?? '').includes(body.query)))
        .filter(record => !body.filter || body.filter.$and.every(c => record.values[c.field] === c.value));
      return { items: rows.slice(0, body.limit).map(record => ({ recordId: record.recordId, revision: record.revision })), retrievalStatus: 'lexical_only' };
    }
    if (resource === 'records' && action === 'query') {
      if (body.filter) {
        assert.equal(Object.keys(body.filter).length, 1, '公开 Query 只有一个条件组');
        const conditions = body.filter.$and ?? body.filter.$or;
        assert.ok(Array.isArray(conditions), '公开 Query 不接受裸条件');
        assert.ok(conditions.every(c => c.field && !c.$and && !c.$or), '公开 Query 不支持嵌套条件组');
      }
      const matches = (record, c) => !c ? true : c.$and ? c.$and.every(child => matches(record, child)) : c.$or ? c.$or.some(child => matches(record, child)) : c.operator === 'contains' ? String(record.values[c.field]).includes(c.value) : c.operator === 'in' ? c.value.includes(c.field === 'id' ? record.recordId : record.values[c.field]) : record.values[c.field] === c.value;
      const filtered = object.records.filter(record => matches(record, body.filter));
      const start = Number(body.cursor ?? 0), end = start + body.limit;
      return { items: structuredClone(filtered.slice(start, end).map(record => body.fields ? { ...record, values: Object.fromEntries(Object.entries(record.values).filter(([field]) => body.fields.includes(field))) } : record)), nextCursor: end < filtered.length ? String(end) : null };
    }
    if (resource === 'records' && !action) { const record = { recordId: `record_${++sequence}`, objectSlug: slug, revision: 1, values: structuredClone(body.values) }; object.records.push(record); return structuredClone(record); }
    if (resource === 'records') return structuredClone(object.records.find(r => r.recordId === action));
    throw new Error(`unexpected ${path}`);
  };
  const ports = { request, personalRequest: request, getSetting: async key => structuredClone(settings.get(key) ?? { value: null, revision: 0 }),
    setSetting: async (key, value, revision) => { assert.equal(settings.get(key)?.revision ?? 0, revision); settings.set(key, { value: structuredClone(value), revision: revision + 1 }); },
    requireAdmin: async () => { if (!admin) throw new Error('admin_required'); }, memberId: () => 'member1', kv: { get: async key => kv.get(key) ?? null, set: async (key, value) => kv.set(key, value) } };
  const store = new CatalogRecordStore(ports);
  return { store, ports, kv, settings, objects, calls, imports, setAdmin: value => { admin = value; } };
}
async function initialize(f, items = []) {
  let configured;
  for (let attempt = 0; attempt < 12; attempt++) {
    const start = f.calls.length;
    configured = await f.store.initialize();
    assert.ok(f.calls.slice(start).filter(call => call.method === 'POST' && (call.path === '/objects' || call.path.endsWith('/fields'))).length <= 4, '每次最多准备四个对象或字段');
    assert.equal(f.calls.slice(start).some(call => call.path.endsWith('/records')), false, '初始化只准备结构，不创建记录');
    if (configured.binding.state === 'active') break;
  }
  assert.equal(configured.binding.state, 'active', '目录准备应收敛');
  // 显式构造已有正式记录，供更新、来源和分页回归使用，不走旧配置复制。
  for (const item of items) {
    const product = await f.ports.personalRequest(`/objects/${configured.binding.productsSlug}/records`, 'POST', { values: productValues(item) });
    await f.ports.personalRequest(`/objects/${configured.binding.pricesSlug}/records`, 'POST', { values: priceValues(item, product.recordId) });
  }
  return configured;
}
test('直接准备空目录，不读取旧目录、搬运数据或写备份；初始化幂等且保持管理员边界', async () => {
  const f = fixture(), catalog = { schemaVersion: 1, confirmed: true, items: [item()] };
  const originalRead = f.ports.getSetting;
  f.settings.set('quote_catalog_v1', { value: catalog, revision: 3 });
  f.ports.getSetting = key => { assert.notEqual(key, 'quote_catalog_v1'); return originalRead(key); };
  const configured = await initialize(f);
  assert.deepEqual((await f.store.page()).items, []);
  assert.equal(f.settings.size, 2, '只有旧配置及独立的新目录绑定，不写复制进度或备份');
  assert.deepEqual(f.settings.get('quote_catalog_v1'), { value: catalog, revision: 3 });
  const calls = f.calls.length;
  assert.deepEqual(await f.store.initialize(), configured);
  assert.equal(f.calls.length, calls, '已完成后不重复配置对象或字段');
  assert.equal(f.calls.some(call => call.path.endsWith('/records')), false);
  f.setAdmin(false); await assert.rejects(() => f.store.initialize(), /admin_required/);
});
test('目录分页超过50项；报价仅加载本次上下文且版本依据随Record变化', async () => {
  const f = fixture(); await initialize(f); const { binding } = await f.store.binding();
  const object = f.objects.get(binding.pricesSlug);
  for (let i = 0; i < 251; i++) object.records.push({ recordId: `record_${i}`, objectSlug: binding.pricesSlug, revision: 1, values: priceValues({ ...item(), line: { ...item().line, id: `item_${i}`, name: `服务${i}` } }, 'product_1') });
  let page = await f.store.page(), total = page.items.length;
  assert.equal(page.items.length, 100);
  assert.equal((await f.store.page('', undefined, 'active', 20)).items.length, 20);
  assert.equal((await f.store.quoteContext()).catalog.items.length, 20, '浏览页不扩大AI上下文预算');
  while (page.nextCursor) { page = await f.store.page('', page.nextCursor); total += page.items.length; }
  assert.equal(total, 251);
  const selected = await f.store.select('服务74');
  assert.equal(selected.items.length, 1);
  const first = await f.store.quoteContext(); assert.equal(first.paged, true); assert.equal(first.catalog.items.length, 1);
  object.records.find(record => record.recordId === selected.items[0].recordId).revision++;
  const changed = await f.store.quoteContext(); assert.notEqual(changed.revision, first.revision);
  await f.store.selectQueries(['找不到的服务']);
  assert.equal((await f.store.quoteContext()).catalog.items.length, 0, '未匹配必须保持空结果，不能悄悄退回首批');
});
test('选入报价冻结真实标准价来源，后续目录修改不改快照', async () => {
  const { catalogLine } = await loadDomain('src/domain/catalog.ts');
  const { validateQuote } = await loadDomain('src/domain/quote.ts');
  const { newQuote } = await loadDomain('src/domain/presets.ts');
  const price = { ...item(), source: { recordId: 'price_1', revision: 4 } };
  const line = catalogLine(price);
  price.line = { ...price.line, price: '3000' };
  const snapshot = validateQuote({ ...newQuote('equipment'), delivery: '按确认范围交付', lines: [line] });
  assert.equal(snapshot.lines[0].price, '2600.00'); assert.equal(snapshot.lines[0].catalogRevision, 4);
  assert.equal(snapshot.lines[0].catalogRecordId, 'price_1');
  assert.throws(() => validateQuote({ ...newQuote('equipment'), delivery: '按确认范围交付', lines: [{ ...line, catalogRevision: undefined }] }), /标准价来源与版本/);
});
test('AI只形成待确认变更，冻结旧revision；新产品与价格一起核对并委派', async () => {
  const f = fixture();
  await initialize(f, [item()]); const entry = (await f.store.page()).items[0];
  await assert.rejects(() => f.store.prepare('wrong-source', '真实模型错误来源字段', [{
    item: item(), sourceRef: { version: 1, fields: { price: { kind: 'message' } } },
  }]), /unit_price/);
  assert.equal(f.imports.size, 0, '错误来源字段不能静默丢弃后创建核对任务');
  const writes = f.calls.filter(c => c.method === 'POST' && c.path.endsWith('/records')).length;
  const modified = { ...item(), line: { ...item().line, price: '2800.00' } };
  const prepared = await f.store.prepare('change1', '客户提供的标准价表', [{ item: modified, recordId: entry.recordId, expectedRevision: entry.revision, sourceRef: { sheet: '实施', row: 2 } }]);
  assert.equal(prepared.stage, 'prices'); assert.equal(prepared.review.state, 'preparing');
  assert.equal(prepared.review.rows[0].expectedRevision, entry.revision); assert.deepEqual(prepared.before.service_1, item());
  assert.equal(f.calls.filter(c => c.method === 'POST' && c.path.endsWith('/records')).length, writes);
  await assert.rejects(() => f.store.prepare('bad', '来源', [{ item: modified, recordId: entry.recordId, expectedRevision: 999 }]), /目录已被修改/);
  const product = await f.store.prepare('new1', '用户明确的新服务', [{ item: item('新服务') }]);
  assert.equal(product.stage, 'products');
  assert.equal(product.review.rows[0].values.price, undefined);
  await f.store.confirm(product.review.importId, product.approvalDigest);
  const job = f.imports.get(product.review.importId); job.state = 'completed'; job.receipts = job.rows.map(row => ({ rowKey: row.rowKey, status: 'completed', recordId: 'new_product_1' }));
  const prices = await f.store.review(job.importId);
  assert.equal(prices.stage, 'prices'); assert.equal(prices.review.state, 'pending');
  assert.equal(prices.review.rows[0].values.product, undefined, '准备快照不伪造Record，后台按回执填充');
  assert.equal(f.calls.filter(c => c.path.endsWith('/submit')).length, 1);
});
test('价格来源和当前Record版本完整，目录顺序不制造版本变化', async () => {
  const record = { recordId: 'p1', revision: 2, objectSlug: 'prices', values: priceValues(item(), 'product1') };
  assert.equal(entryFromRecord(record).productId, 'product1');
  assert.throws(() => entryFromRecord({ ...record, values: { ...record.values, product: null } }), /来源不一致/);
  const one = entryFromRecord(record), two = { ...one, recordId: 'p2', revision: 3 };
  assert.equal(await catalogSelectionRevision([one, two], 1), await catalogSelectionRevision([two, one], 1));
});

test('更正后的旧消息不能确认，完整计划确认后资料和价格只需一次授权', async () => {
  const f = fixture(); await initialize(f);
  const old = await f.store.prepare('draft-old', '用户要求新增服务', [{ item: item() }]);
  const current = await f.store.prepare('draft-corrected', '用户更正后的服务', [{ item: { ...item(), line: { ...item().line, price: '3000.00' } } }]);
  assert.equal((await f.store.review(old.review.importId)).latest, false);
  await assert.rejects(() => f.store.confirm(old.review.importId, old.approvalDigest), /新的更正替代/);
  await assert.rejects(() => f.store.advance(current.review.importId), /先核对并确认/);
  await assert.rejects(() => f.store.confirm(current.review.importId, current.review.confirmationDigest), /核对内容已变化/);
  assert.equal(current.planned[0].item.line.price, '3000.00', '产品保存前已展示完整价格');
  await f.store.confirm(current.review.importId, current.approvalDigest);
  await assert.rejects(() => f.store.prepare('new-during-save', '新任务', [{ item: item() }]), /仍在处理/);
  const products = f.imports.get(current.review.importId);
  products.state = 'completed'; products.receipts = products.rows.map(row => ({ rowKey: row.rowKey, status: 'completed', recordId: 'confirmed_product_1' }));
  const prices = await f.store.advance(current.review.importId);
  assert.equal(prices.review.state, 'pending');
  assert.equal(prices.review.rows[0].values.unit_price, '3000.00');
  assert.equal(prices.flowId, current.flowId, '消息中持续展示同一次更新');
  assert.equal(prices.approved, true);
  const calls = f.calls.filter(call => call.path.endsWith('/submit')).length;
  await f.store.advance(prices.review.importId);
  assert.equal(f.calls.filter(call => call.path.endsWith('/submit')).length, calls, '轮询不重复提交已执行阶段');
});

test('分阶段只提交对应属性的证据，搜索状态约束和正式版本复核保持有效', async () => {
  const f = fixture(); await initialize(f);
  const source = { kind: 'message', conversationId: 'chat', messageId: 'message', sha256: 'a'.repeat(64), quote: '每人天2600元' };
  const prepared = await f.store.prepare('sources', '用户原始消息', [{ item: item(), sourceRef: { version: 1, fields: { name: source, unit_price: source } } }]);
  assert.deepEqual(Object.keys(f.imports.get(prepared.review.importId).rows[0].sourceRef.fields), ['name']);
  const priceEvidence = await f.store.source('unit_price', undefined, prepared.review.importId, prepared.review.rows[0].rowKey);
  assert.equal(priceEvidence.status, 'available', '新产品确认前必须能读取真实价格依据');
  assert.equal(priceEvidence.evidence.quote, '每人天2600元');
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false, '查看依据不能执行导入');
  assert.equal((await f.store.page()).items.length, 0, '核对草稿不写正式记录');
  await f.store.confirm(prepared.review.importId, prepared.approvalDigest);
  const products = f.imports.get(prepared.review.importId);
  products.state = 'completed'; products.receipts = products.rows.map(row => ({ rowKey: row.rowKey, status: 'completed', recordId: 'product_1' }));
  const price = await f.store.review(products.importId);
  assert.deepEqual(Object.keys([...f.imports.values()].find(draft => draft.key.endsWith(':price-preview')).rows[0].sourceRef.fields), ['name', 'unit_price']);
  const { binding } = await f.store.binding();
  f.objects.get(binding.pricesSlug).records.push(
    { recordId: 'enabled', revision: 1, values: priceValues(item(), 'p1', true) },
    { recordId: 'disabled', revision: 1, values: priceValues(item(), 'p2', false) },
  );
  assert.deepEqual((await f.store.page('接口', undefined, 'active')).items.map(entry => entry.recordId), ['enabled']);
  assert.deepEqual((await f.store.page('接口', undefined, 'disabled')).items.map(entry => entry.recordId), ['disabled']);
  assert.equal((await f.store.page('接口', undefined, 'all')).items.length, 2);
  await assert.rejects(() => f.store.page('接口', '100'), /按匹配程度/);
});

test('公开计价字段可独立映射，编码和十进制不丢精度', async () => {
  const price = { ...item(), code: '00071', line: { ...item().line, kind: 'tier', tier: { minimum: '1', threshold: '10', abovePrice: '2300.01' } } };
  const values = priceValues(price, 'product1');
  assert.equal(values.payload, undefined); assert.equal(values.unit_price, '2600.00');
  assert.equal(values.code, '00071'); assert.deepEqual(entryFromRecord({ recordId: 'p1', revision: 1, values }).item, price);
  assert.throws(() => entryFromRecord({ recordId: 'p1', revision: 1, values: { ...values, unit_price: 2600 } }));
});
test('停用恢复、编码搜索和资料更正使用冻结记录；重放不另建任务', async () => {
  const f = fixture();
  await initialize(f, [{ ...item(), code: '00071' }]); const entry = (await f.store.page('00071')).items[0];
  assert.equal(entry.item.code, '00071');
  const args = [{ item: entry.item, recordId: entry.recordId, expectedRevision: entry.revision, enabled: false }];
  const disabled = await f.store.prepare('disable', '用户要求停用', args);
  assert.equal(disabled.stage, 'prices'); assert.equal(disabled.review.rows[0].values.enabled, false);
  assert.equal((await f.store.prepare('disable', '用户要求停用', args)).review.importId, disabled.review.importId);
  await assert.rejects(() => f.store.prepare('disable', '用户更正', args), /内容已变化/);
  const { binding } = await f.store.binding(); f.objects.get(binding.pricesSlug).records[0].values.enabled = false;
  assert.equal((await f.store.page()).items.length, 0); assert.equal((await f.store.page('', undefined, 'disabled')).items.length, 1);
  await assert.rejects(() => f.store.selectIds([{ recordId: entry.recordId, revision: entry.revision }]), /已停用/);
  const restore = await f.store.prepare('restore', '恢复供应', [{ ...args[0], enabled: true }]);
  assert.equal(restore.beforeEnabled.service_1, false); assert.equal(restore.review.rows[0].values.enabled, true);
  const changed = { ...entry.item, line: { ...entry.item.line, description: '新增接口验收说明' } };
  const updated = await f.store.prepare('metadata', '补充实施范围', [{ item: changed, recordId: entry.recordId, expectedRevision: entry.revision }]);
  assert.equal(updated.stage, 'products'); assert.equal(updated.review.rows[0].operation, 'update');
  assert.equal(updated.review.rows[0].expectedRevision, 1); assert.equal(updated.review.rows[0].values.description, changed.line.description);
});

test('模板按稳定引用查全组合，首屏之外的项目不会被误判缺失', async () => {
  const f = fixture(); await initialize(f); const { binding } = await f.store.binding();
  const { sceneTemplates } = await loadDomain('src/domain/templates.ts');
  const reference = sceneTemplates.find(template => template.id === 'project-implementation').catalogIds[0];
  const object = f.objects.get(binding.pricesSlug);
  for (let i = 0; i < 251; i++) object.records.push({ recordId: `record_${i}`, revision: 1, values: priceValues({ ...item(), line: { ...item().line, id: i === 250 ? reference : `item_${i}`, name: `服务${i}` } }, 'product1') });
  const context = await f.store.selectTemplate('project-implementation');
  assert.deepEqual(context.catalog.items.map(item => item.line.id), [reference]);
  assert.equal(context.catalog.items[0].source.recordId, 'record_250');
});
test('确认前价格核对内容变化时阻止任何正式提交', async () => {
  const f = fixture(); await initialize(f);
  const pending = await f.store.prepare('price-evidence', '原始价格', [{ item: item() }]);
  const preview = [...f.imports.values()].find(value => value.key === 'price-evidence:price-preview');
  assert.ok(preview); preview.confirmationDigest = 'b'.repeat(64);
  await assert.rejects(() => f.store.confirm(pending.review.importId, pending.approvalDigest), /价格|核对/);
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
});
test('只改规格时可核对原价格依据，新价格和已变更版本不能借用旧依据', async () => {
  const f = fixture();
  await initialize(f, [item()]);
  const entry = (await f.store.page()).items[0];
  const originalRequest = f.ports.personalRequest;
  let revision = entry.revision, reads = 0;
  f.ports.personalRequest = async (path, ...args) => {
    if (path.startsWith('/objects/') && path.includes('/sources/')) { reads++; return { status: 'available', recordRevision: revision, evidence: { kind: 'message', quote: '标准价2600元' } }; }
    return originalRequest(path, ...args);
  };
  const pending = await f.store.prepare('range-change', '只改范围', [{ recordId: entry.recordId, expectedRevision: entry.revision, item: { ...entry.item, line: { ...entry.item.line, description: '新交付范围' } } }]);
  assert.equal((await f.store.source('unit_price', undefined, pending.review.importId, entry.item.line.id)).evidence.quote, '标准价2600元');
  revision++;
  assert.equal((await f.store.source('unit_price', undefined, pending.review.importId, entry.item.line.id)).status, 'unavailable');
  const changed = await f.store.prepare('price-change', '更改价格', [{ recordId: entry.recordId, expectedRevision: entry.revision, item: { ...entry.item, line: { ...entry.item.line, price: '2800' } } }]);
  const beforeReads = reads;
  assert.equal((await f.store.source('unit_price', undefined, changed.review.importId, entry.item.line.id)).status, 'not_recorded');
  assert.equal(reads, beforeReads);
});
test('规格命名可选且不建字段，原单位归一化为 JSON 数字；单改价格不丢规格', async () => {
  const f = fixture(); await initialize(f);
  const definition = { fieldSlug: 'spec_voltage', label: '工作电压', type: 'number', unit: 'V' };
  const candidate = { ...item(), specifications: [{ ...definition, value: 24000, unit: 'mV' }] };
  assert.ok(![...f.objects.values()].some(object => object.schema.fields.some(field => field.fieldSlug === 'spec_voltage')));
  const proposal = await f.store.proposeSpecifications([definition]);
  assert.equal((await f.store.specifications()).length, 0);
  assert.deepEqual(proposal.definitions, [definition]);
  await f.store.confirmSpecifications([definition]);
  const priceSource = { kind: 'message', conversationId: 'chat', messageId: 'original', sha256: 'a'.repeat(64), quote: '标准价2600元，电压24000mV' };
  await assert.rejects(() => f.store.prepare('ai-spec-missing', '设备规格', [{ item: candidate, sourceRef: { version: 1, fields: { unit_price: priceSource } } }], true), /规格.*依据/);
  assert.equal(f.imports.size, 0);
  await assert.rejects(() => f.store.prepare('ai-unit-mismatch', '设备规格', [{ item: { ...candidate, specifications: [{ ...definition, value: 24000 }] }, sourceRef: { version: 1, fields: { unit_price: priceSource, spec_voltage: priceSource } } }], true), /规格单位与原文不一致/);
  await f.store.prepare('ai-spec-verified', '设备规格', [{ item: candidate, sourceRef: { version: 1, fields: { unit_price: priceSource, spec_voltage: priceSource } } }], true);
  const pending = await f.store.prepare('with-fields', '设备规格', [{ item: candidate }]);
  assert.equal(pending.planned[0].item.specifications[0].value, 24);
  assert.equal(pending.planned[0].item.specifications[0].value, 24);
  const { binding } = await f.store.binding();
  const normalized = pending.planned[0].item;
  f.objects.get(binding.pricesSlug).records.push({ recordId: 'price-spec', revision: 1, values: priceValues(normalized, 'product-spec') });
  const entry = await f.store.get('price-spec');
  assert.equal(entry.item.specifications[0].value, 24);
  const { specifications, ...withoutSpecs } = entry.item;
  const update = await f.store.prepare('price-only', '只调整价格', [{ recordId: 'price-spec', expectedRevision: 1, item: { ...withoutSpecs, line: { ...withoutSpecs.line, price: '2800' } } }]);
  assert.deepEqual(update.planned[0].item.specifications, normalized.specifications);
  f.objects.get(binding.productsSlug).records.push({ recordId: 'product-spec', revision: 2, values: { ...productValues(normalized), spec_voltage: '24.000000' } });
  const specificationUpdate = await f.store.prepare('spec-change', '调整工作电压', [{ recordId: 'price-spec', expectedRevision: 1, item: { ...entry.item, specifications: [{ ...definition, value: 12 }] } }]);
  assert.equal(specificationUpdate.stage, 'products');
  assert.equal(specificationUpdate.planned[0].item.specifications[0].value, 12);
  assert.equal(specificationUpdate.review.rows[0].expectedRevision, 2);
  await assert.rejects(() => f.store.confirmSpecifications([{ ...definition, unit: 'kV' }]), /含义|单位/);
});
test('AI已换算的规格仍按原始数值与单位核对，准备和确认均验证等值', async () => {
  const f = fixture(); await initialize(f);
  const definition = { fieldSlug: 'spec_voltage', label: '工作电压', type: 'number', unit: 'V' };
  await f.store.confirmSpecifications([definition]);
  const candidate = { ...item(), specifications: [{ ...definition, value: 12 }] };
  const source = { kind: 'message', conversationId: 'chat', messageId: 'original', sha256: 'a'.repeat(64), quote: '未税单价2600元，工作电压12000mV' };
  const change = { item: candidate, sourceRef: { version: 1, fields: { unit_price: source, spec_voltage: source } } };
  const pending = await f.store.prepare('normalized-ai-evidence', '按原始消息换算规格', [change], true);
  assert.equal(pending.planned[0].item.specifications[0].value, 12);
  await f.store.confirm(pending.review.importId, pending.approvalDigest, true);
  assert.equal(f.calls.filter(call => call.path.endsWith('/submit')).length, 1);
  const invalid = fixture(); await initialize(invalid); await invalid.store.confirmSpecifications([definition]);
  const unrelated = { ...source, quote: '未税单价12元，工作电压24000mV' };
  await assert.rejects(() => invalid.store.prepare('wrong-normalized-value', '错误规格', [{ ...change, item: { ...candidate, line: { ...candidate.line, price: '12' } }, sourceRef: { version: 1, fields: { unit_price: unrelated, spec_voltage: unrelated } } }], true), /规格单位与原文不一致|原始资料不一致/);
  assert.equal(invalid.calls.some(call => call.path.endsWith('/submit')), false);
});
test('继续确认消息不能冒充价格依据，拒绝后没有准备或提交', async () => {
  const f = fixture(); await initialize(f);
  await assert.rejects(() => f.store.prepare('invalid-evidence', '测试依据', [{ item: item(), sourceRef: { version: 1, fields: { unit_price: { kind: 'message', conversationId: 'chat', messageId: 'confirmation', sha256: 'a'.repeat(64), quote: '继续整理，价格保持原要求' } } } }]), /真正给出.*金额/);
  assert.equal(f.calls.some(call => call.path === '/data-imports'), false);
});
test('整表准备不写业务记录，一次确认后关联已完成产品回执再提交价格', async () => {
  const { CatalogBulkStore } = await loadDomain('src/server/catalog-bulk-store.ts');
  const f = fixture(); await initialize(f); const bulk = new CatalogBulkStore(f.ports);
  const constant = (value, valueType = 'text') => ({ kind: 'constant', value, valueType });
  const plan = { source: { attachmentId: 'file1', sha256: 'a'.repeat(64), sheetName: '目录', firstRow: 2, lastRow: 102 }, fields: {
    name: { kind: 'column', column: 'A' }, unit_price: { kind: 'column', column: 'B', valueType: 'decimal' }, description: constant('主机，不含安装'), unit: constant('台'), currency: constant('CNY'), category: constant('equipment'), default_quantity: constant('1'), pricing_mode: constant('once'), free: constant(false, 'boolean'),
  } };
  let view = await bulk.prepare('bulk1', '完整101行', plan);
  assert.equal(view.phase, 'preparing');
  await assert.rejects(() => bulk.confirm(view.id, 'a'.repeat(64), 'a'.repeat(64)), /核对内容/);
  for (let index = 0; index < 3; index++) view = await bulk.step(view.id);
  assert.equal(view.prepared, 101); assert.equal(view.phase, 'review');
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
  assert.ok([...f.kv.values()].every(value => value.length < 4000), 'App只持有映射，不缓存整表行');
  await bulk.confirm(view.id, view.products.confirmationDigest, view.prices.confirmationDigest);
  assert.equal(f.calls.filter(call => call.path.endsWith('/submit')).length, 1);
  f.imports.get(view.products.importId).state = 'completed';
  for (let index = 0; index < 7; index++) view = await bulk.step(view.id);
  assert.equal(view.phase, 'prices');
  const submitIds = f.calls.filter(call => call.path.endsWith('/submit')).map(call => call.path);
  assert.equal(submitIds.length, 1); assert.equal(view.prices.importId, [...f.imports.values()].find(draft => draft.key === 'bulk1:bulk-preview').importId);
  assert.ok(f.calls.filter(call => call.path.endsWith('/materialize')).every(call => call.body.limit <= 500));
  const submission = f.calls.find(call => call.body?.continuation);
  assert.deepEqual(submission.body.continuation, { importId: view.prices.importId, confirmationDigest: view.prices.confirmationDigest, relationField: 'product' });
  assert.equal(f.calls.filter(call => call.path.endsWith('/materialize')).length, 6, '确认后不依赖页面再准备价格');
  assert.equal((await bulk.view(view.id, 100)).prices.rows.length, 1);
  const pendingKey = [...f.kv.keys()].find(key => key.endsWith(`:${view.id}`));
  const stale = f.kv.get(pendingKey);
  await bulk.stop(view.id);
  f.kv.set(pendingKey, stale); // 模拟另一页较晚完成的旧轮询覆盖任务进度。
  assert.equal((await bulk.view(view.id)).stopped, true);
  const before = f.calls.length;
  await bulk.step(view.id);
  assert.equal(f.calls.slice(before).some(call => call.method === 'POST'), false);
});

test('AI新增或改价缺少依据时不创建核对任务，未改价格不强迫补历史来源', async () => {
  const f = fixture();
  await initialize(f, [item()]);
  const entry = (await f.store.page()).items[0];
  const changed = { ...entry.item, line: { ...entry.item.line, price: '3000' } };
  await assert.rejects(() => f.store.prepare('ai-missing', '调价', [{ item: changed, recordId: entry.recordId, expectedRevision: entry.revision }], true), /价格.*依据/);
  assert.equal(f.imports.size, 0);
  await assert.rejects(() => f.store.prepare('ai-new', '新增', [{ item: item() }], true), /价格.*依据/);
  const source = { kind: 'message', conversationId: 'chat', messageId: 'original', sha256: 'a'.repeat(64), quote: '标准价3000元' };
  const prepared = await f.store.prepare('ai-valid', '调价', [{ item: changed, recordId: entry.recordId, expectedRevision: entry.revision, sourceRef: { version: 1, fields: { unit_price: source } } }], true);
  assert.equal(prepared.review.total, 1);
  await f.store.prepare('ai-unit', '只改数量', [{ item: { ...entry.item, line: { ...entry.item.line, quantity: '2' } }, recordId: entry.recordId, expectedRevision: entry.revision }], true);
});

test('两份Excel的核对和停止按任务隔离，价格常量不能冒充文件依据', async () => {
  const { CatalogBulkStore } = await loadDomain('src/server/catalog-bulk-store.ts');
  const f = fixture(); await initialize(f); const bulk = new CatalogBulkStore(f.ports);
  const constant = value => ({ kind: 'constant', value });
  const plan = { source: { attachmentId: 'file1', sha256: 'a'.repeat(64), sheetName: '目录', firstRow: 2, lastRow: 3 }, fields: {
    name: { kind: 'column', column: 'A' }, unit_price: { kind: 'column', column: 'B', valueType: 'decimal' }, description: constant('设备'), unit: constant('台'), currency: constant('CNY'), category: constant('equipment'), default_quantity: constant('1'), pricing_mode: constant('once'), free: constant(false),
  } };
  const a = await bulk.prepare('independent-a', '甲', plan);
  const b = await bulk.prepare('independent-b', '乙', { ...plan, source: { ...plan.source, attachmentId: 'file2' } });
  assert.notEqual(a.id, b.id); assert.notEqual(a.products.importId, b.products.importId);
  await bulk.stop(a.id);
  assert.equal((await bulk.view(b.id)).stopped, false);
  assert.equal((await bulk.step(b.id)).phase, 'review');
  await assert.rejects(() => bulk.prepare('unverified-price', '无依据', { ...plan, fields: { ...plan.fields, unit_price: constant('9000') } }), /价格.*列/);
});

test('AI引用的单元格存在但金额不符时拒绝核对，确认前来源失效也不能提交', async () => {
  const f = fixture(); await initialize(f);
  const original = f.ports.personalRequest;
  let unavailable = false, amount = '9999', kind = 'number';
  f.ports.personalRequest = async (path, ...args) => path.includes('/sources/unit_price')
    ? unavailable ? { status: 'unavailable' } : { status: 'available', evidence: { originalValue: { kind, value: amount }, verification: 'source_verified' } }
    : original(path, ...args);
  const source = { kind: 'attachment', attachmentId: 'file1', sha256: 'a'.repeat(64), segmentOrdinal: 1, row: 2, column: 'C' };
  const changes = [{ item: item(), sourceRef: { version: 1, fields: { unit_price: source } } }];
  await assert.rejects(() => f.store.prepare('wrong-cell', '文件资料', changes, true), /原始资料不一致/);
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
  amount = '2600';
  kind = 'formula';
  await assert.rejects(() => f.store.prepare('formula-cell', '文件资料', changes, true), /公式或错误单元格/);
  kind = 'number';
  const prepared = await f.store.prepare('verified-cell', '文件资料', changes, true);
  unavailable = true;
  await assert.rejects(() => f.store.confirm(prepared.review.importId, prepared.approvalDigest), /依据已不可用/);
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
});

test('升级前未做依据校验的核对不能经公开确认入口提交', async () => {
  const f = fixture(); await initialize(f);
  const prepared = await f.store.prepare('legacy-unconfirmed', '旧核对', [{ item: item() }]);
  await assert.rejects(() => f.store.confirm(prepared.review.importId, prepared.approvalDigest, true), /来源校验/);
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
});

test('长规格通过 App JSON 和分片核对保存，参数不增加平台字段，完整筛选明确拒绝', async () => {
  const f = fixture(); await initialize(f);
  const value = '长规格参数资料'.repeat(2200);
  const candidate = { ...item(), specifications: [{ fieldSlug: 'spec_detail', label: '详细规格', type: 'text', value }] };
  const beforeCalls = f.calls.filter(call => call.path.endsWith('/fields')).length;
  const prepared = await f.store.prepare('long-specifications', '长规格资料', [{ item: candidate }]);
  const persistent = f.imports.get(prepared.review.importId).rows[0];
  assert.ok(new TextEncoder().encode(persistent.values.specifications_json).length > 32768);
  assert.equal(JSON.parse(persistent.values.specifications_json).items[0].value, value);
  assert.equal(f.calls.filter(call => call.path.endsWith('/fields')).length, beforeCalls);
  assert.ok([...f.kv.values()].every(text => new TextEncoder().encode(text).length <= 65536));
  const reread = await f.store.review(prepared.review.importId);
  assert.equal(reread.planned[0].item.specifications[0].value, value);
  assert.equal(reread.approvalDigest, prepared.approvalDigest);
  await assert.rejects(() => f.store.page('', undefined, 'all', 20, [{ field: 'spec_detail', operator: 'eq', value }]), /不支持全目录/);
  const { binding } = await f.store.binding();
  f.objects.get(binding.pricesSlug).records.push({ recordId: 'long-product', revision: 1, values: priceValues(candidate, 'product-long') });
  assert.equal((await f.store.get('long-product')).item.specifications[0].value, value);
  const listed = await f.store.page();
  assert.equal(listed.resultScope, 'catalog_page');
  assert.equal(listed.items[0].item.specifications, undefined, '列表按需读取，不搬运完整长规格');
});

test('超长规格 JSON 在导入读取阶段同样拒绝，不能绕过 App 单项预算', () => {
  const values = priceValues(item(), 'product1');
  values.specifications_json = JSON.stringify({ version: 1, items: [{ fieldSlug: 'spec_detail', label: '详细说明', type: 'text', value: '文'.repeat(40000) }] });
  assert.throws(() => entryFromRecord({ recordId: 'price1', revision: 1, values }), /112 KiB/);
});

test('整表规格随本次映射核对，不需要提前确认参数字典或创建平台字段', async () => {
  const { CatalogBulkStore } = await loadDomain('src/server/catalog-bulk-store.ts');
  const f = fixture(); await initialize(f); const bulk = new CatalogBulkStore(f.ports);
  const constant = value => ({ kind: 'constant', value });
  const definition = { fieldSlug: 'spec_voltage', label: '工作电压', type: 'number', unit: 'V' };
  const plan = { source: { attachmentId: 'file1', sha256: 'a'.repeat(64), sheetName: '目录', firstRow: 2, lastRow: 3 }, specifications: [definition], fields: {
    name: { kind: 'column', column: 'A' }, unit_price: { kind: 'column', column: 'B', valueType: 'decimal' }, spec_voltage: { kind: 'column', column: 'C', valueType: 'number' }, description: constant('合成产品'), unit: constant('台'), currency: constant('CNY'), category: constant('equipment'), default_quantity: constant('1'), pricing_mode: constant('once'), free: { kind: 'constant', value: false, valueType: 'boolean' },
  } };
  const view = await bulk.prepare('file-specs', '从文件识别规格', plan);
  assert.deepEqual(view.definitions, [definition]);
  assert.deepEqual(await f.store.specifications(), [], '本文件的参数不强制写成共享字典');
  assert.ok([...f.objects.values()].every(object => object.schema.fields.every(field => !field.fieldSlug.startsWith('spec_'))));
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
  await assert.rejects(() => bulk.prepare('unknown-spec', '未知列', { ...plan, specifications: [] }), /已知目录属性/);
  const { spec_voltage, ...withoutVoltage } = plan.fields;
  const count = f.imports.size;
  await assert.rejects(() => bulk.prepare('missing-spec-column', '声明但漏映射', { ...plan, fields: withoutVoltage }), /对应.*列/);
  assert.equal(f.imports.size, count, '声明与映射不完整时不创建核对任务');
  const numericPlan = { ...plan, fields: { ...plan.fields, unit_price: { ...plan.fields.unit_price, valueType: 'number' }, default_quantity: { kind: 'column', column: 'F', valueType: 'number' } } };
  const numericView = await bulk.prepare('numeric-mapping', '表格金额与数量', numericPlan);
  await bulk.step(numericView.id);
  const mapped = f.calls.filter(call => call.path.endsWith('/materialize')).at(-1).body.fields;
  assert.equal(mapped.unit_price.valueType, 'decimal');
  assert.equal(mapped.default_quantity.valueType, 'decimal');
});

test('布尔规格必须匹配真实布尔单元格或明确原文，不能只凭来源非空通过', async () => {
  for (const original of [true, false, '不支持', '说明里提到了此功能']) {
    const f = fixture(); await initialize(f);
    const request = f.ports.personalRequest;
    f.ports.personalRequest = async (path, ...args) => {
      if (path.includes('/sources/specifications_json')) return { status: 'available', evidence: { kind: 'group', items: { spec_remote: { evidence: { kind: 'attachment', originalValue: typeof original === 'boolean' ? { kind: 'boolean', value: original } : { kind: 'string', value: original } } } } } };
      return request(path, ...args);
    };
    const candidate = { ...item(), specifications: [{ fieldSlug: 'spec_remote', label: '远程管理', type: 'boolean', value: false }] };
    const reference = { kind: 'message', conversationId: 'chat', messageId: 'input', sha256: 'a'.repeat(64), quote: '2600元' };
    const action = () => f.store.prepare('bool-source', '核对远程管理', [{ item: candidate, sourceRef: { version: 1, fields: { unit_price: reference, spec_remote: reference } } }], true);
    if (original === false || original === '不支持') assert.equal((await action()).planned[0].item.specifications[0].value, false);
    else await assert.rejects(action, /原始资料不一致/);
    assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
  }
});

test('长规格的对话引用只冻结身份版本，不挤占32KiB轮次输入且不改变正式资料', () => {
  const specifications = [{ fieldSlug: 'spec_detail', label: '详细规格', type: 'text', value: '完整规格资料'.repeat(3000) }];
  const entry = entryFromRecord({ recordId: 'price-long', revision: 3, values: priceValues({ ...item(), specifications }, 'product-long') });
  const frozen = catalogReferenceSnapshot(entry);
  assert.equal(frozen.recordId, 'price-long'); assert.equal(frozen.revision, 3);
  assert.equal(frozen.snapshotScope, 'identity'); assert.equal(frozen.specificationCount, 1);
  assert.ok(Buffer.byteLength(JSON.stringify(frozen)) < 1024);
  assert.deepEqual(entry.item.specifications, specifications);
});

test('准备中未通过校验的行只返回不可核对状态，不抛异常或生成虚构的零价格', () => {
  const invalid = { ...priceValues(item(), 'product1'), default_quantity: 1, unit_price: 1201 };
  assert.equal(catalogReviewItem(invalid), null);
  assert.equal(invalid.unit_price, 1201);
  assert.equal(catalogReviewItem(priceValues(item(), 'product1')).line.price, '2600.00');
});

test('整表长文按冻结文件行读取，预览保持金额摘要和原文，跨成员/越界不能读取', async () => {
  const { CatalogBulkStore } = await loadDomain('src/server/catalog-bulk-store.ts');
  const { catalogPresentation, readCatalogText } = await loadDomain('src/server/catalog-presentation.ts');
  const f = fixture(); await initialize(f); const bulk = new CatalogBulkStore(f.ports);
  const constant = value => ({ kind: 'constant', value });
  const plan = { source: { attachmentId: 'file1', sha256: 'a'.repeat(64), sheetName: '目录', firstRow: 2, lastRow: 3 }, fields: { name: { kind: 'column', column: 'A' }, description: constant('主机及电源'), unit: constant('台'), currency: constant('CNY'), category: constant('equipment'), default_quantity: constant('1'), unit_price: { kind: 'column', column: 'B' }, pricing_mode: constant('once'), free: constant(false) } };
  const created = await bulk.prepare('lazy-read', '长规格核对', plan); await bulk.step(created.id);
  const raw = f.imports.get(created.prices.importId), long = '长规格原文'.repeat(3000) + '完整尾标';
  raw.rows[0].values.specifications_json = JSON.stringify({ version: 1, items: [{ fieldSlug: 'spec_manual', label: '详细说明', type: 'text', value: long }] });
  const full = await bulk.view(created.id), preview = catalogPresentation(full);
  assert.equal(JSON.stringify(preview).includes('完整尾标'), false);
  assert.equal(preview.prices.confirmationDigest, full.prices.confirmationDigest);
  assert.equal((await readCatalogText(f.store, bulk, { bulkId: created.id, rowKey: 'row_2', fieldSlug: 'spec_manual' })).value, long);
  await assert.rejects(() => readCatalogText(f.store, bulk, { bulkId: created.id, rowKey: 'row_1', fieldSlug: 'spec_manual' }), /引用/);
  await assert.rejects(() => readCatalogText(f.store, bulk, { bulkId: created.id, rowKey: 'row_4', fieldSlug: 'spec_manual' }), /引用/);
  f.ports.memberId = () => 'another_member';
  await assert.rejects(() => readCatalogText(f.store, bulk, { bulkId: created.id, rowKey: 'row_2', fieldSlug: 'spec_manual' }), /不存在或无权/);
  assert.equal(f.calls.some(call => call.path.endsWith('/submit')), false);
});

test('Action候选批量读取只发一个记录查询，保持顺序并拒绝版本变化、停用或缺失', async () => {
  const f = fixture(), configured = await initialize(f, [item('接口实施'), { ...item('方案设计'), line: { ...item().line, id: 'service_2', name: '方案设计' } }]);
  const records = f.objects.get(configured.binding.pricesSlug).records;
  const refs = [...records].reverse().map(record => ({ recordId: record.recordId, revision: record.revision }));
  f.calls.length = 0;
  const entries = await f.store.getMany(refs);
  assert.deepEqual(entries.map(entry => entry.recordId), refs.map(ref => ref.recordId));
  assert.equal(f.calls.filter(call => call.path.includes('/records/')).length, 1);
  records[0].revision++;
  await assert.rejects(() => f.store.getMany(refs), /已变化/);
  records[0].revision--; records[0].values.enabled = false;
  await assert.rejects(() => f.store.getMany(refs), /停用/);
  records.pop();
  await assert.rejects(() => f.store.getMany(refs), /不可访问/);
});
