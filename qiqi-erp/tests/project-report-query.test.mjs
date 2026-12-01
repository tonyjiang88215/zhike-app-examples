import assert from 'node:assert/strict';import test from 'node:test';
import {projectReportQuery} from '../src/server/project-report-query.ts';
test('默认明确传入报表必填选项，并保留项目精确查询',()=>{
 const q=projectReportQuery('p1');assert.equal(q.criteria.values[0].fieldName,'project');assert.deepEqual(q.criteria.values[0].values,['p1']);
 const fields=new Map(q.criteria.values.map(x=>[x.fieldName,x.values]));assert.deepEqual(fields.get('project.billStatusObject'),['BillStatus.effective']);
 for(const field of ['includeSubmittedBill','containsInit','showSubProject'])assert.deepEqual(fields.get(field),[false]);
});
test('附加条件拒绝未知属性、注入字段、超长条件和非标量值',()=>{
 for(const s of ['{}','[{"fieldName":"project","operator":"in","values":[{}]}]','[{"fieldName":"project","operator":"in","values":[],"url":"https://other.test"}]','[{"fieldName":"project;delete","operator":"eq","values":[1]}]',' '.repeat(8193)])assert.throws(()=>projectReportQuery('p1',s),/project_report_query_invalid/);
});
test('批量项目只生成一个 in 条件，拒绝空集合、重复项目与超限',()=>{
 const q=projectReportQuery(['p1','p2']);assert.deepEqual(q.criteria.values[0],{operator:'in',fieldName:'project',values:['p1','p2']});
 for(const ids of [[],['p1','p1'],Array.from({length:21},(_,i)=>`p${i}`),["p1' or 1=1"]])assert.throws(()=>projectReportQuery(ids));
});
