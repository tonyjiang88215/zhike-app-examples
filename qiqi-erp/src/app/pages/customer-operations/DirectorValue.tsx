import React, { useState } from 'react';
import { Button, Icon } from '../../native-ui.js';
import { evidenceEntries, valueState, type DirectorEntry, type DirectorScope, type EvidenceData } from '../../../shared/director-records.js';
const valueLabels = { standard: '成功标准', result: '客户成果', quality: '专业质量', experience: '服务体验', closing: '收尾与后续' } as const;
import { dateLabel } from './view-model.js';
export function ValueSummary({ entries, scope, compact = false }: { entries: DirectorEntry[]; scope: DirectorScope; compact?: boolean }) {
  const state = valueState(evidenceEntries(entries, scope).map(e => e.data));
  return <div className={`director-value-summary${compact ? ' compact' : ''}`}><div><h3>共同成功标准</h3><p>{state.standard?.text || '尚未记录双方确认的成功标准'}</p><small>{state.standard ? `${state.standard.who} · ${dateLabel(state.standard.date)} · ${state.standard.period}` : '先说明客户要取得什么，以及怎样共同核对。'}</small></div><div><h3>客户实际所得</h3><p>{state.result?.text || '尚无本项实际成果的核对记录'}</p><small>{state.result ? `${state.result.status === 'confirmed' ? '已记录客户认可' : '已记录观察，仍需核对'} · ${state.result.period}` : '节点完成、收入及标准认可不能代替实际成果。'}</small></div>{state.proposal && <div className="director-proposal"><h3>待讨论的结果提议</h3><p>{state.proposal.text}</p><small>独立保留，未替换共同标准。</small></div>}</div>;
}
export function EvidenceEntry({ entry }: { entry: DirectorEntry & { data: EvidenceData } }) {
  const d = entry.data;
  return <article className="director-evidence-entry"><header><span className={`director-pill ${d.status === 'confirmed' ? 'accent' : ''}`}>{d.status === 'confirmed' ? '已记录客户认可' : d.status === 'observed' ? '实际观察或反馈' : '待讨论草稿'}</span><span>{dateLabel(d.date)}</span></header><p>{d.text}</p>{d.period && <p className="director-meta">范围 / 期间：{d.period}</p>}{d.status !== 'draft' && <p className="director-meta">{d.who} · {d.evidence}</p>}<small>{entry.author} 记录 · {dateLabel(entry.savedAt)}</small></article>;
}
export function ValueLedger({ entries, scope, edit }: { entries: DirectorEntry[]; scope: DirectorScope; edit: (dimension: EvidenceData['dimension']) => void }) {
  const [dimension, setDimension] = useState<EvidenceData['dimension']>('standard');
  const records = evidenceEntries(entries, scope), selected = records.filter(r => r.data.dimension === dimension);
  return <section className="director-value-ledger"><ValueSummary entries={entries} scope={scope} /><nav className="director-evidence-tabs" aria-label="客户价值记录维度">{Object.entries(valueLabels).map(([key, label]) => <Button variant="ghost" key={key} className={dimension === key ? 'selected' : ''} onClick={() => setDimension(key as EvidenceData['dimension'])}>{label}<span>{records.filter(r => r.data.dimension === key).length || ''}</span></Button>)}</nav><div className="director-section-heading"><h2>{valueLabels[dimension]}</h2><Button variant="outline" onClick={() => edit(dimension)}><Icon name="plus" />补一项依据</Button></div><p className="director-meta">{dimension === 'quality' ? '核对交付物、缺陷、返工与遗留项；来源进度不等于质量合格。' : dimension === 'experience' ? '保留实际反馈、沟通负担与服务分歧；不自动推导满意度或信任评分。' : dimension === 'closing' ? '核对收尾、继续承担的义务及下一步价值；不自动结束项目。' : '明确适用范围、观察方法和依据，保留待讨论内容与已发生确认的区别。'}</p>{selected.length ? selected.map(e => <EvidenceEntry key={e.id} entry={e} />) : <div className="director-empty-inline"><p>本项尚未留下此类记录。</p><p>可先记待讨论内容，再补充已经发生的观察或客户认可。</p></div>}</section>;
}
