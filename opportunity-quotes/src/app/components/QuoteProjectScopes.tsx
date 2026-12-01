import type { FieldArrayHandle } from '@77-zhike/app-sdk/forms';
import { useCallback } from 'react';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteForm, QuoteValues } from '../quoteForm.js';

type ProjectRow = FieldArrayHandle<QuoteValues['projectItems'][number]>['rows'][number];
function ProjectScopeRow({ form, row, line, open, select, disabled }: { form: QuoteForm; row: ProjectRow; line: QuoteInput['lines'][number]; open: boolean; select(id: string): void; disabled: boolean }) {
  // 金额和暂存状态刷新时保留已显示入口的回调身份，快速点击仍能展开正确成果。
  const toggle = useCallback(() => select(open ? '' : line.id), [open, line.id, select]);
  return <div className="project-definition"><button type="button" aria-label={`编辑 第${row.index + 1}项 ${line.name}成果`} aria-expanded={open} disabled={disabled} onClick={toggle}><strong>{line.name}</strong><span>{row.value.basis === 'fixed' ? '成果固定价' : row.value.basis === 'effort' ? '人天估算' : '按数量计价'} · {row.value.outcome && row.value.acceptance ? '已填写' : '待完善'} {open ? '−' : '+'}</span></button>{open && <div className="project-line-scope"><form.Select name={`projectItems[${row.index}].basis`} disabled={disabled} /><form.TextArea name={`projectItems[${row.index}].outcome`} resizable disabled={disabled} /><form.TextArea name={`projectItems[${row.index}].acceptance`} resizable disabled={disabled} /></div>}</div>;
}

export function QuoteProjectScopes({ form, projects, input, active, select, disabled, onlyActive = false }: { form: QuoteForm; projects: FieldArrayHandle<QuoteValues['projectItems'][number]>; input: QuoteInput; active: string; select(id: string): void; disabled: boolean; onlyActive?: boolean }) {
  if (onlyActive && !active) return null;
  if (onlyActive) {
    const row = projects.rows.find(item => item.value.lineId === active);
    if (!row) return null;
    return <section className="entry-project-detail"><h3>交付成果与验收</h3><p>本项价格对应的成果与验收依据。</p><form.Select name={`projectItems[${row.index}].basis`} disabled={disabled || projects.pending} /><form.TextArea name={`projectItems[${row.index}].outcome`} resizable disabled={disabled || projects.pending} /><form.TextArea name={`projectItems[${row.index}].acceptance`} resizable disabled={disabled || projects.pending} /></section>;
  }
  return <section className="project-definitions"><h3>交付成果与验收</h3><p>价格对应的成果逐项确认；人天估算不代表自然日工期。</p>{projects.rows.map(row => {
    const line = input.lines.find(line => line.id === row.value.lineId);
    if (!line || onlyActive && line.id !== active) return null;
    const open = active === line.id;
    return <ProjectScopeRow key={row.key} form={form} row={row} line={line} open={open} select={select} disabled={disabled || projects.pending} />;
  })}</section>;
}
