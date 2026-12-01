import {build} from 'esbuild';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
import {buildFixture} from '../tests/helpers/bundle.mjs';
import {httpPlatform} from '../tests/helpers/http-platform.mjs';
import {businessContextFixture} from '../tests/helpers/business-context.mjs';
import {customerHttp} from '../tests/helpers/customer-http.mjs';
import {compilePreviewStyles} from './preview-styles.mjs';
const newInteraction=process.argv.includes('--new-interaction'),presalesPreview=newInteraction||process.argv.includes('--presales');
const sourceReuse=process.argv.includes('--source-reuse'),sourcesPreview=process.argv.includes('--sources'),pdfPreview=process.argv.includes('--pdf'),documentEditorPreview=process.argv.includes('--document-editor'),port=newInteraction?8827:presalesPreview?8808:sourceReuse?8804:sourcesPreview?8802:pdfPreview?8795:documentEditorPreview?8787:8786;
const output=resolve(newInteraction?'.preview-new-interaction':presalesPreview?'.preview-presales':sourceReuse?'.preview-source-reuse':sourcesPreview?'.preview-sources':pdfPreview?'.preview-pdf':documentEditorPreview?'.preview-document-edit':'.preview'),mock=sourceReuse||presalesPreview?customerHttp():httpPlatform(),networkFetch=globalThis.fetch,sources=sourcesPreview?businessContextFixture():null;
const pdfBase=process.env.PRESALES_PDF_LOCAL_BASE;
if(pdfPreview&&(!pdfBase||new URL(pdfBase).hostname!=='127.0.0.1'))throw new Error('PDF预览只允许显式配置127.0.0.1本地文档服务');
mock.globals();globalThis.fetch=async(input,options={})=>{
  const url=new URL(input);
  if(sources&&url.origin==='https://api-clm.77hub.com'){
    const path=url.pathname.replace(/^\/v1/,'')+url.search;
    if(path.startsWith('/objects/')&&!path.includes('/files')&&!path.endsWith('/search')||path.startsWith('/notes/')||path.startsWith('/activities/')){
      if(new Headers(options.headers).get('authorization')!=='Bearer fixture-member')return Response.json({code:'forbidden'},{status:403});
      try{return Response.json(await sources.request(path,options.method,typeof options.body==='string'?JSON.parse(options.body):options.body));}
      catch(error){if(error.status)return Response.json({code:'fixture_failed'},{status:error.status});throw error;}
    }
  }
  if(pdfPreview&&url.origin==='https://api-clm.77hub.com'&&url.pathname.startsWith('/v1/document')){
    const headers=new Headers(options.headers);headers.set('authorization',`Bearer document-fixture-only-${mock.db.member}`);
    return networkFetch(pdfBase+'/api/open/v1'+url.pathname.slice(3),{...options,headers});
  }
  return mock.fetch(input,options);
};
const fixture=await buildFixture();await mkdir(output,{recursive:true});
try {
  await writeFile(resolve(output,'client.mjs'),fixture.bundle.artifacts.find(x=>x.kind==='client').bytes);
  const options={bundle:true,format:'esm',platform:'browser',nodePaths:[resolve('node_modules')],define:{'process.env.NODE_ENV':'"production"'},minify:true,loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl'}};
  await build({...options,entryPoints:['scripts/preview-worker.js'],outfile:resolve(output,'worker.js'),alias:{'delivery-client':resolve(output,'client.mjs')},define:{...options.define,'__PRESALES_PREVIEW__':JSON.stringify(presalesPreview)}});
  await build({...options,entryPoints:['scripts/preview-host.tsx'],outfile:resolve(output,'host.js'),jsx:'automatic',jsxImportSource:'react',tsconfigRaw:{compilerOptions:{jsx:'react-jsx',jsxImportSource:'react'}},alias:{react:resolve('node_modules/react'),'react-dom':resolve('node_modules/react-dom'),'@zhike/integration-app-runtime-reference/client-ui':resolve('../../integration-app-runtime/src/client-ui/index.js')}});
  await compilePreviewStyles(output);
  await cp('../../front/packages/theme/themes/savior.css',resolve(output,'theme.css'));
  await writeFile(resolve(output,'index.html'),'<!doctype html><html lang="zh-CN" data-theme="savior"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>顾问工作台 App · 本地交互预览</title><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/host.css"><style>body{margin:0;background:var(--background);color:var(--foreground);font:14px/1.6 var(--font-sans)}.preview-bar{display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid var(--border);background:var(--muted);padding:12px 30px}.preview-split{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:8px;height:calc(100vh - 210px)}.preview-split>div{min-width:0;overflow:auto}.preview-split>div:last-child{min-height:500px}@media(max-width:1000px){.preview-split{grid-template-columns:minmax(0,1fr);height:auto}.preview-split>div:last-child{height:70vh}}.preview-bar span{display:block;color:var(--muted-foreground);font-size:12px}.preview-bar select{font:inherit;padding:5px 8px;margin-left:8px;color:var(--foreground);background:var(--background);border:1px solid var(--border);border-radius:var(--radius)}@media(max-width:600px){.preview-bar{padding:12px 16px;align-items:flex-start;flex-direction:column;gap:8px}}</style></head><body><div id="preview"></div><script type="module" src="/host.js"></script></body></html>');
  const css=await readFile(resolve(output,'host.css'),'utf8'),page=resolve(output,'index.html');
  if(css.includes('@apply')||!css.includes('--revision-background'))throw new Error('文档编辑器预览样式未完整编译。');
  await writeFile(page,(await readFile(page,'utf8')).replace('width=device-width,initial-scale=1','width=device-width,initial-scale=1,interactive-widget=resizes-content'));
} finally {await fixture.dispose();}
if(process.argv.includes('--build-only'))process.exit(0);
let queue=Promise.resolve();
const members=new Map([['/',['index.html','text/html']],['/theme.css',['theme.css','text/css']],['/host.js',['host.js','text/javascript']],['/host.css',['host.css','text/css']],['/worker.js',['worker.js','text/javascript']]]);
const server=createServer(async(request,response)=>{
  const path=request.url?.split('?')[0];
  if(pdfPreview&&path?.startsWith('/pdf/')){
    try{
      const url=new URL(request.url,'http://127.0.0.1'),reference=path.slice(5),actor=url.searchParams.get('actor')==='delivery'?'delivery':'sales';
      if(!/^[A-Za-z0-9_-]{1,80}$/.test(reference))throw new Error('无效文档引用');
      const headers={authorization:`Bearer document-fixture-only-${actor}`},base=pdfBase+'/api/open/v1/document-jobs/'+reference;
      const jobResponse=await networkFetch(base,{headers});if(!jobResponse.ok)throw new Error('文档不可读');const job=await jobResponse.json();
      if(job.status!=='succeeded'||job.output?.documentRef!==reference)throw new Error('文档尚未完成');
      const file=await networkFetch(base+'/content',{headers});if(!file.ok)throw new Error('文件不可读');
      response.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store','content-disposition':`${url.searchParams.get('download')==='1'?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(job.output.fileName)}`});response.end(Buffer.from(await file.arrayBuffer()));
    }catch{response.writeHead(403);response.end('本地模拟文件不可读');}return;
  }
  if(path==='/rpc'&&request.method==='POST') {
    try {
      const chunks=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>256*1024)throw new Error('请求过长');chunks.push(chunk);}
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(input.entryKey!=='server/functions/delivery'||!['sales','delivery'].includes(input.actor))throw new Error('预览调用无效');
      const result=queue.then(async()=>{mock.db.member=input.actor;mock.globals();return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:input.entryKey,args:input.args});});queue=result.catch(()=>{});
      response.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});response.end(JSON.stringify(await result));
    }catch(error){response.writeHead(400,{'content-type':'application/json'});response.end(JSON.stringify({error:error instanceof Error?error.message:'预览服务未完成'}));}return;
  }
  const font=/^\/assets\/[\w.-]+\.(woff2?|ttf)$/.test(path??'')?[path.slice(1),path.endsWith('.ttf')?'font/ttf':path.endsWith('.woff2')?'font/woff2':'font/woff']:null;
  const member=members.get(path)??font;if(!member){response.writeHead(404);response.end('Not found');return;}
  try{const content=await readFile(resolve(output,member[0]));response.writeHead(200,{'content-type':`${member[1]}; charset=utf-8`,'cache-control':'no-store'});response.end(content);}
  catch{response.writeHead(500);response.end('Preview unavailable');}
});
server.listen(port,'127.0.0.1',()=>console.log(`顾问工作台预览：http://127.0.0.1:${port}/ · 真实 Bundle + Guest + NativeDOMAdapter；数据在模拟服务进程中保存，重启重置，不触及 CRM。`));
