import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
const compiled = await build({ entryPoints: ['src/app/pages/customer-operations/view-model.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { dayKey, tasks, recordDisplayText } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
const task = (id, date, title = '已有任务', status = 'Todo') => ({ id, kind: 'task', status, date, title, body: '' });
test('任务截止日按上海归一化，非法日期保留未知', () => {
 assert.equal(dayKey('2026-10-09T16:30:00Z'),'2026-10-10'); assert.equal(dayKey('2026-10-10T23:00:00'),'2026-10-10'); assert.equal(dayKey('2026-02-30'),null);
});
test('任务只按结构化状态和截止日展示，标题不决定角色或可见性', () => {
 const events=[task('a',null,'销售经营跟进'),task('b','2026-10-14','任意标题','In Progress'),task('c','2026-10-13','客户成功复盘'),task('d','2026-10-12','客户成功复盘','Done'),{id:'n',kind:'note',status:'Todo',title:'销售经营跟进',date:'2026-10-11'}];
 assert.deepEqual(tasks({events}).map(e=>e.id),['c','b','a']);
 assert.deepEqual(tasks({events:events.map(e=>({...e,title:'全新标题'}))}).map(e=>e.id),['c','b','a']);
 assert.equal(events.length,5);
});

test('显式记录引用显示名称，普通正文和不受支持的引用保持原文', () => {
 const content='参与人：@[李文静](contact:c_1)；合作：@[年度服务](opportunity:o-1)。预算尚未确认。';
 assert.equal(recordDisplayText(content),'参与人：李文静；合作：年度服务。预算尚未确认。');
 const plain='技术认可不代表采购批准；@[未识别](other:x)；@[缺少身份](contact:)';
 assert.equal(recordDisplayText(plain),plain);
});
