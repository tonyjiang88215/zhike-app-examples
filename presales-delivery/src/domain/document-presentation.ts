import {documentBlocks,type DocumentBlock} from './document.js';

export type InlinePart={kind:'text'|'strong'|'em'|'code';text:string};
export function inlineParts(text:string):InlinePart[]{
 const parts:InlinePart[]=[];let start=0;
 for(const match of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|(?<!\*)\*([^*\n]+)\*(?!\*)/g)){
  const index=match.index!;if(index>start)parts.push({kind:'text',text:text.slice(start,index)});
  parts.push({kind:match[1]!==undefined?'code':match[2]!==undefined?'strong':'em',text:match[1]??match[2]??match[3]!});start=index+match[0].length;
 }
 if(start<text.length)parts.push({kind:'text',text:text.slice(start)});return parts;
}
export const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const inlineHtml=(text:string)=>inlineParts(text).map(p=>p.kind==='text'?escapeHtml(p.text):`<${p.kind}>${escapeHtml(p.text)}</${p.kind}>`).join('');
export interface ProcessFigure {title:string;steps:string[]}
export type ReportBlock=Exclude<DocumentBlock,{kind:'item'}>|{kind:'list';ordered:boolean;start:number;items:string[]};
export interface ReportPart {block:ReportBlock;anchor?:string;figure?:ProcessFigure}
/** 图形只转述已有流程表的行序和名称，不推断执行能力或新增关系。 */
export function presentDocument(content:string):ReportPart[]{
 const source=documentBlocks(content),parts:ReportPart[]=[];let heading='',section=0;
 for(let i=0;i<source.length;i++){
  const block=source[i]!;
  if(block.kind==='item'){
   const ordered=/^\d/.test(block.marker),items=[block.text],start=ordered?parseInt(block.marker,10):1;
   while(i+1<source.length){const next=source[i+1]!;if(next.kind!=='item'||/^\d/.test(next.marker)!==ordered||ordered&&parseInt(next.marker,10)!==start+items.length)break;items.push(next.text);i++;}
   parts.push({block:{kind:'list',ordered,start,items}});continue;
  }
  if(block.kind==='heading'){heading=block.text;parts.push({block,anchor:`section-${++section}`});continue;}
  const steps=block.kind==='table'?block.rows.slice(1).map(row=>row[0]??''):[];
  const figure=block.kind==='table'&&/流程/.test(heading)&&/^(环节|步骤)$/.test(block.rows[0]?.[0]??'')&&steps.length>=2&&steps.length<=6&&steps.every(s=>s.trim()&&Array.from(s).length<=28)?{title:heading,steps}:undefined;
  parts.push({block,...(figure?{figure}:{})});
 }
 return parts;
}
export function processLayout(figure:ProcessFigure){
 const width=840,gap=24,nodeWidth=(width-gap*(figure.steps.length-1))/figure.steps.length,lineLength=Math.max(4,Math.floor((nodeWidth-24)/16));
 const nodes=figure.steps.map((label,i)=>({x:i*(nodeWidth+gap),label,lines:Array.from(label).reduce<string[]>((lines,char,index)=>{const line=Math.floor(index/lineLength);lines[line]=(lines[line]??'')+char;return lines;},[]),order:i+1}));
 const nodeHeight=Math.max(88,...nodes.map(node=>node.lines.length*20+42)),middle=10+nodeHeight/2;
 return {width,height:nodeHeight+20,nodeWidth,nodeHeight,middle,nodes:nodes.map(node=>({...node,labelY:middle-(node.lines.length-1)*10+8}))};
}
export function processSvg(figure:ProcessFigure):string{
 const layout=processLayout(figure);
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeHtml(figure.title)}"><title>${escapeHtml(figure.title)}</title>${layout.nodes.map((node,i)=>`<g><rect x="${node.x}" y="10" width="${layout.nodeWidth}" height="${layout.nodeHeight}" rx="6" fill="var(--doc-surface)" stroke="var(--doc-border)"/><text x="${node.x+12}" y="30" font-size="12" fill="var(--doc-muted)">${node.order}</text><text x="${node.x+layout.nodeWidth/2}" y="${node.labelY}" text-anchor="middle" fill="var(--doc-text)" font-size="16">${node.lines.map((line,j)=>`<tspan x="${node.x+layout.nodeWidth/2}" dy="${j?20:0}">${escapeHtml(line)}</tspan>`).join('')}</text>${i<layout.nodes.length-1?`<path d="M${node.x+layout.nodeWidth+4} ${layout.middle}h16m-5-5 5 5-5 5" fill="none" stroke="var(--doc-primary)" stroke-width="1.5"/>`:''}</g>`).join('')}</svg>`;
}
export function reportBlockHtml(block:ReportBlock):string{
 if(block.kind==='heading')return `<h${Math.min(block.level+1,4)}>${inlineHtml(block.text)}</h${Math.min(block.level+1,4)}>`;
 if(block.kind==='table')return `<table><thead><tr>${block.rows[0]!.map(cell=>`<th>${inlineHtml(cell)}</th>`).join('')}</tr></thead><tbody>${block.rows.slice(1).map(row=>`<tr>${row.map(cell=>`<td>${inlineHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 if(block.kind==='quote')return `<blockquote>${inlineHtml(block.text).replace(/\n/g,'<br>')}</blockquote>`;
 if(block.kind==='code')return block.language==='mermaid'?`<pre class="mermaid">${escapeHtml(block.text)}</pre>`:`<pre><code>${escapeHtml(block.text)}</code></pre>`;
 if(block.kind==='list')return `<${block.ordered?'ol':'ul'}${block.ordered?` start="${block.start}"`:''}>${block.items.map(item=>`<li>${inlineHtml(item)}</li>`).join('')}</${block.ordered?'ol':'ul'}>`;
 return `<p>${inlineHtml(block.text)}</p>`;
}
