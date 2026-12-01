import assert from 'node:assert/strict';
import { assertArrayCapacity, normalizeFormValues, assertFieldValue } from '../../../../developer-tools/packages/app-sdk/src/forms/array-contract.js';

/** 模拟公开 Host Forms 协议；实际组件渲染、焦点、弹层由安装页面验证。 */
export function formsHost(nodes, dispatch) {
  const forms = new Map(), delivered = new Map();
  let rowSequence = 0, validationSequence = 0, confirmation = true;
  function sync() {
    const active = new Set(nodes().filter(node => node.type === 'Form').map(node => node.props.formId));
    for (const id of forms.keys()) if (!active.has(id)) forms.delete(id);
    for (const node of nodes().filter(node => node.type === 'Form')) if (!forms.has(node.props.formId)) {
      const fields = node.props.schema.fields, values = normalizeFormValues(fields, node.props.initialValues);
      assertArrayCapacity(fields, values);
      forms.set(node.props.formId, { fields, values, revision: 1, structure: 0, rows: Object.fromEntries(Object.entries(fields).filter(([, field]) => field.type === 'array').map(([name]) => [name, values[name].map(() => `row_${++rowSequence}`)])) });
    }
  }
  function arraySnapshot(formId, name) {
    sync(); const form = forms.get(formId);
    return { formId, name, formInstanceId: `host_${formId}`, revision: form.revision, structureRevision: form.structure, rows: form.values[name].map((value, index) => ({ key: form.rows[name][index], index, value: structuredClone(value), errors: {}, validatingFields: {} })), submitting: Boolean(form.submitting), canAppend: form.values[name].length < form.fields[name].maxItems, error: null };
  }
  async function flush() {
    for (let turn = 0; turn < 12; turn++) {
      sync(); let sent = false;
      for (const observer of nodes().filter(node => ['FormStateObserver', 'FormArrayObserver'].includes(node.type))) {
        if (!nodes().some(node => node.id === observer.id && node.props.onState?.callbackId === observer.props.onState.callbackId)) continue;
        const form = forms.get(observer.props.formId); if (!form) continue; assert.ok(form, 'Observer 必须属于当前 Form');
        const signature = `${observer.props.onState.callbackId}:${form.revision}`;
        if (delivered.get(observer.id) === signature) continue;
        let snapshot;
        if (observer.type === 'FormArrayObserver') snapshot = arraySnapshot(observer.props.formId, observer.props.name);
        else {
          const selection = observer.props.selection;
          snapshot = { formId: observer.props.formId, revision: form.revision };
          for (const key of ['values', 'errors', 'arrayErrors', 'validatingFields']) if (selection[key] !== undefined) snapshot[key] = key === 'values' ? Object.fromEntries((selection.values === true ? Object.keys(form.fields) : selection.values).map(name => [name, structuredClone(form.values[name])])) : {};
          for (const key of ['submitting', 'validating']) if (selection[key]) snapshot[key] = key === 'submitting' ? Boolean(form.submitting) : false;
          if (selection.formError) snapshot.formError = null;
        }
        // 前一个订阅回调可能已重渲染并移除此订阅，真实 Host 会取消它。
        if (!nodes().some(node => node.id === observer.id && node.props.onState?.callbackId === observer.props.onState.callbackId)) continue;
        delivered.set(observer.id, signature);
        try { await dispatch(observer.props.onState.callbackId, [snapshot]); }
        catch (error) {
          // 订阅在此次投递中被卸载时，Host 会丢弃迟到结果；有效订阅的错误仍须失败。
          if (!(error instanceof Error && error.message === 'runtime_callback_expired') || nodes().some(node => node.id === observer.id && node.props.onState?.callbackId === observer.props.onState.callbackId)) throw error;
        }
        sent = true;
      }
      if (!sent) return;
    }
    assert.fail('Forms 订阅必须收敛');
  }
  async function invoke(operation, input) {
    if (operation === 'confirm') return confirmation;
    assert.equal(operation, 'formArray'); sync();
    const form = forms.get(input.formId), name = input.arrayName;
    assert.ok(form); assert.equal(input.formInstanceId, `host_${input.formId}`);
    // 真实 Host 对整个表单共用结构版本；拒绝旧版本时返回最新目标数组快照，且零变更。
    if (input.baseStructureRevision !== form.structure) return { ok: false, code: 'stale_structure', message: '明细已变化，请重新操作', snapshot: arraySnapshot(input.formId, name) };
    const action = input.action;
    if (action.kind === 'append') {
      assertFieldValue([action.value], { ...form.fields[name], maxItems: 1 });
      if (form.values[name].length >= form.fields[name].maxItems) return { ok: false, code: 'limit', message: '已达到明细上限。' };
      const next = structuredClone(form.values); next[name].push(action.value); assertArrayCapacity(form.fields, next);
      form.values = next; form.rows[name].push(`row_${++rowSequence}`);
    } else if (action.kind === 'remove') {
      const index = form.rows[name].indexOf(action.rowKey); assert.ok(index >= 0);
      form.rows[name].splice(index, 1); form.values[name].splice(index, 1);
    } else assert.fail(`未实现的测试动作 ${action.kind}`);
    form.revision++; form.structure++;
    return { ok: true, ...(action.kind === 'append' ? { rowKey: form.rows[name].at(-1) } : {}), snapshot: arraySnapshot(input.formId, name) };
  }
  function fields() {
    sync();
    return nodes().filter(node => ['TextInput', 'TextArea', 'PlainDateInput', 'Select', 'Checkbox', 'SearchInput', 'FilterSelect'].includes(node.type)).map(node => {
      if (['SearchInput', 'FilterSelect'].includes(node.type)) return { node, label: node.props.label, value: node.props.value, options: node.props.options };
      const form = forms.get(node.props.formId), binding = node.props.arrayBinding;
      let field, value, label;
      if (binding) {
        const index = form.rows[binding.name].indexOf(binding.rowKey), row = form.values[binding.name][index];
        field = form.fields[binding.name].item.fields[node.props.name]; value = row[node.props.name];
        if (binding.name === 'lines') label = node.props.name === 'included' ? `计入 ${row.name}` : `${row.name || '新增明细'}${({ name: '名称', description: '说明', unit: '单位', quantity: '数量', kind: '计价方式', price: '单价', discount: '优惠', minimum: '起订量', threshold: '第一档上限', abovePrice: '超档单价' })[node.props.name] ?? field.label}`;
        else label = `${field.label.replace(' %', '')} ${index + 1}`;
      } else {
        field = form.fields[node.props.name]; value = form.values[node.props.name]; label = field.label;
        if (form.fields.free) label = ({ price: '标准单价（未税）', quantity: '默认数量' })[node.props.name] ?? label;
      }
      return { node, label, value, options: field.options };
    });
  }
  async function change(field, value, notify = true) {
    if (field.node.props.onValueChange) await dispatch(field.node.props.onValueChange.callbackId, [value]);
    else {
      const { formId, name, arrayBinding: binding } = field.node.props, form = forms.get(formId);
      if (binding) { const index = form.rows[binding.name].indexOf(binding.rowKey); form.values[binding.name][index][name] = value; }
      else form.values[name] = value;
      assertArrayCapacity(form.fields, form.values); form.revision++;
    }
    if (notify) await flush();
  }
  async function submit(button) {
    sync(); const node = nodes().find(node => node.type === 'Form' && node.props.formId === button.props.formId), form = forms.get(button.props.formId);
    const values = normalizeFormValues(form.fields, form.values); assertArrayCapacity(form.fields, values);
    // 与真实 Host 一致：提交锁先发布，异步校验完成后才调用此前渲染的提交回调。
    form.submitting = true; form.revision++; await flush();
    try {
      if (node.props.onValidate) {
        const result = await dispatch(node.props.onValidate.callbackId, [{ formId: button.props.formId, runId: ++validationSequence, reason: 'submit', values, fields: [], includeForm: true }]);
        assert.equal(result.formError, undefined, result.formError);
      }
      await dispatch(node.props.onSubmit.callbackId, [values]);
    } finally {
      form.submitting = false; form.revision++; await flush();
    }
  }
  return { invoke, flush, fields, change, submit, forms, confirm(value) { confirmation = value; } };
}
