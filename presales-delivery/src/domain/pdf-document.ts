import {escapeHtml,inlineHtml,presentDocument,processSvg,reportBlockHtml} from './document-presentation.js';
import {reportPrintCss} from './report-print.js';
import type {Artifact,DeliveryCase} from './types.js';

/** 定稿文本与图表只做确定性呈现；不补写事实、承诺或改变原材料。 */
export function pdfDocument(state:Pick<DeliveryCase,'name'|'artifacts'|'sources'>,doc:Artifact) {
 const version=state.artifacts.filter(d=>d.kind===doc.kind).findIndex(d=>d.id===doc.id)+1;
 const parts=presentDocument(doc.content),sections:string[]=[];let open=false;
 const leadEnd=parts[0]?.block.kind==='heading'&&parts[0].block.level===1?parts.findIndex(p=>p.block.kind==='heading'&&p.block.level===2):0;
 const lead=leadEnd>0&&leadEnd<=5&&parts.slice(0,leadEnd).every(p=>p.block.kind==='heading'||p.block.kind==='paragraph')&&parts.slice(0,leadEnd).reduce((n,p)=>n+('text' in p.block?p.block.text.length:0),0)<=400?parts.slice(0,leadEnd):[];
 const frontMatter=lead.map(p=>`<p data-doc-role="caption">${inlineHtml((p.block as {text:string}).text)}</p>`).join('');
 for(const part of parts.slice(lead.length)){
  if(part.block.kind==='heading'&&part.block.level<=2){if(open)sections.push('</section>');sections.push(`<section class="${part.block.level===1?'report-lead':'report-section'}" id="${part.anchor}">`);open=true;}
  if(part.figure)sections.push(`<figure class="process-figure">${processSvg(part.figure)}<figcaption>流程概览 · 顺序沿用下表</figcaption></figure>`);
  sections.push(reportBlockHtml(part.block));
 }
 if(open)sections.push('</section>');
 const headings=parts.filter(p=>p.block.kind==='heading'&&p.block.level===2);
 const contents=headings.length>=3?`<nav class="report-contents" aria-label="章节导引"><p data-doc-role="caption">章节导引</p><ul>${headings.map(p=>`<li><a href="#${p.anchor}">${inlineHtml((p.block as {text:string}).text)}</a></li>`).join('')}</ul></nav>`:'';
 const sources=[...new Set(doc.sourceIds.map(key=>state.sources.find(source=>source.id===key)?.title??key))];
 const html=`<!doctype html><html lang="zh-CN" data-document-ready="true"><head><meta charset="utf-8"><title>${escapeHtml(doc.title)}</title><link rel="stylesheet" href="print.css"></head><body><header><h1>${escapeHtml(doc.title)}</h1><p class="document-meta">${escapeHtml(state.name)} · 材料第 ${version} 版 · ${escapeHtml(doc.createdAt.slice(0,10))}</p>${frontMatter?`<div class="report-front-matter">${frontMatter}</div>`:''}</header>${contents}<main>${sections.join('\n')}</main><footer><h2>资料依据</h2><ul>${sources.map(title=>`<li>${escapeHtml(title)}</li>`).join('')}</ul><p class="document-meta">本文件对应已保存的材料第 ${version} 版。后续修订另存版本，原件保留。</p></footer></body></html>`;
 return {version,files:{'index.html':html,'print.css':reportPrintCss},expectedTexts:[doc.title,`材料第 ${version} 版`]};
}
