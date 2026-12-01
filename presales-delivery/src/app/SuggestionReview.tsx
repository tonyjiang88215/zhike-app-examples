import type {CandidateChanges} from '../domain/types.js';
import type {DeliveryController} from './useDelivery.js';
import {Field} from './components.js';
import {Action} from './controls.js';
import {survey,resultLabels} from '../domain/business-pack.js';
export function SuggestionReview({c}:{c:DeliveryController}) {
  const candidate=c.candidate;if(!candidate?.changes)return null;
  const update=(key:keyof CandidateChanges,index:number,value:string|null)=>{
    const rows=candidate.changes?.[key] ?? [];
    c.setCandidate({...candidate,changes:{...candidate.changes,[key]:value===null?rows.filter((_,i)=>i!==index):rows.map((row,i)=>i===index?{...row,text:value}:row)}});
  };
  return <div className="suggestion-review">{(['requirements','answers','results'] as const).map(key=><section key={key}>
    {!!candidate.changes?.[key]?.length&&<h3>{key==='requirements'?'从资料整理的需求与边界':key==='answers'?'已有资料可以回答的调研问题':'从回执整理的实施结果'}</h3>}
    {candidate.changes?.[key]?.map((row,i)=>{
      const identity='id' in row?row.id:row.kind;
      const label=key==='requirements'?('included' in row&&row.included?'建议包含':'建议排除'):key==='answers'?survey.find(q=>q.id===identity)?.title:resultLabels[identity as keyof typeof resultLabels];
      const old=key==='answers'?c.data?.answers[identity]?.text:key==='requirements'?c.data?.requirements.find(r=>r.id===identity)?.text:c.data?.results[identity as keyof typeof resultLabels]?.text;
      return <div className="suggestion-item" key={`${key}-${identity}`}><div className="row"><strong>{label}</strong><Action className="link" disabled={c.busy} onClick={()=>update(key,i,null)}>不采用此项</Action></div>
        {old&&<p className="previous-value">原记录：{old}</p>}<Field label={`${label}（可修改）`} area value={row.text} onChange={v=>update(key,i,v)}/>
        <details><summary>查看原文依据 · {c.data?.sources.find(s=>s.id===row.sourceId)?.title}</summary><blockquote>{row.evidence}</blockquote></details>
        {key==='requirements'&&<p className="muted">采用后进入待确认范围，仍需依据客户反馈明确确认。</p>}
      </div>;
    })}
  </section>)}</div>;
}
