import type { OperatingEconomics } from './operating-economics.js';
import type { OperatingAnalysis } from './operating-analysis.js';
import type { DiagnosisObservation, DiagnosisLens } from './operating-diagnosis.js';

/** 只比较同一批次、同一币种的已知值；观察用于选题，不解释业务因果。 */
export function operatingBriefObservations(
  data: OperatingEconomics,
  base: OperatingAnalysis,
  funds: OperatingAnalysis | null,
  lens: DiagnosisLens,
): DiagnosisObservation[] {
  const result: DiagnosisObservation[] = [];
  const ps = data.items.filter(p => (!base.accountId || p.accountId === base.accountId) && (!base.projectId || p.id === base.projectId));
  const money = (n: number, currency = data.currencyCode) => `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(n / 10000)}万元 · ${currency}`;
  const pct = (n: number) => `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(n * 100)}%`;
  const scope = { ...(base.projectId ? { projectId: base.projectId } : base.accountId ? { accountId: base.accountId } : {}) };
  const add = (id: string, title: string, fact: string, basis: string, question: string, target: Pick<DiagnosisObservation, 'projectId' | 'accountId'> = scope) =>
    result.push({ id, title, fact, basis, question, ...target });
  if (lens === 'overview' || lens === 'profit') {
    const profitable = ps.filter(p => p.grossProfit !== null && p.grossProfit > 0).sort((a, b) => b.grossProfit! - a.grossProfit!);
    const losses = ps.filter(p => p.grossProfit !== null && p.grossProfit < 0).sort((a, b) => a.grossProfit! - b.grossProfit!);
    const profit = profitable.reduce((n, p) => n + p.grossProfit!, 0);
    const loss = losses.reduce((n, p) => n - p.grossProfit!, 0);
    if (profit > 0 && loss > 0) add('profit-offset', '盈利被亏损抵消了多少', `${profitable.length}个盈利项目贡献${money(profit)}，${losses.length}个亏损项目抵消${money(loss)}，相当于已知正毛利的${pct(loss / profit)}。`, '分母为已知正毛利，不是净毛利；未知毛利未补零。', '哪些项目形成主要亏损拖累？先拆贡献，再按需要核对原因。');
    if (profitable.length > 1) {
      const top = profitable.slice(0, 3), n = top.reduce((s, p) => s + p.grossProfit!, 0);
      add('profit-concentration', '收益主要依靠哪些项目', `前${top.length}个盈利项目贡献已知正毛利的${pct(n / profit)}；其中${profitable[0]!.name}占${pct(profitable[0]!.grossProfit! / profit)}。`, '收益结构集中不等于经营风险，不能据此预测未来损失。', `核对${profitable[0]!.name}的交付与结算事项，看看是否有值得管理者跟进的具体问题。`, { projectId: profitable[0]!.id });
    }
    if (losses.length && !base.projectId) {
      const p = losses[0]!, independent = losses.filter(item => !item.accountId).length;
      add('loss-distribution', losses.length > 1 ? '亏损拖累是否集中' : '已知亏损来自哪个项目', `${p.name}毛利${money(p.grossProfit!)}${losses.length > 1 ? `，占已知亏损拖累的${pct(-p.grossProfit! / loss)}` : ''}${!base.accountId && independent ? `；另有${independent}个未关联客户的亏损项目` : ''}。`, '使用报表毛利绝对值比较；不将报销、应付与工时重复归集为原因。', `核对${p.name}的报表与业务依据，区分已知亏损和未证实原因。`, { projectId: p.id });
    }
    const accounts = new Map<string, typeof ps>();
    for (const p of ps) if (p.accountId) accounts.set(p.accountId, [...(accounts.get(p.accountId) ?? []), p]);
    const hidden = [...accounts].map(([id, items]) => ({ id, items, net: items.filter(p => p.grossProfit !== null).reduce((n, p) => n + p.grossProfit!, 0) })).filter(g => g.net > 0 && g.items.some(p => p.grossProfit !== null && p.grossProfit < 0)).sort((a, b) => b.net - a.net)[0];
    if (hidden) {
      const negative = hidden.items.filter(p => p.grossProfit !== null && p.grossProfit < 0), name = hidden.items[0]!.accountName ?? '该客户';
      add('hidden-loss', '客户净盈利掩盖了内部亏损', `${name}关联项目已知净毛利${money(hidden.net)}，其中${negative.length}个项目负毛利合计${money(negative.reduce((n, p) => n + p.grossProfit!, 0))}。`, '这里只是已知项目小计；客户净盈利不能替代逐项目判断。', `拆开${name}的盈利与亏损项目，核对差异对应哪些具体项目。`, { accountId: hidden.id });
    }
  }
  if ((lens === 'overview' || lens === 'receivables') && funds) {
    const m = funds.metrics.find(item => item.key === 'contract-overdueReceivables'), total = m?.value, top = funds.rows.filter(r => typeof r.value === 'number' && r.value > 0).slice(0, 3);
    if (total !== undefined && total > 0 && top.length) {
      const sum = top.reduce((n, r) => n + r.value!, 0);
      add('collection-concentration', base.accountId ? '客户的收款推进重点' : '收款计划逾期主要集中在哪里', `${base.accountId ? '该客户' : '前' + top.length + '位客户'}收款计划逾期${money(sum, m!.unit)}${base.accountId ? '' : `，占同币种逾期总额的${pct(sum / total)}`}。`, '合同收款计划逾期口径，不是会计应收；不能直接推断客户支付能力或逾期原因。', `核对${top[0]!.name}的具体应收合同、逾期结算节点与收款单进展。`, { accountId: top[0]!.id });
    }
  }
  if (lens === 'overview' || lens === 'delivery') {
    const late = ps.filter(p => p.progressRate !== null && p.progressRate < 1 && p.plannedFinish && p.plannedFinish < base.asOfDate);
    const positive = ps.filter(p => p.grossProfit !== null && p.grossProfit > 0).sort((a, b) => b.grossProfit! - a.grossProfit!)[0];
    if (late.length) {
      const target = late.find(p => p.id === positive?.id) ?? late[0]!;
      add('delivery-exposure', positive && target.id === positive.id ? '主要盈利项目也有交付事项待核对' : '哪些交付已超过原计划', `${late.length}个项目原计划已过且进度未达100%；${target.name}进度${pct(target.progressRate!)}，原计划结束${target.plannedFinish}。`, '按项目原计划与ERP进度率交叉比较，不代表违反重新确认的交付承诺。', `核对${target.name}未完成事项、后续变更安排和实际完成记录。`, { projectId: target.id });
    }
    const cash = ps.filter(p => p.progressRate !== null && p.progressRate >= 0.8 && p.received === 0);
    if (cash.length) {
      const p = cash[0]!;
      add('delivery-cash', '交付推进后需要核对付款安排', `${cash.length}个项目进度达到80%且报表收款为零；${p.name}进度${pct(p.progressRate!)}。`, '80%仅用于交叉筛选，不是付款条件；未核对合同前不能称逾期。', `核对${p.name}的付款安排与交付节点是否有关联。`, { projectId: p.id });
    }
  }
  if (base.projectId) {
    const p = ps[0];
    if (p) add('project-position', '项目当前经营与交付位置', `报表毛利${p.grossProfit === null ? '尚不可读' : money(p.grossProfit)}；ERP进度${p.progressRate === null ? '尚不可读' : pct(p.progressRate)}${p.plannedFinish ? `，原计划结束${p.plannedFinish}` : ''}。`, '报表毛利直接取报表；进度不代表验收或回款。', '结合项目执行记录，核对当前最值得跟进的具体事项。');
  }
  return result.slice(0, 12);
}
