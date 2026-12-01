import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { presetQuote } from './helpers/catalog.mjs';
const { createQuoteAnnotation, prepareQuoteAnnotation } = await loadDomain('src/app/quoteAnnotations.ts');
test('同名行的多条批注保留独立目标、原文区间和意见；旧版本及跨报价拒绝', async () => {
  const input = presetQuote('project'); input.lines[1].name = input.lines[0].name; input.lines[1].description = '培训培训';
  const source = { scenario: 'one', quoteId: 'quote-a', versionKey: '', input };
  const target = { kind: 'task', anchor: { kind: 'line', lineId: input.lines[1].id } };
  const a = await createQuoteAnnotation(source, target, { text: '培训', part: 'description', start: 2, end: 4, comment: '改为远程' });
  const b = await createQuoteAnnotation(source, { kind: 'task', anchor: { kind: 'field', field: 'delivery' } }, { comment: '分两批' });
  assert.notEqual(a.id, b.id);
  assert.equal(a.value.context.target.anchor.lineId, input.lines[1].id);
  assert.equal(a.value.context.start, 2);
  assert.equal(prepareQuoteAnnotation(a, source, a.value.context.revision).snapshot.comment, '改为远程');
  assert.throws(() => prepareQuoteAnnotation(a, { ...source, quoteId: 'other' }, a.value.context.revision));
  assert.throws(() => prepareQuoteAnnotation(a, source, 'different'));
  await assert.rejects(createQuoteAnnotation(source, target, { text: '培训', part: 'description', comment: '改为远程' }), /重复/);
  await assert.rejects(createQuoteAnnotation(source, target, { part: 'internalNote', comment: '修改' }));
});

test('仅引用原文可先加入，评论可为空；更新同一范围仍使用同一批注身份', async () => {
  const input = presetQuote('project'), source = { scenario:'one',quoteId:'q',versionKey:'',input };
  const target = {kind:'task',anchor:{kind:'line',lineId:input.lines[0].id}};
  const reference = await createQuoteAnnotation(source,target,{comment:''});
  assert.equal(prepareQuoteAnnotation(reference,source,reference.value.context.revision).snapshot.comment,'');
  const edited = await createQuoteAnnotation(source,target,{comment:'保留价格'});
  assert.equal(edited.id,reference.id);
});
