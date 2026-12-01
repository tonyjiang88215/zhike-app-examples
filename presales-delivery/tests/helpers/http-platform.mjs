import { platform } from './platform.mjs';
/** 仅预览/测试使用：替换公开 HTTP 和 COS 边界，App Bundle 本身保持真实。 */
export function httpPlatform() {
  const p=platform(),values=new Map(),workspaces=new Map(),workspaceReceipts=new Map();
  const fetch=async(input,options={})=>{
    const url=new URL(input),headers=new Headers(options.headers),ports=p.ports();
    try {
      if(url.hostname==='preview-files.invalid') {
        if(headers.has('authorization'))throw new Error('签名文件请求不应携带 Token');
        const file=p.db.files.get(url.pathname.slice(1));if(!file)return new Response('missing',{status:404});return new Response(file.raw,{headers:{'content-type':'text/plain'}});
      }
      if(url.origin!=='https://api-clm.77hub.com')throw new Error('离线验证不允许其他网络目标');
      const path=url.pathname.replace(/^\/v1/,'')+url.search,setting=path.startsWith('/app-settings/');
      if(headers.get('authorization')!==`Bearer ${setting?'fixture-installation':'fixture-member'}`)return Response.json({code:'forbidden'},{status:403});
      if(setting) {
        const key=decodeURIComponent(path.slice('/app-settings/'.length));
        if(options.method==='PUT')await ports.setSetting(key,JSON.parse(options.body).value,Number((headers.get('if-match')??'').replaceAll('"','')));
        return Response.json({key,...await ports.getSetting(key)});
      }
      if(path.endsWith('/download')) {
        const fileId=path.split('/').at(-2);await ports.download(path);return new Response(null,{status:302,headers:{location:`https://preview-files.invalid/${fileId}`}});
      }
      const body=typeof options.body==='string'?JSON.parse(options.body):options.body;
      const associated=/^\/objects\/opportunities\/records\/([^/]+)\/artifact-workspaces(?:\?.*)?$/.exec(path);
      if(associated){
        await ports.request(`/objects/opportunities/records/${associated[1]}`);
        const found=[...workspaces.values()].filter(row=>row.opportunityId===associated[1]);
        if(options.method!=='POST')return Response.json({items:found.map(row=>({workspaceId:row.workspaceId,title:row.title})),limit:25,offset:0});
        const workspaceId=`workspace-${associated[1]}-${p.db.member}`,prior=workspaces.get(workspaceId);
        if(prior)return Response.json(prior);
        const row={workspaceId,title:body.title,revision:1,canWrite:true,entries:[],directories:[],opportunityId:associated[1]};workspaces.set(workspaceId,row);return Response.json(row,{status:201});
      }
      const workspace=/^\/artifact-workspaces\/([^/?]+)(?:\/files\/([^/?]+))?(?:\?.*)?$/.exec(path);
      if(workspace){
        const row=workspaces.get(workspace[1]);if(!row)return Response.json({code:'not_found'},{status:404});
        await ports.request(`/objects/opportunities/records/${row.opportunityId}`);
        if(workspace[2]){const file=row.entries.find(file=>file.fileId===workspace[2]);return file?Response.json({file,content:file.content}):Response.json({code:'not_found'},{status:404});}
        if(options.method==='PATCH'){
          const key=`${row.workspaceId}:${body.operationId}`,receipt=workspaceReceipts.get(key);if(receipt)return Response.json(receipt);
          if(headers.get('if-match')!==`"${row.revision}"`)return Response.json({code:'workspace_revision_conflict'},{status:412});
          for(const change of body.changes){if(change.operation==='write'){const prior=row.entries.find(file=>file.fileId===change.fileId);if(prior)Object.assign(prior,change,{revision:`file-${row.revision+1}`});else row.entries.push({fileId:`file-${row.entries.length+1}`,path:change.path,kind:change.kind,revision:`file-${row.revision+1}`,resources:[],content:change.content});}}
          row.revision++;workspaceReceipts.set(key,structuredClone(row));
        }
        return Response.json(row);
      }
      // 明确的协议替身；真实模型语义由本机端到端验证，不由此证明。
      if(path==='/systemone')return Response.json({request_id:'fixture-decision',probability_kind:'estimated_uncalibrated',answers:{support:{type:'choice',choice:'supported',probabilities:{supported:1,changed:0,insufficient:0},confidence:1}}});
      return Response.json(await ports.request(path,options.method,body));
    } catch(error) {if(error.status)return Response.json({code:'fixture_failed'},{status:error.status});throw error;}
  };
  const globals=()=>{
    globalThis.ZHIKE_API_TOKEN='fixture-installation';globalThis.ZHIKE_CURRENT_USER_TOKEN='fixture-member';
    globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:p.db.member,displayName:p.db.member==='delivery'?'实施顾问（模拟）':'销售顾问（模拟）',primaryEmailAddress:null,avatarUrl:null};
    globalThis.ZHIKE_APP_KV={get:async key=>values.get(key) ?? null,set:async(key,value)=>{values.set(key,value);},delete:async key=>values.delete(key)};
  };
  return {...p,fetch,globals};
}
