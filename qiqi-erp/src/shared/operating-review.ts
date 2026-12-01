export type CooperationRef = { kind: 'opportunity'; recordId: string } | { kind: 'project'; recordId: string; sourceId: string;
  /** 新经营快照使用稳定 ERP 环境/组织身份；旧来源引用不带此字段，继续按原作用域读取。 */
  originKey?: string;
};
export const reviewDecisions = {
  discuss: '继续核实，暂不增加承诺', support: '优先兑现已有承诺', continue: '投入后续合作', pause: '暂缓新增投入',
} as const;
export type ReviewValues = {
  decision: keyof typeof reviewDecisions;
  /** 本次经理判断，必须区分总体安排、既有合作例外与重新判断条件。 */
  conclusion: string; goal: string; support: string; next: string;
  /** 管理者计划复查日期，非客户共同约定；null 表示尚未约定。 */
  due: string | null;
};
export type SavedReview = ReviewValues & { noteId: string; savedAt: string; author: string | null };
export const emptyReview = (): ReviewValues => ({ decision: 'discuss', conclusion: '', goal: '', support: '', next: '', due: null });
const headings = ['客户总体安排', '安排、例外与复查条件', '本项合作目标', '管理支持', '下一次行动或对话', '计划复查日期'] as const;
const escapeValue = (value: string) => value.replaceAll('\\', '\\\\').replace(/^## /gm, '\\## ');
const unescapeValue = (value: string) => value.replace(/\\(\\|#)/g, '$1');

/** 普通可读 Markdown 笔记；保留经理判断性质，不存不可见 JSON 或客户确认标志。 */
export function reviewContent(values: ReviewValues, context: { customer: string; cooperation: string; author: string; projectCode?: string | null }) {
  const fields = [reviewDecisions[values.decision], values.conclusion, values.goal, values.support, values.next, values.due ?? '未约定'];
  return ['# 合作复盘（管理者记录）', `客户：${escapeValue(context.customer)}`, `合作：${escapeValue(context.cooperation)}${context.projectCode ? `（${escapeValue(context.projectCode)}）` : ''}`, `记录人：${escapeValue(context.author)}`,
    ...headings.map((heading, index) => `## ${heading}\n${escapeValue(fields[index]!)}`)].join('\n\n');
}

/** 仅解析 App 自己的正文格式。原生编辑破坏结构时保留原笔记，拒绝伪造复盘字段。 */
export function parseReviewContent(content: string): ReviewValues | null {
  if (!content.startsWith('# 合作复盘（管理者记录）\n') || content.length > 16000) return null;
  const sections = content.split(/^## /m);
  if (sections.length !== headings.length + 1) return null;
  const values: string[] = [];
  for (let index = 0; index < headings.length; index++) {
    const section = sections[index + 1]!;
    if (!section.startsWith(headings[index] + '\n')) return null;
    values.push(unescapeValue(section.slice(headings[index]!.length + 1).trim()));
  }
  const decision = Object.entries(reviewDecisions).find(([, label]) => label === values[0])?.[0] as ReviewValues['decision'] | undefined;
  const due = values[5] === '未约定' ? null : values[5]!;
  if (!decision || !values[1] || due !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due)) return null;
  return { decision, conclusion: values[1]!, goal: values[2]!, support: values[3]!, next: values[4]!, due };
}

export function validateReviewValues(value: unknown): ReviewValues {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_review_invalid');
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).length !== 6 || !Object.hasOwn(reviewDecisions, String(raw.decision))) throw new Error('operating_review_invalid');
  const result: ReviewValues = emptyReview(); result.decision = raw.decision as ReviewValues['decision'];
  for (const [key, max] of [['conclusion', 4000], ['goal', 1500], ['support', 1500], ['next', 1500]] as const) {
    if (typeof raw[key] !== 'string' || raw[key].length > max) throw new Error('operating_review_invalid');
    result[key] = raw[key].trim();
  }
  if (!result.conclusion) throw new Error('operating_review_conclusion_required');
  if (raw.due !== null && (typeof raw.due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.due) || !Number.isFinite(Date.parse(raw.due)) || new Date(raw.due).toISOString().slice(0, 10) !== raw.due)) throw new Error('operating_review_date_invalid');
  result.due = raw.due as string | null;
  return result;
}
