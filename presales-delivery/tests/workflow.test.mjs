import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { domain } from './helpers/domain.mjs';

const f = JSON.parse(await readFile('src/domain/scenario.json', 'utf8'));
const { createCase, transition, prepare, structuredCandidate, statusOf, completeCandidate } = await domain();
const sales = { memberId: 'sales', now: '2026-10-25T08:00:00Z' };
const delivery = { ...sales, memberId: 'delivery' };
function setup() { return createCase('opp-1', f.opportunity, 'sales'); }
function step(s, c, actor = sales) { return transition(s, c, actor); }
function sources(s) { for (const source of f.sources) s = step(s, { type: 'source', source }); return s; }
function adopt(s, purpose, actor = sales) { return step(s, { type: 'adopt', candidate: structuredCandidate(s, purpose) }, actor); }
function quoted() {
  let s = sources(setup());
  for (const r of f.requirements) {
    s = step(s, { type: 'requirement', requirement: r });
    s = step(s, { type: 'confirm-requirement', id: r.id, sourceId: 'feedback-1' });
  }
  s = adopt(s, 'customer');
  return step(s, { type: 'quote', title: '一期报价（模拟）', lines: f.quoteLines, taxBasisPoints: f.taxBasisPoints, priceSourceId: 'price-1' });
}
export function committed() {
  let s = quoted();
  const id = kind => s.artifacts.find(a => a.kind === kind).id;
  return step(s, { type: 'commit', solutionId: id('solution'), scopeId: id('scope'), handoverId: id('handover'), quoteId: s.quotes[0].id, contractSourceId: 'contract-1', deliveryOwnerId: 'delivery' });
}
test('早期建议可先出；候选不确认需求，不改变成交或交付', () => {
  let s = step(setup(), { type: 'source', source: f.sources[0] });
  const ready = prepare(s, 'customer');
  assert(ready.questions.length > 0);
  s = adopt(s, 'customer');
  assert.equal(s.artifacts[0].kind, 'initial');
  assert.equal(s.commitment, null);
  assert.equal(statusOf(s).sales, '沟通中');
  assert.throws(() => step(s, { type: 'quote', title: '报价', lines: f.quoteLines, taxBasisPoints: 600, priceSourceId: 'meeting-1' }), /范围/);
});
test('旧候选、串用来源、额外 actor 与不受支持的状态拒绝', () => {
  let s = sources(setup()), candidate = structuredCandidate(s, 'customer');
  s = step(s, { type: 'requirement', requirement: f.requirements[0] });
  assert.throws(() => step(s, { type: 'adopt', candidate }), /已变化/);
  candidate = structuredCandidate(s, 'customer'); candidate.documents[0].sourceIds = ['other-opp-source'];
  assert.throws(() => step(s, { type: 'adopt', candidate }), /来源/);
  assert.throws(() => step(s, { type: 'receive', actor: 'delivery' }), /字段/);
  assert.throws(() => step(s, { type: 'accept', contact: '客户', date: '2026-10-25', sourceId: 'acceptance-1' }), /实施负责人/);
});
test('报价准确计算，交接冻结完整版本，未接收/越权与范围改写拒绝', () => {
  const s = committed(), old = JSON.stringify(s.commitment);
  assert.equal(s.quotes[0].subtotalCents, 5000000);
  assert.equal(s.quotes[0].taxCents, 300000);
  assert.equal(s.quotes[0].totalCents, 5300000);
  assert.equal(statusOf(s).delivery, '待实施接收');
  assert.throws(() => step(s, { type: 'receive' }), /实施负责人/);
  assert.throws(() => step(s, { type: 'requirement', requirement: f.requirements[0] }), /冻结/);
  const next = adopt(s, 'customer');
  assert.equal(JSON.stringify(next.commitment), old);
  assert.throws(() => adopt(s, 'implementation', delivery), /接收/);
  assert.throws(() => step(s, { type: 'quote', title: '篡改', lines: [{...f.quoteLines[0], unitCents: 0.1}], taxBasisPoints: 600, priceSourceId: 'price-1' }), /整数/);
});
test('实施只问缺口，隐藏答案保留，材料不完成；结果、验收与售后接收独立', () => {
  let s = step(committed(), { type: 'receive' }, delivery);
  s = step(s, { type: 'answers', answers: { sponsor: f.answers.sponsor } }, delivery);
  assert.equal(prepare(s, 'implementation').questions.length, 2);
  s = step(s, { type: 'answers', answers: { cost: f.answers.cost, time: f.answers.time } }, delivery);
  assert.equal(s.answers.sponsor.text, f.answers.sponsor.text);
  s = adopt(s, 'implementation', delivery);
  s = adopt(s, 'acceptance', delivery);
  assert.equal(Object.keys(s.results).length, 0);
  assert.equal(s.acceptance, null);
  assert.throws(() => step(s, { type: 'accept', contact: '林岚', date: '2026-10-25', sourceId: 'acceptance-1' }, delivery), /结果依据/);
  for (const kind of ['blueprint','test','training','trial']) s = step(s, { type: 'result', kind, text: '模拟实际回执', sourceId: 'execution-1' }, delivery);
  assert.throws(() => step(s, { type: 'accept', contact: '林岚', date: '2026-10-25', sourceId: 'acceptance-1' }, delivery), /材料未包含最新/);
  s = adopt(s, 'acceptance', delivery);
  assert.throws(() => step(s, { type: 'accept', contact: '林岚', date: '2026-02-31', sourceId: 'acceptance-1' }, delivery), /日期/);
  s = step(s, { type: 'accept', contact: '林岚', date: '2026-10-25', sourceId: 'acceptance-1' }, delivery);
  assert.equal(statusOf(s).delivery, '已验收，待服务移交');
  assert.equal(s.serviceHandover, null);
  s = step(s, { type: 'assign-service', ownerId: 'sales' }, delivery);
  assert.throws(()=>step(s, { type: 'service-handover', ownerId: 'delivery', sourceId: 'acceptance-1' }, delivery),/指定接收成员/);
  s = step(s, { type: 'service-handover', ownerId: 'sales', sourceId: 'acceptance-1' }, sales);
  assert.equal(statusOf(s).delivery, '已移交服务');
});
test('阶段材料不可缺漏，模拟候选采用后保持模拟性质', () => {
  let s=quoted(); const candidate=structuredCandidate(s,'customer');
  candidate.documents=candidate.documents.slice(0,1);
  assert.throws(()=>step(s,{type:'adopt',candidate}),/材料不完整/);
  const draft=structuredCandidate(s,'customer');draft.documents.forEach(d=>{d.title='候选';d.content='模拟测试内容';});
  s=step(s,{type:'adopt',candidate:draft});
  assert(s.artifacts.at(-1).title.includes('模拟'));assert(s.artifacts.at(-1).content.startsWith('【模拟练习】'));
});

