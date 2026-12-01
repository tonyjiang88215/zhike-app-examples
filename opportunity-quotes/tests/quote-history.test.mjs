import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { input } from './helpers/platform.mjs';
const history = await loadDomain('src/domain/quote-history.ts');
const quote = await loadDomain();
const ref = id => ({ id, label: id, savedAt: '2026-10-19T08:00:00.000Z', opportunityId: 'opp_1', customerId: 'account_1' });
test('同一版本链沿用行ID识别改名及范围，同价仍保留付款与服务变化，报告不随草稿漂移', () => {
 const old = input(), next = structuredClone(old); next.lines[0].name='到场培训'; next.lines[0].description='现场一天'; next.payments=[{name:'启动',percent:'10'},{name:'验收',percent:'90'}];
 const report=history.compareQuoteVersions(quote.createDraftSnapshot(next),quote.createSnapshot(old),ref('current'),ref('v2'),true);
 assert.equal(report.deltaCents,'0'); assert.equal(report.changes.filter(c=>c.path.startsWith('line.')).length,2);
 assert.ok(report.changes.some(c=>c.path==='payments'));
 next.lines[0].description='后来修改'; assert.equal(report.changes.find(c=>c.path.endsWith('description')).after,'现场一天');
 assert.throws(()=>history.withInsights(report,[{changeId:'invented',importance:'important',reason:'伪造来源'}]),/差异/);
});
test('客户或币种不同不能输出可加减的总额',()=>{
 const a=quote.createSnapshot(input()), b=quote.createSnapshot({...input(),currency:'USD'});
 const report=history.compareQuoteVersions(a,b,ref('a'),{...ref('b'),customerId:'other'},false);
 assert.equal(report.deltaCents,null); assert.ok(report.reasons.length);
});
test('发送登记校验确切版本日期与渠道，缺失或未来日期不冒充已发事实',()=>{
 const version={...ref('v2'),savedAt:'2026-10-20T08:00:00.000Z'};
 const value={recordId:'v2',recipient:'李经理',channel:'微信',occurredOn:'2026-10-20',period:'afternoon'};
 assert.equal(history.sentDetails(value,version,'2026-10-20').recipient,'李经理');
 for(const patch of [{occurredOn:'2026-10-19'},{occurredOn:'2026-10-21'},{occurredOn:'2026-02-30'},{recipient:''},{memberId:'other'}]) assert.throws(()=>history.sentDetails({...value,...patch},version,'2026-10-20'));
});
test('上次已发以业务日期为准，撤销排除，同日跨版本无精确先后则要求澄清',()=>{
 const records=['v1','v2'].map((recordId,i)=>({id:String(i),recordId,recipient:'张经理',occurredOn:'2026-10-19',period:'day',status:'active'}));
 assert.equal(history.latestSent(records).kind,'ambiguous');
 assert.equal(history.latestSent([{...records[0],status:'void'},records[1]]).items[0].recordId,'v2');
 assert.equal(history.latestSent(records,'李经理').kind,'missing');
});

test('没有月费的初版默认月份不是合同承诺，新增月费按不适用到三个月比较', () => {
 const old = input(); old.months='12'; old.lines=old.lines.map(line=>({...line,kind:'once'}));
 const next=structuredClone(old); next.months='3';
 next.lines.push({id:'support',name:'运维',description:'远程支持',unit:'月',quantity:'1',price:'1800',discount:'0',kind:'monthly',included:true});
 const report=history.compareQuoteVersions(quote.createDraftSnapshot(next),quote.createSnapshot(old),ref('current'),ref('v1'),true);
 const duration=report.changes.find(change=>change.path==='months');
 assert.equal(duration.before,'不适用（无月费明细）'); assert.equal(duration.after,'3');
 assert.notEqual(duration.before,'12');
 const once=structuredClone(old); once.months='3';
 assert.equal(history.compareQuoteVersions(quote.createDraftSnapshot(once),quote.createSnapshot(old),ref('current'),ref('v1'),true).changes.some(change=>change.path==='months'),false);
});
