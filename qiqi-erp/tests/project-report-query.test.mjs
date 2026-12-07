import assert from 'node:assert/strict';import test from 'node:test';
import {projectReportQuery} from '../src/server/project-report-query.ts';
test('默认明确传入报表必填选项，并输出 /erx/api/v1 顶层 criteria 数组与 record-ref 格式',()=>{
 const q=projectReportQuery('p1');
 assert.deepEqual(q.criteria[0],{name:'project',operator:'eq',value:'Project:p1'});
 const fields=new Map(q.criteria.map(x=>[x.name,x.value]));
 assert.deepEqual(fields.get('project.billStatusObject'),['BillStatus.effective']);
 for(const field of ['includeSubmittedBill','containsInit','showSubProject'])assert.equal(fields.get(field),false);
});
test('传入 metaReport 条件定义时自动过滤不支持的条件并格式化 financialOrg record-ref',()=>{
 const q=projectReportQuery(['p1','p2'],undefined,['org1'],[
  {name:'financialOrg',inputSchema:{oneOf:[{properties:{value:{format:'record-ref',objectType:'Organization'}}}]}},
  {name:'project',inputSchema:{oneOf:[{properties:{value:{format:'record-ref',objectType:'Project'}}}]}},
  {name:'project.billStatusObject',inputSchema:{}},
  {name:'includeSubmittedBill',inputSchema:{}},
  {name:'containsInit',inputSchema:{}},
 ]);
 assert.deepEqual(q.criteria.map(x=>x.name),['project','financialOrg','project.billStatusObject','includeSubmittedBill','containsInit']);
 assert.deepEqual(q.criteria[0],{name:'project',operator:'in',value:['Project:p1','Project:p2']});
 assert.deepEqual(q.criteria[1],{name:'financialOrg',operator:'eq',value:'Organization:org1'});
});
test('附加条件拒绝未知属性、注入字段、超长条件和非标量值',()=>{
 for(const s of ['{}','[{"fieldName":"project","operator":"in","values":[{}]}]','[{"fieldName":"project","operator":"in","values":[],"url":"https://other.test"}]','[{"fieldName":"project;delete","operator":"eq","values":[1]}]',' '.repeat(8193)])assert.throws(()=>projectReportQuery('p1',s),/project_report_query_invalid/);
});
test('批量项目只生成一个 in 条件，拒绝空集合、重复项目与超限',()=>{
 const q=projectReportQuery(['p1','p2']);assert.deepEqual(q.criteria[0],{name:'project',operator:'in',value:['Project:p1','Project:p2']});
 for(const ids of [[],['p1','p1'],Array.from({length:21},(_,i)=>`p${i}`),["p1' or 1=1"]])assert.throws(()=>projectReportQuery(ids));
});
