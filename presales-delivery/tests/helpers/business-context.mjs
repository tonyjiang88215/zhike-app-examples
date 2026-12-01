import assert from 'node:assert/strict';

export const observedAt='2026-10-26T08:00:00.000Z';
const field=(fieldSlug,label,extra={})=>({fieldSlug,label,valueType:'text',status:'active',recordReadable:true,recordFilterable:false,recordFilterOperators:[],recordSortable:false,options:[],...extra});
const schema=(objectSlug,fields)=>({object:{objectSlug,label:objectSlug},fields});
const relation={cardinality:'one',targetObjectSlug:'opportunities'};
// 公开DTO来自open_api_record_read/contracts.py、open_api_business_activity_read/contracts.py，
// 尤其Record.revision为整数、沟通的opportunity_id是query-only单值关系。
export function businessContextFixture() {
  const data={
    schemas:{
      opportunities:schema('opportunities',[field('name','商机名称'),field('account_id','关联客户',{valueType:'entity',relation:{cardinality:'one',targetObjectSlug:'accounts'}}),field('stage','阶段',{options:[{value:'discovery',label:'需求沟通'}]}),field('secret','不可公开',{recordReadable:false})]),
      accounts:schema('accounts',[field('name','客户名称'),field('industry','行业')]),
      notes:schema('notes',[field('title','标题'),field('updated_at','更新时间',{recordSortable:true}),field('opportunity_id','直接关联商机',{recordReadable:false,recordFilterable:true,recordFilterOperators:['eq'],relation})]),
      activities:schema('activities',[field('summary','摘要'),field('opportunity_id','直接关联商机',{recordReadable:false,recordFilterable:true,recordFilterOperators:['eq'],relation})]),
    },
    records:{
      opportunities:{'opp-1':{objectSlug:'opportunities',recordId:'opp-1',displayLabel:'项目经营一期',revision:1,values:{name:'项目经营一期',stage:'discovery',account_id:'account-1',secret:'绝不能暴露',unknown:'未发布字段'}},'opp-2':{objectSlug:'opportunities',recordId:'opp-2',displayLabel:'另一单',revision:2,values:{name:'另一单',account_id:'account-1'}}},
      accounts:{'account-1':{objectSlug:'accounts',recordId:'account-1',displayLabel:'海岳数字科技',revision:1,values:{name:'海岳数字科技',industry:'IT服务'}}},
    },
    notes:{'note-1':{id:{workspaceId:'workspace-1',noteId:'note-1'},title:'需求沟通纪要',content:'  首期讨论10个项目、40人。\n试点日期由双方另行确认。\n',relatedRecords:[{objectSlug:'opportunities',recordId:'opp-1'}],createdAt:observedAt,updatedAt:observedAt},'note-2':{id:{workspaceId:'workspace-1',noteId:'note-2'},title:'另一单价格',content:'不可带入的另一单折扣',relatedRecords:[{objectSlug:'opportunities',recordId:'opp-2'}],createdAt:observedAt,updatedAt:observedAt}},
    activities:{'activity-1':{id:{workspaceId:'workspace-1',activityId:'activity-1'},activityType:'meeting',summary:'顾问讨论试点范围，未确认上线时间。',startsAt:observedAt,endsAt:null,relatedRecords:[{objectSlug:'opportunities',recordId:'opp-1'}],createdAt:observedAt,updatedAt:observedAt}},
    pages:{notes:{items:[{objectSlug:'notes',recordId:'note-1',displayLabel:'需求沟通纪要',revision:1,values:{}}],nextCursor:null},activities:{items:[{objectSlug:'activities',recordId:'activity-1',displayLabel:'会议',revision:1,values:{}}],nextCursor:null}},
    truth:{record:{objectSlug:'opportunities',recordId:'opp-1'},data:{businessFacts:[{itemRef:'snapshot-item-1',title:'讨论首期试点',evidenceSummary:'10个项目、40人；日期待确认',occurredAt:observedAt,evidenceRefs:['evidence-1']}],currentState:{text:'需求沟通中',kind:'current_stage',effectiveAt:observedAt,evidenceRefs:[]},ongoingStates:[],contactDynamics:[],hasMoreBusinessFacts:true,hasMoreOngoingStates:false,hasMoreContactDynamics:false,availability:{status:'partial',reasons:['refresh_pending']},asOf:observedAt}},
  };
  const calls=[],overrides=new Map();
  const failure=status=>{const error=new Error('fixture error');error.status=status;throw error;};
  const request=async(path,method='GET',body)=>{
    calls.push({path,method,body:structuredClone(body)});
    if(overrides.has(path)){const response=overrides.get(path);if(typeof response==='function')return structuredClone(await response(body));if(typeof response==='number')return failure(response);return structuredClone(response);}
    const parts=path.split('/').filter(Boolean);
    if(parts[0]==='objects'){
      const slug=parts[1];
      if(parts.length===2){assert.equal(method,'GET');return structuredClone(data.schemas[slug]);}
      if(parts[3]==='query'){
        assert.equal(method,'POST');assert.deepEqual(body.filter,{$and:[{field:'opportunity_id',operator:'eq',value:'opp-1'}]});assert.equal(body.limit,10);
        return structuredClone(data.pages[slug]);
      }
      if(parts[4]?.startsWith('business-truth')){assert.equal(method,'GET');return structuredClone(data.truth);}
      assert.equal(method,'GET');const row=data.records[slug]?.[parts[3]];if(!row)return failure(404);return structuredClone(row);
    }
    if(parts[0]==='notes'||parts[0]==='activities'){assert.equal(method,'GET');const row=data[parts[0]][parts[1]];if(!row)return failure(404);return structuredClone(row);}
    throw new Error(`禁止的测试请求：${method} ${path}`);
  };
  return {data,calls,overrides,request,ports:{request,now:()=>observedAt},assertReadOnly:()=>assert(calls.every(c=>c.method==='GET'||(c.method==='POST'&&/^\/objects\/(notes|activities)\/records\/query$/.test(c.path))))};
}