test('有原文证据的需求建议一次采用，仍须明确客户确认；旧版/假引文拒绝',()=>{
  let s=sources(setup());
  const evidence=f.sources.find(v=>v.id==='feedback-1').text;
  const candidate={opportunityId:s.opportunityId,basis:s.version,purpose:'customer',documents:[],questions:[],changes:{requirements:[{id:'req-ai',text:'项目、合同与工时协同',included:true,sourceId:'feedback-1',evidence}]}};
  const before=structuredClone(s);
  s=step(s,{type:'adopt',candidate});
  assert.equal(s.version,before.version+1);assert.equal(s.requirements[0].confirmed,false);assert.equal(s.artifacts.length,0);
  assert.throws(()=>step(s,{type:'adopt',candidate}),/已变化/);
  const invalid={...candidate,basis:s.version,changes:{requirements:[{...candidate.changes.requirements[0],evidence:'原文没有这句话'}]}};
  assert.throws(()=>step(s,{type:'adopt',candidate:invalid}),/引文/);
  s=step(s,{type:'confirm-requirements',ids:['req-ai'],sourceId:'feedback-1'});
  assert.equal(s.requirements[0].confirmed,true);assert.equal(s.commitment,null);
});
test('调研答案从资料建议批量采用，保留原答案；角色/重复键/官方来源拒绝',()=>{
  let s=step(committed(),{type:'receive'},delivery);
  s=step(s,{type:'answers',answers:{sponsor:f.answers.sponsor}},delivery);
  const evidence=f.sources.find(v=>v.id==='survey-1').text;
  const candidate={opportunityId:s.opportunityId,basis:s.version,purpose:'implementation',documents:[],questions:[],changes:{answers:['cost','time'].map(key=>({id:key,text:f.answers[key].text,sourceId:'survey-1',evidence}))}};
  assert.throws(()=>step(s,{type:'adopt',candidate}),/实施负责人/);
  const next=step(s,{type:'adopt',candidate},delivery);
  assert.deepEqual(next.answers,f.answers);assert.equal(next.version,s.version+1);assert.equal(next.acceptance,null);
  assert.throws(()=>step(s,{type:'adopt',candidate:{...candidate,changes:{answers:[...candidate.changes.answers,candidate.changes.answers[0]]}}},delivery),/重复/);
  assert.throws(()=>step(s,{type:'adopt',candidate:{...candidate,changes:{answers:[{...candidate.changes.answers[0],sourceId:'official-it'}]}}},delivery),/客户/);
});
test('修订已存材料另存版本，不改变原件、冻结成交或其他阶段材料',()=>{
  const s=committed(), original=structuredClone(s),doc=s.artifacts.find(d=>d.kind==='solution');
  const next=step(s,{type:'revise',artifactId:doc.id,title:doc.title,content:doc.content+'\n补充说明'});
  assert.equal(next.artifacts.length,s.artifacts.length+1);assert.deepEqual(next.commitment,original.commitment);
  assert.deepEqual(next.artifacts.slice(0,-1),original.artifacts);assert(next.artifacts.at(-1).content.endsWith('补充说明'));
  assert.throws(()=>step(s,{type:'revise',artifactId:doc.id,title:doc.title,content:'越权'},delivery),/销售负责人/);
  const evidence=f.sources.find(v=>v.id==='feedback-1').text;
  assert.throws(()=>step(s,{type:'adopt',candidate:{opportunityId:s.opportunityId,basis:s.version,purpose:'customer',documents:[],questions:[],changes:{requirements:[{id:'new',text:'新增范围',included:true,sourceId:'feedback-1',evidence}]}}}),/冻结/);
});


