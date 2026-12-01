import type {PreflightReview} from '../domain/preflight.js';
import {documentLabels} from '../domain/business-pack.js';
import type {Source} from '../domain/types.js';
const labels={facts:'事实依据',commitments:'范围与承诺',completion:'完成与验收',consistency:'跨文书口径'};
export function PreflightSummary({review,changed,sources}:{review:PreflightReview;changed:boolean;sources:Source[]}) {
  const updated=review.impacts.filter(i=>i.status==='updated'),unchanged=review.impacts.filter(i=>i.status==='unchanged');
  return <details className="preflight-summary"><summary>变化与关联影响 · {review.corrections.length?`AI 先修正了 ${review.corrections.length} 处表述`:'AI 已完成送审前复核'}</summary>
    {changed&&<p className="document-note">你已调整草稿，以下记录对应 AI 送审时的版本。</p>}
    {review.corrections.map((c,i)=><div key={i}><h3>{documentLabels[c.kind]}：{c.reason}</h3><p className="muted">原文：{c.before}</p><p>{c.after?`调整为：${c.after}`:'已删除该表述，不新增待办。'}</p></div>)}
    {!!review.impacts.length&&<><h3>关联材料</h3>{!!updated.length&&<ul>{updated.map(i=><li key={i.kind}><strong>{documentLabels[i.kind]} · 本轮已修订</strong>：{i.note}</li>)}</ul>}{!!unchanged.length&&<p>全文沿用：{unchanged.map(i=>documentLabels[i.kind]).join('、')}。</p>}{review.impacts.some(i=>i.status==='historical')&&<p className="muted">保持历史版本：{review.impacts.filter(i=>i.status==='historical').map(i=>documentLabels[i.kind]).join('、')}。</p>}<p className="muted">本轮修订 {updated.length} 份，逐字沿用 {unchanged.length} 份；冻结成交包保持原版本。</p></>}
    <details><summary>查看本轮核对依据</summary>{review.checks.map(c=><div key={c.topic}><h3>{labels[c.topic]}</h3><p>{c.note}</p>{c.evidence.map((e,i)=><p key={i} className="muted">《{sources.find(s=>s.id===e.sourceId)?.title??'业务资料'}》：{e.quote}</p>)}</div>)}<p className="muted">这是 AI 本轮核对记录，仍可能存在理解偏差。</p></details>
  </details>;
}
