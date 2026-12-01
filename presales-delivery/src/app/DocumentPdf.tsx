import {useEffect,useRef,useState} from 'react';
import {openPdfDocument} from '@77-zhike/app-sdk/client';
import {Action} from './controls.js';
import {call,message} from './api.js';
import type {PdfView} from '../server/document-pdf.js';

export function DocumentPdf({opportunityId,artifactId,unsaved,autoCreate=false}:{opportunityId:string;artifactId:string;unsaved:boolean;autoCreate?:boolean}){
 const [view,setView]=useState<PdfView|null>(null),[busy,setBusy]=useState(false),[fault,setFault]=useState(''),[notice,setNotice]=useState('');
 const active=useRef(true),operation=useRef<string|null>(null),input={opportunityId,artifactId};
 const automatic=useRef(false),[poll,setPoll]=useState(0);
 const pending=view?.job.status==='queued'||view?.job.status==='running';
 const ready=view?.job.status==='succeeded'&&!view.expired&&!!view.pdfHash;
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined;
  async function refresh(){try{const next=await call<PdfView|null>('pdf-status',{opportunityId,artifactId});if(cancelled)return;setView(next);setFault('');if(next&&(next.job.status==='queued'||next.job.status==='running'))timer=setTimeout(()=>setPoll(value=>value+1),2000);}catch(error){if(!cancelled)setFault(message(error));}}
  void refresh();return()=>{cancelled=true;clearTimeout(timer);};
 },[opportunityId,artifactId,pending,poll]);
 async function perform(work:()=>Promise<void>){setBusy(true);setFault('');setNotice('');try{await work();}catch(error){if(active.current)setFault(message(error));}finally{if(active.current)setBusy(false);}}
 async function create(){
  const current=await call<PdfView|null>('pdf-status',input);
  // 读到确定的 Job 即已恢复旧意图；后续终态重试使用新操作号，未知回执仍沿用原号。
  if(current)operation.current=null;
  if(current&&!current.expired&&['queued','running','succeeded'].includes(current.job.status)){if(active.current)setView(current);return;}
  const operationId=operation.current??crypto.randomUUID();operation.current=operationId;
  const next=await call<PdfView>('pdf-create',{...input,operationId});if(active.current)setView(next);operation.current=null;
 }
 useEffect(()=>{if(autoCreate&&!unsaved&&!automatic.current){automatic.current=true;void perform(create);}},[autoCreate,unsaved]);
 async function open(action:'open'|'download'){
  const current=await call<PdfView|null>('pdf-status',input);if(active.current)setView(current);
  if(!current?.pdfHash||current.job.status!=='succeeded'||current.expired)throw new Error('文件尚未就绪或已过期，请重新生成。');
  const result=await openPdfDocument({documentRef:current.job.output!.documentRef,action});
  if(active.current)setNotice(result.status==='cancelled'?'已取消。':result.status==='started'?'浏览器已开始下载。':'已打开 PDF。');
 }
 return <div className="document-pdf"><div className="actions">
  <Action disabled={busy||pending||unsaved||ready} onClick={()=>perform(create)}>{pending?'PDF 生成中…':ready?'PDF 已生成':view?'重新生成 PDF':'生成 PDF'}</Action>
  {ready&&<><Action disabled={busy} onClick={()=>perform(()=>open('open'))}>预览 PDF</Action><Action disabled={busy} onClick={()=>perform(()=>open('download'))}>下载 PDF</Action></>}
  <Action hidden={!pending&&!fault} disabled={busy} onClick={()=>perform(async()=>{const next=await call<PdfView|null>('pdf-status',input);if(active.current)setView(next);})}>刷新进度</Action>
 </div>
 {(view||autoCreate&&busy)&&<p className="muted" role="status">{view?.expired?'文件已过期，可从原稿重新生成。':view?.job.status==='failed'?'PDF 生成未完成，原稿保持不变。':view?.job.status==='cancelled'?'PDF 生成已取消。':ready?`第 ${view!.materialVersion} 版 · ${view!.job.output!.pageCount} 页 · PDF 已核对同稿`:'正在为已保存版本排版与检查，您可以继续编辑。'}</p>}
 {unsaved&&<p className="muted">当前修改尚未保存。请另存修订版后生成新 PDF，已有文件仍对应原保存稿。</p>}
 {fault&&<p role="alert">{fault}</p>}{notice&&<p className="muted" role="status">{notice}</p>}
 </div>;
}
