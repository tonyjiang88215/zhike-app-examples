import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { NativeDOM } from '@77-zhike/app-sdk/ui';

const portfolio = JSON.parse(await readFile(new URL('../src/data/portfolio.json', import.meta.url), 'utf8'));
const departments = JSON.parse(await readFile(new URL('../src/data/departments.json', import.meta.url), 'utf8'));
const cockpitCss = await readFile(new URL('../src/app/cockpit/cockpit.css', import.meta.url), 'utf8');
const assessmentCss = await readFile(new URL('../src/app/cockpit/assessment.css', import.meta.url), 'utf8');

test('NativeDOM 看板与深度评估报告样式表均通过静态安全契约校验', () => {
  const boardEl = NativeDOM({ label: '蓝佐看板样式测试', styles: cockpitCss });
  const reportEl = NativeDOM({ label: '蓝佐评估报告样式测试', styles: assessmentCss });
  assert.equal(boardEl.type, 'NativeDOM');
  assert.equal(reportEl.type, 'NativeDOM');
});

test('项目总览与单项目计划时间线 JSON 口径完整且可穿透', () => {
  assert.equal(portfolio.kpis.length, 6);
  assert.equal(portfolio.revCategories.length, 4);
  assert.equal(portfolio.nativeStages.length, 6);
  assert.equal(portfolio.projects.length, 9);

  const projIds = new Set(portfolio.projects.map((p) => p.id));
  for (const p of portfolio.projects) {
    assert(p.schedule.length >= 3, `项目 ${p.id} 缺少 WBS 节点`);
    assert(p.milestones.length >= 2, `项目 ${p.id} 缺少收款里程碑`);
    assert(p.budgetRows.length >= 3, `项目 ${p.id} 缺少预算执行行`);
  }

  for (const dept of departments) {
    for (const todo of dept.todos) {
      assert(projIds.has(todo.projId), `部门 ${dept.key} 待办引用了不存在的项目 ${todo.projId}`);
    }
    for (const row of dept.rows) {
      assert(projIds.has(row.projId), `部门 ${dept.key} 台账引用了不存在的项目 ${row.projId}`);
    }
  }
});

test('5大职能部门视角严格隔离，非财务部门不泄漏公司货币资金余额', () => {
  assert.deepEqual(
    departments.map((d) => d.key),
    ['sales', 'supply', 'service', 'warehouse', 'finance'],
  );
  for (const dept of departments) {
    assert.equal(dept.kpis.length, 4);
    assert.equal(dept.charts.length, 2);
    const serialized = JSON.stringify(dept);
    if (dept.key !== 'finance') {
      assert(!serialized.includes('货币资金余额'), `非财务部门 ${dept.key} 不应出现货币资金余额`);
      assert(!serialized.includes('8,420'), `非财务部门 ${dept.key} 不应暴露 8,420 万资金底线`);
    } else {
      assert(serialized.includes('货币资金余额'));
    }
  }
});

test('企企ERP统一取数口径、双Agent与4个诊断/深度报告工具完整构建进Bundle Manifest', async () => {
  const { buildAppBundle } = await import('@77-zhike/app-sdk/toolchain');
  const bundle = await buildAppBundle({ projectDirectory: new URL('..', import.meta.url).pathname });
  const manifestText = Buffer.from(bundle.artifacts.find((a) => a.kind === 'manifest').bytes).toString('utf8');
  const manifest = JSON.parse(manifestText);

  const agentKeys = (manifest.agents || []).map((a) => a.key).sort();
  assert.deepEqual(agentKeys, ['department-analyst', 'project-analyst']);
  const toolKeys = (manifest.agents || []).flatMap((a) => (a.tools || []).map((t) => t.key)).sort();
  assert.deepEqual(toolKeys, [
    'create-department-assessment',
    'create-project-assessment',
    'read-department-diagnosis',
    'read-project-diagnosis',
  ]);
  assert(JSON.stringify(portfolio).includes('企企ERP'));
  assert(!JSON.stringify(portfolio).includes('待U8出库同步'));
});
