import { createCurrentUserErp } from '../erp-api.js';
import { financialId, financialRow } from '../customer-financial-data.js';
import { forwardDate } from '../customer-forward.js';
import { amount, owned, reader, rootProject, source, text, type ProjectRead } from './read.js';
import { readProjectFinance } from './finance.js';
import type { ProjectSource, ProjectWorkbench } from '../../shared/project-workbench.js';
import type { AssistantSource } from '../../shared/project-assistant.js';
import type { ProjectResearchSummary } from '../../shared/project-research.js';

export const researchSections = ['overview', 'changes', 'timesheets', 'finance'] as const;
export type ResearchSection = typeof researchSections[number];
const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
const active = (prefix = '') => `${prefix}billStatus in :activeStatuses`;
const currency = { fieldName: 'currency', fields: ['code'] };
const parent = (fieldName: string) => ({ fieldName, fields: ['id', 'code', 'billStatus', 'businessDate', currency] });
const valid = (row: Record<string, unknown>) => { financialId(row.id); if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(row.billStatus))) throw new Error('project_research_document_invalid'); };
const optionalId = (value: unknown) => value == null || value === '' ? null : financialId(value);
const numeric = (value: unknown) => amount(value) ?? '未提供';
const sourceText = (id: string, label: string, body: string): AssistantSource => ({ id, label, text: body.length > 1200 ? `${body.slice(0, 1180)}…（仅节选）` : body });
const moneyLabels: Record<string, string> = { contract: '合同含税金额', income: '收入确认（无税）', receipt: '登记回款', labor: '生效工时成本', reimburse: '报销', corporate: '对公报销', payable: '应付（无税）', allocation: '分摊（无税）', budget: '人工预算（分版本）' };
function currencyCode(value: unknown) {
  const code = text(financialRow(value).code, 10).toUpperCase().replace(/^RMB$/, 'CNY');
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('project_currency_missing'); return code;
}
function children(row: Record<string, unknown>, field: string) {
  const list = row[field], count = row[`${field}Count`];
  if (!Array.isArray(list) || !Number.isSafeInteger(count) || count !== list.length || list.length > 1000) throw new Error('project_children_incomplete');
  const ids = new Set<string>();
  return list.map(raw => { const item = financialRow(raw), id = financialId(item.id); if (ids.has(id)) throw new Error('project_duplicate'); ids.add(id); return item; });
}
export function researchSourceIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { throw new Error('project_ai_source_invalid'); } }
  if (!Array.isArray(value) || value.length > 12 || new Set(value).size !== value.length || value.some(id => typeof id !== 'string' || id.length > 160 || !/^(research|change|timesheet|receiptplan|invoice|contract|income|receipt|labor|reimburse|corporate|payable|allocation|budget|stage|task|report|deliverable):[A-Za-z0-9_-]+$/.test(id))) throw new Error('project_ai_source_invalid');
  return value as string[];
}
/** 新经营来源按整个项目累计读取；原计划、变更及不同财务来源互不合并。 */
export async function readProjectResearch(value: ProjectWorkbench, section: ResearchSection, sharedRead?: ProjectRead) {
  const projectId = value.project.id, read = sharedRead ?? reader(await createCurrentUserErp());
  await rootProject(read, projectId);
  const overview = section === 'overview', notes = ['新增经营来源为整个项目当前累计，不按页面阶段或记录期间裁剪；执行记录的期间口径仍保留。', '只覆盖直接关联本项目且当前身份可读的记录；跨项目合同分配、借收及变更替代关系未核实。'];
  const sources: AssistantSource[] = [];
  const researchSummary: ProjectResearchSummary[] = [];
  const coverage: Record<'changes' | 'timesheets' | 'finance', 'ready' | 'unavailable' | 'partial' | 'excluded'> = { changes: 'excluded', timesheets: 'excluded', finance: 'excluded' };
  const append = (key: keyof typeof coverage, label: string, result: ProjectSource<AssistantSource[]>) => {
    coverage[key] = result.status;
    if (result.status === 'ready') sources.push(...result.data);
    else notes.push(`${label}来源不可读，不能按0或没有记录判断。`);
  };
  if (overview || section === 'changes') {
    notes.push('计划变更仅覆盖生效/关闭单据，未读取草稿、已提交待审批等其他状态；未查到匹配记录不能证明从未提出变更。');
    const changes = await source(async () => {
      const rows = await read('ProjectSchedule', ['id', 'projectId', 'billStatus', 'isChangeBill', 'baseBillId', 'changeVersion', 'tasksCount'], `projectId = :projectId and ${active()} and isChangeBill = true`, { projectId, activeStatuses: ACTIVE_STATUSES });
      const result = rows.map(row => {
        owned(row, projectId); valid(row);
        if (row.isChangeBill !== true || !Number.isSafeInteger(row.tasksCount) || Number(row.tasksCount) < 0) throw new Error('project_research_change_invalid');
        if (row.changeVersion != null && !['string', 'number'].includes(typeof row.changeVersion)) throw new Error('project_research_change_invalid');
        const base = optionalId(row.baseBillId), version = row.changeVersion == null ? null : text(String(row.changeVersion), 100);
        return sourceText(`change:${financialId(row.id)}`, `计划变更 ${row.id}`, `变更单ID：${row.id}；关联原单ID：${base ?? '未提供'}；声明版本：${version ?? '未提供'}；任务行数：${row.tasksCount}。仅为生效/关闭单据事实，不表示已替代当前计划，也不与原计划累计。`);
      });
      researchSummary.push({ source: 'changes', scope: 'project', status: 'ready', recordCount: rows.length });
      return overview ? [sourceText('research:changes', '计划变更概况', `完整读取当前项目生效/关闭变更单${rows.length}份。${result.slice(0, 3).map(s => s.text).join('\n')}${rows.length > 3 ? '其他变更单可继续核对。' : ''}`)] : result;
    });
    append('changes', '计划变更', changes);
    if (changes.status === 'unavailable') researchSummary.push({ source: 'changes', scope: 'project', status: 'unavailable' });
  }
  if (overview || section === 'timesheets') {
    notes.push('工时单仅覆盖生效/关闭单据，未读取草稿、已提交待审批等其他状态；未查到匹配记录不能证明无人填报或没有实际工作。');
    const timesheets = await source(async () => {
      const rows = await read('TimesheetLine', ['id', 'projectId', 'projectTaskId', 'indvRoleId', 'indvRoleTypeId', { fieldName: 'indvRoleUser', fields: ['id'] }, 'dateFrom', 'dateThru', 'hours', 'days', 'workCost', parent('timesheet')], `projectId = :projectId and ${active('timesheet.')}`, { projectId, activeStatuses: ACTIVE_STATUSES });
      const documents = new Set<string>(); let hours = 0, unknown = 0, future = 0;
      const result = rows.map(row => {
        owned(row, projectId); const document = financialRow(row.timesheet); valid(document); documents.add(financialId(document.id));
        const task = optionalId(row.projectTaskId), person = optionalId(row.indvRoleId), nested = row.indvRoleUser == null ? null : optionalId(financialRow(row.indvRoleUser).id);
        if (person && nested && person !== nested) throw new Error('project_research_person_mismatch');
        const h = amount(row.hours); if (h === null) unknown++; else hours += h;
        const from = forwardDate(row.dateFrom), to = forwardDate(row.dateThru);
        if (from && from > value.asOfDate || to && to > value.asOfDate) future++;
        if (from && to && from > to) throw new Error('project_research_dates_invalid');
        return sourceText(`timesheet:${financialId(row.id)}`, `${text(document.code, 160) || document.id} · 工时明细`, `工时单ID：${document.id}；明细ID：${row.id}；任务ID：${task ?? '未提供'}；工时归属${row.indvRoleTypeId === 'User' ? '人员' : '资源'}ID：${person ?? nested ?? '未提供'}；日期：${from ?? '未提供'}—${to ?? '未提供'}；工时：${h ?? '未提供'}小时；天数：${numeric(row.days)}；记录成本：${numeric(row.workCost)} ${document.currency == null ? '币种未提供' : currencyCode(document.currency)}。整条登记记录，不拆成日趋势；归属人员不等于任务分派或填报操作人。`);
      });
      researchSummary.push({ source: 'timesheets', scope: 'project', status: 'ready', recordCount: rows.length, documentCount: documents.size, knownHours: Number(hours.toFixed(6)), ...(unknown ? {} : { hours: Number(hours.toFixed(6)) }), unknownCount: unknown, futureCount: future });
      return overview ? [sourceText('research:timesheets', '工时单概况', `完整读取${documents.size}张生效/关闭工时单、${rows.length}行明细；${unknown ? `已提供值合计${Number(hours.toFixed(6))}小时，另有${unknown}行未提供工时，完整合计未知` : `登记工时合计${Number(hours.toFixed(6))}小时`}。${future ? `含${future}行未来日期登记，不能全部当作截至观察日已发生的实际投入。` : ''}项目登记记录累计，不按记录期间裁剪，不与阶段/任务累计再次相加。`)] : result;
    });
    append('timesheets', '工时单', timesheets);
    if (timesheets.status === 'unavailable') researchSummary.push({ source: 'timesheets', scope: 'project', status: 'unavailable' });
  }
  if (overview || section === 'finance') {
    const finance = await readProjectFinance({ projectId }, read);
    const financeStates = Object.values(finance.sources).map(s => s.status);
    const summaries: string[] = [];
    for (const [key, loaded] of Object.entries(finance.sources)) {
      const label = moneyLabels[key] ?? key;
      if (loaded.status !== 'ready') { researchSummary.push({ source: key, scope: 'project', status: 'unavailable' }); notes.push(`${label}来源不可读，不能按0判断。`); summaries.push(`${label}不可读`); continue; }
      const currencies = new Map<string, number>();
      for (const entry of loaded.data) {
        if (key !== 'budget') currencies.set(entry.currency, (currencies.get(entry.currency) ?? 0) + entry.amount);
        if (!overview) sources.push(sourceText(`${key}:${entry.id}`, `${label} · ${entry.name}`, `单据ID：${entry.documentId}；明细ID：${entry.id}；日期：${entry.date ?? '未提供'}；${label}：${entry.amount} ${entry.currency}；${entry.name}。仅此来源，不与其他来源相加为成本或利润。`));
      }
      researchSummary.push({ source: key, scope: 'project', status: 'ready', recordCount: loaded.data.length, ...(key === 'budget' ? {} : { amounts: [...currencies].map(([currency, value]) => ({ currency, value: Number(value.toFixed(6)) })) }) });
      summaries.push(`${label}${loaded.data.length}条${key === 'budget' ? '，版本独立、不相加' : [...currencies].map(([c, n]) => `，${Number(n.toFixed(6))} ${c}`).join('')}`);
    }
    if (overview) sources.push(sourceText('research:finance', '财务来源概况', `${summaries.join('；')}。金额按来源/币种分开，合同、确认收入、开票和回款不是可相加的收入；费用与分摊可能重叠，未构成完整利润。`));
    const plans = await source(async () => {
      const rows = await read('ArContract', ['id', 'projectId', 'billStatus', currency, 'arContractSettlementItemsCount', { fieldName: 'arContractSettlementItems', fields: ['id', 'arContractId', 'projectId', 'projectStageId', 'settlementDate', 'originAmount', 'originReceiptAmount', 'description'] }], `projectId = :projectId and ${active()}`, { projectId, activeStatuses: ACTIVE_STATUSES });
      const seen = new Set<string>();
      return rows.flatMap(row => { owned(row, projectId); valid(row); const c = currencyCode(row.currency);
        return children(row, 'arContractSettlementItems').map(item => {
          if (seen.size >= 1000) throw new Error('project_research_plan_limit');
          if (seen.has(financialId(item.id))) throw new Error('project_duplicate'); seen.add(financialId(item.id));
          if (item.arContractId !== row.id || item.projectId != null && item.projectId !== projectId) throw new Error('project_scope_mismatch');
          return sourceText(`receiptplan:${financialId(item.id)}`, '合同收款计划', `合同ID：${row.id}；计划行ID：${item.id}；计划收款日：${forwardDate(item.settlementDate) ?? '未提供'}；计划金额：${numeric(item.originAmount)} ${c}；已收金额：${numeric(item.originReceiptAmount)} ${c}；原说明：${text(item.description)}。直接关联本项目合同的计划，不代表全部客户应收或已确认逾期失信。`);
        });
      });
    });
    const invoices = await source(async () => {
      const rows = await read('InvoiceItem', ['id', 'projectId', 'originAmount', currency, parent('invoice')], `projectId = :projectId and ${active('invoice.')}`, { projectId, activeStatuses: ACTIVE_STATUSES });
      return rows.map(row => { owned(row, projectId); const document = financialRow(row.invoice); valid(document);
        return sourceText(`invoice:${financialId(row.id)}`, `发票 ${text(document.code, 160) || document.id}`, `发票ID：${document.id}；明细ID：${row.id}；日期：${forwardDate(document.businessDate) ?? '未提供'}；开票金额：${numeric(row.originAmount)} ${currencyCode(row.currency ?? document.currency)}。开票不等于收入确认或回款。`);
      });
    });
    for (const [label, loaded] of [['收款计划', plans], ['发票', invoices]] as const) {
      researchSummary.push({ source: label === '发票' ? 'invoices' : 'plans', scope: 'project', status: loaded.status, ...(loaded.status === 'ready' ? { recordCount: loaded.data.length } : {}) });
      financeStates.push(loaded.status);
      if (loaded.status === 'unavailable') { notes.push(`${label}来源不可读，不能按0判断。`); }
      else sources.push(...(overview ? [sourceText(`research:${label === '发票' ? 'invoices' : 'plans'}`, `${label}概况`, `完整读取直接关联本项目的${label}明细${loaded.data.length}条；各币种金额和具体单据可继续核对。`)] : loaded.data));
    }
    coverage.finance = financeStates.every(s => s === 'ready') ? 'ready' : financeStates.every(s => s === 'unavailable') ? 'unavailable' : 'partial';
  }
  return { section, researchCoverage: coverage, researchSummary, scopeNotes: notes, sources };
}
