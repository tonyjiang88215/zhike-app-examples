import assert from 'node:assert/strict';
import test from 'node:test';
import {createQiqiClient} from '@77-zhike/qiqi-openapi';
const base={apiOrigin:'https://erp.example.test',identityUrl:'https://idps.example.test/userinfo',getAccessToken:()=> 'test-token'};
test('官方报表接口使用 params 信封，解析 data 字符串，保留字段索引与金额',async()=>{
 const payload={id:'report1',outputType:'json',queryObject:{criteria:{operator:'and',values:[{operator:'eq',fieldName:'project',values:['p1']}]}}};
 const data={data:{title:'项目利润',dataIndexes:{projectCode:0,grossProfit:1},datas:[['XM001','-18606.97']]}};
 const c=createQiqiClient({...base,fetchImpl:async(url,options)=>{
  assert.equal(url,'https://erp.example.test/v2/reportdefinition');assert.equal(options.method,'POST');
  assert.deepEqual(JSON.parse(options.body),{params:JSON.stringify(payload)});
  assert.equal(options.redirect,'manual');assert.equal(options.headers.Authorization,'Bearer test-token');
  return Response.json({data:JSON.stringify(data)});
 }});
 assert.deepEqual(await c.request('/v2/reportdefinition',payload),data);
});
test('报表权限错误和畸形响应失败，不返回零利润',async()=>{
 for(const response of [{error:'对象不允许访问'},{data:'bad json'},{json:'{"data":{}}'}]){
  const c=createQiqiClient({...base,fetchImpl:async()=>Response.json(response)});
  await assert.rejects(c.request('/v2/reportdefinition',{id:'report1',outputType:'json'}));
 }
});
test('既有 list 信封保持不变，不将报表约定施加到业务对象接口',async()=>{
 const c=createQiqiClient({...base,fetchImpl:async(_url,options)=>{
  assert.deepEqual(JSON.parse(options.body),{json:'{"objectType":"Project"}'});
  return Response.json({json:'{"data":{"list":[]}}'});
 }});
 assert.deepEqual(await c.request('/v2/list',{objectType:'Project'}),{data:{list:[]}});
});
test('官方 Excel 输出只返回 HTTPS 下载地址，不复用 OAuth 凭据到下载请求',async()=>{
 const c=createQiqiClient({...base,fetchImpl:async()=>Response.json({data:JSON.stringify('https://erp.example.test/exports/report.xlsx')})});
 assert.equal(await c.request('/v2/reportdefinition',{id:'r1',outputType:'excel'}),'https://erp.example.test/exports/report.xlsx');
});
