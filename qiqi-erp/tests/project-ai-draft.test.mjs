import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService } from './helpers/project-workbench-fixture.mjs';
const m = await projectService('src/shared/project-assistant.ts');
const base = { projectId: 'p1', stage: 's1', period: '7d', kind: 'review', audience: 'internal' };
const draft = { title: '', sections: [] };
const candidate = { ...base, revision: m.reviewDraftRevision(draft), title: '复盘草稿', sections: [{ heading: '待确认', body: '核对交付范围', refs: ['project'] }], sources: [{ id: 'project', label: '项目甲', text: '原计划' }], readAt: '2026-10-16T00:00:00Z' };

test('FIT-PWAI-002 只有同范围同修订候选可采用，编辑、跨项目或跨用途拒绝', () => {
  assert.equal(m.reviewCandidateProblem(candidate, base, draft), '');
  assert.ok(m.reviewCandidateProblem(candidate, base, { ...draft, title: '我已编辑' }));
  for (const change of [{ projectId: 'p2' }, { stage: 's2' }, { period: '30d' }, { audience: 'customer' }, { kind: 'weekly' }]) assert.ok(m.reviewCandidateProblem(candidate, { ...base, ...change }, draft));
  const adopted = { title: candidate.title, sections: candidate.sections };
  assert.ok(m.reviewCandidateProblem(candidate, base, adopted));
});

test('FIT-PWAI-002 候选严格拒绝伪造或缺失引用，可复制文本来自当前编辑', () => {
  assert.throws(() => m.parseReviewCandidate({ ...candidate, sections: [{ heading: '错误', body: '正文', refs: ['foreign'] }] }));
  assert.throws(() => m.parseReviewCandidate({ ...candidate, url: 'https://example.com' }));
  const edited = { title: '人工修订', sections: [{ ...candidate.sections[0], body: '修改后的正文' }] };
  const text = m.reviewDraftText(edited, candidate.sources);
  assert.ok(text.includes('人工修订'));
  assert.ok(text.includes('修改后的正文'));
  assert.ok(text.includes('项目甲'));
});
