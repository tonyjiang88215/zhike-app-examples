type Value = string | number | boolean | null | Value[] | ObjectValue;
type ObjectValue = { [key: string]: Value };
type Counts = { total: number; included: number; omitted: number };
type Budget = { mode: 'bounded-overview'; excerpts: boolean; customers: Counts; opportunities: Counts; projects: Counts; facts: Counts; managementRecords: Counts };
const LIMIT = 30 * 1024;
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const objects = (value: Value | undefined) => (value ?? []) as ObjectValue[];
const identity = /^(id|.*Id|.*Ids|originKey|kind|dimension|status|lifecycle|currency|amountUnit|businessTimezone|.*Date|.*At|due)$/;

/** 只压缩App已读资料的展示投影；不压缩金额/身份，不修改源数据或建立第二套存储。 */
function overview(value: Value, key = ''): Value {
  if (Array.isArray(value)) {
    if (key === 'evidenceRefs') return { provided: false, count: value.length, reason: '长引用不随概况发送，按所属记录与日期核对来源' };
    return value.map(item => overview(item));
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, overview(item, name)]));
  if (typeof value !== 'string' || identity.test(key)) return value;
  const chars = Array.from(value);
  return chars.length > 180 ? { text: chars.slice(0, 180).join(''), excerpted: true, originalLength: chars.length } : value;
}
function counts(total: number, included = total): Counts { return { total, included, omitted: total - included }; }
function children(customer: ObjectValue) {
  return { opportunities: objects(customer.opportunities), projects: objects((customer.projects as ObjectValue).items), facts: objects((customer.truth as ObjectValue).facts) };
}

/** 整条记录入包；没有容纳的来源保留计数，不能将局部数据当成全量统计。 */
export function budgetDiscussion(packetInput: unknown, render: (packet: ObjectValue) => string): { context: string; coverageNotice?: string } {
  const packet = JSON.parse(JSON.stringify(packetInput)) as ObjectValue;
  const original = render(packet);
  if (bytes(original) <= LIMIT) return { context: original };
  const compact = overview(packet) as ObjectValue;
  const sourceCustomers = objects(compact.customers), sourceRecords = objects(compact.managementRecords);
  const totals = sourceCustomers.reduce<{ opportunities: number; projects: number; facts: number }>((sum, customer) => {
    const data = children(customer);
    return { opportunities: sum.opportunities + data.opportunities.length, projects: sum.projects + data.projects.length, facts: sum.facts + data.facts.length };
  }, { opportunities: 0, projects: 0, facts: 0 });
  const budget: Budget = { mode: 'bounded-overview', excerpts: true, customers: counts(sourceCustomers.length), opportunities: counts(totals.opportunities),
    projects: counts(totals.projects), facts: counts(totals.facts), managementRecords: counts(sourceRecords.length) };
  (compact.coverage as ObjectValue).budget = budget;
  const result = () => ({ context: render(compact), coverageNotice: `本次使用概况与来源索引，包含${budget.customers.included}/${budget.customers.total}位客户、${budget.opportunities.included}/${budget.opportunities.total}项商机、${budget.projects.included}/${budget.projects.total}项项目、${budget.managementRecords.included}/${budget.managementRecords.total}条管理记录。短摘与未纳入正文需回到来源核对，不能作为完整复盘依据。` });
  if (bytes(render(compact)) <= LIMIT) return result();

  compact.customers = []; compact.managementRecords = [];
  const included = compact.customers as ObjectValue[];
  for (const key of ['customers', 'opportunities', 'projects', 'facts', 'managementRecords'] as const) budget[key] = counts(budget[key].total, 0);
  const update = () => {
    budget.customers = counts(sourceCustomers.length, included.length);
    for (const key of ['opportunities', 'projects', 'facts'] as const) budget[key] = counts(totals[key], included.reduce((sum, c) => sum + children(c)[key].length, 0));
    budget.managementRecords = counts(sourceRecords.length, objects(compact.managementRecords).length);
    for (const c of included) {
      const data = children(c), originalCustomer = sourceCustomers.find(source => source.id === c.id)!;
      const originalData = children(originalCustomer);
      c.sourceCoverage = Object.fromEntries((['opportunities', 'projects', 'facts'] as const).map(key => [key, counts(originalData[key].length, data[key].length)]));
    }
  };
  const fits = () => { update(); return bytes(render(compact)) <= LIMIT; };
  // 先留客户身份和客户资金；下面的明细按来源顺序纳入，不冒充重要性排序。
  for (const customer of sourceCustomers) {
    included.push({ ...customer, opportunities: [], projects: { ...customer.projects as ObjectValue, items: [] }, truth: { ...customer.truth as ObjectValue, facts: [] } });
    if (!fits()) { included.pop(); update(); break; }
  }
  const add = (target: ObjectValue[], items: ObjectValue[]) => {
    for (const item of items) { target.push(item); if (!fits()) { target.pop(); update(); break; } }
  };
  for (const key of ['opportunities', 'projects', 'facts'] as const) {
    for (const customer of included) {
      const source = sourceCustomers.find(c => c.id === customer.id)!;
      add(children(customer)[key], children(source)[key]);
    }
  }
  add(objects(compact.managementRecords), sourceRecords.filter(record => included.some(c => c.id === (record.scope as ObjectValue).recordId)));
  if (!included.length || !fits()) throw new Error('operating_discussion_identity_budget_invalid');
  return result();
}
