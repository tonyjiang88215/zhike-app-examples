const clone=v=>structuredClone(v);
export function platform() {
  const db={setting:{value:null,revision:0},extraSettings:new Map(),files:new Map(),records:new Map([['opp-1','项目经营一期（模拟）'],['opp-2','二期（模拟）']]),denied:new Set(),uploads:0,failUpload:false,lostResponse:false,member:'sales'};
  const fault=(status,message)=>Object.assign(new Error(message),{status});
  function ports(member) { return {
    memberId:()=>member ?? db.member,now:()=> '2026-10-25T08:00:00.000Z',
    getSetting:async(key='delivery-heads-v1')=>clone(key==='delivery-heads-v1'?db.setting:db.extraSettings.get(key)??{value:null,revision:0}),
    setSetting:async(key,value,revision)=>{
      if(key!=='delivery-heads-v1') {const old=db.extraSettings.get(key)??{value:null,revision:0};if(old.revision!==revision)throw fault(412,'条件更新冲突');const next={value:clone(value),revision:revision+1};db.extraSettings.set(key,next);return clone(next);}
      if(db.setting.revision!==revision) throw fault(412,'条件更新冲突');
      db.setting={value:clone(value),revision:revision+1};
      if(db.lostResponse) {db.lostResponse=false;throw fault(502,'保存后响应丢失');} return clone(db.setting);
    },
    request:async(path,method='GET',body)=>{
      if(/\/files\?/.test(path)&&method==='GET'){const recordId=path.split('/')[4];if(db.denied.has(recordId))throw fault(403,'无读取权限');return {items:[...db.files.values()].filter(file=>file.metadata.recordId===recordId).map(file=>file.metadata),nextCursor:null,total:db.files.size};}
      if(path.startsWith('/objects/accounts/records/')&&path.includes('/files'))throw fault(404,'不可用');
      if(path.startsWith('/input-material-preparations?')&&method==='GET')return {items:[]};
      if(path.startsWith('/members/')) return {id:path.split('/').at(-1),status:'active'};
      if(path.startsWith('/members?')) return {items:[{id:'sales',displayName:'销售顾问（模拟）',status:'active'},{id:'delivery',displayName:'实施顾问（模拟）',status:'active'}],nextCursor:null};
      if(path.endsWith('/search')) return {items:[...db.records].map(([recordId,displayLabel])=>({objectSlug:'opportunities',recordId,displayLabel}))};
      const match=path.match(/^\/objects\/opportunities\/records\/([\w-]+)(?:\/files(?:\/([\w-]+))?)?$/);
      if(!match) throw new Error(`未覆盖的公开端点 ${path}`);
      const [,recordId,fileId]=match;
      if(db.denied.has(recordId) || !db.records.has(recordId)) throw fault(403,'无当前成员读取权限');
      if(path.includes('/files') && method==='POST') {
        if(db.failUpload) throw fault(503,'附件上传失败');
        const file=body.get('file'),raw=await file.text(),fileId=`file-${++db.uploads}`;
        const metadata={fileId,objectSlug:'opportunities',recordId,name:file.name,mimeType:file.type,sizeBytes:new TextEncoder().encode(raw).length};
        db.files.set(fileId,{metadata,raw});return clone(metadata);
      }
      if(fileId){const file=db.files.get(fileId);if(!file || file.metadata.recordId!==recordId) throw fault(404,'附件不存在');return clone(file.metadata);}
      return {objectSlug:'opportunities',recordId,displayLabel:db.records.get(recordId)};
    },
    download:async(path)=>{
      const parts=path.split('/'),recordId=parts[4],fileId=parts[6];
      if(db.denied.has(recordId)) throw fault(403,'附件无权限');
      const file=db.files.get(fileId);if(!file || file.metadata.recordId!==recordId) throw fault(404,'附件不存在');return file.raw;
    },
  }; }
  return {db,ports};
}