test('局部修订由App沿用当前有效伴随稿，首次或范围变化后不得拿旧稿补齐',()=>{
  let s=quoted();const before=structuredClone(s),full=structuredCandidate(s,'customer');
  full.documents=full.documents.filter(d=>d.kind==='solution');full.documents[0].content='局部修改后的方案（模拟）';
  const completed=completeCandidate(s,full);
  assert.equal(completed.documents.length,3);
  for(const kind of ['scope','handover']){const previous=s.artifacts.filter(d=>d.kind===kind).at(-1);const preserved=completed.documents.find(d=>d.kind===kind);assert.equal(preserved.content,previous.content);assert.equal(preserved.title,previous.title);assert.deepEqual(preserved.sourceIds,previous.sourceIds);}
  assert.deepEqual(s,before);
  s=step(s,{type:'requirement',requirement:{...f.requirements[0],text:'已变化的范围'}});
  s=step(s,{type:'confirm-requirement',id:f.requirements[0].id,sourceId:'feedback-1'});full.basis=s.version;
  assert.throws(()=>completeCandidate(s,full),/材料不完整/);
});

test('验收伴随稿的实际结果已变化时不能自动沿用',()=>{
  let s=step(committed(),{type:'receive'},delivery);
  s=step(s,{type:'answers',answers:f.answers},delivery);s=adopt(s,'implementation',delivery);
  for(const kind of ['blueprint','test','training','trial'])s=step(s,{type:'result',kind,text:'实际回执',sourceId:'execution-1'},delivery);
  s=adopt(s,'acceptance',delivery);
  const partial=structuredCandidate(s,'acceptance');partial.documents=partial.documents.filter(d=>d.kind==='service');
  assert.equal(completeCandidate(s,partial).documents.length,2);
  s=step(s,{type:'result',kind:'test',text:'测试回执有修正',sourceId:'execution-1'},delivery);partial.basis=s.version;
  assert.throws(()=>completeCandidate(s,partial),/材料不完整/);
});
