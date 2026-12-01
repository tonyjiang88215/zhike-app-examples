import assert from 'node:assert/strict';import test from 'node:test';import {readFile} from 'node:fs/promises';
import {readReportXlsx} from '../src/server/project-report-xlsx.ts';
test('读取真实 ZIP 的共享字符串、内联文字、负数和空单元格，排除其他项目',async()=>{
 const result=await readReportXlsx(new Uint8Array(await readFile(new URL('./fixtures/project-report-test.xlsx',import.meta.url))),'XM000012');
 assert.equal(result.rows.length,1);assert.deepEqual(result.rows[0].cells,{A:'XM000012',B:'长城 & 数智',C:22000,D:-18606.97});
 assert.ok(result.headers.some(x=>x.cells.C==='主营业务成本'));
});
test('损坏或超预算 ZIP 不作为零利润返回',async()=>{await assert.rejects(readReportXlsx(new Uint8Array([1,2,3]),'x'),/project_report_export_invalid/);});
test('同一文件按项目编码拆分，批量成本与单项目解析完全一致',async()=>{
 const bytes=new Uint8Array(await readFile(new URL('./fixtures/project-report-test.xlsx',import.meta.url)));
 const batch=await readReportXlsx(bytes,['XM000012','XM999']);
 assert.equal(batch.projects.length,2);assert.deepEqual(batch.metrics,{});
 for(const code of ['XM000012','XM999']){
  const single=await readReportXlsx(bytes,code),item=batch.projects.find(p=>p.projectCode===code);
  assert.deepEqual(item.metrics,single.metrics);assert.deepEqual(item.rows,single.rows);
 }
 assert.equal(batch.projects[0].metrics['主营业务成本'],22000);assert.equal(batch.projects[1].metrics['主营业务成本'],999);
});
