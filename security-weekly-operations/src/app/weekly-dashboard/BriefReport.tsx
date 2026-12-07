import { NativeDOM } from '@77-zhike/app-sdk/ui';
import type { WeeklyBrief } from '../../shared/brief.js';
import styles from './brief.css?inline';

export function BriefReport({report}:{report:WeeklyBrief}){
  return <NativeDOM label={report.title} styles={styles}><article className="weekly-brief">
    <header className="brief-header"><p className="brief-eyebrow">周经营驾驶舱 · 经营简报</p><h1>{report.title}</h1>
      <p>{report.scope} · 所选周 {report.week==='current'?'2026.11.09—11.15':'2026.11.02—11.08'}{report.project?` · ${report.project}`:''}</p>
      <p className="brief-caption">历史快照。各项数据日期分别列出；重点明细为节选，完整数据仍可在看板查看。</p>
    </header>
    <div className="brief-highlights">{report.sections.map((s,i)=><div key={s.topic}><span>0{i+1} / {s.title}</span><strong>{s.headline}</strong><small>{s.period}</small></div>)}</div>
    {report.sections.map((s,i)=><section className="brief-section" key={s.topic}>
      <div className="brief-section-heading"><span className="brief-index">0{i+1}</span><div><h2>{s.title}</h2><p>{s.source} · {s.period}</p></div></div>
      <h3>{s.headline}</h3><p>{s.summary}</p>
      {!!s.metrics.length&&<div className="brief-metrics">{s.metrics.map(m=><div key={m.label}><span>{m.label}</span><strong>{m.value}</strong></div>)}</div>}
      {!!s.bars.length&&<figure className="brief-chart"><figcaption>{s.topic==='staffing'?'已知配置差额较大的项目':s.topic==='certificates'?'持证记录分布':'超龄人数较集中的项目'}<span>单位：{s.bars[0]?.unit}</span></figcaption>
        {s.bars.map(b=><div className="brief-bar" key={b.label}><span>{b.label}</span><div className="brief-track"><div style={{width:`${Math.max(0,b.value/Math.max(1,...s.bars.map(x=>x.value))*100)}%`}}/></div><strong>{b.value}{b.unit}</strong></div>)}
      </figure>}
      {!!s.rows.length&&<><p className="brief-selection">{s.selection}</p><p className="brief-mobile-hint">左右滑动查看完整表格</p>
        <div className="brief-table-scroll" tabIndex={0} role="region" aria-label={`${s.title}重点项目明细`}><table><thead><tr>{s.columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{s.rows.map((r,ri)=><tr key={ri}>{r.map((c,ci)=><td className={ci>0?'brief-cell':''} key={ci}>{c}</td>)}</tr>)}</tbody></table></div></>}
      <div className="brief-check"><strong>下一步核查</strong><p>{s.check}</p></div><p className="brief-boundary">判断边界：{s.boundary}</p>
    </section>)}
    {!!report.questions.length&&<section className="brief-section brief-questions"><h2>会上可以继续问</h2><p className="brief-caption">AI 从本次资料中选出核查对象；以下问题用于补齐依据，原因仍待核实。</p><ol>{report.questions.map((q,i)=><li key={i}>{q.project&&<strong>{q.project}： </strong>}{q.question}</li>)}</ol></section>}
    <footer>资料来自看板中注明日期的历史快照，仅反映上述范围，不代表实时状态。</footer>
  </article></NativeDOM>;
}
