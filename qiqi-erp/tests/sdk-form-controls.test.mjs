import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const built = await build({ stdin: { contents: `export * from './src/app/pages/project-workbench/ProjectMeetingFields.tsx'; export { FilterSelect as ProjectStagePicker } from './src/app/sdk-filter-select.tsx';`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'cjs', platform: 'browser', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } } });
function fixture(component, props) {
  let tree = emptyTree(), sequence = 0;
  const changes = [], errors = [];
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} };
    new Function('require', 'module', 'exports', built.outputFiles[0].text)(name => modules[name], module, module.exports);
    const Page = () => modules.react.createElement('NativeDOM', { label: 'SDK字段验证', styles: '' }, modules.react.createElement(module.exports[component], { ...props, change: value => changes.push(value), onValueChange: value => changes.push(value) }));
    return { extensions: { fields: { type: 'page', name: '字段验证', order: 10, variant: 'full', showHeader: false, Page } } };
  }, message => {
    if (message.type === 'ui_patch') tree = applyTreePatch(tree, message.patch);
    if (message.type === 'extension_error') errors.push(message);
  });
  const nodes = () => Object.values(tree.nodes);
  const settle = async () => { for (let i = 0; i < 15; i++) await new Promise(r => setImmediate(r)); };
  const dispatch = async (node, event, args) => { const result = await guest.dispatch('view', node.props[event].callbackId, args, `event-${++sequence}`); await settle(); return result; };
  guest.mount('view', 'fields', {});
  return { guest, nodes, changes, errors, settle, dispatch };
}

test('SDK用途/议题/补充经真实Host状态回调同步草稿，旧revision不覆盖新值', async () => {
  for (const [component, props, field, first, second] of [
    ['MeetingPurpose', { value: 'internal' }, 'audience', 'customer', 'internal'],
    ['MeetingChoice', { label: '核对投入', checked: false, disabled: false }, 'selected', true, false],
    ['MeetingNote', { value: '' }, 'note', '仅本次核对', '核对原计划'],
  ]) {
    const f = fixture(component, props);
    try {
      await f.settle(); assert.deepEqual(f.changes, []);
      const observer = f.nodes().find(n => n.type === 'FormStateObserver');
      const snapshot = (revision, value) => ({ formId: observer.props.formId, revision, values: { [field]: value } });
      await f.dispatch(observer, 'onState', [snapshot(2, first)]); assert.deepEqual(f.changes, [first]);
      await f.dispatch(observer, 'onState', [snapshot(1, second)]); assert.deepEqual(f.changes, [first]);
      await f.dispatch(observer, 'onState', [snapshot(3, second)]); assert.deepEqual(f.changes, [first, second]);
      if (component === 'MeetingNote') assert.equal(f.nodes().find(n => n.type === 'Form').props.schema.fields.note.maxLength, 4000);
      assert.deepEqual(f.errors, []);
    } finally { f.guest.unmount('view'); }
  }
});

test('超过100个阶段通过SDK provider分页、搜索与原ID回显，选择后更新原查看范围', async () => {
  const options = Array.from({ length: 145 }, (_, i) => ({ value: `s${i}`, label: `阶段${i}` }));
  const f = fixture('ProjectStagePicker', { label: '任务阶段', value: 's144', options, disabled: false });
  try {
    await f.settle();
    const picker = f.nodes().find(n => n.type === 'Combobox');
    const first = await f.dispatch(picker, 'onSearch', [{ query: '' }]);
    assert.equal(first.items.length, 100); assert.equal(first.nextCursor, '100');
    const last = await f.dispatch(picker, 'onSearch', [{ query: '', cursor: first.nextCursor }]);
    assert.equal(last.items.length, 45); assert.equal(last.items.at(-1).value, 's144'); assert.equal(last.nextCursor, null);
    const found = await f.dispatch(picker, 'onSearch', [{ query: '阶段144' }]); assert.equal(found.items[0].value, 's144');
    const selected = await f.dispatch(picker, 'onGetOption', ['s144']); assert.equal(selected.label, '阶段144');
    const observer = f.nodes().find(n => n.type === 'FormStateObserver');
    await f.dispatch(observer, 'onState', [{ formId: observer.props.formId, revision: 2, values: { selection: 's120' } }]);
    assert.deepEqual(f.changes, ['s120']); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});
