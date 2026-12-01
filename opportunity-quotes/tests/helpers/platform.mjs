import assert from 'node:assert/strict';
import { loadDomain } from './domain.mjs';
const { reviewBasis } = await loadDomain();
export const input = () => ({ title: '设备方案', currency: 'CNY', validUntil: '2026-11-09', tax: '13', months: '12', volumeMode: 'all', lines: [{ id: 'one', name: '设备', description: '', unit: '台', quantity: '2', price: '100', discount: '0', kind: 'once', included: true }], delivery: '按约交付', warranty: '原厂质保', note: '客户可见', internalNote: '内部底价', payments: [{ name: '签约', percent: '100' }] });
export const reviewedInput = value => ({ ...value, commercialReview: reviewBasis(value) });
export const saveRequest = (changes = {}) => { const request = { input: input(), operationKey: crypto.randomUUID(), savedAt: '2026-10-11T08:00:00.000Z', opportunityId: 'opp_1', opportunityName: '智能产线采购', sourceId: '', ...changes }; return { ...request, input: reviewedInput(request.input) }; };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const field = fieldSlug => ({ fieldSlug, valueType: 'text', recordReadable: true, recordWritable: true, writableOnCreate: true, requiredOnCreate: fieldSlug === 'name', recordFilterOperators: ['eq'], recordSortable: true });
/** 只替代远端 HTTP/COS；SDK 构建、服务端校验和计价全部使用实际代码。 */
export function platformFixture() {
  const historySettings = new Map();
  const state = { historySettings, setting: { value: null, revision: 0 }, catalogSetting: { value: null, revision: 0 }, companySetting: { value: null, revision: 0 }, opportunity: { objectSlug: "opportunities", recordId: "opp_1", displayLabel: "智能产线采购", values: { account_id: "account_1" } }, account: { objectSlug: "accounts", recordId: "account_1", displayLabel: "客户简称", values: { name: "启明制造股份有限公司", websites: ["https://example.invalid/"] } }, accountReadable: true, schema: null, records: [], files: [], receipts: new Map(), calls: [], failUpload: 0, failComplete: 0, failCreate: 0, admin: true, wrongHash: false };
  const fetch = async (url, options = {}) => {
    url = String(url);
    if (url.startsWith('https://storage.invalid/')) {
      assert.equal(new Headers(options.headers).has('authorization'), false);
      const file = state.files.find(file => file.fileId === url.split('/').at(-1));
      return new Response(state.wrongHash ? '损坏' : file.content, { headers: { 'content-type': 'text/plain' } });
    }
    assert.ok(url.startsWith('https://api-clm.77hub.com/v1/'));
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture-token');
    const path = url.slice('https://api-clm.77hub.com/v1'.length), method = options.method ?? 'GET';
    const body = options.body instanceof FormData ? options.body : options.body ? JSON.parse(options.body) : undefined;
    const key = new Headers(options.headers).get('idempotency-key');
    state.calls.push({ path, method, body, key });
    if (path.startsWith('/app-settings/')) {
      const settingKey = path.split('/').at(-1), catalog = settingKey === 'quote_catalog_v1';
      if (['quote_catalog_records_v2', 'quote_catalog_records_json_v1', 'quote_catalog_specifications_v1', 'quote_catalog_backup_v1'].includes(settingKey)) {
        const setting = historySettings.get(settingKey) ?? { value: null, revision: 0 };
        if (method === 'GET') return json({ key: settingKey, ...setting });
        if (new Headers(options.headers).get('if-match') !== `"${setting.revision}"`) return json({ code: 'revision_conflict' }, 409);
        const updated = { value: body.value, revision: setting.revision + 1 }; historySettings.set(settingKey, updated);
        return json({ key: settingKey, ...updated });
      }
      if (settingKey.startsWith('quote_sent_')) {
        const setting = historySettings.get(settingKey) ?? { value: null, revision: 0 };
        if (method === 'GET') return json({ key: settingKey, ...setting });
        if (new Headers(options.headers).get('if-match') !== `"${setting.revision}"`) return json({ code: 'revision_conflict' }, 409);
        const updated = { value: body.value, revision: setting.revision + 1 }; historySettings.set(settingKey, updated);
        return json({ key: settingKey, ...updated });
      }
      const company = settingKey === 'quote_company_v1';
      const setting = catalog ? state.catalogSetting : company ? state.companySetting : state.setting;
      if (method === 'GET') return json({ key: settingKey, ...setting });
      if (new Headers(options.headers).get('if-match') !== `"${setting.revision}"`) return json({ code: 'revision_conflict' }, 409);
      const updated = { value: body.value, revision: setting.revision + 1 };
      if (catalog) state.catalogSetting = updated; else if (company) state.companySetting = updated; else state.setting = updated;
      return json({ key: settingKey, ...updated });
    }
    if (path === '/objects/opportunities/records/search') return json({ items: [{ objectSlug: 'opportunities', recordId: 'opp_1', displayLabel: '智能产线采购' }] });
    if (path === '/objects/opportunities/records/opp_1') return json(state.opportunity);
    if (path === '/objects/accounts/records/account_1') return state.accountReadable ? json(state.account) : json({ code: 'not_found' }, 404);
    if (path === '/objects' && method === 'POST') {
      state.schema = { object: { objectSlug: body.objectSlug, origin: 'custom', recordCreatable: true, recordUpdatable: true }, fields: [] };
      return json(state.schema);
    }
    const slug = state.setting.value?.objectSlug;
    if (path === `/objects/${slug}`) return state.schema ? json(state.schema) : json({ code: 'not_found' }, 404);
    if (path === `/objects/${slug}/fields`) { state.schema.fields.push(field(body.fieldSlug)); return json(state.schema); }
    const root = `/objects/${slug}/records`;
    if (path === `${root}/query`) {
      const conditions = body.filter.$and;
      assert.ok(conditions.some(item => item.field === 'quote_member_id' && item.operator === 'eq'));
      let items = state.records.filter(record => conditions.every(condition => record.values[condition.field] === condition.value));
      items = items.toSorted((a, b) => b.values.quote_saved_at.localeCompare(a.values.quote_saved_at));
      const offset = Number(body.cursor ?? 0), next = offset + body.limit;
      return json({ items: items.slice(offset, next), nextCursor: next < items.length ? String(next) : null });
    }
    const fileUpload = path.endsWith('/files') && method === 'POST';
    const upload = fileUpload ? body.get('file') : null;
    const fingerprint = upload ? JSON.stringify([path, upload.name, upload.type, await upload.text()]) : JSON.stringify([path, body]);
    if (key && state.receipts.has(key)) {
      const receipt = state.receipts.get(key);
      if (receipt.fingerprint !== fingerprint) return json({ code: 'idempotency_conflict' }, 409);
      return json(receipt.result);
    }
    const recordId = path.slice(root.length + 1).split('/')[0];
    const record = state.records.find(item => item.recordId === recordId);
    let result;
    if (path === root && method === 'POST') {
      if (state.failCreate-- > 0) return json({ code: 'unavailable' }, 503);
      result = { objectSlug: slug, recordId: `quote_${state.records.length + 1}`, displayLabel: body.values.name, values: { ...body.values } };
      state.records.push(result);
    } else if (fileUpload && record) {
      if (state.failUpload-- > 0) return json({ code: 'upload_failed' }, 503);
      const content = await upload.text();
      result = { objectSlug: slug, recordId, fileId: `file_${state.files.length + 1}`, name: upload.name, mimeType: upload.type, sizeBytes: Buffer.byteLength(content), content };
      state.files.push(result);
    } else if (record && method === 'PATCH') {
      if (state.failComplete-- > 0) return json({ code: 'unavailable' }, 503);
      Object.assign(record.values, body.values); result = structuredClone(record);
    } else if (record && path.includes('/files/')) {
      const fileId = path.split('/files/')[1].split('/')[0];
      const file = state.files.find(file => file.fileId === fileId && file.recordId === recordId);
      if (!file) return json({ code: 'not_found' }, 404);
      if (path.endsWith('/download')) return new Response(null, { status: 302, headers: { location: `https://storage.invalid/${fileId}` } });
      const { content, ...metadata } = file; return json(metadata);
    } else if (record && method === 'GET') return json(record);
    else return json({ code: 'not_found' }, 404);
    if (key) state.receipts.set(key, { fingerprint, result: structuredClone(result) });
    return json(result);
  };
  return { state, fetch };
}
