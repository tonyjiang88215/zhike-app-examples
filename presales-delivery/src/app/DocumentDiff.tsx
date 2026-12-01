import {documentSectionDiff} from '../domain/document-review.js';
import {DocumentReader} from './DocumentReader.js';
import {Action} from './controls.js';
export function DocumentDiff({before,after,onRework}:{before:string;after:string;onRework?:(excerpt:string)=>Promise<void>}) {
  const review=documentSectionDiff(before,after);
  if(!review.changed.length)return <p className="document-note">正文与已保存版本一致，无需重复核对。</p>;
  return <div className="document-diff" aria-label="本次正文差异"><p className="muted review-summary">{review.changed.length} 处修订 · {review.unchanged.length} 个章节沿用</p>
    {review.changed.map(change=><section className="diff-added" key={change.key}><h3>{change.label} <small>{!change.after?'已移除':!change.before?'新增':'已修订'}</small></h3>
      {change.before&&<details><summary>{change.after?'对照修改前':'查看移除内容'}</summary><DocumentReader content={change.before.content}/></details>}
      {change.after&&<DocumentReader content={change.after.body}/>}
      {onRework&&change.after&&<Action className="link" onClick={()=>onRework(change.after!.content.slice(0,800))}>让 AI 调整这处</Action>}
    </section>)}
    {!!review.unchanged.length&&<details className="review-unchanged"><summary>查看沿用的 {review.unchanged.length} 个章节</summary>{review.unchanged.map(change=><DocumentReader key={change.key} content={change.after!.content}/>)}</details>}
  </div>;
}
