import {Fragment,useId} from 'react';
import {DocumentEditor} from '@77-zhike/app-sdk/ui';
import {inlineParts,presentDocument,processLayout,type ProcessFigure} from '../domain/document-presentation.js';
function Inline({text}:{text:string}){
 return <>{inlineParts(text).map((part,i)=>part.kind==='strong'?<strong key={i}>{part.text}</strong>:part.kind==='em'?<em key={i}>{part.text}</em>:part.kind==='code'?<code key={i}>{part.text}</code>:<Fragment key={i}>{part.text}</Fragment>)}</>;
}
function ProcessDiagram({figure}:{figure:ProcessFigure}){
 const {width,height,nodeWidth,nodeHeight,middle,nodes}=processLayout(figure);
 return <figure className="process-figure"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={figure.title}><title>{figure.title}</title>{nodes.map((node,i)=><g key={i}>
  <rect x={node.x} y={10} width={nodeWidth} height={nodeHeight} rx={6} className="process-step"/>
  <text x={node.x+12} y={30} fontSize={12} className="process-order">{node.order}</text>
  <text x={node.x+nodeWidth/2} y={node.labelY} textAnchor="middle" fontSize={16} className="process-label">{node.lines.map((line,j)=><tspan key={j} x={node.x+nodeWidth/2} dy={j?20:0}>{line}</tspan>)}</text>
  {i<nodes.length-1&&<path d={`M${node.x+nodeWidth+4} ${middle}h16m-5-5 5 5-5 5`} fill="none" strokeWidth={1.5} className="process-arrow"/>}
 </g>)}</svg><figcaption>流程概览 · 顺序沿用下表</figcaption></figure>;
}
export function DocumentReader({content,report=false}:{content:string;report?:boolean}){
 const readerId=useId().replace(/[^a-zA-Z0-9_-]/g,'_');
 const parts=presentDocument(content),headings=parts.filter(p=>p.block.kind==='heading'&&p.block.level===2);
 return <article className={`document-reader${report?' report-reader':''}`}>
  {report&&headings.length>=3&&<aside className="report-contents" aria-label="章节导引"><strong>章节导引</strong><ul>{headings.map(p=><li key={p.anchor}><span><Inline text={(p.block as {text:string}).text}/></span></li>)}</ul></aside>}
  {parts.map(({block:b,anchor,figure},i)=><Fragment key={i}>
   {report&&figure&&<ProcessDiagram figure={figure}/>}
   {b.kind==='heading'?b.level===1?<h2 id={anchor} className="document-lead-title"><Inline text={b.text}/></h2>:b.level===2?<h2 id={anchor}><Inline text={b.text}/></h2>:<h3 id={anchor}><Inline text={b.text}/></h3>:b.kind==='table'?<div className="document-table"><table><thead><tr>{b.rows[0]!.map((cell,j)=><th key={j}><Inline text={cell}/></th>)}</tr></thead><tbody>{b.rows.slice(1).map((row,k)=><tr key={k}>{row.map((cell,j)=><td key={j}><Inline text={cell}/></td>)}</tr>)}</tbody></table></div>:b.kind==='quote'?<blockquote><Inline text={b.text}/></blockquote>:b.kind==='list'?b.ordered?<ol>{b.items.map((text,j)=><li key={j} value={b.start+j}><Inline text={text}/></li>)}</ol>:<ul>{b.items.map((text,j)=><li key={j}><Inline text={text}/></li>)}</ul>:b.kind==='code'?b.language==='mermaid'?<DocumentEditor documentId={`${readerId}-diagram-${i}`} label="Mermaid 图表" value={`\`\`\`mermaid\n${b.text}\n\`\`\``} disabled onChange={()=>{}}/>:<pre><code>{b.text}</code></pre>:<p><Inline text={b.text}/></p>}
  </Fragment>)}
 </article>;
}
