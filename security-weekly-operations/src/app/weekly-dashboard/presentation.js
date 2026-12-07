/**
 * 周经营看板 · 方案 A 结构化双栏、超级表格与领域定制可视化呈现层
 * 严格保持所有业务口径、信号判定、权限边界与演示数据隔离不变；仅返回受控标记。
 */
import {
  svgPeopleQuadrant,
  htmlBoardConfigComparison,
  svgGapLollipop,
  htmlCertWaffle,
  htmlTwoWeekBars,
  svgUnitDots,
  svgMovementWaterfall,
  svgShiftArcCard,
  svgSparkMatrix14,
  svgDailyChart14,
  svgInspectionQuadrant,
  svgCategoryPareto,
  htmlTempSettlementFunnel,
  htmlEconomicsBar,
  htmlEconomicsDetailChart,
  svgCashWaterfall,
  htmlCustomerAgingPareto,
} from './charts.js';

export function createPresentation(D, state) {
  const R = D.review;
  const {
    isOwner,
    isVisitingOwner,
    scope,
    week,
    tab,
    longView = 'overview',
    inspectionView = 'projects',
    inspectionSearch = '',
    departments = [],
    certFilter = 'low',
    configDeptFilter = 'all',
    inspectionCategory = null,
    tempStageFilter = 'all',
    financeDeptFilter = 'all',
    financeCustomerFilter = null,
    financeAgeFilter = null,
    financeSearch = '',
    tableSorts = {},
    tableLimits = {},
  } = state;

  let selectedSignal = state.selectedSignal, selectedProject = state.selectedProject, lastDetail = null;
  const labels = { people: '人员', long: '长保项目', temporary: '临保项目', finance: '财务' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => v === null || v === undefined ? '未记录' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const money = v => v == null ? '未记录' : (v / 1000000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rate = (a, b, d = 1) => b ? (100 * a / b).toFixed(d) + '%' : '不适用';
  const clean = s => String(s || '').replace(/-demo$/i, '').replace(/\s+/g, '');
  const sum = (a, fn = x => x) => a.reduce((t, x) => t + (Number(fn(x)) || 0), 0);
  const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Number(v) || 0));
  const liveMetaEarly = (D.erpMeta?.mode === 'live-graphql' || D.erpMeta?.mode === 'live-openapi') ? D.erpMeta : null;
  const livePeriodRange = liveMetaEarly?.period
    ? `${String(liveMetaEarly.period.currentStart || '').slice(5)}–${String(liveMetaEarly.period.currentEnd || '').slice(5)}`
    : '';
  const livePriorRange = liveMetaEarly?.period
    ? `${String(liveMetaEarly.period.priorStart || '').slice(5)}–${String(liveMetaEarly.period.priorEnd || '').slice(5)}`
    : '';
  const currentPeriod = () => liveMetaEarly
    ? (week === 'current' ? livePeriodRange : livePriorRange)
    : (week === 'current' ? '11 月 9–15 日' : '11 月 2–8 日');
  const badge = (s, type = '') => `<span class="badge ${type}">${esc(s)}</span>`;
  const datePill = (s, type = '') => `<span class="date-pill ${type}">${esc(s)}</span>`;
  const btn = (s, action, value = '', cls = 'text-link') => `<button type="button" class="${cls}" data-action="${action}" data-value="${esc(JSON.stringify(value))}">${s}</button>`;
  const link = (s, kind = 'project', group = scope) => btn(esc(s), 'detail', { name: s, kind, group }, 'project-link');
  const cell = (s, cls = '') => `<td class="${cls}">${s}</td>`;
  const table = (headers, rows, cls = '') => `<div class="table-wrap ${cls.includes('scroll') ? 'table-scroll' : ''}"><table class="${cls.replace('scroll', '').trim()}"><thead><tr>${headers.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const row = (vals, attrs = '') => `<tr ${attrs}>${vals.map((v, i) => cell(v, i ? 'num' : 'project')).join('')}</tr>`;
  const parsePct = v => {
    if (v == null || v === '') return null;
    const num = parseFloat(String(v).replace('%', ''));
    return Number.isFinite(num) ? num : null;
  };
  const compareValues = (a, b, dir, isText = false) => {
    const aNull = a == null || (typeof a === 'number' && Number.isNaN(a));
    const bNull = b == null || (typeof b === 'number' && Number.isNaN(b));
    if (aNull && bNull) return 0;
    if (aNull) return 1;
    if (bNull) return -1;
    const base = isText ? String(a).localeCompare(String(b), 'zh-CN') : Number(a) - Number(b);
    return dir === 'asc' ? base : -base;
  };
  const sortableTable = (tableId, columns, items, { defaultKey, defaultDir = 'desc', cls = '', rowAttrs, pinBottom, pageSize = 0 } = {}) => {
    const cur = tableSorts[tableId];
    const activeKey = cur?.key || defaultKey;
    const activeDir = cur?.dir || defaultDir;
    const activeCol = columns.find(c => c.key === activeKey);
    const ordered = [...items].sort((a, b) => {
      if (pinBottom) {
        const pa = pinBottom(a) ? 1 : 0, pb = pinBottom(b) ? 1 : 0;
        if (pa !== pb) return pa - pb;
      }
      if (activeCol?.sortValue) {
        const primary = compareValues(activeCol.sortValue(a), activeCol.sortValue(b), activeDir, !!activeCol.isText);
        if (primary !== 0) return primary;
      }
      if (activeCol?.tieBreaker) {
        const tie = activeCol.tieBreaker(a, b);
        if (tie !== 0) return tie;
      }
      return 0;
    });
    const limit = pageSize > 0 ? Math.max(pageSize, Number(tableLimits[tableId]) || pageSize) : ordered.length;
    const isSliced = pageSize > 0 && ordered.length > limit;
    const visible = isSliced ? ordered.slice(0, limit) : ordered;
    const thead = `<tr>${columns.map((c, i) => {
      const isNum = c.num !== undefined ? c.num : i > 0;
      if (!c.sortValue) return `<th class="${isNum ? 'num' : ''}">${c.label}</th>`;
      const isActive = activeKey === c.key;
      const nextDir = isActive ? (activeDir === 'asc' ? 'desc' : 'asc') : (c.defaultDir || 'desc');
      const dirCls = isActive ? ` is-sorted is-${activeDir}` : '';
      const ariaSort = isActive ? (activeDir === 'asc' ? 'ascending' : 'descending') : 'none';
      const title = isActive
        ? `当前按${c.label}${activeDir === 'asc' ? '由低到高' : '由高到低'}排序，点击切换`
        : `点击按${c.label}${(c.defaultDir || 'desc') === 'asc' ? '由低到高' : '由高到低'}排序`;
      return `<th class="${isNum ? 'num ' : ''}th-sortable" aria-sort="${ariaSort}"><button type="button" class="th-sort-btn${isNum ? ' num' : ''}${dirCls}" data-action="sort" data-value="${esc(JSON.stringify({ table: tableId, key: c.key, dir: nextDir }))}" title="${esc(title)}"><span>${c.label}</span><i class="th-sort-icon" aria-hidden="true"></i></button></th>`;
    }).join('')}</tr>`;
    const tbody = visible.map(item => {
      const attrs = rowAttrs ? rowAttrs(item) : '';
      return `<tr ${attrs}>${columns.map((c, i) => cell(c.render(item), (c.num !== undefined ? c.num : i > 0) ? 'num' : 'project')).join('')}</tr>`;
    }).join('');
    let lazyBar = '';
    if (isSliced) {
      const remain = ordered.length - visible.length;
      const step = Math.min(50, remain);
      lazyBar = `<div class="table-lazy-bar"><span class="muted tiny num">已按当前排序显示前 <b>${visible.length}</b> / ${ordered.length} 项</span><div class="table-lazy-actions">${remain > step ? btn(`再加载 ${step} 项`, 'tablemore', { table: tableId, limit: limit + step }, 'btn-secondary tiny-btn') : ''}${btn(`展开全部 ${ordered.length} 项`, 'tablemore', { table: tableId, limit: ordered.length }, 'text-link')}</div></div>`;
    } else if (pageSize > 0 && ordered.length > pageSize && limit > pageSize) {
      lazyBar = `<div class="table-lazy-bar"><span class="muted tiny num">已展开全部 <b>${ordered.length}</b> 项</span><div class="table-lazy-actions">${btn(`收起至前 ${pageSize} 项`, 'tablemore', { table: tableId, limit: pageSize }, 'text-link')}</div></div>`;
    }
    return `<div class="table-wrap ${cls.includes('scroll') ? 'table-scroll' : ''}"><table class="${cls.replace('scroll', '').trim()}"><thead>${thead}</thead><tbody>${tbody}</tbody></table></div>${lazyBar}`;
  };
  const panel = (id, title, sub, body, action = '', meta = '') => `<section class="panel${String(body).includes('has-overlay-tip') ? ' has-tip-panel' : ''}" id="${id}"><div class="panel-head"><div class="panel-title-wrap"><div class="panel-title-row"><h2>${title}</h2>${meta}</div>${sub ? `<p>${sub}</p>` : ''}</div>${action ? `<div class="panel-action">${action}</div>` : ''}</div>${body}</section>`;
  const note = s => `<div class="section-note">${s}</div>`;
  const demoNote = s => `<div class="demo-note">${badge('演示补充', 'demo')}<span>${s}</span></div>`;
  const metric = (label, value, unit, description, extra = '') => `<div class="metric"><div class="metric-label">${label}</div><div class="metric-value${!/[\d]/.test(String(value)) ? ' metric-text' : ''}">${value}${unit ? `<span>${unit}</span>` : ''}</div>${extra}<div class="metric-note">${description}</div></div>`;

  const deltaPill = (curr, prev, unit = '', invertGood = false) => {
    if (curr == null || prev == null) return '';
    const diff = Number(curr) - Number(prev);
    if (Math.abs(diff) < 1e-9) return `<span class="delta flat">持平</span>`;
    const sign = diff > 0 ? '+' : '';
    const arrow = diff > 0 ? '↑' : '↓';
    const tone = invertGood ? (diff > 0 ? 'bad' : 'good') : (diff > 0 ? 'good' : 'bad');
    const text = Math.abs(diff) % 1 === 0 ? String(diff) : diff.toFixed(1);
    return `<span class="delta ${tone}">${sign}${text}${unit} ${arrow}</span>`;
  };

  const rateTone = (v, good = false) => {
    if (v == null) return 'empty';
    const num = Number(v);
    if (good) return num >= 98 ? 'good' : num >= 92 ? 'mid' : 'warn';
    return num >= 100 ? 'good' : num >= 90 ? 'mid' : num >= 75 ? 'warn' : 'danger';
  };
  const ratebar = (v, good = false) => `<div class="rate tone-${rateTone(v, good)}">${v == null ? '<span class="muted">未记录</span>' : `<span class="bar-track"><i class="bar-fill" style="width:${clamp(v)}%"></i></span><span class="rate-value num">${Number(v).toFixed(1)}%</span>`}</div>`;
  const miniGauge = (pct, tone = 'teal') => `<div class="mini-gauge"><i class="mini-gauge-fill ${tone}" style="width:${clamp(pct)}%"></i></div>`;
  const divergingBar = (hires, exits, maxVal) => {
    const m = Math.max(1, maxVal);
    const lw = clamp((exits / m) * 100), rw = clamp((hires / m) * 100);
    return `<div class="diverge-bar" aria-label="离职 ${exits} 人，入职 ${hires} 人"><div class="diverge-left"><i style="width:${lw.toFixed(1)}%"></i></div><span class="diverge-axis"></span><div class="diverge-right"><i style="width:${rw.toFixed(1)}%"></i></div></div>`;
  };
  const stageStepper = (stage) => {
    const steps = ['完成', '签认', '开票', '到账'];
    const idx = stage === '已到账' ? 3 : stage === '已开票' ? 2 : 1;
    const doneUntil = stage === '已到账' ? 4 : stage === '已开票' ? 3 : 1;
    return `<div class="stepper">${steps.map((s, i) => `<span class="step ${i < doneUntil ? 'done' : i === idx ? 'active' : 'todo'}"><i></i><em>${s}</em></span>`).join('')}</div>`;
  };

  const goDept = name => `经理看板.html?viewer=owner&department=${encodeURIComponent(name)}&week=${week}&tab=${tab}${tab === 'long' ? `&longView=${encodeURIComponent(longView)}` : ''}`;
  const dept = () => D.departments.find(d => d.name === scope);
  const filtered = arr => isOwner ? arr : arr.filter(x => x[0] === scope);

  const liveMeta = D.erpMeta?.mode === 'live-graphql' ? D.erpMeta : null;
  const livePeriodText = liveMeta ? `${liveMeta.period.currentStart.slice(5)}–${liveMeta.period.currentEnd.slice(5)}` : null;

  function header() {
    const periodLabel = liveMeta
      ? `${liveMeta.period.currentStart.replaceAll('-', '.')} – ${liveMeta.period.currentEnd.slice(5).replaceAll('-', '.')}`
      : (week === 'current' ? '2026.11.09 – 11.15' : '2026.11.02 – 11.08');
    const crumb = isOwner
      ? `<div class="cockpit-brand"><span class="role-chip owner">老板视角</span><h1>全公司周经营看板</h1><span class="period-tag num">${periodLabel}</span></div>`
      : isVisitingOwner
        ? `<div class="cockpit-brand">${btn('← 全公司总览', 'backowner', '', 'crumb-back')}<span class="crumb-sep">▸</span><h1>${esc(scope)}</h1><span class="role-chip visiting">部门视角</span></div>`
        : `<div class="cockpit-brand"><span class="role-chip manager">经理视角</span><h1>${esc(scope)} · 周经营看板</h1><span class="period-tag num">${periodLabel}</span></div>`;

    const scopePicker = isOwner
      ? `<div class="cockpit-select"><label for="dept-open" class="sr-only">查看部门</label><select id="dept-open" aria-label="查看指定部门"><option value="">查看部门…</option>${departments.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></div>`
      : isVisitingOwner
        ? `<div class="cockpit-select"><label for="department" class="sr-only">切换部门</label><select id="department" aria-label="切换当前部门">${departments.map(x => `<option value="${esc(x)}" ${scope === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>`
        : '';

    const weekPicker = liveMeta?.weekOptions?.length
      ? `<div class="cockpit-select"><label for="week" class="sr-only">周会期间</label><select id="week" aria-label="切换周会期间">${liveMeta.weekOptions.map(w => `<option value="${esc(w.value)}" ${w.value === liveMeta.selectedWeekStart ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}</select></div>`
      : `<div class="cockpit-select"><label for="week" class="sr-only">周会期间</label><select id="week" aria-label="切换周会期间"><option value="current" ${week === 'current' ? 'selected' : ''}>本期 11.09–11.15</option><option value="prior" ${week === 'prior' ? 'selected' : ''}>上期 11.02–11.08</option></select></div>`;

    const scopeConfigs = R.configExceptions.filter(x => isOwner || x[0] === scope);
    const confCount = scopeConfigs.length;
    const confKnown = scopeConfigs.filter(x => x[3] != null);
    const confUnreturned = confCount - confKnown.length;
    const confGapPeople = sum(confKnown, x => Math.max(0, x[2] - x[3]));

    const scopeRepeats = findScopeRepeats();
    const repeatCount = scopeRepeats.length;
    const repeatProjects = [...new Set(scopeRepeats.map(r => r.current.project))];
    const repeatPreview = repeatProjects.length <= 2
      ? repeatProjects.join('、')
      : `${repeatProjects.slice(0, 2).join('、')} 等 ${repeatProjects.length} 个项目`;
    const repeatFirstItem = scopeRepeats[0]?.current?.item || '';
    const repeatSampleText = repeatCount === 1 && repeatFirstItem
      ? `${repeatFirstItem.length > 15 ? `${repeatFirstItem.slice(0, 15).replace(/[，,、；;。]$/, '')}…` : repeatFirstItem}（${scopeRepeats[0].before.points}分 → ${scopeRepeats[0].current.points}分）`
      : '';

    const tempRows = R.projectManagement.temporary.filter(x => isOwner || x[0] === scope);
    const tempBacklog = sum(tempRows, x => x[7]);
    const tempBreakdown = tempRows.filter(x => Number(x[7]) > 0).map(x => `${x[0]} ${x[7]}`).join(' · ');

    const isM2Fin = scope === '管理二部';
    const archFin = isOwner ? D.financeArchive.company : D.financeArchive.groups.find(x => x.name === scope);
    const finFen = isM2Fin ? D.verified.finance.outstandingAmountFen : (archFin?.balance || 0);
    const finWan = finFen > 0 ? Math.round(finFen / 1000000) : 0;
    const finExactWan = finFen > 0 ? money(finFen) : '0.00';
    const finProjCount = isM2Fin ? (D.verified.finance.projectCount || 0) : (archFin?.projectCount || 0);
    const finRecCount = isM2Fin ? (D.verified.finance.records?.length || D.verified.finance.reportRowCount || 0) : 0;

    const tabBadge = (tone, label, tipTitle, tipPill, rows, foot, align = '') =>
      `<span class="tab-badge has-tip ${tone} num${align ? ` ${align}` : ''}">${esc(label)}<span class="tab-badge-tip" role="tooltip"><span class="tab-badge-tip-head"><strong>${esc(tipTitle)}</strong><span class="badge ${tone === 'danger' ? 'danger' : tone === 'warn' ? 'warn' : ''} num">${esc(tipPill)}</span></span><span class="tab-badge-tip-rows">${rows.map(([k, v]) => `<span class="tab-badge-tip-row"><span class="muted">${esc(k)}</span><b class="num">${esc(v)}</b></span>`).join('')}</span><span class="tab-badge-tip-foot">${esc(foot)}</span></span></span>`;

    const tabBadges = {
      people: confCount > 0 ? tabBadge(
        'warn',
        `待核${confCount}项`,
        '需核对人员配置项目',
        `${confCount} 项`,
        [
          ['明确缺编项目', `${confKnown.length} 项（缺口 ${confGapPeople} 人）`],
          ['实配未返回', `${confUnreturned} 项（待核实）`],
        ],
        '口径：本周项目配置异常清单（单位为项目数，非人数）',
      ) : '',
      long: repeatCount > 0 ? tabBadge(
        'danger',
        `复现${repeatCount}项`,
        '督导跨周同项复现',
        `${repeatCount} 项`,
        [
          ['对比周期', liveMetaEarly ? `${livePriorRange} vs ${livePeriodRange}` : '11/2–8 vs 11/9–15'],
          ['涉及项目', repeatPreview],
          ...(repeatSampleText ? [['复现事项', repeatSampleText]] : []),
        ],
        '口径：同一项目、同一检查项连续两周均被扣分（按部门+项目+检查项去重）',
      ) : '',
      temporary: tempBacklog > 0 ? tabBadge(
        'warn',
        `未结${tempBacklog}项`,
        '临保超 7 天未结算存量',
        `${tempBacklog} 项`,
        [
          ['统计范围', isOwner ? '全公司各临保业务组' : scope],
          ...(tempBreakdown ? [['部门构成', tempBreakdown]] : []),
        ],
        '口径：历史临保超 7 天未完成结算的项目存量（与当周进行中口径不同）',
      ) : '',
      finance: finWan > 0 ? tabBadge(
        'mid',
        `未收${finWan}万`,
        '当前范围未收余额',
        `${finExactWan} 万`,
        [
          ['涉及范围', `${finProjCount} 个项目${finRecCount ? ` · ${finRecCount} 条记录` : ''}`],
          ['数据基准', liveMetaEarly ? `实时 ${liveMetaEarly.asOf}` : (isM2Fin ? '11/19 核实应收台账' : '11/17 ERP 归档余额')],
        ],
        '口径：合同结算应收减已收未结余额（角标按万元四舍五入取整）',
        'tip-align-right',
      ) : '',
    };

    const tabs = Object.entries(labels).map(([k, l]) => `<button type="button" class="tab ${tab === k ? 'active' : ''}" role="tab" aria-selected="${tab === k}" data-action="tab" data-value="${esc(JSON.stringify(k))}"><span>${l}</span>${tabBadges[k] || ''}</button>`).join('');
    const heading = `<div class="cockpit-left">${crumb}</div><div class="cockpit-right">${scopePicker}${weekPicker}</div>`;
    return { heading, tabs };
  }

  function peopleProjects() {
    if (scope === '管理二部' || isOwner) return R.projectStaffing;
    const list = dept()?.projects || [];
    return list.slice(0, 6).map((p, i) => [`示例·${p.name}`, 12 + i * 4, 11 + i * 4, Math.max(1, 10 + i * 3), i === 5 ? 1 : (10 + i * 3) / (11 + i * 4)]);
  }

  function anchors(items) {
    return `<nav class="anchors" aria-label="页内导航">${items.map(([id, title, count]) => btn(`${esc(title)}${count != null ? `<span class="anchor-count num" aria-hidden="true">${esc(count)}</span>` : ''}`, 'jump', id, '')).join('')}</nav>`;
  }

  function peopleSummary() {
    const raw = R.staffing.find(x => x[0] === scope), verified = D.verified.personnel.staffingAndCertification;
    if (liveMeta?.liveSummary) {
      const ls = liveMeta.liveSummary;
      if (isOwner) {
        const diff = ls.activeHeadcount - ls.requiredHeadcount;
        const certPct = ls.activeHeadcount > 0 ? (ls.securityCertCount / ls.activeHeadcount) * 100 : 0;
        const net = ls.currHires - ls.currExits;
        const moveTotal = Math.max(1, ls.currHires + ls.currExits);
        return `<section class="panel overview"><div class="overview-line"><div><h2>人员基本盘</h2><p class="overview-sub">全公司管理部岗位规模、资质覆盖与当周流动概况</p></div>${datePill(`实时 ${liveMeta.asOf}`)}</div><div class="metrics">${
          metric('在职人数（管理部）', n(ls.activeHeadcount), '人', `项目应配 <b>${n(ls.requiredHeadcount)} 人</b>（${diff >= 0 ? '+' : ''}${n(diff)}）· 全库在职 ${n(ls.totalActiveAll)}`, miniGauge(ls.requiredHeadcount > 0 ? Math.min(100, (ls.activeHeadcount / ls.requiredHeadcount) * 100) : 0, diff >= 0 ? 'teal' : 'warn'))
        }${
          metric('保安证持证人数', n(ls.securityCertCount), '人', `占管理部在职 <b>${certPct.toFixed(1)}%</b>`, miniGauge(certPct, certPct >= 85 ? 'teal' : 'mid'))
        }${
          metric('消控岗位应配', n(ls.fireRequiredHeadcount), '人', ls.fireCertCount != null ? `消控证持证 <b>${n(ls.fireCertCount)} 人</b>` : '消控证待证书子表聚合', miniGauge(ls.fireRequiredHeadcount > 0 && ls.fireCertCount != null ? Math.min(100, (ls.fireCertCount / ls.fireRequiredHeadcount) * 100) : 0, 'mid'))
        }${
          metric('当周人员净变动', `${net >= 0 ? '+' : ''}${net}`, '人', `入职 <b class="teal">${ls.currHires}</b> · 离职 <b class="orange">${ls.currExits}</b>（上周入 ${ls.priorHires} / 离 ${ls.priorExits}）`, `<div class="mini-split"><i class="split-in" style="width:${(ls.currHires / moveTotal * 100).toFixed(1)}%"></i><i class="split-out" style="width:${(ls.currExits / moveTotal * 100).toFixed(1)}%"></i></div>`)
        }</div><div class="inline-facts"><span>待离职 <b>${n(ls.pendingExitHeadcount)} 人</b></span><span>待入职 <b>${n(ls.pendingHireHeadcount)} 人</b></span><span>当周考勤应出勤 <b>${n(ls.dailyExpected)} 人次</b></span><span>当周已打卡 <b>${n(ls.dailyActual)} 人次</b></span>${btn('跳转班次出勤 →', 'jump', 'daily')}</div></section>`;
      }
      const a = Number(raw?.[2] || 0);
      const req = Number(raw?.[1] || 0);
      const pr = req > 0 ? (a / req) * 100 : null;
      const certCnt = Number(raw?.[5] || 0);
      const cr = a > 0 ? (certCnt / a) * 100 : null;
      const fireReq = Number(raw?.[8] || 0);
      const deptMove = (D.verified.personnel.weeklyMovement.projects || []).find(p => p.project === scope);
      const hCnt = deptMove?.hires ?? 0, eCnt = deptMove?.exits ?? 0, dNet = hCnt - eCnt;
      return `<section class="panel overview"><div class="overview-line"><div><h2>人员基本盘</h2><p class="overview-sub">${esc(scope)} 在职规模、资质与当周流动概况</p></div>${datePill(`实时 ${liveMeta.asOf}`)}</div><div class="metrics">${
        metric('在职人数', n(a), '人', `项目应配 <b>${n(req)} 人</b>`, miniGauge(pr ?? 0, (pr ?? 0) >= 100 ? 'teal' : 'warn'))
      }${
        metric('整体配置率', pr != null ? pr.toFixed(2) : '—', '%', '在职 / 项目应配', miniGauge(pr ?? 0, (pr ?? 0) >= 100 ? 'teal' : 'warn'))
      }${
        metric('保安证持证率', cr != null ? cr.toFixed(2) : '—', '%', `持证 <b>${n(certCnt)}</b> 人`, miniGauge(cr ?? 0, (cr ?? 0) >= 90 ? 'teal' : 'warn'))
      }${
        metric('当周人员净变动', `${dNet >= 0 ? '+' : ''}${dNet}`, '人', `入职 <b class="teal">${hCnt}</b> · 离职 <b class="orange">${eCnt}</b> · ${livePeriodText}`)
      }</div><div class="inline-facts"><span>消控岗位应配 <b>${n(fireReq)} 人</b></span><span>待离职档案 <b>${n(dept()?.roster.pending || 0)} 人</b></span></div></section>`;
    }
    if (isOwner) {
      const ageCurr = week === 'current' ? 145 : 152;
      return `<section class="panel overview"><div class="overview-line"><div><h2>人员基本盘</h2><p class="overview-sub">全公司岗位规模、资质覆盖与当日出勤概况（异常信号已在右侧栏同步呈现）</p></div>${datePill('人员快照 11/22')}</div><div class="metrics">${
        metric('在职人数', '2,685', '人', '项目应配 <b>2,635 人</b>（+50）', miniGauge(100, 'teal'))
      }${
        metric('保安证持证人数', '2,178', '人', '统计排除 70 人 · 依各组口径', miniGauge((2178 / (2685 - 70)) * 100, 'mid'))
      }${
        metric('消控证持证人数', '335', '人', '消控岗位应配 <b>262 人</b>', miniGauge(100, 'teal'))
      }${
        metric('周超龄人数', String(ageCurr), '人', week === 'current' ? `上周 152 人 ${deltaPill(145, 152, '人', true)}` : '按各项目年龄标准统计')
      }</div><div class="inline-facts"><span>今日离职 <b>2 人</b></span><span>今日应出勤 <b>1,856 人</b></span><span>今日已打卡 <b>1,111 人</b>（白班 1,110 / 1,165）</span>${btn('跳转当日四班次 →', 'jump', 'daily')}</div></section>`;
    }
    const useB2Legacy = !liveMeta && scope === '管理二部';
    const a = useB2Legacy ? verified.activeHeadcount : raw?.[2] || 0;
    const req = useB2Legacy ? verified.requiredHeadcount : raw?.[1] || 0;
    const pr = useB2Legacy ? verified.staffingRatePercent : raw?.[4];
    const cr = useB2Legacy ? verified.securityCertificateRatePercent : raw?.[7];
    const deptMove = liveMeta ? D.verified.personnel.weeklyMovement.projects.find(p => p.project === scope) : null;
    const deptHires = deptMove?.hires ?? 0;
    const deptExits = deptMove?.exits ?? 0;
    const deptNet = deptHires - deptExits;
    const fourthCard = liveMeta
      ? metric('当周人员净变动', `${deptNet >= 0 ? '+' : ''}${deptNet}`, '人', `入职 <b class="teal">${deptHires}</b> · 离职 <b class="orange">${deptExits}</b> · ${livePeriodText}`, deptHires + deptExits > 0 ? `<div class="mini-split"><i class="split-in" style="width:${(deptHires / (deptHires + deptExits) * 100).toFixed(1)}%"></i><i class="split-out" style="width:${(deptExits / (deptHires + deptExits) * 100).toFixed(1)}%"></i></div>` : '')
      : useB2Legacy
        ? metric('周人员净增', '+18', '人', '入职 <b class="teal">35</b> · 离职 <b class="orange">17</b> · 11/9–15', `<div class="mini-split"><i class="split-in" style="width:${(35 / 52 * 100).toFixed(1)}%"></i><i class="split-out" style="width:${(17 / 52 * 100).toFixed(1)}%"></i></div>`)
        : metric('超龄人数', n(R.age.groups.find(x => x[0] === scope)?.[week === 'current' ? 2 : 1] || 0), '人', currentPeriod());
    return `<section class="panel overview"><div class="overview-line"><div><h2>人员基本盘</h2><p class="overview-sub">${esc(scope)}在职规模、资质与周流动概况</p></div>${datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (useB2Legacy ? '人员快照 11/19' : '人员快照 11/22'))}</div><div class="metrics">${
      metric('在职人数', n(a), '人', `项目应配 <b>${n(req)} 人</b>`, miniGauge(req ? ((a / req) * 100) : 0, a >= req ? 'teal' : 'warn'))
    }${
      metric('整体配置率', pr ? Number(pr).toFixed(2) : '—', '%', `按人员情况口径 ${btn('口径', 'definition', 'staffing')}`, miniGauge(pr || 0, Number(pr) >= 100 ? 'teal' : 'warn'))
    }${
      metric('保安证持证率', cr ? Number(cr).toFixed(2) : '—', '%', `持证 <b>${n(useB2Legacy ? 618 : raw?.[5])}</b> 人`, miniGauge(cr || 0, Number(cr) >= 90 ? 'teal' : 'warn'))
    }${fourthCard}</div><div class="inline-facts"><span>消控岗位应配 <b>${n(useB2Legacy ? 50 : raw?.[8] || 0)} 人</b></span>${liveMeta ? '' : `<span>消控证持证 <b>${n(useB2Legacy ? 72 : raw?.[9] || 0)} 人</b></span><span>消控配置率 <b>${useB2Legacy ? '144.00' : raw?.[10] || '0'}%</b></span>`}${btn('查看人员与资质口径', 'definition', 'staffing')}</div></section>`;
  }

  function people() {
    const config = R.configExceptions.filter(x => isOwner || x[0] === scope);
    const pp = peopleProjects(), low = pp.filter(x => x[4] != null && x[4] < 1), full = pp.filter(x => x[4] >= 1), unknown = pp.filter(x => x[4] == null);
    const useB2Legacy = !liveMeta && scope === '管理二部';
    const ageNum = useB2Legacy ? 31 : R.age.groups.find(x => x[0] === scope)?.[week === 'current' ? 2 : 1] || 0;
    const deptMoveForAnchor = liveMeta && !isOwner ? D.verified.personnel.weeklyMovement.projects.find(p => p.project === scope) : null;
    const moveAnchorBadge = liveMeta
      ? (isOwner && liveMeta.liveSummary
          ? `${liveMeta.liveSummary.currHires - liveMeta.liveSummary.currExits >= 0 ? '+' : ''}${liveMeta.liveSummary.currHires - liveMeta.liveSummary.currExits}`
          : deptMoveForAnchor ? `${deptMoveForAnchor.hires - deptMoveForAnchor.exits >= 0 ? '+' : ''}${deptMoveForAnchor.hires - deptMoveForAnchor.exits}` : null)
      : (useB2Legacy ? '+18' : null);
    let html = anchors([
      ['overview', '人员概况'],
      ...(isOwner ? [['group-people', '各组四象限']] : []),
      ['configuration', '项目配置', config.length],
      ['certificates', '持证情况', isOwner ? null : `${low.length}/${pp.length}`],
      ['age', '超龄分布', liveMeta ? (ageNum || null) : (isOwner ? (week === 'current' ? 145 : 152) : (useB2Legacy ? 15 : ageNum))],
      ['movement', '流动与班次', moveAnchorBadge],
      ['ack', '阅知与预警'],
    ]);
    html += `<div id="overview">${peopleSummary()}</div>`;
    if (week === 'prior') {
      html += `<div class="period-boundary-bar">当前已切换为 <b>上期（11 月 2–8 日）</b>：本页「超龄人数」已同步切换为上期统计；人员基本盘、各组四象限、项目名册与证件预警为固定时点快照（11/22 或 11/19），不随周次变更。</div>`;
    }
    if (isOwner) html += companyPeople();
    html += configuration(config);
    html += certificates(low, full, unknown);
    html += ages();
    html += movement();
    html += daily();
    html += acknowledgments();
    html += peopleAlerts();
    return html;
  }

  function companyPeople() {
    const activeGroups = R.staffing.filter(x => Number(x[2]) > 0);
    const wi = week === 'current' ? 2 : 1;
    const ageOf = name => Number(R.age.groups.find(r => r[0] === name)?.[wi] ?? 0);
    const tbl = sortableTable('company-people', [
      { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => `<a class="project-link" href="${goDept(x[0])}">${esc(x[0])}</a>` },
      { key: 'active', label: '在职 / 应配', defaultDir: 'desc', sortValue: x => Number(x[2]), render: x => `${n(x[2])} <small class="muted">/ ${n(x[1])}</small>` },
      { key: 'staffRate', label: '配置率', defaultDir: 'asc', sortValue: x => Number(x[4]), render: x => ratebar(Number(x[4]), Number(x[4]) >= 100) },
      { key: 'certRate', label: '保安证持证率', defaultDir: 'asc', sortValue: x => Number(x[7]), render: x => ratebar(Number(x[7]), Number(x[7]) >= 90) },
      { key: 'age', label: '超龄 / 人', defaultDir: 'desc', sortValue: x => ageOf(x[0]), render: x => n(ageOf(x[0])) },
    ], activeGroups, { defaultKey: 'certRate', defaultDir: 'asc' });
    const split = `<div class="viz-split quadrant-split">
      <div class="viz-split-chart">${svgPeopleQuadrant(activeGroups, R.age.groups, wi)}</div>
      <div class="viz-split-table">${tbl}</div>
    </div>`;
    const helpPopover = `<span class="help-tip-wrap has-overlay-tip">
      <button type="button" class="help-tip-btn" aria-label="查看四象限矩阵说明">?</button>
      <div class="help-popover" role="tooltip">
        <div class="help-popover-title">配置率 × 保安证持证率 四象限矩阵</div>
        <p class="help-popover-desc">气泡面积代表各部门在职规模；悬浮或点击气泡查看指标详情（不自动跳转），查看部门明细请点击右侧表格中的部门名。</p>
        <div class="help-popover-list">
          <div><i class="swatch good"></i><span><b>双达标</b>：配置率 ≥100% 且持证率 ≥90%</span></div>
          <div><i class="swatch warn"></i><span><b>偏离标杆</b>：仅单项达标或持证率在 82%–90%</span></div>
          <div><i class="swatch bad"></i><span><b>持证 &lt;82%</b>：持证率偏低，建议优先补证</span></div>
        </div>
        <div class="help-popover-foot">虚线标杆：竖线 100% 人员配置率 · 横线 90% 保安证持证率</div>
      </div>
    </span>`;
    return panel('group-people', '各组人员配置与资质四象限', '左看气泡定位（悬浮或点击查看详情），右表默认按保安证持证率倒排 · 点击表头可切换排序，点击部门直达', split, btn('全部人员统计字段', 'definition', 'companyStaff'), `${helpPopover}${datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '快照 11/22')}`);
  }

  function configuration(records) {
    const known = records.filter(x => x[3] != null);
    const totalGap = sum(known, x => Math.max(0, x[2] - x[3]));
    const bands = filtered(R.configBands);
    const totals = [0, 0, 0, 0].map((_, i) => sum(bands, x => x[i + 1]));
    const bandSum = sum(totals) || 1;
    const activeCfgDept = isOwner && configDeptFilter && configDeptFilter !== 'all' ? configDeptFilter : 'all';
    const shownRecords = activeCfgDept !== 'all' ? records.filter(x => x[0] === activeCfgDept) : records;

    let topBar = `<div class="kpi-strip">
      <div class="kpi-chip"><span>明确人数</span><b class="num">${known.length}</b><small>项</small></div>
      <div class="kpi-chip warn"><span>已知总缺口</span><b class="num orange">${totalGap}</b><small>人待补编</small></div>
      <div class="kpi-chip muted-chip"><span>实配未返回</span><b class="num">${records.length - known.length}</b><small>项</small></div>
      ${bands.length ? `<div class="band-inline-pill"><span>周会档位（共 ${bandSum} 项）：</span>${totals.map((v, i) => `<em class="num">档${['0', '1', '2', '2.3'][i]} <b>${v}</b></em>`).join(' · ')}</div>` : ''}
    </div>`;

    const gapOf = r => r[3] == null ? null : Math.max(0, r[2] - r[3]);
    const rateOf = r => (r[3] != null && r[2] > 0) ? r[3] / r[2] : null;
    const gapTable = sortableTable('config-exceptions', [
      { key: 'project', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: r => r[1], render: r => link(r[1], 'configuration', r[0]) + (isOwner ? `<div class="hint">${esc(r[0])}</div>` : '') },
      { key: 'expected', label: '应配', defaultDir: 'desc', sortValue: r => Number(r[2]), render: r => n(r[2]) },
      { key: 'actual', label: '实配', defaultDir: 'desc', sortValue: r => r[3] == null ? null : Number(r[3]), render: r => r[3] == null ? '<span class="muted">未记录</span>' : n(r[3]) },
      { key: 'gap', label: '缺口', defaultDir: 'desc', sortValue: gapOf, tieBreaker: (a, b) => compareValues(rateOf(a), rateOf(b), 'asc'), render: r => r[3] == null ? '<span class="muted">—</span>' : `<b class="${r[2] - r[3] >= 3 ? 'red' : 'orange'}">-${n(Math.max(0, r[2] - r[3]))}</b>` },
      { key: 'rate', label: '实配标杆与缺口', defaultDir: 'asc', sortValue: rateOf, tieBreaker: (a, b) => compareValues(gapOf(a), gapOf(b), 'desc') || (b[2] - a[2]), render: r => svgGapLollipop(r[3], r[2], r[4]) },
    ], shownRecords, {
      defaultKey: 'rate',
      defaultDir: 'asc',
      cls: shownRecords.length > 12 ? 'scroll' : '',
      rowAttrs: r => `data-project="${esc(r[1])}"`,
      pageSize: 30,
    });

    let body = topBar;
    if (isOwner) {
      const cfgBanner = activeCfgDept !== 'all'
        ? `<div class="active-filter-banner"><span>当前联动：仅看 <b>${esc(activeCfgDept)}</b>（${shownRecords.length} / ${records.length} 项）</span><div class="list-actions compact-actions">${btn('进入该部看板 ↗', 'department', activeCfgDept, 'text-link')}${btn('清除筛选', 'clearconfigdept', '', 'text-link')}</div></div>`
        : '';
      body += `<div class="viz-split">
        <div class="viz-split-chart">${htmlBoardConfigComparison(R.boardConfig, activeCfgDept)}</div>
        <div class="viz-split-table">${cfgBanner}${gapTable}</div>
      </div>`;
      body += `<div class="strip"><span>左图原周会汇总 ${sum(R.boardConfig, x => x[1])} → ${sum(R.boardConfig, x => x[2])} 项；右侧项目清单来自另次查询（${records.length} 项），点左图部门就地过滤右表，点 ↗ 进入部门看板。</span>${btn('核对来源与范围', 'definition', 'configuration')}</div>`;
    } else {
      body += gapTable;
      if (!records.length) body += liveMeta ? note('本组当前暂无逐项目人员配置明细。') : demoNote('本组完整周配置明细未在历史采集中返回。下方保留原有项目和人员信息。');
      if (scope === '管理二部') {
        const adequate = R.projectStaffing.filter(x => x[1] > 0 && x[2] >= x[1]);
        const adequateTable = sortableTable('config-adequate', [
          { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => link(x[0], 'staffing') },
          { key: 'expected', label: '应配 / 人', defaultDir: 'desc', sortValue: x => x[1], render: x => x[1] },
          { key: 'actual', label: '实配 / 人', defaultDir: 'desc', sortValue: x => x[2], render: x => x[2] },
          { key: 'diff', label: '与应配差额', defaultDir: 'desc', sortValue: x => x[2] - x[1], render: x => x[2] - x[1] > 0 ? `<span class="teal">+${x[2] - x[1]}</span>` : '0' },
        ], adequate, { defaultKey: 'diff', defaultDir: 'desc', cls: 'table-calm' });
        body += `<details class="fold-block"><summary>展开项目名册中已达应配标准的 ${adequate.length} 个项目${liveMeta ? `（实时 ${liveMeta.asOf}）` : '（11 月 19 日名册）'}</summary>${adequateTable}</details>`;
        body += `<div class="strip"><span>周配置异常清单与项目名册分别保留统计日期。</span>${btn('查看配置口径', 'definition', 'configuration')}</div>`;
      }
    }
    return panel('configuration', '项目人员配置与缺口', isOwner ? '左图点击部门过滤右表（再点取消）· 右表默认按实配率倒排，点击表头切换排序' : '默认按实配率由低到高倒排（同率按缺口优先，未记录置底）· 点击表头可按缺口/应配等切换排序', body, btn('配置口径', 'definition', 'configuration'), datePill(liveMeta ? `实时 ${livePeriodText}` : '周报 11/9–15'));
  }

  function certificateSuperTable(rows, cls = '') {
    const gapOf = x => x[2] != null && x[3] != null ? Math.max(0, Number(x[2]) - Number(x[3])) : null;
    return sortableTable('dept-certs', [
      { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => link(x[0], 'certificate', scope) },
      { key: 'total', label: '统计人数', defaultDir: 'desc', sortValue: x => x[2] == null ? null : Number(x[2]), render: x => n(x[2]) },
      { key: 'certified', label: '持证人数', defaultDir: 'desc', sortValue: x => x[3] == null ? null : Number(x[3]), render: x => n(x[3]) },
      { key: 'gap', label: '差额 / 证', defaultDir: 'desc', sortValue: x => x[4] == null ? null : gapOf(x), render: x => { const gap = gapOf(x); return x[4] == null ? '<span class="muted">未计率</span>' : gap > 0 ? `<b class="${gap >= 6 ? 'red' : 'orange'}">差 ${gap} 证</b>` : '<span class="teal">已齐</span>'; } },
      { key: 'rate', label: '持证率', defaultDir: 'asc', sortValue: x => x[4] == null ? null : Number(x[4]) * 100, tieBreaker: (a, b) => compareValues(gapOf(a), gapOf(b), 'desc'), render: x => ratebar(x[4] == null ? null : x[4] * 100, x[4] >= 1) },
    ], rows, {
      defaultKey: 'rate',
      defaultDir: 'asc',
      cls,
      rowAttrs: x => `data-project="${esc(x[0])}"`,
    });
  }

  function certificates(low, full, unknown) {
    if (isOwner) {
      const certTable = sortableTable('company-certs', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => `<a class="project-link" href="${goDept(x[0])}">${esc(x[0])}</a>` },
        { key: 'certCount', label: '保安证持证 / 人', defaultDir: 'desc', sortValue: x => Number(x[5]), render: x => n(x[5]) },
        { key: 'certRate', label: '保安证持证率', defaultDir: 'asc', sortValue: x => Number(x[2]) > 0 ? Number(x[7]) : null, render: x => Number(x[2]) > 0 ? ratebar(Number(x[7]), Number(x[7]) >= 100) : '<span class="muted">无在管人员</span>' },
        { key: 'fireCount', label: '消控持证 / 应配', defaultDir: 'desc', sortValue: x => Number(x[9]), render: x => `${n(x[9])} <small class="muted">/ ${n(x[8])}</small>` },
        { key: 'fireRate', label: '消控满足率', defaultDir: 'asc', sortValue: x => Number(x[8]) > 0 ? Number(x[10]) : null, render: x => Number(x[8]) > 0 ? `<span class="badge ${Number(x[10]) >= 100 ? 'good' : 'warn'} num">${Number(x[10]).toFixed(1)}%</span>` : '<span class="muted">0.0%</span>' },
      ], R.staffing, {
        defaultKey: 'certRate',
        defaultDir: 'asc',
        pinBottom: x => Number(x[2]) === 0,
      });
      return panel('certificates', '保安证与消控证资质总览', '合一嵌入式排行表：默认按保安证持证率由低到高倒排 · 点击表头切换维度', certTable + `<div class="strip">${liveMeta ? '' : btn('查看管理二部项目持证清单 →', 'department', '管理二部')}<span>部门比例沿用各自适用人数与排除项。</span></div>`, btn('资质口径', 'definition', 'certificate'), datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '快照 11/22'));
    }

    const totalCount = low.length + full.length + unknown.length;
    const filterButtons = [
      ['low', `持证不足 (${low.length})`],
      ['unknown', `未记录比率 (${unknown.length})`],
      ['full', `100% 达标 (${full.length})`],
      ['all', `全部展开 (${totalCount})`],
    ];
    let body = `<div class="viz-split cert-split">
      <div class="viz-split-chart">${htmlCertWaffle(low, full, unknown, selectedProject, scope)}</div>
      <div class="viz-split-table">
        ${scope !== '管理二部' && !liveMeta ? demoNote('本组项目人数与资质分布为演示补充；上方部门汇总保留历史采集值。') : ''}
        <div class="filterbar compact">
          <div class="segmented" role="group" aria-label="项目持证筛选">
            ${filterButtons.map(([k, label]) => btn(label, 'certfilter', k, certFilter === k ? 'active' : '')).join('')}
          </div>
        </div>
        ${certFilter === 'low' ? certificateSuperTable(low, 'scroll')
          : certFilter === 'unknown' ? certificateSuperTable(unknown, 'table-calm')
          : certFilter === 'full' ? certificateSuperTable(full, 'table-calm scroll')
          : certificateSuperTable([...low, ...unknown, ...full], 'scroll')}
      </div>
    </div>`;
    return panel('certificates', '项目持证矩阵与差额核对', liveMeta ? `左看 ${totalCount} 项目全局达标占比与严重度，右表默认按持证率倒排 · 点击表头可按差额/人数切换排序` : '左看 47 项目全局达标占比与严重度，右表默认按持证率倒排 · 点击表头可按差额/人数切换排序', body, btn('资质口径', 'definition', 'certificate'), datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '名册 11/19'));
  }

  function ages() {
    const wi = week === 'current' ? 2 : 1;
    if (isOwner) {
      const sortedTop = [...R.age.groups].sort((a, b) => b[wi] - a[wi]);
      const totalCurr = sum(sortedTop, r => r[wi]) || 1;
      const maxAge = Math.max(...sortedTop.map(r => Math.max(r[1], r[2])), 1);
      const deptTable = sortableTable('company-age-depts', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: r => r[0], render: r => `<a class="project-link" href="${goDept(r[0])}">${esc(r[0])}</a>` },
        { key: 'curr', label: '上周→本周', defaultDir: 'desc', sortValue: r => r[wi], render: r => `<span class="muted num">${r[1]}</span> → <b>${r[2]}</b>` },
        { key: 'share', label: '占全司比', defaultDir: 'desc', sortValue: r => (r[wi] / totalCurr) * 100, render: r => { const share = (r[wi] / totalCurr) * 100; return share >= 30 ? `<span class="badge warn num">${share.toFixed(1)}%</span>` : `<span class="muted num">${share.toFixed(1)}%</span>`; } },
        { key: 'delta', label: '两周变化', defaultDir: 'desc', sortValue: r => r[2] - r[1], tieBreaker: (a, b) => b[2] - a[2], render: r => htmlTwoWeekBars(r[1], r[2], maxAge, { unit: '人', invertGood: true }) },
      ], R.age.groups, { defaultKey: 'curr', defaultDir: 'desc' });
      const maxProj = Math.max(...R.age.company.map(r => Math.max(r[1], r[2])), 1);
      const projTable = `<div class="subtable-card"><div class="subtable-head"><h3>全公司超龄集中项目</h3><span class="muted tiny">默认按当期人数降序 · 点击表头切换</span></div>${sortableTable('company-age-projects', [
        { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: r => r[0], render: r => r[0] === '其他' ? '其他项目汇总' : link(r[0], 'age', '全公司') },
        { key: 'curr', label: '上周→本周', defaultDir: 'desc', sortValue: r => r[wi], render: r => `<span class="muted num">${r[1]}</span> → <b>${r[2]}</b>` },
        { key: 'delta', label: '两周对比与变化', defaultDir: 'desc', sortValue: r => r[2] - r[1], tieBreaker: (a, b) => b[2] - a[2], render: r => htmlTwoWeekBars(r[1], r[2], maxProj, { unit: '人', invertGood: true }) },
      ], R.age.company, { defaultKey: 'curr', defaultDir: 'desc', pinBottom: r => r[0] === '其他' })}</div>`;
      return panel('age', '超龄人员部门集中度与重点项目', `管理三部 ${sortedTop[0]?.[wi] || 0} 人（占 ${(100 * (sortedTop[0]?.[wi] || 0) / totalCurr).toFixed(1)}%），左表对照各组两周变化，右表定位高发项目`, `<div class="viz-split equal-split"><div class="viz-split-table">${deptTable}</div><div class="viz-split-table">${projTable}</div></div>`, btn('统计口径', 'definition', 'age'), datePill(currentPeriod()));
    }

    const useB2Age = !liveMeta && scope === '管理二部';
    const rows = useB2Age ? D.verified.age.projects : [];
    const current = R.age.groups.find(r => r[0] === scope)?.[wi] || 0;
    const priorVal = R.age.groups.find(r => r[0] === scope)?.[1] || 0;
    let body = `<div class="kpi-strip">
      <div class="kpi-chip"><span>涉及超龄人数</span><b class="num">${useB2Age ? 31 : current}</b><small>人</small></div>
      ${useB2Age ? `<div class="kpi-chip warn"><span>涉及在管项目</span><b class="num">15 / 47</b><small>项 (31.9%)</small></div>` : ''}
      <div class="kpi-chip muted-chip"><span>两周对比</span>${deltaPill(useB2Age ? 31 : current, useB2Age ? 31 : priorVal, '人', true)}</div>
    </div>`;
    if (rows.length) {
      body += sortableTable('dept-age-projects', [
        { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: x => clean(x.project), render: x => link(clean(x.project), 'age') },
        { key: 'limit', label: '约定年龄上限', defaultDir: 'asc', sortValue: x => Math.min(...(x.ageLimits || [99])), render: x => `<span class="limit-tag">≤${x.ageLimits.join(' / ')} 岁</span>` },
        { key: 'prior', label: '上周 / 人', defaultDir: 'desc', sortValue: x => x.prior, render: x => x.prior },
        { key: 'current', label: '本周 / 人', defaultDir: 'desc', sortValue: x => x.current, render: x => `<b>${x.current}</b>` },
        { key: 'delta', label: '颗粒人数与两周变化', defaultDir: 'desc', sortValue: x => x.current - x.prior, tieBreaker: (a, b) => b.current - a.current, render: x => svgUnitDots(x.current, x.prior) },
      ], rows, { defaultKey: 'current', defaultDir: 'desc', rowAttrs: x => `data-project="${esc(clean(x.project))}"` });
    } else {
      const matches = R.age.company.filter(x => x[0] !== '其他' && dept()?.projects.some(p => p.name === x[0]));
      body += sortableTable('dept-age-projects-other', [
        { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => link(x[0], 'age') },
        { key: 'prior', label: '上周 / 人', defaultDir: 'desc', sortValue: x => x[1], render: x => x[1] },
        { key: 'current', label: '本周 / 人', defaultDir: 'desc', sortValue: x => x[2], render: x => x[2] },
      ], matches, { defaultKey: 'current', defaultDir: 'desc' });
      body += `<div class="strip"><span>已采集 ${matches.length} 个项目的明细；部门总人数独立来自周统计。</span></div>`;
    }
    return panel('age', '超龄人员项目分布', '按项目合同年龄上限逐项核对 · 默认按本周超龄人数降序，点击表头可切换排序', body, btn('统计口径', 'definition', 'age'), datePill(currentPeriod()));
  }

  function movement() {
    const m = D.verified.personnel.weeklyMovement;
    if (isOwner) {
      const maxR = Math.max(...D.departments.map(d => d.roster.active || 0), 1);
      const totalActive = sum(D.departments, x => x.roster.active) || 1;
      const moveTable = sortableTable('company-movement', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: d => d.name, render: d => `<a class="project-link" href="${goDept(d.name)}">${esc(d.name)}</a>` },
        { key: 'active', label: '在职档案 / 人', defaultDir: 'desc', sortValue: d => d.roster.active, render: d => n(d.roster.active) },
        { key: 'pending', label: '待离职档案 / 人', defaultDir: 'desc', sortValue: d => d.roster.pending, render: d => d.roster.pending > 0 ? `<b class="orange">${n(d.roster.pending)}</b>` : '0' },
        { key: 'share', label: '档案规模对照', defaultDir: 'desc', sortValue: d => d.roster.active / totalActive, render: d => `<div class="rate tone-share"><span class="bar-track wide"><i class="bar-fill" style="width:${clamp((d.roster.active / maxR) * 100).toFixed(1)}%"></i></span><span class="rate-value num">${((d.roster.active / totalActive) * 100).toFixed(1)}%</span></div>` },
      ], D.departments, { defaultKey: 'pending', defaultDir: 'desc' });
      const liveMoveStrip = liveMeta?.liveSummary
        ? `<span>当周全司入职 ${liveMeta.liveSummary.currHires} 人、离职 ${liveMeta.liveSummary.currExits} 人，净变动 ${liveMeta.liveSummary.currHires - liveMeta.liveSummary.currExits >= 0 ? '+' : ''}${liveMeta.liveSummary.currHires - liveMeta.liveSummary.currExits} 人。</span>`
        : `<span>管理二部本周入职 35 人、离职 17 人，净增 18 人（总流动 52 人次）。</span>${btn('下钻管理二部查看入离职瀑布 →', 'department', '管理二部')}`;
      return panel('movement', '各部在职与待离职档案规模', liveMeta ? '按待离职风险人数降序，点击表头可切换在职规模' : '合一嵌入式超级表（11 月 17 日档案快照）· 默认按待离职风险人数降序，点击表头可切在职规模', moveTable + `<div class="strip">${liveMoveStrip}</div>`, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '11/9–15 & 11/17'));
    }

    const useB2Move = !liveMeta && scope === '管理二部';
    const deptLiveMove = liveMeta ? (m.projects || []).find(p => p.project === scope) : null;
    const maxMove = Math.max(...(m.projects || []).map(p => Math.max(p.hires, p.exits)), 1);
    let body = useB2Move
      ? `<div class="viz-split">
          <div class="viz-split-chart">${svgMovementWaterfall(35, 17)}</div>
          <div class="viz-split-table">${sortableTable('dept-movement', [
            { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: p => clean(p.project), render: p => link(clean(p.project), 'movement') },
            { key: 'hires', label: '入职', defaultDir: 'desc', sortValue: p => p.hires, render: p => `<span class="teal">+${p.hires}</span>` },
            { key: 'exits', label: '离职', defaultDir: 'desc', sortValue: p => p.exits, tieBreaker: (a, b) => (a.hires - a.exits) - (b.hires - b.exits), render: p => p.exits > 0 ? `<span class="orange">-${p.exits}</span>` : '0' },
            { key: 'net', label: '净变动', defaultDir: 'asc', sortValue: p => p.hires - p.exits, render: p => `<b class="${p.hires - p.exits >= 0 ? 'teal' : 'orange'}">${p.hires - p.exits > 0 ? '+' : ''}${p.hires - p.exits}</b>` },
            { key: 'viz', label: '离职 ← 0 → 入职', render: p => divergingBar(p.hires, p.exits, maxMove) },
          ], m.projects, { defaultKey: 'exits', defaultDir: 'desc', cls: 'scroll' })}</div>
        </div>`
      : `<div class="kpi-strip"><div class="kpi-chip"><span>在职档案</span><b class="num">${n(dept()?.roster.active || 0)}</b><small>人</small></div><div class="kpi-chip warn"><span>待离职档案</span><b class="num">${n(dept()?.roster.pending || 0)}</b><small>人</small></div>${deptLiveMove ? `<div class="kpi-chip"><span>当周入职</span><b class="num teal">+${deptLiveMove.hires}</b><small>人</small></div><div class="kpi-chip warn"><span>当周离职</span><b class="num orange">-${deptLiveMove.exits}</b><small>人</small></div>` : ''}</div>`;
    if (dept()) body += `<div class="strip"><span>${liveMeta ? `人员档案状态：在职 ${n(dept().roster.active)} 人，待离职 ${n(dept().roster.pending)} 人。` : `11/17 人员档案状态：在职 ${n(dept().roster.active)} 人，待离职 ${n(dept().roster.pending)} 人。`}</span>${btn('查看记录口径', 'definition', 'movement')}</div>`;
    return panel('movement', liveMeta ? '本组人员档案与当周流动' : '周人员流动瀑布与项目双向分布', liveMeta ? '按当前周次统计本组在职、待离职及入离职变动' : '左看部门总入离职桥接损耗，右表默认按离职人数降序定位高流失项目 · 点击表头可切换净变动/入职', body, liveMeta ? '' : `<div class="viz-legend"><span><i class="swatch warn"></i>离职</span><span><i class="swatch good"></i>入职</span></div>`, datePill(liveMeta ? `实时 ${livePeriodText}` : '11/9–15'));
  }

  function daily() {
    const rows = (isOwner || liveMeta) ? R.daily.filter(x => x[0] !== '合计' && !x[0].includes('总')) : D.demo.dailyB2;
    const shiftCards = `<div class="shift-arc-grid">${rows.map(x => svgShiftArcCard(x[0], x[1], x[2])).join('')}</div>`;
    if (liveMeta) {
      return panel('daily', '当周班次出勤概况', '按岗位班次汇总当周应出勤与实际打卡人次', rows.length ? `${shiftCards}<div class="strip"><span>合计应出勤 <b>${n(sum(rows, x => x[1]))}</b> 人次 · 已打卡 <b>${n(sum(rows, x => x[2]))}</b> 人次</span></div>` : note('所选周次暂无考勤打卡记录。'), '', datePill(`实时 ${livePeriodText}`));
    }
    return panel('daily', '当日四班次出勤仪表', '半圆弧直接集成已打卡与应出勤（夜班未到开班时刻采用虚线待开班态，不再堆叠重复表格）', `${!isOwner ? demoNote('本组当日班次为演示补充，截至 10:00；夜班尚未开始。') : note('快照未记录具体采集时刻；夜班打卡为 0 属待开班状态，需结合班次时刻核对。')}${shiftCards}<div class="strip"><span>合计应出勤 <b>${n(sum(rows, x => x[1]))}</b> 人 · 已打卡 <b>${n(sum(rows, x => x[2]))}</b> 人 · 今日离职 <b>${isOwner ? '2' : '1'}</b> 人${!isOwner ? '（演示）' : ''}</span></div>`, '', datePill(isOwner ? '快照 11/22' : '演示补充', isOwner ? '' : 'demo'));
  }

  function acknowledgments() {
    const a = R.acknowledgments.find(x => x[0] === scope);
    const unread = filtered(R.ackProjects);
    const unreadTable = unread.length
      ? sortableTable('ack-unread', [
          { key: 'dept', label: isOwner ? '部门 / 主职部门' : '主职部门', isText: true, defaultDir: 'asc', sortValue: x => (isOwner ? x[0] + ' · ' : '') + x[1], render: x => (isOwner ? x[0] + ' · ' : '') + x[1] },
          { key: 'prior', label: '上周未读', defaultDir: 'desc', sortValue: x => Number(x[2]), render: x => x[2] },
          { key: 'curr', label: '本周未读', defaultDir: 'desc', sortValue: x => Number(x[3]), render: x => x[3] },
        ], unread, { defaultKey: 'curr', defaultDir: 'desc' })
      : '';
    let body = '';
    if (isOwner) {
      const companyAckTable = sortableTable('company-ack', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => x[0] },
        { key: 'prior', label: '上周阅知率', defaultDir: 'asc', sortValue: x => parsePct(x[1]), render: x => x[1] },
        { key: 'curr', label: '本周阅知率', defaultDir: 'asc', sortValue: x => parsePct(x[2]), tieBreaker: (a, b) => Number(b[3]) - Number(a[3]), render: x => ratebar(parseFloat(x[2]), true) },
        { key: 'unread', label: '未读 / 次', defaultDir: 'desc', sortValue: x => Number(x[3]), render: x => x[3] },
      ], R.acknowledgments, { defaultKey: 'curr', defaultDir: 'asc' });
      if (unread.length) {
        const leftPane = `<div class="subtable-card"><div class="subtable-head"><h3>各部门阅知率排行</h3><span class="muted tiny">默认按本周阅知率倒排 · 点击表头切换</span></div>${companyAckTable}</div>`;
        const rightPane = `<div class="subtable-card"><div class="subtable-head"><h3>未读主职部门明细</h3><span class="muted tiny">默认按本周未读降序 · 共 ${unread.length} 项</span></div>${unreadTable}</div>`;
        body += `<div class="viz-split equal-split"><div class="viz-split-table">${leftPane}</div><div class="viz-split-table">${rightPane}</div></div>`;
      } else {
        body += companyAckTable;
      }
    } else {
      body += `<div class="kpi-strip"><div class="kpi-chip good"><span>本周阅知率</span><b class="num">${a?.[2] || '—'}</b></div><div class="kpi-chip muted-chip"><span>上周</span><b class="num">${a?.[1] || '—'}</b></div><div class="kpi-chip warn"><span>本周未读</span><b class="num orange">${a?.[3] || 0}</b><small>次</small></div></div>`;
      if (unread.length) {
        body += `<div class="mini-title">未读主职部门明细</div>` + unreadTable;
      }
    }
    body += `<div class="strip"><span>${isOwner ? '公司未读合计 12 次（上周 25 次）。' : scope === '管理二部' ? '本组未读合计 5 次；已采集明细对应 3 次。' : '明细为历史采集记录。'}</span>${btn('阅知口径', 'definition', 'ack')}</div>`;
    return panel('ack', '周报阅知情况', '默认按本周阅知率倒排（未读最多优先）· 点击表头可切换排序', body, '', datePill(liveMeta ? `实时 ${livePeriodText}` : '11/9–15'));
  }

  function peopleAlerts() {
    const list = (isOwner || liveMeta) ? R.peopleAlerts : D.demo.alertsB2;
    const maxA = Math.max(...list.map(x => Number(x[1]) || 0), 1);
    const colCls = list.length === 8 ? ' four-col' : list.length === 6 ? ' three-col' : '';
    const showDemo = !isOwner && !liveMeta;
    return panel('alerts', '人员合规与证件预警', '当前存量独立于周统计 · 点击卡片查看处理说明', `<div class="chips${colCls}">${list.map(x => {
      const cnt = Number(x[1]) || 0;
      const level = cnt === 0 ? 'calm' : cnt / maxA >= 0.5 ? 'high' : 'mid';
      return btn(`<div class="chip-top"><small>${esc(x[0])}</small><i class="chip-dot ${level}"></i></div><b class="num">${cnt}<small>条</small></b><span class="chip-meter"><i style="width:${clamp((cnt / maxA) * 100).toFixed(1)}%"></i></span>`, 'alert', { name: x[0], count: x[1], demo: showDemo }, `chip level-${level}`);
    }).join('')}</div>${showDemo ? demoNote('本组证件与合同预警数量为演示补充。') : ''}`, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (isOwner ? '存量 11/22' : '演示补充'), showDemo ? 'demo' : ''));
  }

  function longPage() {
    const repeatsCount = findScopeRepeats().length;
    const attGroups = isOwner ? D.departments : dept() ? [dept()] : [];
    const attDiff = sum(attGroups, d => Math.max(0, (d[week]?.expected || 0) - (d[week]?.actual || 0)));
    const nav = [
      ['overview', '项目规模', ''],
      ['attendance', '排班与 14 天打卡', attDiff > 0 ? `<span class="tab-badge warn num">差${attDiff}</span>` : ''],
      ['inspection', '督导检查与帕累托', repeatsCount > 0 ? `<span class="tab-badge danger num">复现${repeatsCount}</span>` : ''],
      ['dynamics', '项目动态', ''],
    ];
    return `<div class="subnav-segmented" role="group" aria-label="长保项目视图">${nav.map(([k, v, tag]) => btn(`<span>${v}</span>${tag}`, 'longview', k, `subnav-btn ${longView === k ? 'active' : ''}`)).join('')}</div>` + ({ overview: longOverview, attendance, inspection, dynamics }[longView] || longOverview)();
  }

  function longOverview() {
    const groups = filtered(R.projectManagement.long);
    const v = isOwner ? R.projectManagement.longTotals : groups[0]?.slice(1) || [0, 0, 0, 0, 0, 0];
    const totalP = Math.max(1, Number(v[0]) || 1);
    const repeatsCount = findScopeRepeats().length;
    const sizeStrip = `<div class="viz-compact"><div class="viz-compact-head"><span>项目体量结构（小 / 中 / 大型）</span><small>共 ${n(v[0])} 项</small></div><div class="distribution"><i class="seg-sm" style="width:${(v[1] / totalP * 100).toFixed(1)}%"></i><i class="seg-md" style="width:${(v[2] / totalP * 100).toFixed(1)}%"></i><i class="seg-lg" style="width:${(v[3] / totalP * 100).toFixed(1)}%"></i></div><div class="distribution-legend"><span><i class="swatch s-sm"></i>小型 <b>${n(v[1])}</b> (${(v[1] / totalP * 100).toFixed(0)}%)</span><span><i class="swatch s-md"></i>中型 <b>${n(v[2])}</b> (${(v[2] / totalP * 100).toFixed(0)}%)</span><span><i class="swatch s-lg"></i>大型 <b>${n(v[3])}</b> (${(v[3] / totalP * 100).toFixed(0)}%)</span></div></div>`;
    let html = `<section class="panel overview"><div class="overview-line"><div><h2>在管长保项目</h2><p class="overview-sub">在管规模、体量构成与新增结项动态</p></div>${datePill(liveMeta ? `实时 ${livePeriodText}` : '项目统计 11/16–22')}</div><div class="metrics">${metric('项目总数', n(v[0]), '项', '依周会项目规模口径')}${metric('小型项目', n(v[1]), '项', '按原项目分类')}${metric('中型项目', n(v[2]), '项', '按原项目分类')}${metric('大型项目', n(v[3]), '项', '按原项目分类')}</div>${sizeStrip}<div class="inline-facts"><span>上周新增 <b class="teal">+${v[5]} 项</b></span><span>上周结项 <b class="orange">-${v[4]} 项</b></span>${repeatsCount > 0 ? btn(`直达 ${repeatsCount} 项跨周督导复现 →`, 'longview', 'inspection', 'text-link danger-link') : ''}${btn('进入排班与 14 天打卡 →', 'longview', 'attendance')}${btn('查看岗位与队长变化 →', 'longview', 'dynamics')}</div></section>`;

    if (isOwner) {
      const maxG = Math.max(...groups.map(x => x[1]), 1);
      const scaleTable = sortableTable('long-scale', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x[0], render: x => `<a class="project-link" href="${goDept(x[0])}">${esc(x[0])}</a>` },
        { key: 'total', label: '项目总数', defaultDir: 'desc', sortValue: x => Number(x[1]), render: x => `<b>${x[1]}</b>` },
        { key: 'large', label: '小 / 中 / 大', defaultDir: 'desc', sortValue: x => Number(x[4]), render: x => `<span class="muted num">${x[2]} / ${x[3]} / <b>${x[4]}</b></span>` },
        { key: 'dist', label: '体量结构分布', render: x => `<div class="hbar-stack inline-stack"><i class="seg-sm" style="width:${(x[2] / maxG * 100).toFixed(1)}%"></i><i class="seg-md" style="width:${(x[3] / maxG * 100).toFixed(1)}%"></i><i class="seg-lg" style="width:${(x[4] / maxG * 100).toFixed(1)}%"></i></div>` },
        { key: 'net', label: '新增 / 结项', defaultDir: 'asc', sortValue: x => Number(x[6]) - Number(x[5]), render: x => `<span class="teal num">+${x[6]}</span> / <span class="orange num">-${x[5]}</span>` },
      ], groups, { defaultKey: 'total', defaultDir: 'desc' });
      html += panel('project-scale', '各组长保规模与体量构成', '嵌入式堆叠条超级表：默认按项目总数降序 · 点击表头可按大型项目数或净增减排序', scaleTable, '', datePill(liveMeta ? `实时 ${livePeriodText}` : '11/16–22'));
    }

    const projs = isOwner ? D.departments.flatMap(d => d.projects.map(p => ({ ...p, department: d.name }))) : dept()?.projects || [];
    const allB2 = scope === '管理二部' ? D.verified.projectPeople.projects : null;
    const attRateOf = p => (p[week] && p[week].expected > 0) ? (100 * p[week].actual / p[week].expected) : null;
    const attGapOf = p => p[week] ? (p[week].expected - p[week].actual) : null;
    const projListTable = allB2
      ? sortableTable('long-b2-roster', [
          { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: p => clean(p.project), render: p => link(clean(p.project), 'project') },
          { key: 'expected', label: '应配 / 人', defaultDir: 'desc', sortValue: p => Number(p.expected), render: p => p.expected },
          { key: 'actual', label: '实配 / 人', defaultDir: 'desc', sortValue: p => Number(p.actual), render: p => p.actual },
          { key: 'certs', label: '保安证 / 人', defaultDir: 'desc', sortValue: p => Number(p.certificateCount), render: p => p.certificateCount },
        ], allB2, { defaultKey: 'expected', defaultDir: 'desc', cls: 'scroll', pageSize: 30 })
      : sortableTable('long-project-list', [
          { key: 'project', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: p => p.name, render: p => link(p.name, 'attendance', p.department || scope) + (isOwner ? `<div class="hint">${esc(p.department)}</div>` : '') },
          { key: 'expected', label: '应出勤 / 人次', defaultDir: 'desc', sortValue: p => p[week]?.expected ?? null, render: p => p[week] ? p[week].expected : '<span class="muted">未记录</span>' },
          { key: 'actual', label: '打卡 / 人次', defaultDir: 'desc', sortValue: p => p[week]?.actual ?? null, render: p => p[week] ? p[week].actual : '<span class="muted">未记录</span>' },
          { key: 'matrix', label: '14 天考勤微矩阵', render: p => svgSparkMatrix14(p.days, D.dates, week) },
          { key: 'rate', label: '打卡率', defaultDir: 'asc', sortValue: attRateOf, tieBreaker: (a, b) => compareValues(attGapOf(a), attGapOf(b), 'desc'), render: p => p[week] ? ratebar(100 * p[week].actual / (p[week].expected || 1), true) : ratebar(null, true) },
        ], projs, { defaultKey: 'rate', defaultDir: 'asc', cls: 'scroll', pageSize: 30 });

    html += panel('project-list', isOwner ? '全公司考勤在管项目清单' : '本组在管项目清单', allB2 ? `${allB2.length} 个在管项目 · 默认按应配规模降序，点击表头可切换排序` : `${projs.length} 个项目有周考勤记录 · 默认按打卡率由低到高倒排，点击表头可切换排序`, projListTable, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (allB2 ? '名册 11/19' : currentPeriod())));

    const showContractDemo = !isOwner && !liveMeta;
    html += panel('contract-alerts', '项目合同到期预警', '到期与临期合同存量', `<div class="chips">${((isOwner || liveMeta) ? R.financeAlerts.slice(0, 2) : [['合同逾期', 1], ['合同临期', 8]]).map(x => btn(`<div class="chip-top"><small>${esc(x[0])}</small><i class="chip-dot ${x[0].includes('逾期') ? 'high' : 'mid'}"></i></div><b class="num">${x[1]}<small>条</small></b>`, 'alert', { name: x[0], count: x[1], demo: showContractDemo }, `chip level-${x[0].includes('逾期') ? 'high' : 'mid'}`)).join('')}</div>${showContractDemo ? demoNote('本组合同预警为演示补充，展示到期项目的处理入口。') : ''}`, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (isOwner ? '预警 11/22' : '演示补充'), showContractDemo ? 'demo' : ''));
    return html;
  }

  function attendance() {
    const groups = isOwner ? D.departments : dept() ? [dept()] : [];
    const expected = sum(groups, d => d[week].expected), actual = sum(groups, d => d[week].actual);
    const priorExp = sum(groups, d => d.prior.expected), priorAct = sum(groups, d => d.prior.actual);
    const currRate = expected ? (100 * actual / expected) : 0, priorRate = priorExp ? (100 * priorAct / priorExp) : 0;
    const currDiff = expected - actual, priorDiff = priorExp - priorAct;

    let html = `<section class="panel overview"><div class="overview-line"><div><h2>排班与打卡分析</h2><p class="overview-sub">同长度 7 天周期对比 · 行内 14 天热力微矩阵直观区分偶发漏打与持续缺口</p></div>${datePill(currentPeriod())}</div><div class="metrics">${
      metric('应出勤', n(expected), '人次', '排班计划人数累计')
    }${
      metric('已记录打卡', n(actual), '人次', '关联到排班的打卡记录')
    }${
      metric('打卡率', rate(actual, expected), '', week === 'current' ? `上周 ${priorRate.toFixed(1)}% ${deltaPill(Number(currRate.toFixed(1)), Number(priorRate.toFixed(1)), '%', false)}` : '当前查看上周', miniGauge(currRate, currRate >= 95 ? 'teal' : 'warn'))
    }${
      metric('记录差额', n(currDiff), '人次', week === 'current' ? `上周 ${n(priorDiff)} 人次 ${deltaPill(currDiff, priorDiff, '', true)}` : '需结合调班/请假/补卡核对')
    }</div></section>`;

    if (isOwner) {
      const prOf = d => d.prior.expected ? (d.prior.actual / d.prior.expected) * 100 : null;
      const crOf = d => d.current.expected ? (d.current.actual / d.current.expected) * 100 : null;
      const actOf = d => d[week].expected ? (d[week].actual / d[week].expected) * 100 : null;
      const deptAttTable = sortableTable('dept-attendance', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: d => d.name, render: d => `<a class="project-link" href="${goDept(d.name)}">${esc(d.name)}</a>` },
        { key: 'prior', label: '上周打卡 / 应出', defaultDir: 'asc', sortValue: prOf, render: d => `<span class="muted num">${n(d.prior.actual)} / ${n(d.prior.expected)}</span>` },
        { key: 'delta', label: '两周打卡率变化', defaultDir: 'asc', sortValue: d => (crOf(d) ?? 0) - (prOf(d) ?? 0), render: d => htmlTwoWeekBars(prOf(d) ?? 0, crOf(d) ?? 0, 100, { unit: '%', invertGood: false, decimals: 1, showPairText: true }) },
        { key: 'curr', label: '本周打卡 / 应出', defaultDir: 'asc', sortValue: crOf, render: d => `<span class="num">${n(d.current.actual)} / ${n(d.current.expected)}</span>` },
        { key: 'diff', label: '当期差额 / 人次', defaultDir: 'desc', sortValue: d => d[week].expected - d[week].actual, render: d => { const diff = d[week].expected - d[week].actual; return `<b class="${diff >= 60 ? 'red' : diff > 0 ? 'orange' : ''}">${n(diff)}</b>`; } },
        { key: 'rate', label: '当期打卡率', defaultDir: 'asc', sortValue: actOf, tieBreaker: (a, b) => (b[week].expected - b[week].actual) - (a[week].expected - a[week].actual), render: d => ratebar(actOf(d), true) },
      ], groups, { defaultKey: 'rate', defaultDir: 'asc' });
      html += panel('dept-attendance', '各组两周打卡率与差额排行', '合一嵌入式超级表（默认按当期打卡率由低到高倒排 · 点击表头可按差额/降幅切换）', deptAttTable, '', datePill('两周对比'));
    }

    const projs = groups.flatMap(d => d.projects.map(p => ({ ...p, department: d.name })));
    const gapOf = p => (p?.[week] ? p[week].expected - p[week].actual : null);
    const rateOf = p => (p?.[week] && p[week].expected > 0 ? (100 * p[week].actual / p[week].expected) : null);
    const maxDiff = Math.max(...projs.map(p => Math.max(0, gapOf(p) || 0)), 1);
    const projAttTable = sortableTable('project-attendance', [
      { key: 'project', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: p => p.name, render: p => link(p.name, 'attendance', p.department) + (isOwner ? `<div class="hint">${esc(p.department)}</div>` : '') },
      { key: 'expected', label: '应出勤', defaultDir: 'desc', sortValue: p => p[week]?.expected ?? null, render: p => p[week] ? p[week].expected : '<span class="muted">未记录</span>' },
      { key: 'actual', label: '已打卡', defaultDir: 'desc', sortValue: p => p[week]?.actual ?? null, render: p => p[week] ? p[week].actual : '<span class="muted">未记录</span>' },
      { key: 'diff', label: '记录差额', defaultDir: 'desc', sortValue: gapOf, tieBreaker: (a, b) => compareValues(rateOf(a), rateOf(b), 'asc'), render: p => { const w = p[week]; if (!w) return '<span class="muted">未记录</span>'; const diff = w.expected - w.actual; const gapW = clamp((Math.max(0, diff) / maxDiff) * 100); return `<div class="gap-cell"><b class="${diff >= 30 ? 'red' : diff > 0 ? 'orange' : ''}">${diff}</b><span class="gap-mini"><i style="width:${gapW.toFixed(0)}%"></i></span></div>`; } },
      { key: 'matrix', label: '14 天逐日热力微矩阵', render: p => svgSparkMatrix14(p.days, D.dates, week) },
      { key: 'rate', label: '打卡率', defaultDir: 'asc', sortValue: rateOf, tieBreaker: (a, b) => compareValues(gapOf(a), gapOf(b), 'desc'), render: p => p[week] ? ratebar(p[week].actual / (p[week].expected || 1) * 100, true) : ratebar(null, true) },
    ], projs, { defaultKey: 'diff', defaultDir: 'desc', cls: 'scroll', rowAttrs: p => `data-project="${esc(p.name)}"`, pageSize: 30 });
    html += panel('attendance', '项目打卡明细与 14 天连续微矩阵', '默认按当期记录差额降序（可点表头按打卡率倒排）· 微矩阵左 7 格上周、右 7 格本周', projAttTable, '', datePill(currentPeriod()));

    const sg = filtered(R.scheduleGroups);
    let schedBody = isOwner
      ? sortableTable('dept-schedule', [
          { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: r => r[0], render: r => r[0] },
          { key: 'pReq', label: '上周应排', defaultDir: 'desc', sortValue: r => Number(r[1]), render: r => r[1] },
          { key: 'pSch', label: '上周已排', defaultDir: 'desc', sortValue: r => Number(r[2]), render: r => r[2] },
          { key: 'cReq', label: '本周应排', defaultDir: 'desc', sortValue: r => Number(r[4]), render: r => r[4] },
          { key: 'cSch', label: '本周已排', defaultDir: 'desc', sortValue: r => Number(r[5]), render: r => r[5] },
          { key: 'rate', label: '当期排班率', defaultDir: 'asc', sortValue: r => parsePct(r[week === 'current' ? 6 : 3]), render: r => ratebar(parseFloat(r[week === 'current' ? 6 : 3]), true) },
        ], sg, { defaultKey: 'rate', defaultDir: 'asc' })
      : `<div class="kpi-strip"><div class="kpi-chip"><span>应排</span><b class="num">${sg[0]?.[week === 'current' ? 4 : 1] || 0}</b></div><div class="kpi-chip"><span>已排</span><b class="num">${sg[0]?.[week === 'current' ? 5 : 2] || 0}</b></div><div class="kpi-chip good"><span>排班率</span><b class="num">${sg[0]?.[week === 'current' ? 6 : 3] || '0%'}</b></div></div>`;
    if (scope === '管理二部' || isOwner) {
      const schReq = p => week === 'current' ? p.required : p.priorRequired;
      const schDone = p => week === 'current' ? p.scheduled : p.priorScheduled;
      const schRate = p => schReq(p) ? (100 * schDone(p) / schReq(p)) : null;
      const schProjTable = sortableTable('project-schedule', [
        { key: 'project', label: '项目', isText: true, defaultDir: 'asc', sortValue: p => p.name, render: p => link(p.name, 'attendance', '管理二部') },
        { key: 'req', label: '应排', defaultDir: 'desc', sortValue: schReq, render: schReq },
        { key: 'done', label: '已排', defaultDir: 'desc', sortValue: schDone, render: schDone },
        { key: 'rate', label: '排班率', defaultDir: 'asc', sortValue: schRate, tieBreaker: (a, b) => (schReq(b) - schDone(b)) - (schReq(a) - schDone(a)), render: p => rate(schDone(p), schReq(p)) },
      ], R.schedule, { defaultKey: 'rate', defaultDir: 'asc', cls: 'table-calm scroll', pageSize: 30 });
      schedBody += `<details class="fold-block" id="schedule-projects"><summary>展开管理二部 40 个项目的排班明细（${currentPeriod()}，默认按排班率倒排）</summary>${schProjTable}</details>`;
    }
    html += panel('schedule', '排班完成情况', '默认按当期排班率由低到高倒排 · 点击表头可按应排/已排切换', schedBody, '', datePill(currentPeriod()));
    return html;
  }

  function inspectionRecords(both = false) {
    return R.inspections.records.filter(r => (isOwner || r.department === scope) && (both || ((r.date >= '2026-11-09') === (week === 'current'))));
  }

  function findScopeRepeats() {
    const allRecs = R.inspections.records.filter(r => isOwner || r.department === scope);
    const currNeg = allRecs.filter(r => r.date >= '2026-11-09' && r.points < 0);
    const out = [];
    const seen = new Set();
    for (const c of currNeg) {
      const key = `${c.department}::${c.project}::${c.item}`;
      if (seen.has(key)) continue;
      const before = allRecs.find(p => p.department === c.department && p.project === c.project && p.item === c.item && p.date < '2026-11-09' && p.points < 0);
      if (before) {
        seen.add(key);
        out.push({ current: c, before });
      }
    }
    return out.sort((a, b) => a.current.points - b.current.points);
  }

  function inspection() {
    const ins = isOwner ? R.inspections.total : R.inspections.groups.find(x => x.name === scope);
    const rec = inspectionRecords();
    if (!ins) return panel('inspection', '督导检查', '本组不在长保督导统计范围', `<div class="panel-body">可在临保项目页查看执行与结算事项。</div>`);
    const currScore = week === 'current' ? ins.current : ins.prior;
    const repeats = findScopeRepeats();

    let html = `<section class="panel overview"><div class="overview-line"><div><h2>督导检查与跨周复现追踪</h2><p class="overview-sub">检查频次、次均扣分、帕累托主因与跨周同项复现联合核对</p></div>${datePill(currentPeriod())}</div><div class="metrics">${
      metric('检查次数', week === 'current' ? n(ins.checks) : n(new Set(rec.map(x => x.project + x.date)).size), '次', week === 'current' ? '按生效检查报告统计' : '按已采集日期与项目归并')
    }${
      metric('覆盖项目', week === 'current' ? n(ins.covered) : n(new Set(rec.map(x => x.project)).size), '项', '点击项目在右侧检视两周原单')
    }${
      metric('扣分合计', n(currScore), '分', week === 'current' ? `上周 ${ins.prior} 分 ${deltaPill(ins.current, ins.prior, '分', true)}` : '当前选择上周')
    }${
      metric('跨周同项复现', String(repeats.length), '项', repeats.length ? `最高单次扣 ${Math.max(...repeats.map(r => Math.abs(r.current.points)))} 分` : '当前范围无跨周同项扣分')
    }</div><div class="inline-facts"><span>常保加分项 <b>${week === 'current' ? n(ins.bonus) : n(sum(rec.filter(x => x.type === '加分项'), x => x.count))} 项</b></span>${scope === '管理二部' ? `<span>否决项 <b>0 项</b></span><span>本周内重复 <b>0 项</b></span>` : ''}</div></section>`;

    if (repeats.length) {
      html += `<section class="panel repeat-panel" id="repeat-spotlight"><div class="panel-head"><div class="panel-title-wrap"><div class="panel-title-row"><h2>跨周同项复现清单</h2>${badge(`${repeats.length} 项重点督办`, 'danger')}</div><p>同一项目、同一具体检查项在连续两周均出现扣分（完整列出，不隐瞒任何高分项）</p></div></div><div class="repeat-grid">${
        repeats.map(({ current: c, before: b }) => `<button type="button" class="repeat-card" data-action="detail" data-value="${esc(JSON.stringify({ name: c.project, kind: 'inspection', group: c.department }))}">
          <div class="repeat-card-top">
            <strong>${esc(c.project)}</strong>
            ${isOwner ? `<span class="badge">${esc(c.department)}</span>` : ''}
            <span class="badge danger num">${b.points}分 → ${c.points}分</span>
          </div>
          <p class="repeat-item-text">${esc(c.item)}</p>
          <div class="repeat-timeline num"><span>上周 ${esc(b.date.slice(5))}</span><i>──▶</i><span>本周 ${esc(c.date.slice(5))}</span></div>
        </button>`).join('')
      }</div></section>`;
    }

    if (isOwner) {
      const maxScore = Math.max(...R.inspections.groups.map(x => Math.max(x.prior, x.current)), 1);
      const avgOf = x => x.checks ? (x.current / x.checks) : 0;
      const insGroupTable = sortableTable('inspection-groups', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => `<a class="project-link" href="${goDept(x.name)}">${esc(x.name)}</a>` },
        { key: 'checks', label: '检查 / 覆盖', defaultDir: 'desc', sortValue: x => x.checks, render: x => `${x.checks} <small class="muted">/ 覆${x.covered}</small>` },
        { key: 'avg', label: '次均扣分', defaultDir: 'desc', sortValue: avgOf, render: x => { const avg = avgOf(x); return `<b class="${avg >= 2.5 ? 'orange' : 'teal'}">${avg.toFixed(2)}</b>`; } },
        { key: 'curr', label: '上周→本周', defaultDir: 'desc', sortValue: x => week === 'current' ? x.current : x.prior, render: x => `${x.prior} → <b>${x.current}</b>` },
        { key: 'delta', label: '两周变化', defaultDir: 'desc', sortValue: x => x.current - x.prior, render: x => htmlTwoWeekBars(x.prior, x.current, maxScore, { unit: '分', invertGood: true }) },
        { key: 'bonus', label: '加分项', defaultDir: 'desc', sortValue: x => x.bonus, render: x => x.bonus },
      ], R.inspections.groups, { defaultKey: 'avg', defaultDir: 'desc' });
      html += panel('inspection-groups', '各组检查强度与次均扣分四象限', '左看“频次 × 次均扣分”识别管理质量，右表默认按次均扣分降序 · 点击表头可切换排序', `<div class="viz-split"><div class="viz-split-chart">${svgInspectionQuadrant(R.inspections.groups)}</div><div class="viz-split-table">${insGroupTable}</div></div>`, '', datePill('两周对比'));
    }

    const catNames = ['岗位职责', '工作规范', '培训管理', '人员管理', '仪容仪表'];
    const usePriorCompanyCats = week === 'prior' && isOwner && Array.isArray(R.inspections.priorCategories) && R.inspections.priorCategories.length === 5;
    const catItems = catNames.map((name, i) => ({
      name,
      cnt: usePriorCompanyCats ? null : ins.categories[i][0],
      pts: usePriorCompanyCats ? R.inspections.priorCategories[i] : ins.categories[i][1],
    }));
    const periodNote = usePriorCompanyCats
      ? `${liveMeta ? livePriorRange : '11 月 2–8 日'}全公司分类扣分`
      : week === 'prior'
        ? `${liveMeta ? livePeriodText : '11 月 9–15 日'}类型结构（原表未单列本组前周分类，前周总扣分 ${ins.prior} 分）`
        : `${liveMeta ? livePeriodText : '11 月 9–15 日'}类型扣分结构`;

    const activeCatIdx = inspectionCategory ? catNames.indexOf(inspectionCategory) : -1;
    let inlineCatBreakdown = '';
    if (activeCatIdx >= 0) {
      const catGroups = R.inspections.groups
        .filter(x => isOwner || x.name === scope)
        .map(x => ({ name: x.name, cnt: x.categories[activeCatIdx][0], pts: x.categories[activeCatIdx][1] }))
        .sort((a, b) => b.pts - a.pts);
      const maxCatPts = Math.max(...catGroups.map(x => x.pts), 1);
      inlineCatBreakdown = `<div class="inline-cat-breakdown" id="inline-category-breakdown">
        <div class="inline-cat-head">
          <div><strong>「${esc(inspectionCategory)}」各部扣分分布</strong><small>${liveMeta ? livePeriodText : '11/9–15'} 分类汇总（单条记录未附分类编码）</small></div>
          <div class="list-actions compact-actions">${btn('切换右表看具体项 →', 'categoryitems', '', 'text-link')}${btn('收起', 'category', '', 'text-link')}</div>
        </div>
        <div class="inline-cat-rows">${catGroups.map(g => `<div class="inline-cat-row">
          <span class="inline-cat-dept">${isOwner ? `<a class="project-link" href="${goDept(g.name)}">${esc(g.name)}</a>` : esc(g.name)}</span>
          <span class="inline-cat-track"><i style="width:${g.pts > 0 ? Math.max(6, (g.pts / maxCatPts) * 100).toFixed(1) : 0}%"></i></span>
          <span class="inline-cat-nums num">${g.cnt}项 · <b>${g.pts}分</b></span>
        </div>`).join('')}</div>
      </div>`;
    }

    const rightControls = `<div class="filterbar compact">
      <div class="segmented">${[['projects', '按项目'], ['categories', '按检查类型'], ['items', '按具体检查项']].map(([k, v]) => btn(v, 'inspectionview', k, inspectionView === k ? 'active' : '')).join('')}</div>
      <input id="inspection-search" class="search" type="search" placeholder="搜索项目或检查项" value="${esc(inspectionSearch)}" aria-label="搜索督导检查">
    </div><div id="inspection-results">${inspectionResults(catItems)}</div>`;

    html += panel('inspection', '五大检查类型帕累托与三向互查明细', '左图点击大类就地展开/收起各部扣分分布，右表默认按当期扣分降序 · 点击表头可切换排序', `<div class="viz-split"><div class="viz-split-chart">${svgCategoryPareto(catItems, periodNote, inspectionCategory)}${inlineCatBreakdown}</div><div class="viz-split-table">${rightControls}</div></div>`, btn('检查统计口径', 'definition', 'inspection'), datePill(currentPeriod()));
    return html;
  }

  function inspectionResults(catItems) {
    const ins = isOwner ? R.inspections.total : R.inspections.groups.find(x => x.name === scope);
    let records = inspectionRecords(true).filter(r => !inspectionSearch || (r.project + r.item + r.type).includes(inspectionSearch));
    if (inspectionView === 'projects') {
      const names = Array.from(new Set(records.map(r => r.project)));
      const rows = names.map(name => {
        const rr = records.filter(x => x.project === name);
        const cu = rr.filter(x => x.date >= '2026-11-09');
        const pr = rr.filter(x => x.date < '2026-11-09');
        const orig = R.inspections.companyProjects.find(x => x.name === name);
        const repeat = cu.some(c => c.points < 0 && pr.some(p => p.points < 0 && p.item === c.item));
        const activePts = week === 'current' ? sum(cu, x => Math.max(0, -x.points)) : sum(pr, x => Math.max(0, -x.points));
        return { name, group: rr[0].department, checks: orig?.checks ?? new Set(cu.map(x => x.date)).size, current: sum(cu, x => Math.max(0, -x.points)), prior: sum(pr, x => Math.max(0, -x.points)), activePts, worst: Math.max(0, ...(week === 'current' ? cu : pr).map(x => -x.points)), repeat };
      });
      return sortableTable('inspection-projects', [
        { key: 'project', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => link(x.name, 'inspection', x.group) + (x.repeat ? ` ${badge('跨周复现', 'danger')}` : '') + (isOwner ? `<div class="hint">${esc(x.group)}</div>` : '') },
        { key: 'checks', label: '本周检查', defaultDir: 'desc', sortValue: x => x.checks, render: x => x.checks },
        { key: 'prior', label: '上周扣分', defaultDir: 'desc', sortValue: x => x.prior, render: x => x.prior },
        { key: 'current', label: '本周扣分', defaultDir: 'desc', sortValue: x => x.current, tieBreaker: (a, b) => b.worst - a.worst, render: x => `<b class="${x.current >= 8 ? 'red' : x.current > 0 ? 'orange' : ''}">${x.current}</b>` },
        { key: 'worst', label: '当期最高单项', defaultDir: 'desc', sortValue: x => x.worst, render: x => x.worst },
      ], rows, { defaultKey: week === 'current' ? 'current' : 'prior', defaultDir: 'desc', cls: 'scroll', rowAttrs: x => `data-project="${esc(x.name)}"`, pageSize: 30 }) + `<div class="strip"><span>${isOwner ? '公司覆盖摘要为 78 项，项目汇总已采集 77 项。' : `本期覆盖 ${ins?.covered || 0} 个项目；清单同时保留两周记录。`}</span></div>`;
    }
    if (inspectionView === 'categories') {
      const list = catItems || ['岗位职责', '工作规范', '培训管理', '人员管理', '仪容仪表'].map((name, i) => ({ name, cnt: ins.categories[i][0], pts: ins.categories[i][1] }));
      const subtypes = isOwner ? R.inspections.subtypes : aggregateItems(records);
      return sortableTable('inspection-categories', [
        { key: 'name', label: '检查类型', isText: true, defaultDir: 'asc', sortValue: c => c.name, render: c => btn(c.name, 'category', c.name, 'project-link') },
        { key: 'cnt', label: '检查项数', defaultDir: 'desc', sortValue: c => c.cnt, render: c => c.cnt == null ? '未单列' : c.cnt },
        { key: 'pts', label: '扣分', defaultDir: 'desc', sortValue: c => c.pts, render: c => `<b>${c.pts}</b>` },
      ], list, { defaultKey: 'pts', defaultDir: 'desc' }) +
        `<div class="mini-title">具体问题归类（两周对照）</div>` +
        sortableTable('inspection-subtypes', [
          { key: 'name', label: '事项', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => link(x.name, 'item') },
          { key: 'prior', label: '上周扣分', defaultDir: 'desc', sortValue: x => x.prior, render: x => x.prior },
          { key: 'current', label: '本周扣分', defaultDir: 'desc', sortValue: x => x.current, render: x => x.current },
        ], subtypes, { defaultKey: week === 'current' ? 'current' : 'prior', defaultDir: 'desc', cls: 'scroll', pageSize: 30 });
    }
    const items = aggregateItems(records);
    return sortableTable('inspection-items', [
      { key: 'name', label: '具体检查项', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => btn(esc(x.name), 'item', x.name, 'project-link') },
      { key: 'prior', label: '上周 / 分', defaultDir: 'desc', sortValue: x => x.prior, render: x => x.prior },
      { key: 'current', label: '本周 / 分', defaultDir: 'desc', sortValue: x => x.current, render: x => `<b>${x.current}</b>` },
      { key: 'count', label: '本周记录 / 条', defaultDir: 'desc', sortValue: x => x.count, render: x => x.count },
    ], items, { defaultKey: week === 'current' ? 'current' : 'prior', defaultDir: 'desc', cls: 'scroll', pageSize: 30 });
  }

  function aggregateItems(records) {
    const map = new Map();
    for (const r of records) {
      if (!map.has(r.item)) map.set(r.item, { name: r.item, prior: 0, current: 0, count: 0 });
      const x = map.get(r.item);
      x[r.date >= '2026-11-09' ? 'current' : 'prior'] += Math.max(0, -r.points);
      if (r.date >= '2026-11-09') x.count += r.count;
    }
    return [...map.values()];
  }

  function dynamics() {
    const ds = R.dynamics.filter(x => isOwner || x[1] === scope);
    const tagOf = text => /撤点|结束|结项/.test(text) ? ['撤点/结束', 'danger'] : /队长|交接/.test(text) ? ['队长交接', 'mid'] : /新增|增岗|改为|调/.test(text) ? ['岗位调整', 'good'] : ['项目动态', ''];
    const feed = `<div class="dyn-feed">${ds.map(x => {
      const [label, tone] = tagOf(x[3]);
      return `<div class="dyn-item"><div class="dyn-date num">${esc(x[0])}</div><div class="dyn-card"><div class="dyn-head">${link(x[2], 'project', x[1])}${isOwner ? `<span class="dyn-dept">${esc(x[1])}</span>` : ''}${badge(label, tone)}</div><p>${esc(x[3])}</p></div></div>`;
    }).join('')}</div>`;
    return panel('dynamics', '项目动态时间轴', '岗位、队长、交接与撤点记录 · 保留实际生效日期', feed + `<div class="strip"><span>点击项目可在右侧检视器继续查看人员配置、两周考勤和检查记录。</span></div>`, '', datePill('生效日期'));
  }

  function temporary() {
    const gs = filtered(R.projectManagement.temporary), total = isOwner ? R.projectManagement.temporaryTotals : gs[0]?.slice(1);
    let html = '';
    if (total) {
      const tSum = Math.max(1, Number(total[0]) || 1);
      html += `<div class="dual-overview"><section class="panel overview"><div class="overview-line"><div><h2>进行中临保规模</h2><p class="overview-sub">当期在管临保任务与新增结项</p></div>${datePill(liveMeta ? `实时 ${livePeriodText}` : '周统计 11/16–22')}</div><div class="metrics three-col">${metric('进行中项目', n(total[0]), '项', `小 ${total[1]} · 中 ${total[2]} · 大 ${total[3]}`)}${metric('上周新增', n(total[4]), '项', '原周会新增口径')}${metric('上周结项', n(total[5]), '项', '原周会结项口径')}</div><div class="distribution"><i class="seg-sm" style="width:${(total[1] / tSum * 100).toFixed(1)}%"></i><i class="seg-md" style="width:${(total[2] / tSum * 100).toFixed(1)}%"></i><i class="seg-lg" style="width:${(total[3] / tSum * 100).toFixed(1)}%"></i></div><div class="distribution-legend"><span><i class="swatch s-sm"></i>小型 ${total[1]}</span><span><i class="swatch s-md"></i>中型 ${total[2]}</span><span><i class="swatch s-lg"></i>大型 ${total[3]}</span></div></section><section class="panel overview backlog-panel"><div class="overview-line"><div><h2>超 7 天未结算历史存量</h2><p class="overview-sub">独立历史存量口径 · 严禁与左卡相除</p></div>${datePill('历史存量', 'warn')}</div><div class="backlog-hero"><strong class="num orange">${n(total[6])}</strong><span>项待推进结算</span></div><p class="metric-note">此项包含往期已完成但未结算的历史积压项目，与左侧当期进行中项目分母不同，不可直接计算逾期率。</p></section></div>`;
    } else {
      html += liveMeta
        ? `<section class="panel overview"><div class="overview-line"><div><h2>本组临保事项</h2><p class="overview-sub">本组临保项目与在管项目规模</p></div>${datePill(`实时 ${livePeriodText}`)}</div><div class="metrics">${metric('已完成临保档案', n(dept()?.temporaryCompleted || 0), '项', '现有项目档案统计')}${metric('在管长保项目', n(dept()?.activeProjects || 0), '项', '与临保项目分开统计')}</div></section>`
        : `<section class="panel overview"><div class="overview-line"><div><h2>本组临保事项</h2><p class="overview-sub">历史项目档案与执行结算漏斗分别查看</p></div>${datePill('历史 + 演示')}</div><div class="metrics">${metric('已完成临保档案', n(dept()?.temporaryCompleted || 0), '项', '现有项目档案统计')}${metric('展示中的执行事项', n(D.demo.temporary.filter(x => x.department === scope).length), '项', '下方为完整结算漏斗演示')}${metric('在管长保项目', n(dept()?.activeProjects || 0), '项', '与临保项目分开统计')}${metric('当前卡点', '客户签认', '', '点击阶段筛选待办任务')}</div></section>`;
    }

    if (isOwner) {
      const maxActive = Math.max(...gs.map(r => r[1]), 1);
      const maxBacklog = Math.max(...gs.map(r => r[7]), 1);
      const tempScaleTable = sortableTable('temp-scale', [
        { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: r => r[0], render: r => `<a class="project-link" href="${goDept(r[0])}">${esc(r[0])}</a>` },
        { key: 'active', label: '进行中项目', defaultDir: 'desc', sortValue: r => Number(r[1]), render: r => `<div class="gap-cell"><b>${r[1]}</b><span class="gap-mini neutral"><i style="width:${(r[1] / maxActive * 100).toFixed(0)}%"></i></span></div>` },
        { key: 'size', label: '小 / 中 / 大', defaultDir: 'desc', sortValue: r => Number(r[4]), render: r => `<span class="muted num">${r[2]} / ${r[3]} / ${r[4]}</span>` },
        { key: 'net', label: '上周新增 / 结项', defaultDir: 'desc', sortValue: r => Number(r[5]) - Number(r[6]), render: r => `<span class="teal num">+${r[5]}</span> / <span class="muted num">-${r[6]}</span>` },
        { key: 'backlog', label: '超 7 天未结算存量', defaultDir: 'desc', sortValue: r => Number(r[7]), render: r => `<div class="gap-cell"><b class="orange">${r[7]}</b><span class="gap-mini"><i style="width:${(r[7] / maxBacklog * 100).toFixed(0)}%"></i></span></div>` },
      ], gs, { defaultKey: 'backlog', defaultDir: 'desc' });
      html += panel('temporary-scale', '各组进行中规模与历史未结算存量对照', '合一嵌入式超级表（默认按超 7 天未结算存量降序 · 点击表头可按进行中项目切换）', tempScaleTable, '', datePill(liveMeta ? `实时 ${livePeriodText}` : '11/16–22'));
    }

    let fullList = D.demo.temporary.filter(x => isOwner || x.department === scope);
    if (!fullList.length && !liveMeta) fullList = [{ name: '示例·临时值守任务', department: scope, end: '11/05', people: 12, shifts: 24, settlement: 600000, stage: '客户签认', days: 10, next: '补齐实际工作量的客户签认' }];
    if (liveMeta && !fullList.length) {
      return html + panel('temporary-progress', '临保任务结算进度', '临保项目进行中与已完结规模见上方统计', note('当前暂无临保任务结算明细。'), '', datePill(`实时 ${livePeriodText}`));
    }
    const filteredList = tempStageFilter === 'all'
      ? fullList
      : tempStageFilter === '客户签认'
        ? fullList.filter(x => x.stage === '客户签认' || x.stage === '部分对账')
        : fullList.filter(x => x.stage === tempStageFilter);
    const stageRank = s => s === '客户签认' ? 1 : s === '部分对账' ? 2 : s === '已开票' ? 3 : 4;
    const tempProgTable = sortableTable('temp-progress', [
      { key: 'name', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => btn(esc(x.name), 'temporarydetail', x, 'project-link') + (isOwner ? `<div class="hint">${esc(x.department)}</div>` : '') },
      { key: 'end', label: '完成日期', isText: true, defaultDir: 'asc', sortValue: x => x.end, render: x => x.end },
      { key: 'shifts', label: '执行 / 人次', defaultDir: 'desc', sortValue: x => Number(x.shifts), render: x => `${x.shifts} <small class="muted">(${x.people}人)</small>` },
      { key: 'settlement', label: '结算金额 / 万元', defaultDir: 'desc', sortValue: x => Number(x.settlement), render: x => money(x.settlement) },
      { key: 'stage', label: '当前环节与进度', defaultDir: 'asc', sortValue: x => stageRank(x.stage), render: x => `<div class="stage-cell"><span class="status ${x.stage === '客户签认' || x.stage === '部分对账' ? 'warn' : ''}">${esc(x.stage)}</span>${stageStepper(x.stage)}</div>` },
      { key: 'next', label: '下一步动作', render: x => `<span class="muted tiny">${esc(x.next)}</span>` },
    ], filteredList, { defaultKey: 'settlement', defaultDir: 'desc' });

    html += panel('temporary-progress', '临保任务从执行到结算漏斗', '点击上方漏斗阶段筛选卡点项目 · 列表默认按结算金额降序，点击表头可按完成日期/环节切换', demoNote('以下项目用于展示完整执行与结算闭环路径，不计入上方历史存量汇总。') + htmlTempSettlementFunnel(fullList, tempStageFilter) + tempProgTable, '', datePill('演示补充', 'demo'));

    html += panel('temporary-archive', '已完成临保历史档案', '默认按已完成档案数量降序 · 点击表头切换排序', isOwner
      ? sortableTable('temp-archive', [
          { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => x.name },
          { key: 'completed', label: '已完成档案 / 项', defaultDir: 'desc', sortValue: x => Number(x.completed), render: x => x.completed },
        ], D.temporary.groups, { defaultKey: 'completed', defaultDir: 'desc' })
      : `<div class="kpi-strip"><div class="kpi-chip"><span>本组已完成临保档案</span><b class="num">${n(D.temporary.groups.find(x => x.name === scope)?.completed || 0)}</b><small>项</small></div></div>`, '', datePill('历史档案'));
    return html;
  }

  function finance() {
    const arch = isOwner ? D.financeArchive.company : D.financeArchive.groups.find(x => x.name === scope);
    const isB2 = !liveMeta && scope === '管理二部';
    const f = D.verified.finance;
    const totalCompanyProjects = isOwner ? sum(D.financeArchive.groups, g => g.projects?.length || 0) : (isB2 ? 16 : arch?.projects?.length || arch?.projectCount || 0);

    let html = anchors([
      ['cash-overview', '资金概况'],
      ['economics', '项目累计收支'],
      ...(isOwner ? [['cash-groups', '各组收入分布']] : []),
      ...(isB2 || isOwner ? [['cash-workspace', '客户账期与项目联动', totalCompanyProjects]] : [['cash-projects', '本组客户收入', totalCompanyProjects]]),
      ['cash-alerts', '合同与收款预警'],
    ]);

    if (liveMeta) {
      const band61 = f.expectedReceiptAgeBands?.['61天及以上'] || 0;
      const denom61 = arch?.settlement || f.outstandingAmountFen || 0;
      html += `<section class="panel overview" id="cash-overview"><div class="overview-line"><div><h2>收入确认与收款概况</h2><p class="overview-sub">金额单位万元 · 近 180 天收入确认与实际收款实时汇总</p></div>${datePill(`实时 ${liveMeta.asOf}`)}</div><div class="metrics">${
        isOwner
          ? `${metric('收入确认总额', money(arch?.settlement), '万元', '近 180 天已确认收入累计')}${metric('确认单据', n(arch?.projectCount || 0), '笔', `覆盖 ${D.financeArchive.groups.length} 个部门 · ${totalCompanyProjects} 项客户记录`)}${metric('实际收款总额', money(arch?.received), '万元', '近 180 天收款单累计')}${metric('61 天+ 收入确认', money(band61), '万元', `占收入确认 ${rate(band61, denom61)}`, miniGauge(denom61 ? (band61 / denom61) * 100 : 0, 'warn'))}`
          : `${metric('本组收入确认', money(arch?.balance || 0), '万元', '近 180 天本组收入确认累计')}${metric('确认单据', n(arch?.projectCount || 0), '笔', '本组收入确认单据笔数')}${metric('涉及客户', n(arch?.projects?.length || 0), '家', '按本组收入确认金额降序展示')}`
      }</div></section>`;
    } else {
      html += `<section class="panel overview" id="cash-overview"><div class="overview-line"><div><h2>未收款与资金流转概况</h2><p class="overview-sub">金额单位万元 · 按原未收款报表与 ERP 历史查询范围汇总</p></div>${datePill(isB2 ? '报表快照 11/19' : '报表快照 11/17')}</div><div class="metrics">${
        metric('未收余额', money(isB2 ? f.outstandingAmountFen : arch?.balance), '万元', '报表返回范围内的余额')
      }${
        metric('涉及项目', n(isB2 ? 16 : arch?.projectCount || 0), '项', isOwner ? '全司 12 个部门 113 项可检索' : '点项目核对业务期间与逐笔')
      }${
        isB2 ? metric('逐笔记录', '98', '条', '含客户、业务月与预计收款日') : metric('结算总额', money(arch?.settlement), '万元', '本次报表行累计')
      }${
        isB2
          ? metric('距预计日 61 天+', money(f.expectedReceiptAgeBands['61天及以上']), '万元', `占未收余额 ${rate(f.expectedReceiptAgeBands['61天及以上'], f.outstandingAmountFen)}`, miniGauge((f.expectedReceiptAgeBands['61天及以上'] / f.outstandingAmountFen) * 100, 'warn'))
          : metric('已收金额', money(arch?.received), '万元', '与上方报表范围一致')
      }</div></section>`;
    }

    const econRows = D.financeArchive.economics.filter(x => isOwner || x.department === scope);
    const econLegend = `<div class="viz-compact"><div class="viz-compact-head"><span>ERP 历史累计收支对照（条宽按本项目已记录最高项缩放，未记录字段留空不补零）</span><small>点击项目在右侧查看四项对比与未收台账关联</small></div><div class="viz-legend"><span><i class="swatch accent"></i>累计收入</span><span><i class="swatch good"></i>累计收款</span><span><i class="swatch warn"></i>累计成本</span><span><i class="swatch bad"></i>累计付款</span></div></div>`;
    const econMoney = v => v == null ? '<span class="muted">未记录</span>' : `<b>${money(v)}</b>`;
    const econTable = econRows.length ? econLegend + sortableTable('cash-economics', [
      { key: 'name', label: isOwner ? '项目 / 部门' : '项目', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => link(x.name, 'economics', x.department) + (isOwner ? `<div class="hint">${esc(x.department)}</div>` : '') },
      { key: 'income', label: '累计收入', defaultDir: 'desc', sortValue: x => x.income, render: x => econMoney(x.income) },
      { key: 'cost', label: '累计成本', defaultDir: 'desc', sortValue: x => x.cost, render: x => econMoney(x.cost) },
      { key: 'receipt', label: '累计收款', defaultDir: 'desc', sortValue: x => x.receipt, render: x => econMoney(x.receipt) },
      { key: 'payment', label: '累计付款', defaultDir: 'desc', sortValue: x => x.payment, render: x => econMoney(x.payment) },
      { key: 'visual', label: '已记录收支对照', render: x => htmlEconomicsBar(x) },
    ], econRows, { defaultKey: 'income', defaultDir: 'desc' })
      : '<p class="panel-body muted">暂无本组项目的累计收支记录。</p>';
    html += panel('economics', '项目累计收支', 'ERP 历史查询 · 金额单位：万元 · 仅展示已查询项目，默认按累计收入降序', econTable
      + '<p class="panel-body muted">开票明细和各项金额的统计期间仍需补齐，才能核算项目毛利及垫资。</p>', '', datePill('历史累计'));
    if (isOwner) {
      const maxBal = Math.max(...D.financeArchive.groups.map(x => x.settlement || x.balance || 0), 1);
      const cashGroupTable = liveMeta
        ? sortableTable('cash-groups', [
            { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => `${btn(esc(x.name), 'financedept', x.name, 'project-link')} <a class="tiny-drill" href="${goDept(x.name)}" title="进入该部门看板">查看↗</a>` },
            { key: 'count', label: '确认单据 / 笔', defaultDir: 'desc', sortValue: x => Number(x.projectCount), render: x => x.projectCount },
            { key: 'balance', label: '收入确认 / 万元', defaultDir: 'desc', sortValue: x => Number(x.balance), render: x => `<b>${money(x.balance)}</b>` },
            { key: 'share', label: '各部规模占比', render: x => { const balW = clamp((x.balance / maxBal) * 100); return `<div class="hbar-stack inline-stack"><i class="seg-warn" style="width:${balW.toFixed(1)}%"></i></div>`; } },
          ], D.financeArchive.groups, { defaultKey: 'balance', defaultDir: 'desc' })
        : sortableTable('cash-groups', [
            { key: 'dept', label: '部门', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => `${btn(esc(x.name), 'financedept', x.name, 'project-link')} <a class="tiny-drill" href="${goDept(x.name)}" title="进入该部门看板">查看↗</a>` },
            { key: 'count', label: '涉及项目', defaultDir: 'desc', sortValue: x => Number(x.projectCount), render: x => x.projectCount },
            { key: 'settlement', label: '结算 / 万元', defaultDir: 'desc', sortValue: x => Number(x.settlement), render: x => money(x.settlement) },
            { key: 'received', label: '已收 / 万元', defaultDir: 'desc', sortValue: x => Number(x.received), render: x => money(x.received) },
            { key: 'balance', label: '未收 / 万元', defaultDir: 'desc', sortValue: x => Number(x.balance), render: x => `<b>${money(x.balance)}</b>` },
            { key: 'share', label: '已收 + 未收规模构成', render: x => { const recW = clamp((x.received / maxBal) * 100), balW = clamp((x.balance / maxBal) * 100); return `<div class="hbar-stack inline-stack"><i class="seg-good" style="width:${recW.toFixed(1)}%"></i><i class="seg-warn" style="width:${balW.toFixed(1)}%"></i></div>`; } },
          ], D.financeArchive.groups, { defaultKey: 'balance', defaultDir: 'desc' });
      html += panel('cash-groups', liveMeta ? '各组收入确认规模排行' : '各组未收款规模排行', liveMeta ? '按近 180 天收入确认金额降序 · 点击部门筛选下方台账' : '合一嵌入式超级表（默认按未收余额降序，点击表头可切换维度；点击部门筛选下方 113 项）', cashGroupTable, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '快照 11/17'));
    }

    if (isB2 || isOwner) {
      // 构建管理二部 98 条记录按项目的客户与账期索引，区分 [客户] 与 [项目]
      const b2Meta = new Map();
      for (const r of f.records) {
        const pName = clean(r.project);
        if (!b2Meta.has(pName)) b2Meta.set(pName, { customers: new Set(), bands: new Set(), b61: 0, b31: 0, b1: 0, total: 0, count: 0 });
        const m = b2Meta.get(pName);
        m.customers.add(r.customer);
        m.bands.add(r.expectedReceiptAgeBand);
        const amt = Number(r.outstandingAmountFen) || 0;
        m.total += amt;
        m.count += 1;
        if (r.expectedReceiptAgeBand === '61天及以上') m.b61 += amt;
        else if (r.expectedReceiptAgeBand === '31–60天') m.b31 += amt;
        else m.b1 += amt;
      }

      // 右侧项目余额表：经理看管理二部 16 项，老板完整覆盖全公司 12 部门 113 项！
      const allProjects = isOwner
        ? D.financeArchive.groups.flatMap(g => (g.projects || []).map(p => ({
            name: p.name,
            department: g.name,
            settlement: p.settlement,
            received: p.received,
            balance: p.balance,
            meta: (liveMeta || g.name === '管理二部') ? b2Meta.get(clean(p.name)) || null : null,
          })))
        : D.finance.projects.map(p => ({
            name: p.name,
            department: '管理二部',
            settlement: p.balance,
            received: null,
            balance: p.balance,
            records: p.records,
            meta: b2Meta.get(clean(p.name)) || null,
          }));

      const activeDept = !liveMeta && isOwner && (financeCustomerFilter || financeAgeFilter) && financeDeptFilter === 'all' ? '管理二部' : financeDeptFilter;
      const paretoScopeHint = !liveMeta && isOwner && activeDept !== 'all' && activeDept !== '管理二部'
        ? `左图基于管理二部 98 条逐笔明细；当前右表已筛选「${activeDept}」，点击下方客户或账期将自动切回管理二部联动。`
        : '';
      const paretoLeft = `<div id="cash-customers">${htmlCustomerAgingPareto(f.records, f.outstandingAmountFen, financeCustomerFilter, financeAgeFilter, paretoScopeHint)}</div>`;

      const shownProjects = allProjects.filter(p => {
        if (isOwner && activeDept !== 'all' && p.department !== activeDept) return false;
        if (financeCustomerFilter && (!p.meta || !p.meta.customers.has(financeCustomerFilter))) return false;
        if (financeAgeFilter && (!p.meta || !p.meta.bands.has(financeAgeFilter))) return false;
        if (financeSearch) {
          const q = financeSearch.trim();
          const custStr = p.meta ? [...p.meta.customers].join(' ') : '';
          if (!(p.name + p.department + custStr).includes(q)) return false;
        }
        return true;
      });

      const hasFilter = (isOwner && activeDept !== 'all') || !!financeCustomerFilter || !!financeAgeFilter || !!financeSearch;
      const filterChips = `<div class="filterbar compact">
        ${isOwner ? `<select id="finance-dept" class="compact-select" aria-label="按部门筛选未收项目"><option value="all" ${activeDept === 'all' ? 'selected' : ''}>全部部门 (${allProjects.length}项)</option>${D.financeArchive.groups.map(g => `<option value="${esc(g.name)}" ${activeDept === g.name ? 'selected' : ''}>${esc(g.name)} (${g.projectCount}项)</option>`).join('')}</select>` : ''}
        <input id="finance-search" class="search compact-search" type="search" placeholder="搜项目或客户名…" value="${esc(financeSearch)}" aria-label="搜索财务未收项目">
        ${hasFilter ? btn('清除筛选', 'clearfinancefilter', '', 'text-link') : ''}
      </div>
      ${financeCustomerFilter || financeAgeFilter ? `<div class="active-filter-banner"><span>当前联动：${isOwner ? '[管理二部] ' : ''}${financeCustomerFilter ? `[客户] ${esc(financeCustomerFilter.replace(/（上海）有限公司|有限公司/g, ''))}` : ''} ${financeAgeFilter ? `· [账期] ${esc(financeAgeFilter)}` : ''}（匹配 ${shownProjects.length} 项）</span>${btn('重置', 'clearfinancefilter', '', 'text-link')}</div>` : ''}`;

      const cashProjTable = sortableTable('cash-projects', [
        { key: 'name', label: isOwner ? '项目 / 部门与签约客户' : '项目 / 签约客户', isText: true, defaultDir: 'asc', sortValue: p => p.name, render: p => {
          const custLabel = p.meta ? [...p.meta.customers].map(c => c.replace(/（上海）有限公司|股份有限公司|有限公司/g, '')).join('、') : '';
          return link(p.name, 'balance', p.department) + `<div class="hint">${isOwner ? `[${esc(p.department)}] ` : ''}${custLabel ? `客户：${esc(custLabel)}` : '历史汇总台账'}</div>`;
        } },
        { key: 'balance', label: '未收 / 万元', defaultDir: 'desc', sortValue: p => Number(p.balance || 0), render: p => `<b>${money(p.balance)}</b>` },
        { key: 'third', label: isOwner ? '结算 / 已收' : '笔数 / 账期结构', defaultDir: 'desc', sortValue: p => isOwner ? Number(p.settlement || 0) : Number(p.meta ? p.meta.b61 : (p.records || 0)), render: p => {
          const m = p.meta;
          return isOwner
            ? `<span class="muted num">${money(p.settlement)} / ${p.received == null ? '—' : money(p.received)}</span>`
            : m
              ? `<div class="inline-age-cell"><span class="num">${p.records || m.count}笔</span><div class="mini-age-bar"><i class="seg-bad" style="width:${(m.b61 / Math.max(1, m.total) * 100).toFixed(0)}%"></i><i class="seg-warn" style="width:${(m.b31 / Math.max(1, m.total) * 100).toFixed(0)}%"></i><i class="seg-accent" style="width:${(m.b1 / Math.max(1, m.total) * 100).toFixed(0)}%"></i></div></div>`
              : `${p.records || 0} 条`;
        } },
      ], shownProjects, { defaultKey: 'balance', defaultDir: 'desc', cls: 'scroll', rowAttrs: p => `data-project="${esc(p.name)}"`, pageSize: 30 });

      const rightProjectCard = `<div class="subtable-card" id="cash-projects">
        <div class="subtable-head">
          <div><h3>${isOwner ? `全公司项目/客户收入台账（显示 ${shownProjects.length} / ${allProjects.length} 项）` : `${esc(scope)}收入明细（${shownProjects.length} / ${allProjects.length} 项）`}</h3><p>明确区分部门与签约客户 · 默认按金额降序，点击表头切换</p></div>
          ${datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (isOwner && activeDept === 'all' ? '11/17 & 11/19' : '快照 11/19'))}
        </div>
        ${filterChips}
        ${cashProjTable}
      </div>`;

      html += panel('cash-workspace', liveMeta ? '客户账期帕累托 × 各部收入台账联动' : (isOwner ? '客户账期帕累托（管理二部详表）× 全公司 113 项未收台账' : '客户账期帕累托 × 项目未收联动工作台'), '左图将客户集中度与账期合二为一；点击任意客户或账期直接过滤右侧台账', `<div class="viz-split">${paretoLeft}${rightProjectCard}</div>`, '', datePill('联动视图'));
    } else {
      const deptProjTable = sortableTable('cash-dept-projects', [
        { key: 'name', label: liveMeta ? '客户' : '项目', isText: true, defaultDir: 'asc', sortValue: x => x.name, render: x => link(x.name, 'balance') },
        { key: 'settlement', label: liveMeta ? '收入确认 / 万元' : '结算 / 万元', defaultDir: 'desc', sortValue: x => Number(x.settlement), render: x => money(x.settlement) },
        ...(liveMeta ? [] : [{ key: 'received', label: '已收 / 万元', defaultDir: 'desc', sortValue: x => Number(x.received), render: x => money(x.received) }]),
        ...(liveMeta ? [] : [{ key: 'balance', label: '未收 / 万元', defaultDir: 'desc', sortValue: x => Number(x.balance), render: x => `<b>${money(x.balance)}</b>` }]),
      ], arch?.projects || [], { defaultKey: 'settlement', defaultDir: 'desc', cls: 'scroll' });
      html += panel('cash-projects', liveMeta ? '本组客户收入确认明细' : '本组项目未收余额', '默认按金额降序 · 点击表头切换排序', deptProjTable, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : '快照 11/17'));
    }

    const showCashDemo = !isOwner && !liveMeta;
    const alertPanel = panel('cash-alerts', '合同、开票与收款预警', liveMeta ? '到期合同与近 180 天收入确认存量' : '原报表预警存量', `<div class="chips two-col">${((isOwner || liveMeta) ? R.financeAlerts : [['合同逾期', 1], ['合同临期', 8], ['超期未开票', 12], ['超期未到账', 98]]).map(x => btn(`<div class="chip-top"><small>${esc(x[0])}</small><i class="chip-dot ${x[0].includes('超期') || x[0].includes('逾期') ? 'high' : 'mid'}"></i></div><b class="num">${x[1]}<small>条</small></b>`, 'alert', { name: x[0], count: x[1], demo: showCashDemo }, `chip level-${x[0].includes('超期') || x[0].includes('逾期') ? 'high' : 'mid'}`)).join('')}</div>${showCashDemo ? demoNote('本组预警数量为演示补充。') : ''}`, '', datePill(liveMeta ? `实时 ${liveMeta.asOf}` : (isOwner ? '预警 11/22' : '演示补充'), showCashDemo ? 'demo' : ''));

    html += alertPanel;
    return html;
  }

  function signals() {
    const conf = R.configExceptions.filter(x => isOwner || x[0] === scope), d = dept(), st = R.staffing.find(x => x[0] === scope);
    if (tab === 'people') {
      const ps = peopleProjects(), known = ps.filter(x => x[4] != null), low = known.filter(x => x[4] < 1);
      const groups = R.staffing.filter(x => /^管理/.test(x[0]) && Number(x[2]) > 0), lowest = [...groups].sort((a, b) => Number(a[7]) - Number(b[7]))[0];
      const ages = R.age.groups, wi = week === 'current' ? 2 : 1, biggest = [...ages].sort((a, b) => b[wi] - a[wi])[0], total = sum(ages, x => x[wi]);
      const ap = D.verified.age.projects.filter(x => (week === 'current' ? x.current : x.prior) > 0), ac = sum(ap, x => week === 'current' ? x.current : x.prior);
      return [
        { id: 'config', kind: '配置核对', title: isOwner ? `${conf.length} 个项目需要核对配置` : d ? `配置核对项目由 ${d.staffing.prior} 增至 ${conf.length} 个` : `${conf.length} 个项目需核对配置`, text: `${conf.filter(x => x[3] != null).length} 项有明确人数，${conf.filter(x => x[3] == null).length} 项实配人数未齐。`, target: 'configuration', department: isOwner ? '全公司' : scope, basis: liveMeta ? `${livePeriodText} 周实时配置汇总；未返回项目实配人数保留空值。` : '11/9–15 周配置报表逐项目记录；未返回人数保留空值。前周只取得汇总，不据此推算未采集的项目人数。' },
        { id: 'cert', kind: '人员资质 · 实时', title: isOwner ? `${lowest?.[0] || '管理部门'}保安证持证率 ${lowest?.[7] ?? '未记录'}%` : !liveMeta && scope === '管理二部' ? `${low.length} 个项目持证率低于 100%` : `保安证持证率 ${st?.[7] ?? '未记录'}%`, text: isOwner ? `${groups.filter(x => Number(x[7]) < 100).length} 个长保管理部的持证率低于 100%。` : `${known.length} 个项目有比率记录，另 ${ps.length - known.length} 个未记录。`, target: 'certificates', department: isOwner ? (lowest?.[0] || '全公司') : scope, basis: liveMeta ? `截至 ${liveMeta.asOf} 按各部门在职与保安证持证人数实时汇总；缺失比率不计为 0。` : (isOwner ? '11/22 人员情况按部门持证率排序。' : '11/19 项目持证率非空且小于 100%；缺失比率不计为 0。') },
        { id: 'age', kind: '项目用人要求', title: isOwner ? `${biggest?.[0] || '本期'}超龄 ${biggest?.[wi] || 0} 人` : !liveMeta && scope === '管理二部' ? `${ap.length} 个项目涉及超龄，共 ${ac} 人` : `本组超龄 ${ages.find(x => x[0] === scope)?.[wi] || 0} 人`, text: isOwner ? `占本期公司超龄人数的 ${rate(biggest?.[wi], total)}。` : !liveMeta && scope === '管理二部' ? `涉及在管项目的 ${rate(ap.length, D.verified.projectPeople.projects.length)}。` : '按各项目年龄标准核对。', target: 'age', department: isOwner ? (biggest?.[0] || '全公司') : scope, basis: liveMeta ? `按所选周期（${currentPeriod()}）各项目年龄标准统计。` : `按项目设置的年龄标准统计；${currentPeriod()}，项目占比的分母取 11/19 在管名册。` },
      ];
    }
    if (tab === 'long') {
      // 严格按当前授权与选中部门隔离考勤信号，杜绝管理一部误显示管理二部“北杨”
      const scopedDepts = isOwner ? D.departments : D.departments.filter(x => x.name === scope);
      const scopedProjects = scopedDepts.flatMap(g => g.projects.map(p => ({ ...p, department: g.name })));
      const gapVal = x => (x?.[week] ? x[week].expected - x[week].actual : -1);
      const topGapProj = [...scopedProjects].sort((x, y) => gapVal(y) - gapVal(x))[0];
      const a = isOwner ? D.company : d;
      const ins = isOwner ? R.inspections.total : R.inspections.groups.find(x => x.name === scope);
      const repeats = findScopeRepeats();
      const firstRepeat = repeats[0];

      return [
        {
          id: 'attendance',
          kind: '出勤记录',
          title: topGapProj
            ? `${topGapProj.name}打卡差额 ${topGapProj.prior ? topGapProj.prior.expected - topGapProj.prior.actual : '未记录'} → ${topGapProj.current ? topGapProj.current.expected - topGapProj.current.actual : '未记录'} 人次`
            : `本组打卡差额 ${a?.[week] ? a[week].expected - a[week].actual : 0} 人次`,
          text: '需要结合调班、请假、补卡及现场记录核实。',
          target: 'attendance',
          long: 'attendance',
          project: topGapProj?.name || null,
          department: topGapProj?.department || scope,
          basis: '同项目、同为 7 天的应出勤与已记录打卡人次比较；差额不是已证实缺岗。',
        },
        ...(firstRepeat ? [{
          id: 'repeat',
          kind: '跨周重复事项',
          title: repeats.length > 1
            ? `${repeats.length} 个项目跨周同项复现（${firstRepeat.current.project}最高扣 ${Math.abs(firstRepeat.current.points)} 分）`
            : `${firstRepeat.current.project}同一检查项再次出现`,
          text: repeats.length > 1
            ? `涉及 ${Array.from(new Set(repeats.map(r => r.current.department))).join('、')}，点击核对全部 ${repeats.length} 项原记录。`
            : `${firstRepeat.before.date.slice(5)} 与 ${firstRepeat.current.date.slice(5)} 均出现“${firstRepeat.current.item}”，分别扣 ${Math.abs(firstRepeat.before.points)}、${Math.abs(firstRepeat.current.points)} 分。`,
          target: 'repeat-spotlight',
          long: 'inspection',
          project: firstRepeat.current.project,
          department: firstRepeat.current.department,
          basis: '同项目、同检查项在连续两个周区间均有扣分记录；点击项目核对完整两周原单。',
        }] : []),
        ...(ins ? [{
          id: 'inspection',
          kind: '督导检查',
          title: `${isOwner ? '公司' : scope}本周督导扣分 ${ins.current} 分，上周 ${ins.prior} 分`,
          text: '结合检查频次、次均扣分与具体检查项一起核对。',
          target: 'inspection',
          long: 'inspection',
          department: isOwner ? '全公司' : scope,
          basis: '11/9–15 与 11/2–8 的督导汇总。分值变化本身不证明管理变差。',
        }] : []),
      ];
    }
    if (tab === 'temporary') {
      const gs = R.projectManagement.temporary.filter(x => isOwner || x[0] === scope), pending = sum(gs, x => x[7]);
      return [{ id: 'temporary', kind: '结算进度', title: gs.length ? `${pending} 个历史项目超过 7 天未结算` : '查看已完成任务的结算进度', text: '未结算存量与进行中项目范围不同；签认、对账、开票和到账各有推进事项。', target: isOwner ? 'temporary-scale' : 'temporary-progress', department: isOwner ? '全公司' : scope, basis: '原临保规模及未结算存量；完整过程演示另列，不计入历史汇总。' }];
    }
    const groups = D.financeArchive.groups, top = [...groups].sort((a, b) => b.balance - a.balance)[0], pp = [...D.finance.projects].sort((a, b) => b.balance - a.balance)[0];
    const archScope = D.financeArchive.groups.find(x => x.name === scope), topScopeProj = [...(archScope?.projects || [])].sort((a, b) => b.balance - a.balance)[0];
    return [
      {
        id: 'balance',
        kind: '资金集中',
        title: isOwner
          ? (top ? `${top.name}未收余额 ${money(top.balance)} 万元` : '当前范围暂无未收款记录')
          : scope === '管理二部'
            ? (pp ? `${pp.name}未收余额 ${money(pp.balance)} 万元` : '当前范围暂无未收款记录')
            : topScopeProj
              ? `${topScopeProj.name}未收余额 ${money(topScopeProj.balance)} 万元`
              : '核对本组项目未收余额',
        text: '按项目查看服务期间、结算与收款记录。',
        target: isOwner ? 'cash-groups' : 'cash-projects',
        project: isOwner ? null : (scope === '管理二部' ? pp?.name : topScopeProj?.name) || null,
        department: isOwner ? (top?.name || '全公司') : scope,
        basis: scope === '管理二部' ? `11/19 未收款 ${D.verified.finance.records.length} 条，余额 ${money(D.verified.finance.outstandingAmountFen)} 万元。` : '11/17 未收款报表汇总，不等同于合同逾期。',
      },
    ];
  }

  function aside(ss = signals(), activeSignalId = selectedSignal) {
    const levelOf = id => id === 'repeat' ? 'danger' : id === 'config' || id === 'cert' ? 'warn' : 'info';
    return `<section id="signals-panel" class="aside-panel"><div class="aside-heading"><div class="aside-title-group"><h2>本周重点</h2><span class="count-pill">${ss.length} 条</span></div>${btn('使用说明', 'guide', '', 'text-link')}</div><div class="aside-subtitle">${esc(scope)} · ${labels[tab]} · 固定规则筛出，点击定位或核对依据</div>${ss.map(s => btn(`<div class="signal-head"><span class="signal-type level-${levelOf(s.id)}">${esc(s.kind)}</span>${s.id === 'repeat' ? '<span class="badge danger">复现</span>' : ''}</div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p><div class="signal-footer"><span>定位并核对依据 →</span></div>`, 'signal', s.id, `signal level-${levelOf(s.id)} ${activeSignalId === s.id ? 'selected' : ''}`)).join('')}</section>`;
  }

  function drawer(title, html, kicker = '右侧上下文检视 · 业务依据') { lastDetail = { title, html, kicker }; }

  function twoWeeks(pr, cu, unit, label, invertGood = false) {
    const prNum = parseFloat(String(pr)), cuNum = parseFloat(String(cu));
    const hasDelta = !Number.isNaN(prNum) && !Number.isNaN(cuNum);
    return `<div class="comparison"><div class="compare-box"><small>11 月 2–8 日</small><strong>${pr} <small>${unit}</small></strong><div class="hint">${label}</div></div><div class="compare-arrow">${hasDelta ? deltaPill(cuNum, prNum, unit, invertGood) : '→'}</div><div class="compare-box active"><small>11 月 9–15 日</small><strong>${cu} <small>${unit}</small></strong><div class="hint">${label}</div></div></div>`;
  }

  function detail(p) {
    selectedProject = p.name;
    if (p.kind === 'inspection') return inspectionDetail(p.name, p.group);
    if (p.kind === 'balance') return balanceDetail(p.name, p.group);
    if (p.kind === 'item') return itemDetail(p.name);
    const pr = D.departments.flatMap(d => d.projects.map(x => ({ ...x, department: d.name }))).find(x => x.name === p.name);
    const cfg = R.configExceptions.find(x => x[1] === p.name && (p.group === '全公司' || !p.group || x[0] === p.group));
    const staff = D.verified.projectPeople.projects.find(x => clean(x.project) === p.name);
    const age = D.verified.age.projects.find(x => clean(x.project) === p.name);
    let html = `<div class="detail-facts"><div><label>所属部门</label>${esc(pr?.department || cfg?.[0] || p.group || scope)}</div><div><label>查看内容</label>${({ configuration: '人员配置', certificate: '保安证', age: '项目年龄要求', attendance: '排班与打卡', movement: '人员变动', economics: '项目累计收支' })[p.kind] || '项目综合数据'}</div></div>`;
    if (['configuration', 'staffing', 'project'].includes(p.kind) && cfg) {
      html += panel('detail-config', '周配置记录', '按同一项目保留两周数据', twoWeeks(cfg[5] || '未列示', cfg[4] || '未记录', '', '配置率', false) + table(['本周应配 / 人', '本周实配 / 人', '已知缺口 / 人'], [row([n(cfg[2]), n(cfg[3]), cfg[3] == null ? '待核对' : n(Math.max(0, cfg[2] - cfg[3]))])]));
    }
    if (['certificate', 'configuration', 'staffing', 'project'].includes(p.kind) && staff) {
      html += panel('detail-staff', '项目人员名册', '11 月 19 日项目快照', `<div class="panel-body"><div class="metrics two-by-two">${metric('应配', n(staff.expected), '人', '岗位要求')}${metric('实配', n(staff.actual), '人', '名册记录')}${metric('保安证', n(staff.certificateCount), '人', '持证人数')}${metric('持证率', staff.certificateRate == null ? '未记录' : (staff.certificateRate * 100).toFixed(1), '%', staff.certificateRate == null ? '无比率，不当作零' : '原项目持证率')}</div></div>`);
    }
    if (p.kind === 'age' && age) {
      html += panel('detail-age', '项目年龄要求', `本项目年龄上限 ≤${age.ageLimits.join(' / ')} 岁`, twoWeeks(age.prior, age.current, '人', '超龄人数', true));
      html += `<div class="detail-note">当前样例不展示个人身份。核实该项目年龄条款、例外约定及人员安排后，再记录处理方案。</div>`;
    }
    if (p.kind === 'movement') {
      const m = D.verified.personnel.weeklyMovement.projects.find(x => clean(x.project) === p.name);
      if (m) html += panel('detail-movement', '本周入离职', '11 月 9–15 日', `<div class="kpi-strip"><div class="kpi-chip good"><span>入职</span><b class="num teal">+${m.hires}</b><small>人</small></div><div class="kpi-chip warn"><span>离职</span><b class="num orange">-${m.exits}</b><small>人</small></div><div class="kpi-chip"><span>净变动</span><b class="num">${m.hires - m.exits > 0 ? '+' : ''}${m.hires - m.exits}</b><small>人</small></div></div>`);
    }
    if (pr && ['attendance', 'project', 'movement'].includes(p.kind)) html += attendanceDetailBody(pr);
    const econRecord = p.kind === 'economics'
      ? D.financeArchive.economics.find(x => x.name === p.name && x.department === (p.group || scope))
      : null;
    if (econRecord) {
      const econTableHtml = table(['字段', '金额 / 万元'], [['累计收入', econRecord.income], ['累计成本', econRecord.cost], ['累计收款', econRecord.receipt], ['累计付款', econRecord.payment]].map(x => row([x[0], money(x[1])])));
      html += panel('detail-economics', 'ERP 历史累计收支', '金额单位：万元 · 未记录字段保留空值，不推算毛利或垫资', `<div class="panel-body">${htmlEconomicsDetailChart(econRecord)}</div>${econTableHtml}<div class="detail-note">开票明细和各项金额的统计期间仍需补齐，才能核算项目毛利及垫资。</div>`, '', datePill('历史累计'));
      const matchedB2 = econRecord.department === '管理二部' ? D.verified.finance.records.filter(x => clean(x.project) === clean(econRecord.name)) : [];
      const matchedArch = D.financeArchive.groups.find(g => g.name === econRecord.department)?.projects?.find(x => clean(x.name) === clean(econRecord.name));
      if (matchedB2.length) {
        html += panel('detail-econ-ar', '关联未收款快照', '11/19 管理二部逐笔台账', table(['未收余额 / 万元', '逐笔记录'], [row([money(sum(matchedB2, x => x.outstandingAmountFen)), `${matchedB2.length} 条`])]));
      } else if (matchedArch) {
        html += panel('detail-econ-ar', '关联未收款快照', '11/17 原报表汇总', table(['结算 / 万元', '已收 / 万元', '未收 / 万元'], [row([money(matchedArch.settlement), money(matchedArch.received), money(matchedArch.balance)])]));
      }
    }
    const records = R.inspections.records.filter(x => x.project === p.name);
    if (records.length && p.kind === 'project') html += panel('project-inspection', '项目检查记录', '两周记录', inspectionRecordsTable(records));
    if (p.name.startsWith('示例·') && p.kind === 'certificate') {
      const sample = peopleProjects().find(x => x[0] === p.name);
      if (sample) html += demoNote('本项目为人员资质呈现样例，人数与比率均为演示补充。') + table(['统计人数', '持证人数', '持证率'], [row([sample[2], sample[3], rate(sample[3], sample[2])])]);
    }
    if (!pr && !cfg && !staff && !age && !econRecord && !p.name.startsWith('示例·')) html += `<div class="detail-note">本项目已采集的信息在主画布清单中展示。历史样例未返回其他扩展字段，不推断未记录内容。</div>`;
    const demoFollow = D.demo.followups.find(x => x.project === p.name);
    html += `<div class="list-actions">${btn('记录跟进', 'newfollowup', p.name, 'btn-primary')}${demoFollow ? btn('查看上次复查记录', 'followup', demoFollow.id, 'btn-secondary') : ''}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`;
    html += `<div class="detail-note">周统计与项目名册分别标示日期。数字变化只用于发现信号，原因需业务记录支持。</div>`;
    drawer(p.name, html);
  }

  function attendanceDetailBody(pr) {
    const p = pr.prior, c = pr.current;
    const pDiff = p ? p.expected - p.actual : '未记录';
    const cDiff = c ? c.expected - c.actual : '未记录';
    let html = panel('project-attendance', '连续两周出勤汇总', '单位：人次 · 同为 7 天', twoWeeks(pDiff, cDiff, '人次', '周记录差额', true) + table(['期间', '应出勤', '打卡', '差额', '打卡率'], [
      p ? row(['11/02–11/08', p.expected, p.actual, p.expected - p.actual, rate(p.actual, p.expected)]) : row(['11/02–11/08', '<span class="muted">未记录</span>', '—', '—', '—']),
      c ? row(['11/09–11/15', c.expected, c.actual, c.expected - c.actual, rate(c.actual, c.expected)]) : row(['11/09–11/15', '<span class="muted">未记录</span>', '—', '—', '—']),
    ]));
    html += panel('daily-attendance', '14 天逐日出勤与差额', '高亮框为当前所选周 · 空值安全显示“未排班/未采集”', `<div class="panel-body">${svgDailyChart14(pr.days, D.dates, week)}</div>` + `<details class="fold-block"><summary>查看 14 天逐日数值明细表</summary>${table(['日期', '应出勤', '已打卡', '差额'], pr.days.map((d, i) => d == null ? row([D.dates[i], '<span class="muted">未排班/未采集</span>', '—', '—']) : row([D.dates[i], d[0], d[1], d[0] - d[1]])), 'table-calm')}</details>`);
    html += `<div class="detail-note">差额不直接代表实际缺岗，需结合请假、替班、调班、补卡核对。</div>`;
    return html;
  }

  function inspectionRecordsTable(records) {
    return table(['项目 / 日期', '检查项', '分值'], [...records].sort((a, b) => a.date.localeCompare(b.date)).map(r => `<tr>${cell(`${btn(esc(r.project), 'detail', { name: r.project, kind: 'inspection', group: r.department }, 'project-link')}<div class="hint">${esc(r.date)}</div>`, 'project')}${cell(btn(esc(r.item), 'item', r.item, 'project-link'))}${cell(`<span class="tiny muted">${esc(r.type)}</span><br><b class="${r.points < 0 ? 'orange' : 'teal'}">${r.points}</b>`, 'num')}</tr>`));
  }

  function inspectionDetail(name, group) {
    selectedProject = name;
    const rec = R.inspections.records.filter(x => x.project === name && (group === '全公司' || !group || x.department === group));
    const pri = rec.filter(x => x.date < '2026-11-09'), cur = rec.filter(x => x.date >= '2026-11-09');
    let html = `<div class="detail-facts"><div><label>所属部门</label>${esc(rec[0]?.department || group || scope)}</div><div><label>穿透路径</label>项目 → 检查项 → 两周原单</div></div>`;
    html += panel('inspection-comparison', '两周检查扣分', '保留日期与具体检查项', twoWeeks(sum(pri, x => Math.max(0, -x.points)), sum(cur, x => Math.max(0, -x.points)), '分', '扣分合计', true));
    html += inspectionRecordsTable(rec);
    const f = D.demo.followups.find(x => x.project === name);
    html += `<div class="list-actions">${f ? btn('查看上次交办与复查', 'followup', f.id, 'btn-primary') : btn('记录跟进', 'newfollowup', name, 'btn-primary')}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`;
    html += `<div class="detail-note">检查记录来源于历史 ERP 采集。相同检查项跨周出现由固定规则识别；是否已整改需现场证据支持。</div>`;
    drawer(name + ' · 督导检查', html);
  }

  function itemDetail(name) {
    const rec = inspectionRecords(true).filter(r => r.item === name);
    const prior = sum(rec.filter(r => r.date < '2026-11-09'), x => Math.max(0, -x.points));
    const current = sum(rec.filter(r => r.date >= '2026-11-09'), x => Math.max(0, -x.points));
    drawer('检查项穿透记录', `<h3 class="inspector-item-title">${esc(name)}</h3>${twoWeeks(prior, current, '分', '本检查项扣分', true)}${inspectionRecordsTable(rec)}<div class="detail-note">点击项目名可切换查看该项目的全部检查项。</div>`);
  }

  function categoryDetail(name) {
    const i = ['岗位职责', '工作规范', '培训管理', '人员管理', '仪容仪表'].indexOf(name);
    if (i < 0) return;
    const gs = R.inspections.groups.filter(x => isOwner || x.name === scope);
    drawer(name + ' · 检查大类分布', table(['部门', '本周项数', '本周扣分'], gs.map(x => row([x.name, x.categories[i][0], `<b>${x.categories[i][1]}</b>`]))) + `<div class="detail-note">分类汇总沿用原督导统计（11/09–15）。单条检查记录未附分类编码，点击下方按钮可在右侧明细表切换查看全部具体检查项。</div><div class="list-actions">${btn('在明细表中查看具体检查项', 'categoryitems', '', 'btn-primary')}</div>`);
  }

  function balanceDetail(name, group) {
    selectedProject = name;
    const f = D.verified.finance;
    const rec = f.records.filter(r => clean(r.project) === name);
    let html = `<div class="detail-facts"><div><label>项目归属</label>${esc(group || scope)}</div><div><label>余额快照</label>${rec.length ? '2026 年 11 月 19 日' : '2026 年 11 月 17 日'}</div></div>`;
    if (rec.length) {
      const months = new Map();
      for (const r of rec) months.set(r.businessMonth, (months.get(r.businessMonth) || 0) + r.outstandingAmountFen);
      const monthArr = [...months].sort((a, b) => a[0].localeCompare(b[0]));
      const maxM = Math.max(...monthArr.map(x => x[1]), 1);
      html += `<div class="kpi-strip"><div class="kpi-chip warn"><span>未收余额</span><b class="num">${money(sum(rec, r => r.outstandingAmountFen))}</b><small>万元</small></div><div class="kpi-chip"><span>明细笔数</span><b class="num">${rec.length}</b><small>条</small></div></div>`;
      html += panel('balance-months', '按业务月份分布', '金额单位万元（嵌入式条形对照）', table(['业务月份', '未收 / 万元', '月度占比条'], monthArr.map(x => row([
        x[0],
        `<b>${money(x[1])}</b>`,
        `<div class="hbar-single"><i class="fill warn" style="width:${(x[1] / maxM * 100).toFixed(1)}%"></i></div>`,
      ]))));
      html += panel('balance-records', '逐笔结算与预计收款记录', '保留客户、结算日与预计收款日', table(['业务月 / 客户', '预计收款日', '未收 / 万元'], rec.map(r => row([
        `${esc(r.businessMonth)}<div class="hint">${esc(r.customer)}</div>`,
        `${esc(r.expectedReceiptDate)}<div class="hint">${esc(r.expectedReceiptAgeBand)}</div>`,
        money(r.outstandingAmountFen),
      ])), 'scroll'));
    } else {
      const p = D.financeArchive.groups.flatMap(g => (g.projects || []).map(x => ({ ...x, department: g.name }))).find(p => p.name === name && (!group || group === '全公司' || p.department === group)) || D.financeArchive.groups.flatMap(g => g.projects || []).find(p => p.name === name);
      if (p) html += table(['项目字段', '金额 / 万元'], [['结算金额', p.settlement], ['已收金额', p.received], ['未收余额', p.balance]].map(x => row([x[0], money(x[1])])));
    }
    html += `<div class="list-actions">${btn('记录催收/对账跟进', 'newfollowup', name, 'btn-primary')}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`;
    html += `<div class="detail-note">预计收款日不等同于合同约定逾期日，需结合合同条款逐笔核对。</div>`;
    drawer(name + ' · 未收款依据', html);
  }

  function customerDetail(name) {
    const rec = D.verified.finance.records.filter(x => x.customer === name);
    const map = new Map();
    for (const r of rec) map.set(clean(r.project), (map.get(clean(r.project)) || 0) + r.outstandingAmountFen);
    drawer(name, `<div class="kpi-strip"><div class="kpi-chip warn"><span>未收合计</span><b class="num">${money(sum(rec, x => x.outstandingAmountFen))}</b><small>万元</small></div><div class="kpi-chip"><span>涉及项目</span><b class="num">${map.size}</b><small>项</small></div></div>` + table(['关联项目', '未收 / 万元'], [...map].sort((a, b) => b[1] - a[1]).map(x => row([link(x[0], 'balance', '管理二部'), `<b>${money(x[1])}</b>`]))) + `<div class="list-actions">${btn('在主画布筛选该客户项目', 'financecust', name, 'btn-secondary')}${btn('经营分析', 'ask', '', 'btn-primary')}</div>`, '管理二部 · 11 月 19 日客户未收款');
  }

  function cashDetail(p) {
    selectedProject = p.name;
    const rem = p.invoiced - p.receipt, gross = p.confirmed - p.cost, netCash = p.receipt - p.payment;
    const body = demoNote('本项目的收入、成本、对账、发票与到账为完整演示数据，所有阶段使用同一服务期。') +
      `<div class="detail-facts"><div><label>签约客户 / 部门</label>${esc(p.customer)} / ${esc(p.department)}</div><div><label>服务期间</label>${esc(p.service)}</div></div>` +
      panel('cash-flow', '五步资金与已付成本对比图', '单位万元 · 已付成本高于已到账即形成垫资缺口', `<div class="panel-body">${svgCashWaterfall(p)}</div>`) +
      panel('cash-check', '账面毛利 vs 实际现金净流', '避免把账面毛利误判为到账现金', table(['核算维度', '金额 / 万元', '状态说明'], [
        row(['直接毛利（确认收入 - 直接成本）', `<b class="teal">+${money(gross)}</b>`, `毛利率 ${rate(gross, p.confirmed)}`]),
        row(['现金净流（已到账 - 已付成本）', `<b class="${netCash < 0 ? 'red' : 'teal'}">${netCash > 0 ? '+' : ''}${money(netCash)}</b>`, netCash < 0 ? '当前存在阶段性垫资' : '现金流持平或净流入']),
        row(['已开票未到账', `<b class="${rem > 0 ? 'orange' : ''}">${money(rem)}</b>`, `约定 ${esc(p.due)}`]),
      ])) +
      panel('cash-docs', '演示关联单据核销链', '同一服务期单据闭环', table(['单据 / 日期', '金额 / 万元', '状态'], [
        row(['工作量确认 · 10/31', money(p.confirmed), '已确认']),
        row(['对账单 · 11/03', money(p.settled), '客户签认']),
        row(['发票 · ' + p.invoiceDate, money(p.invoiced), '已开具']),
        row(['到账核销 · 11/12', money(p.receipt), '已匹配']),
        row(['未到账 · 约定 ' + p.due, money(rem), p.due < '2026-11-15' ? '到期未收' : '尚未到期']),
      ])) +
      `<div class="list-actions">${btn('记录推进事项', 'newfollowup', p.name, 'btn-primary')}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`;
    drawer(p.name, body, '演示补充 · 项目综合收支');
  }

  function temporaryDetail(p) {
    selectedProject = p.name;
    drawer(p.name, demoNote('临保任务、签认和结算过程为演示补充。') + `<div class="detail-facts"><div><label>所属部门</label>${esc(p.department)}</div><div><label>任务完成日</label>${esc(p.end)}（已过 ${p.days} 天）</div><div><label>投入规模</label>${p.people} 人 / ${p.shifts} 人次</div><div><label>结算金额</label>${money(p.settlement)} 万元</div></div><div class="timeline">${[
      ['完成执行', p.end, `${p.people} 人参与，累计 ${p.shifts} 服务人次。`],
      ['客户签认', p.stage === '客户签认' ? '当前卡点' : '已确认', '核实实际岗位、人数和工作量签认单。'],
      ['对账与开票', p.stage, `本次结算 ${money(p.settlement)} 万元。`],
      ['下一步推进', '待办', p.next],
    ].map(([t, d, s]) => `<div class="timeline-row"><span class="timeline-date">${esc(d)}</span><i class="dot"></i><div class="timeline-content"><h3>${esc(t)}</h3><p>${esc(s)}</p></div></div>`).join('')}</div><div class="list-actions">${btn('记录结算跟进', 'newfollowup', p.name, 'btn-primary')}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`, '演示补充 · 临保结算闭环');
  }

  function showFollowup(id) {
    const f = D.demo.followups.find(x => x.id === id);
    if (!f) return;
    selectedProject = f.project;
    let html = demoNote('检查与考勤数值来自历史采集；周会交办、执行反馈和复查意见为演示补充。') + `<div class="detail-facts"><div><label>项目 / 部门</label>${esc(f.project)} / ${esc(f.department)}</div><div><label>本周状态</label><span class="status warn">${esc(f.status)}</span></div><div><label>负责人 / 期限</label>${esc(f.owner)} · ${esc(f.due)}</div><div><label>约定目标</label>${esc(f.target)}</div></div>`;
    html += panel('baseline', '上周提出的问题', '历史数据依据', `<div class="panel-body"><p>${esc(f.baseline)}</p><div style="margin-top:10px">${btn('核对原始两周记录 →', 'detail', { name: f.project, group: f.department, kind: id === 'kaidi' ? 'inspection' : 'attendance' }, 'text-link')}</div></div>`);
    html += `<div class="drawer-section"><h3>从交办到本周复查</h3></div><div class="timeline">${f.actions.map(a => `<div class="timeline-row"><span class="timeline-date">${esc(a.date)}</span><i class="dot"></i><div class="timeline-content"><h3>${esc(a.title)} ${a.title.includes('检查') || a.title === '本周数据' ? badge('历史数据') : badge('演示记录', 'demo')}</h3><p>${esc(a.text)}</p></div></div>`).join('')}</div>`;
    html += panel('outcome', '本周复查结论', '改进状态由执行证据与复查结果共同决定', `<div class="panel-body"><h3 class="orange">${id === 'kaidi' ? '同一检查项仍有记录，继续跟进' : '记录差额仍在，原因核对尚未完成'}</h3><p class="muted" style="font-size:13px;margin-top:6px">${id === 'kaidi' ? '11/3 与 11/13 各扣 2 分。演示事项保留“仍需处理”。' : '差额从 84 变为 87 人次，需查齐请假、调班与补卡依据。'}</p></div>`);
    html += `<div class="list-actions">${btn('补充本周跟进', 'newfollowup', f.project, 'btn-primary')}${btn('经营分析', 'ask', '', 'btn-secondary')}</div>`;
    drawer(f.project + ' · 跨周复查', html, '改进跟踪 · 历史问题持续保留');
  }

  function contextEvidence(projectOverride = selectedProject) {
    if (projectOverride) {
      const pr = D.departments.flatMap(x => x.projects).find(x => x.name === projectOverride);
      const cfg = R.configExceptions.find(x => x[1] === projectOverride);
      const rec = R.inspections.records.filter(x => x.project === projectOverride && (isOwner || x.department === scope));
      const bal = D.verified.finance.records.filter(x => clean(x.project) === projectOverride);
      const economics = D.financeArchive.economics.filter(x => x.name === projectOverride && (isOwner || x.department === scope));
      return [
        pr ? `考勤 11/2–8：${pr.prior ? `应出勤 ${pr.prior.expected}、打卡 ${pr.prior.actual}` : '未采集'}；11/9–15：${pr.current ? `应出勤 ${pr.current.expected}、打卡 ${pr.current.actual}` : '未采集'}。` : '',
        cfg ? `周配置应配 ${cfg[2]}，实配 ${cfg[3] ?? '未记录'}，配置率 ${cfg[4] ?? '未记录'}。` : '',
        rec.length ? rec.map(x => `${x.date} ${x.item} ${x.points} 分`).join('；') : '',
        bal.length ? `11/19 未收余额 ${money(sum(bal, x => x.outstandingAmountFen))} 万元，${bal.length} 条记录。` : '',
        ...economics.map(x => `${x.department}项目累计收支（万元）：收入 ${money(x.income)}，成本 ${money(x.cost)}，收款 ${money(x.receipt)}，付款 ${money(x.payment)}。`),
      ].filter(Boolean).join(' ') || '当前对象以页面列示记录为依据，未取得其他字段。';
    }
    if (tab === 'people' && scope === '管理二部') return '11/19 人员情况：在职 770 人、应配 757 人、整体配置率 101.45%、保安证持证率 80.47%。11/9–15 周配置清单 14 项，其中 11 项有明确人数、已知缺口 24 人，3 项人数未齐。11/19 项目名册：持证不足 20 项，超龄涉及 15/47 项、31 人。';
    if (tab === 'people' && isOwner) return '11/22 人员情况：在职 2,685 人，应配 2,635 人，保安证 2,178 人，消控证 335 人。11/9–15 公司超龄 145 人，上周 152 人。周配置项目清单 42 项（六个长保管理部 41 项、特保 1 项）。';
    if (tab === 'long') {
      const a = isOwner ? D.company : dept();
      return a ? `${currentPeriod()}：应出勤 ${a[week].expected} 人次，打卡 ${a[week].actual} 人次，差额 ${a[week].expected - a[week].actual} 人次。督导和逐日记录来自相同周区间的历史采集。` : '本组长保统计以页面列示范围为准。';
    }
    if (tab === 'finance') {
      const a = isOwner ? D.financeArchive.company : D.financeArchive.groups.find(x => x.name === scope);
      return scope === '管理二部' ? `11/19 未收余额 ${money(a?.balance)} 万元，涉及 ${a?.projectCount || 0} 个项目。项目累计收支另见 ERP 历史查询。` : `11/17 未收余额 ${money(a?.balance)} 万元，涉及 ${a?.projectCount || 0} 个项目。项目累计收支另见 ERP 历史查询。`;
    }
    if (tab === 'temporary') return isOwner ? '11/16–22 临保进行中项目 418 个，超 7 天未结算存量 451 个。两者范围不同。执行到结算的示例项目单独标注。' : `${scope}已完成临保档案 ${D.temporary.groups.find(x => x.name === scope)?.completed || 0} 项；阶段推进记录为标注的演示补充。`;
    const r = R.staffing.find(x => x[0] === scope);
    return r ? `11/22 人员情况：在职 ${r[2]}，应配 ${r[1]}，配置率 ${r[4]}%，保安证 ${r[5]} 人，持证率 ${r[7]}%。` : '以本页标注的演示项目和已采集记录为依据。';
  }

  function definition(key) {
    const texts = {
      staffing: '人员基本盘采用管理二部 11 月 19 日人员情况：应配 757 人、在职 770 人，排除配置统计 2 人，整体配置率 101.45%；保安证 618 人，排除持证统计 2 人，持证率 80.47%。消控岗位应配 50 人、持证 72 人，配置率 144%。公司汇总采用原截图 11 月 22 日快照，管理二部对应 769 人、616 人、101.32%、80.31%。跨日期的合计不直接相减。',
      configuration: '周项目清单采用两周查询结果：六个长保管理部 37 → 41 项，另含特保队 1 项，本周总清单 42 项。管理二部 13 → 14 项，其中 11 项有明确应配、实配，3 项实配未返回。原周会截图汇总为 32 → 36 项（管理二部 12 → 14 项），查询口径仍待核对。主清单按已知缺口排序；原表默认率与两期标记不进入业务主表。11 月 19 日项目名册单独折叠保留。',
      certificate: '项目持证清单取 11 月 19 日的 47 个在管项目：20 个项目持证率低于 100%，20 个达到 100%，7 个未记录比率。缺失比率不当作 0。部门人员情况采用自己的排除人数，不用项目比率简单平均。',
      age: '周超龄人数按项目设置的年龄标准判断。管理二部两周均为 31 人，涉及 15 个项目。31.9% 使用 11 月 19 日的 47 个在管项目作为分母。公司本周 145 人、上周 152 人；当前超龄预警 148 条属于另一个时点的记录存量。',
      movement: '11 月 9–15 日，管理二部按入职和离职日期筛选，离职只计状态为离职的档案。按人员档案当前所属项目归集，共入职 35、离职 17，净增 18。另有 11 月 17 日人员档案状态快照，不能与 11 月 19 日人员情况直接相减。',
      ack: '本周为 11 月 9–15 日，上周为 11 月 2–8 日。原汇总管理二部未读 5 次，已采集主职部门明细本周合计 3 次，另有 2 次未取得对应明细。原截图含业务员字段，本地 JSON 未保存该字段，不编造人员姓名。',
      inspection: '公司本周检查 84 次、覆盖 78 个项目、扣分 194；上周扣分 168。公司项目汇总目前 77 行，管理七部摘要覆盖 12 项但明细 11 项。检查次数、覆盖项目、检查项计数、扣分分别统计。页面保留加分项和零分记录。本周内重复与跨周出现分别判断，不据总分变化直接下管理结论。',
    };
    let body = `<div class="detail-note">${texts[key] || '原始数值及统计口径保留在各区块。演示补充值以紫色标记说明。'}</div>`;
    if (key === 'companyStaff') {
      body = table(['部门 / 编码', '应配', '在职', '配置率', '保安证', '持证率', '消控持证/应配'], R.staffing.map((x, i) => row([
        `${esc(x[0])}<div class="hint">${['011001', '014', '015', '016', '017', '019', '020', '023', ''][i]}</div>`,
        n(x[1]),
        n(x[2]),
        x[4] + '%',
        n(x[5]),
        x[7] + '%',
        `${n(x[9])} / ${n(x[8])} (${x[10]}%)`,
      ])), 'scroll') + `<div class="detail-note">合计：应配 2,635，在职 2,685，配置排除 359，保安证 2,178，持证统计排除 70，消控应配 262，消控证 335。原表未提供整体合计率，不用部门比例简单平均。</div>`;
    }
    drawer('数据口径与来源', body, '数据治理 · 不参与 AI 推断');
  }

  function guide() {
    drawer('周经营驾驶舱使用指南', `<ul class="context-list"><li><strong>单一右侧工作台（重点 / 检视 / 问答）</strong>右侧栏统一承载「重点与跟进」「依据检视」「问答分析」三项能力，不再双栏挤压主画布；从依据点击「经营分析」后仍保留检视记录，可随时来回对照。</li><li><strong>左图右表 · 三层一致联动</strong>点击条形图/帕累托/筛选条仅做就地筛选，页面零跳动；点击具体项目或节点在右侧「依据检视」展开两周证据；显式 ↗ 按钮与气泡进入下级部门看板。</li><li><strong>口径红线保护</strong>历史 ERP 快照标明具体日期；紫色“演示补充”与真实台账严格隔离且置后呈现；空值不填零、不同分母绝不相除。</li><li><strong>跨周跟进与 AI 分析</strong>周会交办记录持久保存在工作空间；切换至「问答分析」可直接围绕当前范围与项目核对数据并生成简报。</li></ul>`, 'PoC 驾驶舱 · 交互与口径说明');
  }

  function alertDetail(p) {
    let html = `<div class="detail-facts"><div><label>预警类别</label>${esc(p.name)}</div><div><label>数量与范围</label>${p.count} 条 · ${esc(p.demo ? scope : '全公司')}</div></div>`;
    if (p.demo) {
      html += demoNote('以下为一条脱敏的处理过程示例，未计入真实历史记录。') + table(['对象', '日期', '当前状态'], [row(['示例·项目人员 A', '2026-11-30', '待核对有效期'])]) + `<div class="detail-note">可关联项目、证件或合同，记录负责人、补办安排和完成证明。</div><div class="list-actions">${btn('记录处理事项', 'newfollowup', p.name, 'btn-primary')}</div>`;
    } else {
      html += `<div class="detail-note">历史截图记录了此类预警的总数，未取得逐条命中记录。该数量不直接代表项目数、人员数或金额。实际接入时按预警对象归属查看原记录。</div>`;
    }
    drawer(p.name, html, p.demo ? '演示补充 · 预警处理' : '历史快照 · 预警存量');
  }

  const sigs = signals();
  return {
    header: header(),
    main: ({ people, long: longPage, temporary, finance }[tab] || people)(),
    aside: aside(sigs, selectedSignal),
    renderAside(activeSignalId) { return aside(sigs, activeSignalId); },
    signals: sigs,
    get evidence() { return contextEvidence(); },
    evidenceFor(project) { return contextEvidence(project); },
    detail(action, value) {
      lastDetail = null;
      ({ detail, definition, guide, item: itemDetail, category: categoryDetail, followup: showFollowup, customer: customerDetail, cashdetail: cashDetail, temporarydetail: temporaryDetail, alert: alertDetail }[action])?.(value);
      return lastDetail;
    },
  };
}
