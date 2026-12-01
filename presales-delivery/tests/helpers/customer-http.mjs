import {httpPlatform} from './http-platform.mjs';
import {businessContextFixture} from './business-context.mjs';
/** 外部HTTP／身份替身；实际Server、领域、文件／CAS和Guest使用产品代码。 */
export function customerHttp(){
  const host=httpPlatform(),crm=businessContextFixture(),receipts=new Map(),calls=[];
  const failures={loseCreate:false,denyCreate:false};
  const fetch=async(input,options={})=>{
    const url=new URL(input),path=url.pathname.replace(/^\/v1/,'')+url.search,method=options.method??'GET';
    calls.push({path,method});
    if(url.origin!=='https://api-clm.77hub.com')return host.fetch(input,options);
    if(path.includes('/artifact-workspaces')){try{const match=/^\/objects\/opportunities\/records\/([^/?]+)/.exec(path);if(match)await crm.request(`/objects/opportunities/records/${match[1]}`);return host.fetch(input,options);}catch(error){if(error.status)return Response.json({code:'fixture_failed'},{status:error.status});throw error;}}
    const source=path==='/notes'||path.startsWith('/notes/')||path.startsWith('/activities/')||path.startsWith('/objects/')&&!path.includes('/files')&&!path.endsWith('/search');
    if(!source)return host.fetch(input,options);
    const headers=new Headers(options.headers);if(headers.get('authorization')!=='Bearer fixture-member')return Response.json({code:'forbidden'},{status:403});
    const body=typeof options.body==='string'?JSON.parse(options.body):options.body;
    if(path==='/notes'&&method==='POST'){
      if(failures.denyCreate)return Response.json({code:'insufficient_scope'},{status:403});
      const key=headers.get('idempotency-key');if(!key)return Response.json({code:'key_required'},{status:400});
      if(receipts.has(key)){const old=receipts.get(key);if(JSON.stringify(old.body)!==JSON.stringify(body))return Response.json({code:'idempotency_key_conflict'},{status:409});return Response.json(crm.data.notes[old.id]);}
      if(JSON.stringify(body.relatedRecords)!==JSON.stringify([{objectSlug:'opportunities',recordId:'opp-1'}]))return Response.json({code:'invalid_relation'},{status:422});
      const noteId=`created-${receipts.size+1}`,now=new Date().toISOString();
      crm.data.notes[noteId]={id:{workspaceId:'workspace-1',noteId},title:body.title,content:body.content,relatedRecords:body.relatedRecords,createdAt:now,updatedAt:now};
      receipts.set(key,{id:noteId,body:structuredClone(body)});crm.data.pages.notes.items.unshift({objectSlug:'notes',recordId:noteId,displayLabel:body.title,revision:1,values:{}});
      if(failures.loseCreate){failures.loseCreate=false;return Response.json({code:'response_lost'},{status:502});}
      return Response.json(crm.data.notes[noteId]);
    }
    try{return Response.json(await crm.request(path,method,body));}
    catch(error){if(error.status)return Response.json({code:'fixture_failed'},{status:error.status});throw error;}
  };
  return {...host,crm,receipts,calls,failures,fetch};
}
