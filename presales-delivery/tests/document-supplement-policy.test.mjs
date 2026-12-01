import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {assertSupplementWork}=await domain('document-supplement-policy');
const request={scope:'blocks',operation:'insertBelow',format:'markdown',instruction:'补一段客户配合建议，不增加客户任务。',content:'先确认业务流程，再配置系统和组织培训。',context:'先确认业务流程，再配置系统和组织培训。培训日期待双方确认。'};
const sources=['项目经理按既有职责配合，不新增客户必须补做的任务。'];
test('实测中可选或建议包装的资料准备、额外验证和新角色均退回AI修正',()=>{
 for(const value of ['可选提供典型业务场景样例，用于配置参考。','建议在培训前整理常用客户与商机场景，作为练习参考。','请由熟悉业务的人员参与流程梳理。','建议指定一名业务负责人。','配合开展系统验证。','流程确认环节可由项目经理协调既有业务人员参与。','培训期间关键用户可同步跟进。'])assert.throws(()=>assertSupplementWork(request,value,sources),e=>e.code==='unsupported_customer_action'&&e.field==='content');
});
test('已有项目经理配合现有流程与培训不增加任务，不要求另建顾问流程',()=>{
 assert.doesNotThrow(()=>assertSupplementWork(request,'项目经理在流程确认、系统配置与培训中按既有职责配合。',sources));
});
test('客户肯定要求或真人点名的具体动作可用，否定来源与泛泛建议不授予许可',()=>{
 const value='建议提供字段清单。';
 assert.doesNotThrow(()=>assertSupplementWork(request,value,['本期由客户提供字段清单。']));
 assert.doesNotThrow(()=>assertSupplementWork({...request,instruction:'补一项提供字段清单的建议，明确尚未确认。'},value,[]));
 assert.throws(()=>assertSupplementWork(request,value,['本期不要求提供字段清单。']));
 assert.doesNotThrow(()=>assertSupplementWork(request,'无需提供字段清单。',[]));
 assert.doesNotThrow(()=>assertSupplementWork(request,'培训期间关键用户可同步跟进。',['既有安排：培训期间关键用户可同步跟进。']));
});
test('已有工作不被错误识别为新增；核对、替换不套用补写护栏',()=>{
 assert.doesNotThrow(()=>assertSupplementWork({...request,context:'原安排：提供字段清单。'},'由项目经理配合提供字段清单。',[]));
 assert.doesNotThrow(()=>assertSupplementWork({...request,operation:'review'},'提供字段清单。',[]));
 assert.doesNotThrow(()=>assertSupplementWork({...request,operation:'replace'},'提供字段清单。',[]));
});
