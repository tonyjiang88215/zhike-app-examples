/**
 * 福络特周经营看板 · 领域定制数据可视化组件库（纯受控标记生成，零浏览器 DOM 依赖）
 * 严格遵循 NativeDOM SVG/HTML 标签白名单（不使用 linearGradient / radialGradient / pattern）
 * 全部色彩走 CSS 变量语义色（自动适配宿主浅色与深色模式）
 */

const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Number(v) || 0));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = v => v == null ? '未记录' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const fmtMoney = v => v == null ? '未记录' : (v / 1000000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 2D 散点标签防碰撞定位：按候选方向选取与其他圆及已放置文字无交集的位置 */
function placeScatterLabels(points, bounds) {
  const placed = [];
  const candidates = [
    { dx: 1, dy: 0, anchor: 'start' },
    { dx: -1, dy: 0, anchor: 'end' },
    { dx: 0, dy: -1, anchor: 'middle' },
    { dx: 0, dy: 1, anchor: 'middle' },
    { dx: 1, dy: -0.85, anchor: 'start' },
    { dx: -1, dy: -0.85, anchor: 'end' },
    { dx: 1, dy: 0.85, anchor: 'start' },
    { dx: -1, dy: 0.85, anchor: 'end' },
  ];
  return points.map(pt => {
    const w = Math.max(52, pt.label.length * 11 + 8);
    const h = 15;
    let best = null, bestPenalty = Infinity;
    for (const c of candidates) {
      const lx = pt.cx + c.dx * (pt.r + 6);
      const ly = pt.cy + (c.dy === 0 ? 4 : c.dy < 0 ? -(pt.r + 6) : pt.r + 13);
      const x1 = c.anchor === 'start' ? lx : c.anchor === 'end' ? lx - w : lx - w / 2;
      const x2 = x1 + w;
      const y1 = ly - 12, y2 = y1 + h;
      let penalty = 0;
      if (x1 < bounds.left + 2) penalty += (bounds.left + 2 - x1) * 8;
      if (x2 > bounds.right - 2) penalty += (x2 - (bounds.right - 2)) * 8;
      if (y1 < bounds.top + 2) penalty += (bounds.top + 2 - y1) * 8;
      if (y2 > bounds.bottom - 2) penalty += (y2 - (bounds.bottom - 2)) * 8;
      for (const other of points) {
        if (other === pt) continue;
        const cx = clamp(other.cx, x1, x2), cy = clamp(other.cy, y1, y2);
        const dist = Math.hypot(other.cx - cx, other.cy - cy);
        if (dist < other.r + 3) penalty += (other.r + 3 - dist) * 20;
      }
      for (const box of placed) {
        const ox = Math.max(0, Math.min(x2, box.x2) - Math.max(x1, box.x1));
        const oy = Math.max(0, Math.min(y2, box.y2) - Math.max(y1, box.y1));
        if (ox > 0 && oy > 0) penalty += ox * oy * 4;
      }
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = { lx, ly, anchor: c.anchor, x1, x2, y1, y2 };
        if (penalty === 0) break;
      }
    }
    placed.push(best);
    return best;
  });
}

/** 1. 老板人员四象限气泡矩阵（SVG 坐标底图 + HTML 真实按钮气泡层 + 零延迟悬浮/聚焦 Tooltip Card，点击不自动跳转） */
export function svgPeopleQuadrant(activeGroups, ageGroups, weekIdx) {
  const W = 480, H = 340, padL = 42, padR = 14, padT = 18, padB = 34;
  const cw = W - padL - padR, ch = H - padT - padB;
  const xMin = 82, xMax = 112, yMin = 71, yMax = 104;
  const sx = v => padL + ((clamp(v, xMin, xMax) - xMin) / (xMax - xMin)) * cw;
  const sy = v => padT + ch - ((clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * ch;
  const maxHead = Math.max(...activeGroups.map(x => Number(x[2]) || 0), 1);
  const x100 = sx(100), y90 = sy(90);

  const pts = activeGroups.map(g => {
    const cfg = Number(g[4]) || 0, cert = Number(g[7]) || 0, head = Number(g[2]) || 0, req = Number(g[1]) || 0;
    const certCnt = Number(g[5]) || 0, fireReq = Number(g[8]) || 0, fireCnt = Number(g[9]) || 0;
    const age = ageGroups.find(r => r[0] === g[0])?.[weekIdx] ?? 0;
    const r = 10 + Math.sqrt(head / maxHead) * 16;
    const tone = cfg >= 100 && cert >= 90 ? 'good' : cert < 82 ? 'bad' : 'warn';
    const quad = cfg >= 100 && cert >= 90 ? '双达标' : cfg >= 100 ? '人齐缺证' : cert >= 90 ? '证齐缺编' : '双关注';
    return { name: g[0], label: g[0], cfg, cert, head, req, certCnt, fireReq, fireCnt, age, cx: sx(cfg), cy: sy(cert), r, tone, quad };
  });
  const labels = placeScatterLabels(pts, { left: padL, right: W - padR, top: padT, bottom: padT + ch });

  const xTicks = [85, 90, 95, 100, 105, 110];
  const yTicks = [75, 80, 90, 100];

  const bubblesHtml = pts.map(p => {
    const leftPct = (p.cx / W) * 100;
    const topPct = (p.cy / H) * 100;
    const sizePct = ((p.r * 2) / W) * 100;
    const horizCls = p.cx > W * 0.56 ? 'tip-left' : 'tip-right';
    const vertCls = p.cy < H * 0.44 ? 'tip-below' : 'tip-above';
    return `<button type="button" class="bubble-hit bubble-inspect tone-${p.tone} ${horizCls} ${vertCls}" style="left:${leftPct.toFixed(2)}%;top:${topPct.toFixed(2)}%;width:${sizePct.toFixed(2)}%" aria-label="${esc(p.name)}：配置率 ${p.cfg.toFixed(1)}%，持证率 ${p.cert.toFixed(1)}%，悬浮或点击查看详情">
      <span class="bubble-ring"></span>
      <span class="bubble-dot"></span>
      <div class="bubble-tip" role="tooltip">
        <div class="bubble-tip-head">
          <strong>${esc(p.name)}</strong>
          <span class="badge ${p.tone === 'bad' ? 'danger' : p.tone}">${esc(p.quad)}</span>
        </div>
        <div class="bubble-tip-grid">
          <div><small>在职 / 应配</small><b class="num">${fmtN(p.head)} / ${fmtN(p.req)} 人</b></div>
          <div><small>人员配置率</small><b class="num ${p.cfg >= 100 ? 'teal' : 'orange'}">${p.cfg.toFixed(2)}%</b></div>
          <div><small>保安证持证</small><b class="num ${p.cert < 82 ? 'red' : p.cert >= 90 ? 'teal' : 'orange'}">${p.cert.toFixed(2)}% (${fmtN(p.certCnt)}人)</b></div>
          <div><small>超龄 / 消控</small><b class="num">${p.age} 人 · 消控 ${p.fireCnt}/${p.fireReq}</b></div>
        </div>
        <div class="bubble-tip-foot muted">下钻部门请点击右侧表格「${esc(p.name)}」</div>
      </div>
    </button>`;
  }).join('');

  return `<div class="svg-card has-overlay-tip quadrant-card">
    <div class="quadrant-legend-bar">
      <div class="viz-legend">
        <span><i class="swatch good"></i>双达标</span>
        <span><i class="swatch warn"></i>偏离标杆</span>
        <span><i class="swatch bad"></i>持证 &lt;82%</span>
      </div>
    </div>
    <div class="plot-stage" style="aspect-ratio:${W} / ${H}">
      <svg viewBox="0 0 ${W} ${H}" class="svg-chart plot-bg" role="img" aria-label="各部门配置率与保安证持证率四象限气泡图">
        <rect x="${x100.toFixed(1)}" y="${padT}" width="${(W - padR - x100).toFixed(1)}" height="${(y90 - padT).toFixed(1)}" class="v-zone-good"></rect>
        <rect x="${padL}" y="${y90.toFixed(1)}" width="${(x100 - padL).toFixed(1)}" height="${(padT + ch - y90).toFixed(1)}" class="v-zone-bad"></rect>
        ${xTicks.map(t => `<g><line x1="${sx(t).toFixed(1)}" y1="${padT}" x2="${sx(t).toFixed(1)}" y2="${padT + ch}" class="${t === 100 ? 'v-line-ref' : 'v-line-grid'}"></line><text x="${sx(t).toFixed(1)}" y="${H - 16}" text-anchor="middle" class="v-axis-text">${t}%</text></g>`).join('')}
        ${yTicks.map(t => `<g><line x1="${padL}" y1="${sy(t).toFixed(1)}" x2="${W - padR}" y2="${sy(t).toFixed(1)}" class="${t === 90 ? 'v-line-ref' : 'v-line-grid'}"></line><text x="${padL - 6}" y="${(sy(t) + 4).toFixed(1)}" text-anchor="end" class="v-axis-text">${t}%</text></g>`).join('')}
        <text x="${padL + 7}" y="${padT + 15}" class="v-quad-tag">证齐缺编 · 招录优先</text>
        <text x="${W - padR - 7}" y="${padT + 15}" text-anchor="end" class="v-quad-tag good">配置与资质双优 (≥100% / ≥90%)</text>
        <text x="${padL + 7}" y="${padT + ch - 8}" class="v-quad-tag bad">配置与资质双关注</text>
        <text x="${W - padR - 7}" y="${padT + ch - 8}" text-anchor="end" class="v-quad-tag warn">人齐缺证 · 补证优先</text>
        ${pts.map((p, i) => `<text x="${labels[i].lx.toFixed(1)}" y="${labels[i].ly.toFixed(1)}" text-anchor="${labels[i].anchor}" class="v-node-label">${esc(p.name)}</text>`).join('')}
        <text x="${padL + cw / 2}" y="${H - 2}" text-anchor="middle" class="v-axis-title">人员配置率 (%) · 竖虚线 100%</text>
        <text x="6" y="${padT + 10}" class="v-axis-title">持证率</text>
      </svg>
      <div class="plot-overlay">${bubblesHtml}</div>
    </div>
  </div>`;
}

/** 2A. 老板周会配置异常分部门两周对照条形图（点行同面板筛选右表、再点取消，右侧显式按钮进入部门看板） */
export function htmlBoardConfigComparison(boardConfig, activeDept = 'all') {
  const rows = [...boardConfig].sort((a, b) => b[2] - a[2] || (b[2] - b[1]) - (a[2] - a[1]));
  const maxV = Math.max(...rows.map(x => Math.max(x[1], x[2])), 1);
  const priorSum = rows.reduce((s, r) => s + r[1], 0);
  const currSum = rows.reduce((s, r) => s + r[2], 0);
  const totalDiff = currSum - priorSum;
  const risers = rows.filter(r => r[2] > r[1]).map(r => `${r[0]} +${r[2] - r[1]}`);

  return `<div class="svg-card">
    <div class="svg-card-head">
      <div>
        <h3>各组配置异常两周对比</h3>
        <p>上周 ${priorSum} 项 → 本周 ${currSum} 项${totalDiff > 0 ? `（+${totalDiff} 项${risers.length ? `：${risers.join('、')}` : ''}）` : '（整体持平）'} · 点击部门筛选右表</p>
      </div>
      <div class="viz-legend">
        <span><i class="swatch prior"></i>上周</span>
        <span><i class="swatch warn"></i>本周增加</span>
        <span><i class="swatch accent"></i>本周持平</span>
      </div>
    </div>
    <div class="cfg-compare-list" role="list">
      ${rows.map(r => {
        const [dept, prior, curr] = r;
        const diff = curr - prior;
        const isActive = activeDept === dept;
        const wPrior = prior > 0 ? Math.max(6, (prior / maxV) * 100) : 0;
        const wCurr = curr > 0 ? Math.max(6, (curr / maxV) * 100) : 0;
        const statusCls = diff > 0 ? 'warn' : diff < 0 ? 'good' : 'neutral';
        const pillHtml = diff > 0
          ? `<span class="delta bad num">+${diff}项 ↑</span>`
          : diff < 0
            ? `<span class="delta good num">${diff}项 ↓</span>`
            : `<span class="delta flat">持平</span>`;
        return `<div class="cfg-compare-row ${diff > 0 ? 'is-riser' : ''} ${isActive ? 'active' : ''}" role="listitem">
          <button type="button" class="cfg-compare-main" aria-pressed="${isActive}" data-action="configdept" data-value="${esc(JSON.stringify(dept))}" title="${isActive ? `再次点击取消筛选 ${esc(dept)}` : `点击在右侧仅看 ${esc(dept)} 的配置异常项目`}">
            <span class="cfg-dept-name">${esc(dept)}</span>
            <div class="cfg-bars">
              <div class="cfg-bar-line">
                <span class="cfg-track"><i class="cfg-fill prior" style="width:${wPrior.toFixed(1)}%"></i></span>
                <span class="cfg-num muted num">${prior}</span>
              </div>
              <div class="cfg-bar-line">
                <span class="cfg-track"><i class="cfg-fill ${statusCls}" style="width:${wCurr.toFixed(1)}%"></i></span>
                <span class="cfg-num bold num ${diff > 0 ? 'orange' : ''}">${curr}</span>
              </div>
            </div>
            <div class="cfg-delta">${pillHtml}</div>
          </button>
          <button type="button" class="cfg-drill-btn" data-action="department" data-value="${esc(JSON.stringify(dept))}" title="进入 ${esc(dept)} 看板" aria-label="进入 ${esc(dept)} 看板">↗</button>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

/** 2B. 行内缺口棒棒糖 + 100% 标杆刻度（Super-Table 单元格） */
export function svgGapLollipop(actual, expected, rateStr) {
  if (actual == null) {
    return `<div class="inline-viz-cell"><svg viewBox="0 0 108 18" width="108" height="18" aria-hidden="true"><line x1="4" y1="9" x2="96" y2="9" class="v-track-dashed"></line><circle cx="50" cy="9" r="3.5" class="v-dot-hollow"></circle></svg><span class="viz-cell-num muted">待核对</span></div>`;
  }
  const pct = expected ? clamp((actual / expected) * 100, 0, 115) : 0;
  const parsed = rateStr != null ? parseFloat(rateStr) : pct;
  const tone = parsed >= 100 ? 'good' : parsed >= 85 ? 'warn' : 'bad';
  const targetX = 88;
  const curX = clamp((pct / 100) * targetX, 4, 102);
  return `<div class="inline-viz-cell">
    <svg viewBox="0 0 108 18" width="108" height="18" aria-hidden="true">
      <line x1="4" y1="9" x2="${targetX}" y2="9" class="v-track-bg"></line>
      <line x1="4" y1="9" x2="${curX.toFixed(1)}" y2="9" class="v-lollipop-stem ${tone}"></line>
      ${curX < targetX ? `<line x1="${curX.toFixed(1)}" y1="9" x2="${targetX}" y2="9" class="v-gap-connector ${tone}"></line>` : ''}
      <line x1="${targetX}" y1="3" x2="${targetX}" y2="15" class="v-target-tick"></line>
      <circle cx="${curX.toFixed(1)}" cy="9" r="4" class="v-dot-curr ${tone}"></circle>
    </svg>
    <span class="viz-cell-num num ${tone}">${Number(parsed).toFixed(0)}%</span>
  </div>`;
}

/** 3. 47 项目保安证交互华夫格矩阵（1 格 = 1 个在管项目，支持悬浮详情卡与选中态保色） */
export function htmlCertWaffle(low, full, unknown, selectedProject, scope) {
  const ordered = [
    ...[...low].sort((a, b) => a[4] - b[4]).map(x => ({ name: x[0], exp: x[2], cert: x[3], rate: x[4], bucket: 'low', status: x[4] < 0.75 ? 'bad' : 'warn', label: `${(x[4] * 100).toFixed(1)}%` })),
    ...unknown.map(x => ({ name: x[0], exp: x[2], cert: x[3], rate: null, bucket: 'unknown', status: 'empty', label: '未记录' })),
    ...full.map(x => ({ name: x[0], exp: x[2], cert: x[3], rate: x[4], bucket: 'full', status: 'good', label: '100.0%' })),
  ];
  return `<div class="waffle-card has-overlay-tip">
    <div class="waffle-head">
      <div><h3>在管 ${ordered.length} 个项目资质全景矩阵</h3><p>每格代表 1 个项目 · 悬浮速览持证数据，点击格子定位右表并展开名册依据</p></div>
      <div class="viz-legend">
        <span><i class="swatch bad"></i>&lt;75%</span>
        <span><i class="swatch warn"></i>75–99%</span>
        <span><i class="swatch empty"></i>未记录 (${unknown.length})</span>
        <span><i class="swatch good"></i>100% 达标 (${full.length})</span>
      </div>
    </div>
    <div class="waffle-grid" role="group" aria-label="项目持证华夫格矩阵">
      ${ordered.map((item, idx) => {
        const col = idx % 8;
        const row = Math.floor(idx / 8);
        const horizCls = col >= 4 ? 'tip-left' : 'tip-right';
        const vertCls = row <= 1 ? 'tip-below' : 'tip-above';
        const gap = item.exp != null && item.cert != null ? Math.max(0, Number(item.exp) - Number(item.cert)) : null;
        const badgeCls = item.status === 'bad' ? 'danger' : item.status === 'warn' ? 'warn' : item.status === 'good' ? 'good' : '';
        const statusText = item.status === 'bad' ? '<75% 偏低' : item.status === 'warn' ? '75–99% 待补' : item.status === 'good' ? '100% 达标' : '未记录比率';
        const rateCls = item.status === 'bad' ? 'red' : item.status === 'warn' ? 'orange' : item.status === 'good' ? 'teal' : 'muted';
        const gapHtml = item.rate == null
          ? '<span class="muted">未计率</span>'
          : gap > 0
            ? `<b class="num ${gap >= 6 ? 'red' : 'orange'}">差 ${gap} 证</b>`
            : '<b class="teal">已齐</b>';
        return `<button type="button" class="waffle-cell ${item.status} ${horizCls} ${vertCls} ${selectedProject === item.name ? 'active' : ''}" data-project="${esc(item.name)}" aria-label="${esc(item.name)} · 持证 ${item.cert ?? '未记'}/${item.exp ?? '未记'} (${item.label})" data-action="detail" data-value="${esc(JSON.stringify({ name: item.name, kind: 'certificate', group: scope, certBucket: item.bucket }))}">
          <span class="waffle-swatch" aria-hidden="true"></span>
          <div class="bubble-tip waffle-tip" role="tooltip">
            <div class="bubble-tip-head">
              <strong>${esc(item.name)}</strong>
              <span class="badge ${badgeCls}">${esc(statusText)}</span>
            </div>
            <div class="bubble-tip-grid">
              <div><small>保安证持证率</small><b class="num ${rateCls}">${esc(item.label)}</b></div>
              <div><small>持证 / 统计</small><b class="num">${item.cert ?? '未记'} / ${item.exp ?? '未记'} 人</b></div>
              <div><small>持证差额</small>${gapHtml}</div>
              <div><small>筛选归类</small><b>${item.bucket === 'low' ? '持证不足' : item.bucket === 'full' ? '100% 达标' : '未记录比率'}</b></div>
            </div>
            <div class="bubble-tip-foot">点击定位右表并展开依据 →</div>
          </div>
        </button>`;
      }).join('')}
    </div>
  </div>`;
}

/** 4A. 行内两周成对微条 + 显式环比变化胶囊（替代重叠难辨的哑铃图） */
export function htmlTwoWeekBars(prior, curr, maxVal, { unit = '', invertGood = true, decimals = 0, showPairText = false } = {}) {
  const pNum = Number(prior) || 0;
  const cNum = Number(curr) || 0;
  const diff = cNum - pNum;
  const absDiff = Math.abs(diff);
  const roundedDiff = decimals > 0 ? Number(diff.toFixed(decimals)) : Math.round(diff);
  const isFlat = absDiff < (decimals > 0 ? 0.05 : 1e-9);
  const isGood = invertGood ? diff < 0 : diff > 0;
  const tone = isFlat ? 'flat' : isGood ? 'good' : 'bad';
  const arrow = isFlat ? '' : diff > 0 ? ' ↑' : ' ↓';
  const sign = roundedDiff > 0 ? '+' : '';
  const pillText = isFlat ? '持平' : `${sign}${decimals > 0 ? roundedDiff.toFixed(decimals) : roundedDiff}${unit}${arrow}`;

  if (showPairText) {
    const pText = decimals > 0 ? pNum.toFixed(decimals) : String(pNum);
    const cText = decimals > 0 ? cNum.toFixed(decimals) : String(cNum);
    return `<div class="tw-pair-cell">
      <span class="tw-pair-vals num"><span class="muted">${pText}${unit}</span><i class="tw-arrow">→</i><b>${cText}${unit}</b></span>
      <span class="delta ${tone} num">${pillText}</span>
    </div>`;
  }

  const m = Math.max(1, Number(maxVal) || 1);
  const wPrior = pNum > 0 ? Math.max(5, clamp((pNum / m) * 100)) : 0;
  const wCurr = cNum > 0 ? Math.max(5, clamp((cNum / m) * 100)) : 0;
  const barCls = isFlat ? 'neutral' : isGood ? 'good' : 'bad';
  return `<div class="tw-bar-cell" title="上周 ${pNum}${unit} → 本周 ${cNum}${unit}（${pillText}）">
    <div class="tw-tracks">
      <div class="tw-track"><i class="tw-fill prior" style="width:${wPrior.toFixed(1)}%"></i></div>
      <div class="tw-track"><i class="tw-fill ${barCls}" style="width:${wCurr.toFixed(1)}%"></i></div>
    </div>
    <span class="delta ${tone} num">${pillText}</span>
  </div>`;
}

/** 4B. 超龄人数颗粒点阵（1 点 = 1 人，直观感知项目聚集度） */
export function svgUnitDots(count, prior) {
  const n = Math.max(0, Number(count) || 0);
  const shown = Math.min(n, 10);
  const diff = n - (Number(prior) || 0);
  const tone = n >= 4 ? 'warn' : 'accent';
  return `<div class="unit-dots-cell">
    <svg viewBox="0 0 ${Math.max(24, shown * 10 + 4)} 16" width="${Math.max(24, shown * 10 + 4)}" height="16" aria-hidden="true">
      ${Array.from({ length: shown }, (_, i) => `<circle cx="${6 + i * 10}" cy="8" r="3.4" class="v-dot-curr ${tone}"></circle>`).join('')}
    </svg>
    ${n > 10 ? `<small class="muted num">+${n - 10}</small>` : ''}
    ${diff !== 0 ? `<span class="delta ${diff > 0 ? 'bad' : 'good'}">${diff > 0 ? '+' + diff : diff}</span>` : `<span class="delta flat">持平</span>`}
  </div>`;
}

/** 5A. 人员净变动瀑布桥接图 Waterfall Bridge（+35 入职 -17 离职 = +18 净增） */
export function svgMovementWaterfall(hires, exits) {
  const net = hires - exits;
  const maxV = Math.max(hires, exits, Math.abs(net), 1);
  const W = 380, H = 152, padT = 24, padB = 28, ch = H - padT - padB;
  const y0 = padT + ch;
  const sy = v => y0 - (Math.max(0, v) / maxV) * ch;
  const yHires = sy(hires), yNet = sy(Math.max(0, net));
  const bw = 58;
  const c1 = 72, c2 = 190, c3 = 308;

  return `<div class="svg-card compact">
    <div class="svg-card-head">
      <div><h3>周人员流动瀑布桥接图</h3><p>总流动 ${hires + exits} 人次 · 直观区分补充招聘与离职损耗</p></div>
    </div>
    <svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="入职离职与净变动瀑布图">
      <line x1="28" y1="${y0}" x2="${W - 24}" y2="${y0}" class="v-line-grid"></line>
      <rect x="${c1 - bw / 2}" y="${yHires.toFixed(1)}" width="${bw}" height="${Math.max(3, y0 - yHires).toFixed(1)}" rx="4" class="v-bar good"></rect>
      <line x1="${c1 + bw / 2}" y1="${yHires.toFixed(1)}" x2="${c2 - bw / 2}" y2="${yHires.toFixed(1)}" class="v-line-ref"></line>
      <rect x="${c2 - bw / 2}" y="${yHires.toFixed(1)}" width="${bw}" height="${Math.max(3, yNet - yHires).toFixed(1)}" rx="4" class="v-bar warn"></rect>
      <line x1="${c2 + bw / 2}" y1="${yNet.toFixed(1)}" x2="${c3 - bw / 2}" y2="${yNet.toFixed(1)}" class="v-line-ref"></line>
      <rect x="${c3 - bw / 2}" y="${yNet.toFixed(1)}" width="${bw}" height="${Math.max(3, y0 - yNet).toFixed(1)}" rx="4" class="v-bar accent"></rect>
      <text x="${c1}" y="${Math.max(14, yHires - 6).toFixed(1)}" text-anchor="middle" class="v-val-label good">+${hires}人</text>
      <text x="${c2}" y="${Math.max(14, yHires - 6).toFixed(1)}" text-anchor="middle" class="v-val-label warn">-${exits}人</text>
      <text x="${c3}" y="${Math.max(14, yNet - 6).toFixed(1)}" text-anchor="middle" class="v-val-label accent">${net >= 0 ? '+' + net : net}人</text>
      <text x="${c1}" y="${H - 8}" text-anchor="middle" class="v-axis-text">本周入职</text>
      <text x="${c2}" y="${H - 8}" text-anchor="middle" class="v-axis-text">本周离职</text>
      <text x="${c3}" y="${H - 8}" text-anchor="middle" class="v-axis-text">期末净增</text>
    </svg>
  </div>`;
}

/** 5B. 当日四班次半圆弧仪表卡片（夜班未开班采用虚线弧，删除下方重复表） */
export function svgShiftArcCard(name, exp, act) {
  const expected = Number(exp) || 0, actual = Number(act) || 0;
  const unstarted = actual === 0 && /夜/.test(String(name));
  const pct = expected > 0 ? clamp((actual / expected) * 100) : 0;
  const r = 34, cx = 50, cy = 46;
  const arcLen = Math.PI * r;
  const dash = (pct / 100) * arcLen;
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const tone = unstarted ? 'muted' : pct >= 95 ? 'good' : pct >= 75 ? 'accent' : 'warn';

  return `<div class="shift-arc-card ${unstarted ? 'is-unstarted' : ''}">
    <div class="shift-arc-top">
      <strong>${esc(name)}</strong>
      <span class="badge ${unstarted ? '' : pct >= 95 ? 'good' : 'mid'}">${unstarted ? '待开班' : expected ? pct.toFixed(0) + '%' : '—'}</span>
    </div>
    <svg viewBox="0 0 100 54" class="shift-arc-svg" aria-hidden="true">
      <path d="${d}" fill="none" class="${unstarted ? 'v-arc-unstarted' : 'v-arc-track'}" stroke-width="7" stroke-linecap="round"></path>
      ${!unstarted && pct > 0 ? `<path d="${d}" fill="none" class="v-arc-fill ${tone}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${arcLen.toFixed(1)}"></path>` : ''}
      <text x="50" y="43" text-anchor="middle" class="v-arc-num">${fmtN(actual)}</text>
    </svg>
    <div class="shift-arc-foot num">
      <span>已打卡 <b>${fmtN(actual)}</b></span>
      <span>应出 <b>${fmtN(expected)}</b></span>
    </div>
  </div>`;
}

/** 6A. 行内 14 天连续考勤热力微矩阵（轻量纯 HTML 实现，单行由 45 节点降至 17 节点，100% 空值安全） */
export function svgSparkMatrix14(days, dates, activeWeek) {
  if (!Array.isArray(days) || !days.length) return '<span class="muted tiny">无逐日记录</span>';
  const renderDay = (d, i) => {
    if (d == null) {
      return `<i class="sp null" title="${esc(dates?.[i] || '')}：未排班或未采集"></i>`;
    }
    const exp = Number(d[0]) || 0, act = Number(d[1]) || 0, diff = exp - act;
    const cls = exp === 0 ? 'neutral' : diff <= 0 ? 'good' : diff / exp <= 0.1 ? 'warn' : 'bad';
    return `<i class="sp ${cls}" title="${esc(dates?.[i] || '')}：应出 ${exp} / 打卡 ${act}${diff > 0 ? `（差 ${diff}）` : ''}"></i>`;
  };
  const slice = days.slice(0, 14);
  const w1 = slice.slice(0, 7).map((d, i) => renderDay(d, i)).join('');
  const w2 = slice.slice(7, 14).map((d, i) => renderDay(d, i + 7)).join('');
  return `<span class="spark-matrix" role="img" aria-label="14天考勤热力微矩阵" title="左 7 格上周 · 右 7 格本周（悬停看单日明细）"><span class="spark-wk${activeWeek === 'prior' ? ' is-active' : ' is-dim'}">${w1}</span><span class="spark-wk${activeWeek === 'current' ? ' is-active' : ' is-dim'}">${w2}</span></span>`;
}

/** 6B. 检视器内 14 天双周考勤柱图与差额对照（100% null-safe，修复 32 个空值项目崩溃） */
export function svgDailyChart14(days, dates, activeWeek) {
  const safeDays = Array.isArray(days) ? days.slice(0, 14) : [];
  const maxExp = Math.max(...safeDays.map(d => (d == null ? 0 : Number(d[0]) || 0)), 1);
  const W = 540, H = 176, padL = 22, padR = 16, padT = 26, padB = 30;
  const cw = W - padL - padR, ch = H - padT - padB;
  const colW = cw / Math.max(1, safeDays.length);
  const activeStart = activeWeek === 'current' ? 7 : 0;

  const bars = safeDays.map((d, i) => {
    const cx = padL + i * colW + colW / 2;
    const bw = Math.min(24, colW * 0.62);
    const dayStr = String(dates?.[i] || '').slice(5).replace('-', '/');
    if (d == null) {
      return `<g>
        <rect x="${(cx - bw / 2).toFixed(1)}" y="${(padT + ch - 26).toFixed(1)}" width="${bw.toFixed(1)}" height="26" rx="3" class="v-spark-null"></rect>
        <text x="${cx.toFixed(1)}" y="${(padT + ch - 31).toFixed(1)}" text-anchor="middle" class="v-axis-text">未采</text>
        <text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" class="v-axis-text">${esc(dayStr)}</text>
      </g>`;
    }
    const exp = Number(d[0]) || 0, act = Number(d[1]) || 0, diff = exp - act;
    const expH = exp > 0 ? Math.max(4, (exp / maxExp) * ch) : 2;
    const actH = act > 0 ? Math.max(2, (act / maxExp) * ch) : 0;
    const yExp = padT + ch - expH, yAct = padT + ch - actH;
    const tone = diff <= 0 ? 'good' : diff / Math.max(1, exp) > 0.1 ? 'bad' : 'warn';
    return `<g>
      <title>${esc(dates?.[i] || '')}：应出勤 ${exp} 人次，已打卡 ${act} 人次，差额 ${diff} 人次</title>
      <rect x="${(cx - bw / 2).toFixed(1)}" y="${yExp.toFixed(1)}" width="${bw.toFixed(1)}" height="${expH.toFixed(1)}" rx="3" class="v-bar prior"></rect>
      ${actH > 0 ? `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yAct.toFixed(1)}" width="${bw.toFixed(1)}" height="${actH.toFixed(1)}" rx="3" class="v-bar ${tone}"></rect>` : ''}
      ${diff > 0 ? `<text x="${cx.toFixed(1)}" y="${Math.max(13, yExp - 5).toFixed(1)}" text-anchor="middle" class="v-val-label ${tone}">-${diff}</text>` : ''}
      <text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" class="v-axis-text">${esc(dayStr)}</text>
    </g>`;
  }).join('');

  const focusX = padL + activeStart * colW;
  return `<div class="svg-chart-wrap">
    <svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="14天逐日应出勤与打卡柱状图">
      <rect x="${focusX.toFixed(1)}" y="${padT - 8}" width="${(colW * 7).toFixed(1)}" height="${ch + 12}" rx="6" class="v-week-highlight"></rect>
      <line x1="${(padL + colW * 7).toFixed(1)}" y1="${padT - 8}" x2="${(padL + colW * 7).toFixed(1)}" y2="${padT + ch + 4}" class="v-line-ref"></line>
      <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" class="v-line-grid"></line>
      ${bars}
    </svg>
    <div class="viz-legend">
      <span><i class="swatch prior"></i>应出勤</span>
      <span><i class="swatch good"></i>全勤打卡</span>
      <span><i class="swatch warn"></i>存在差额</span>
      <span><i class="swatch empty"></i>未排班/未采集</span>
    </div>
  </div>`;
}

/** 7A. 老板督导检查强度 × 次均扣分 四象限散点图（SVG 底图 + HTML 真实按钮气泡层 + Tooltip Card） */
export function svgInspectionQuadrant(groups) {
  const W = 450, H = 282, padL = 44, padR = 20, padT = 24, padB = 36;
  const cw = W - padL - padR, ch = H - padT - padB;
  const xMin = 9, xMax = 19, yMin = 1.2, yMax = 3.05;
  const sx = v => padL + ((clamp(v, xMin, xMax) - xMin) / (xMax - xMin)) * cw;
  const sy = v => padT + ch - ((clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * ch;
  const avgChecks = 14, avgRate = 2.31;
  const maxCov = Math.max(...groups.map(g => g.covered || 1), 1);

  const pts = groups.map(g => {
    const perCheck = g.checks ? g.current / g.checks : 0;
    const delta = g.current - g.prior;
    const tone = perCheck <= avgRate && delta <= 0 ? 'good' : delta >= 15 || perCheck >= 2.55 ? 'bad' : 'warn';
    const quad = g.checks >= avgChecks && perCheck <= avgRate ? '高频严查'
      : g.checks >= avgChecks ? '高频高扣'
      : perCheck > avgRate ? '低频高扣' : '低频低扣';
    const r = 9 + Math.sqrt((g.covered || 1) / maxCov) * 11;
    return { name: g.name, label: g.name, checks: g.checks, covered: g.covered, perCheck, prior: g.prior, current: g.current, delta, cx: sx(g.checks), cy: sy(perCheck), r, tone, quad };
  });
  const labels = placeScatterLabels(pts, { left: padL, right: W - padR, top: padT, bottom: padT + ch });

  const bubblesHtml = pts.map(p => {
    const leftPct = (p.cx / W) * 100;
    const topPct = (p.cy / H) * 100;
    const sizePct = ((p.r * 2) / W) * 100;
    const horizCls = p.cx > W * 0.56 ? 'tip-left' : 'tip-right';
    const vertCls = p.cy < H * 0.44 ? 'tip-below' : 'tip-above';
    const deltaStr = p.delta === 0 ? '持平' : p.delta > 0 ? `+${p.delta}分 ↑` : `${p.delta}分 ↓`;
    const deltaCls = p.delta === 0 ? 'muted' : p.delta > 0 ? 'red' : 'teal';
    return `<button type="button" class="bubble-hit tone-${p.tone} ${horizCls} ${vertCls}" style="left:${leftPct.toFixed(2)}%;top:${topPct.toFixed(2)}%;width:${sizePct.toFixed(2)}%" data-action="department" data-value="${esc(JSON.stringify(p.name))}" aria-label="${esc(p.name)}：检查 ${p.checks} 次，次均扣 ${p.perCheck.toFixed(2)} 分，点击进入部门看板">
      <span class="bubble-ring"></span>
      <span class="bubble-dot"></span>
      <div class="bubble-tip" role="tooltip">
        <div class="bubble-tip-head">
          <strong>${esc(p.name)}</strong>
          <span class="badge ${p.tone === 'bad' ? 'danger' : p.tone}">${esc(p.quad)}</span>
        </div>
        <div class="bubble-tip-grid">
          <div><small>检查 / 覆盖</small><b class="num">${p.checks} 次 · ${p.covered} 项</b></div>
          <div><small>次均扣分</small><b class="num ${p.perCheck >= 2.55 ? 'red' : p.perCheck <= avgRate ? 'teal' : 'orange'}">${p.perCheck.toFixed(2)} 分/次</b></div>
          <div><small>上周 → 本周</small><b class="num">${p.prior} → ${p.current} 分</b></div>
          <div><small>两周变化</small><b class="num ${deltaCls}">${deltaStr}</b></div>
        </div>
        <div class="bubble-tip-foot">点击直达 ${esc(p.name)} 看板 →</div>
      </div>
    </button>`;
  }).join('');

  return `<div class="svg-card has-overlay-tip">
    <div class="svg-card-head">
      <div><h3>检查频次 × 单次平均扣分 四象限图</h3><p>避免“多查多扣”误判 · 悬浮查看详情卡，点击直达部门看板</p></div>
      <div class="viz-legend">
        <span><i class="swatch good"></i>高频低扣/改善</span>
        <span><i class="swatch bad"></i>次均偏高/激增</span>
      </div>
    </div>
    <div class="plot-stage" style="aspect-ratio:${W} / ${H}">
      <svg viewBox="0 0 ${W} ${H}" class="svg-chart plot-bg" role="img" aria-label="各部门检查频次与单次平均扣分四象限图">
        <rect x="${sx(avgChecks).toFixed(1)}" y="${sy(avgRate).toFixed(1)}" width="${(W - padR - sx(avgChecks)).toFixed(1)}" height="${(padT + ch - sy(avgRate)).toFixed(1)}" class="v-zone-good"></rect>
        <rect x="${padL}" y="${padT}" width="${(W - padR - padL).toFixed(1)}" height="${(sy(avgRate) - padT).toFixed(1)}" class="v-zone-bad"></rect>
        ${[10, 12, 14, 16, 18].map(t => `<g><line x1="${sx(t).toFixed(1)}" y1="${padT}" x2="${sx(t).toFixed(1)}" y2="${padT + ch}" class="${t === 14 ? 'v-line-ref' : 'v-line-grid'}"></line><text x="${sx(t).toFixed(1)}" y="${H - 16}" text-anchor="middle" class="v-axis-text">${t}次</text></g>`).join('')}
        ${[1.5, 2.0, 2.31, 2.8].map(t => `<g><line x1="${padL}" y1="${sy(t).toFixed(1)}" x2="${W - padR}" y2="${sy(t).toFixed(1)}" class="${t === 2.31 ? 'v-line-ref' : 'v-line-grid'}"></line><text x="${padL - 6}" y="${(sy(t) + 4).toFixed(1)}" text-anchor="end" class="v-axis-text">${t.toFixed(1)}</text></g>`).join('')}
        <text x="${padL + 6}" y="${padT + 14}" class="v-quad-tag bad">低频高扣 · 需扩面深查</text>
        <text x="${W - padR - 6}" y="${padT + 14}" text-anchor="end" class="v-quad-tag warn">高频高扣 · 重点整改</text>
        <text x="${W - padR - 6}" y="${padT + ch - 8}" text-anchor="end" class="v-quad-tag good">高频严查 · 质量可控</text>
        ${pts.map((p, i) => `<text x="${labels[i].lx.toFixed(1)}" y="${labels[i].ly.toFixed(1)}" text-anchor="${labels[i].anchor}" class="v-node-label">${esc(p.label)}</text>`).join('')}
        <text x="${padL + cw / 2}" y="${H - 2}" text-anchor="middle" class="v-axis-title">本周检查次数 (次) · 均值 14 次</text>
        <text x="8" y="${padT + 10}" class="v-axis-title">分/次</text>
      </svg>
      <div class="plot-overlay">${bubblesHtml}</div>
    </div>
  </div>`;
}

/** 7B. 五大检查类型帕累托图 Pareto Chart（SVG 底图 + HTML 真实按钮柱体热区 + Tooltip Card） */
export function svgCategoryPareto(catItems, periodNote, activeCategory) {
  const sorted = [...catItems].sort((a, b) => b.pts - a.pts);
  const totalPts = Math.max(1, sorted.reduce((s, x) => s + x.pts, 0));
  const maxPts = Math.max(1, sorted[0]?.pts || 1);
  const W = 450, H = 216, padL = 36, padR = 38, padT = 24, padB = 34;
  const cw = W - padL - padR, ch = H - padT - padB;
  const colW = cw / sorted.length;
  const y80 = padT + ch * 0.2;

  let cum = 0;
  const nodes = sorted.map((c, i) => {
    cum += c.pts;
    const sharePct = (c.pts / totalPts) * 100;
    const cumPct = (cum / totalPts) * 100;
    const cx = padL + i * colW + colW / 2;
    const bh = Math.max(3, (c.pts / maxPts) * (ch * 0.86));
    const by = padT + ch - bh;
    const py = padT + ch - (cumPct / 100) * ch;
    return { ...c, idx: i, cx, bh, by, py, sharePct, cumPct };
  });
  const poly = nodes.map(n => `${n.cx.toFixed(1)},${n.py.toFixed(1)}`).join(' ');

  const hitHtml = nodes.map(n => {
    const leftPct = ((n.cx - colW * 0.44) / W) * 100;
    const widthPct = ((colW * 0.88) / W) * 100;
    const topPct = (padT / H) * 100;
    const heightPct = ((ch + 24) / H) * 100;
    const horizCls = n.cx > W * 0.56 ? 'tip-left' : 'tip-right';
    return `<button type="button" class="pareto-hit ${activeCategory === n.name ? 'active' : ''} ${horizCls}" style="left:${leftPct.toFixed(2)}%;top:${topPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;height:${heightPct.toFixed(2)}%" data-action="category" data-value="${esc(JSON.stringify(n.name))}" aria-label="${esc(n.name)}：扣 ${n.pts} 分，占 ${n.sharePct.toFixed(1)}%，点击查看该类分布">
      <div class="bubble-tip" role="tooltip">
        <div class="bubble-tip-head">
          <strong>${esc(n.name)}</strong>
          <span class="badge ${n.idx < 2 ? 'warn' : 'mid'}">Top ${n.idx + 1}</span>
        </div>
        <div class="bubble-tip-grid">
          <div><small>分类扣分</small><b class="num orange">${n.pts} 分</b></div>
          <div><small>占总扣分</small><b class="num">${n.sharePct.toFixed(1)}%</b></div>
          <div><small>累计占比</small><b class="num">${n.cumPct.toFixed(1)}%</b></div>
          <div><small>涉及项数</small><b class="num">${n.cnt == null ? '未单列' : `${n.cnt} 项`}</b></div>
        </div>
        <div class="bubble-tip-foot">${activeCategory === n.name ? `再次点击收起「${esc(n.name)}」分布` : `点击展开「${esc(n.name)}」各部扣分分布 ↓`}</div>
      </div>
    </button>`;
  }).join('');

  return `<div class="svg-card compact has-overlay-tip">
    <div class="svg-card-head">
      <div><h3>五大检查类型帕累托分析</h3><p>${esc(periodNote)} · 合计 ${sorted.reduce((s, x) => s + x.pts, 0)} 分（点击柱体就地展开/收起分布）</p></div>
      <div class="viz-legend">
        <span><i class="swatch warn"></i>类型扣分</span>
        <span><i class="swatch accent"></i>累计占比曲线 (80% 线)</span>
      </div>
    </div>
    <div class="plot-stage" style="aspect-ratio:${W} / ${H}">
      <svg viewBox="0 0 ${W} ${H}" class="svg-chart plot-bg" role="img" aria-label="五大检查类型扣分帕累托图">
        <line x1="${padL}" y1="${y80.toFixed(1)}" x2="${W - padR}" y2="${y80.toFixed(1)}" class="v-line-ref"></line>
        <text x="${W - padR + 4}" y="${(y80 + 4).toFixed(1)}" class="v-axis-text">80%</text>
        <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" class="v-line-grid"></line>
        ${nodes.map((n, i) => `<g>
          <rect x="${(n.cx - 21).toFixed(1)}" y="${n.by.toFixed(1)}" width="42" height="${n.bh.toFixed(1)}" rx="4" class="v-bar ${activeCategory === n.name ? 'accent' : i < 2 ? 'warn' : 'neutral'}"></rect>
          <text x="${n.cx.toFixed(1)}" y="${Math.max(14, n.by - 5).toFixed(1)}" text-anchor="middle" class="v-val-label">${n.pts}分</text>
          <text x="${n.cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" class="v-axis-text">${esc(n.name)}</text>
        </g>`).join('')}
        <polyline points="${poly}" fill="none" class="v-pareto-line"></polyline>
        ${nodes.map(n => `<g><circle cx="${n.cx.toFixed(1)}" cy="${n.py.toFixed(1)}" r="3.6" class="v-dot-curr accent"></circle><text x="${n.cx.toFixed(1)}" y="${Math.max(12, n.py - 7).toFixed(1)}" text-anchor="middle" class="v-pareto-pct">${n.cumPct.toFixed(0)}%</text></g>`).join('')}
      </svg>
      <div class="plot-overlay">${hitHtml}</div>
    </div>
  </div>`;
}

/** 8. 临保 4 阶段结算漏斗流水线（支持点击阶段筛选下方项目表） */
export function htmlTempSettlementFunnel(list, activeStage = 'all') {
  const stages = [
    { key: 'all', title: '全部执行任务', match: () => true, tone: 'neutral' },
    { key: '客户签认', title: '1. 待客户签认 / 对账', match: x => x.stage === '客户签认' || x.stage === '部分对账', tone: 'warn' },
    { key: '已开票', title: '2. 已开票待回款', match: x => x.stage === '已开票', tone: 'accent' },
    { key: '已到账', title: '3. 已到账结清', match: x => x.stage === '已到账', tone: 'good' },
  ];
  return `<div class="funnel-strip" role="group" aria-label="临保结算阶段漏斗">
    ${stages.map(st => {
      const items = list.filter(st.match);
      const amt = items.reduce((s, x) => s + (Number(x.settlement) || 0), 0);
      const maxDays = items.length ? Math.max(...items.map(x => Number(x.days) || 0)) : 0;
      return `<button type="button" class="funnel-step tone-${st.tone} ${activeStage === st.key ? 'active' : ''}" data-action="tempstage" data-value="${esc(JSON.stringify(st.key))}">
        <div class="funnel-step-top"><span>${esc(st.title)}</span><b class="num">${items.length} 项</b></div>
        <div class="funnel-step-val num">${fmtMoney(amt)} <small>万元</small></div>
        <div class="funnel-step-meta">${items.length ? (st.key === '已到账' ? '闭环完成' : `最长完成后 ${maxDays} 天`) : '当前无事项'}</div>
      </button>`;
    }).join('')}
  </div>`;
}

/** 9A. 财务项目综合收支互斥四段式收入条 + 账面毛利 vs 现金净流双维对照（零左对齐遮挡！） */
export function htmlCashExclusiveBar(p) {
  const base = Math.max(1, Number(p.confirmed) || 1);
  const receipt = Math.max(0, Number(p.receipt) || 0);
  const invoicedUnpaid = Math.max(0, (Number(p.invoiced) || 0) - receipt);
  const settledUninvoiced = Math.max(0, (Number(p.settled) || 0) - (Number(p.invoiced) || 0));
  const unsettled = Math.max(0, base - (Number(p.settled) || 0));
  const wRec = (receipt / base) * 100;
  const wInv = (invoicedUnpaid / base) * 100;
  const wSet = (settledUninvoiced / base) * 100;
  const wUns = (unsettled / base) * 100;
  const costPos = clamp(((Number(p.cost) || 0) / base) * 100, 0, 100);

  return `<div class="cash-seg-wrap">
    <div class="cash-seg-track" title="已到账 ${fmtMoney(receipt)}万 | 已票未收 ${fmtMoney(invoicedUnpaid)}万 | 已对账未票 ${fmtMoney(settledUninvoiced)}万 | 待对账 ${fmtMoney(unsettled)}万">
      ${wRec > 0 ? `<i class="seg-receipt" style="width:${wRec.toFixed(2)}%"></i>` : ''}
      ${wInv > 0 ? `<i class="seg-invoiced" style="width:${wInv.toFixed(2)}%"></i>` : ''}
      ${wSet > 0 ? `<i class="seg-settled" style="width:${wSet.toFixed(2)}%"></i>` : ''}
      ${wUns > 0 ? `<i class="seg-unsettled" style="width:${wUns.toFixed(2)}%"></i>` : ''}
      <span class="seg-cost-tick" style="left:${costPos.toFixed(1)}%" title="直接成本占比 ${costPos.toFixed(0)}%"></span>
    </div>
    <div class="cash-seg-meta">
      <span class="num">回款率 <b>${((receipt / base) * 100).toFixed(0)}%</b></span>
      <span class="warn-text">${esc(p.status)}</span>
    </div>
  </div>`;
}

/** 9B. 账面毛利 vs 现金净流零轴发散对照单元格（直观暴露“账面盈利但垫资负现金流”） */
export function htmlMarginCashCell(p) {
  const gross = (Number(p.confirmed) || 0) - (Number(p.cost) || 0);
  const netCash = (Number(p.receipt) || 0) - (Number(p.payment) || 0);
  return `<div class="margin-cash-cell num">
    <div class="mc-line"><span class="muted tiny">账面毛利</span><b class="${gross >= 0 ? 'teal' : 'red'}">${gross >= 0 ? '+' : ''}${fmtMoney(gross)}万</b></div>
    <div class="mc-line"><span class="muted tiny">现金净流</span><b class="${netCash < 0 ? 'red' : netCash > 0 ? 'teal' : ''}">${netCash > 0 ? '+' : ''}${fmtMoney(netCash)}万${netCash < 0 ? ' 垫资' : ''}</b></div>
  </div>`;
}

/** 9B-real. ERP 历史项目累计收支对照条（严格按已记录真实字段缩放，空值显式标未记录，不推算毛利或垫资） */
export function htmlEconomicsBar(e) {
  const vals = [e.income, e.receipt, e.cost, e.payment].filter(v => v != null && Number.isFinite(Number(v)));
  const maxV = Math.max(...vals.map(v => Math.max(0, Number(v))), 1);
  const pct = v => v == null ? 0 : clamp((Math.max(0, Number(v)) / maxV) * 100, 2, 100);
  const hasIn = e.income != null || e.receipt != null;
  const hasOut = e.cost != null || e.payment != null;
  const missingLabels = [
    e.income == null ? '收入' : '',
    e.receipt == null ? '收款' : '',
    e.cost == null ? '成本' : '',
    e.payment == null ? '付款' : '',
  ].filter(Boolean);
  const statusNote = missingLabels.length ? `缺${missingLabels.join('/')}` : '四项均有记录';

  const inTrack = hasIn
    ? `<div class="econ-track" title="累计收入 ${fmtMoney(e.income)}万 · 累计收款 ${fmtMoney(e.receipt)}万">${e.income != null ? `<i class="econ-fill-income" style="width:${pct(e.income).toFixed(1)}%"></i>` : ''}${e.receipt != null ? `<i class="econ-fill-receipt" style="width:${pct(e.receipt).toFixed(1)}%"></i>` : ''}</div>`
    : `<span class="econ-missing">收入/收款未记录</span>`;

  const outTrack = hasOut
    ? `<div class="econ-track" title="累计成本 ${fmtMoney(e.cost)}万 · 累计付款 ${fmtMoney(e.payment)}万">${e.cost != null ? `<i class="econ-fill-cost" style="width:${pct(e.cost).toFixed(1)}%"></i>` : ''}${e.payment != null ? `<i class="econ-fill-payment" style="width:${pct(e.payment).toFixed(1)}%"></i>` : ''}</div>`
    : `<span class="econ-missing">成本/付款未记录</span>`;

  return `<div class="econ-bar-wrap">
    <div class="econ-track-row"><span class="econ-tag">收</span>${inTrack}</div>
    <div class="econ-track-row"><span class="econ-tag">支</span>${outTrack}</div>
    <div class="econ-bar-meta"><span class="${missingLabels.length ? 'warn-text' : 'muted'}">${esc(statusNote)}</span></div>
  </div>`;
}

/** 9B-detail. 依据检视区 ERP 历史项目累计收支四项水平对比卡（空值不画 0 条） */
export function htmlEconomicsDetailChart(e) {
  const rows = [
    { label: '累计收入', val: e.income, cls: 'income' },
    { label: '累计收款', val: e.receipt, cls: 'receipt' },
    { label: '累计成本', val: e.cost, cls: 'cost' },
    { label: '累计付款', val: e.payment, cls: 'payment' },
  ];
  const recorded = rows.filter(r => r.val != null && Number.isFinite(Number(r.val)));
  const maxV = Math.max(...recorded.map(r => Math.max(0, Number(r.val))), 1);
  return `<div class="econ-detail-chart">
    ${rows.map(r => {
      const hasVal = r.val != null && Number.isFinite(Number(r.val));
      const w = hasVal ? clamp((Math.max(0, Number(r.val)) / maxV) * 100, 2, 100) : 0;
      return `<div class="econ-detail-row">
        <span class="econ-detail-label">${esc(r.label)}</span>
        <div class="econ-detail-track">${hasVal ? `<i class="econ-fill-${r.cls}" style="width:${w.toFixed(1)}%"></i>` : '<span class="econ-missing">未记录</span>'}</div>
        <b class="num econ-detail-val ${hasVal ? '' : 'muted'}">${hasVal ? `${fmtMoney(r.val)}万` : '未记录'}</b>
      </div>`;
    }).join('')}
  </div>`;
}

/** 9C. 检视器内项目综合收支 5 步现金与成本瀑布图 */
export function svgCashWaterfall(p) {
  const vals = [
    { label: '确认收入', val: p.confirmed, cls: 'neutral' },
    { label: '已对账', val: p.settled, cls: p.settled < p.confirmed ? 'warn' : 'neutral' },
    { label: '已开票', val: p.invoiced, cls: p.invoiced < p.settled ? 'warn' : 'accent' },
    { label: '已到账', val: p.receipt, cls: 'good' },
    { label: '已付成本', val: p.payment, cls: p.payment > p.receipt ? 'bad' : 'warn' },
  ];
  const maxV = Math.max(...vals.map(v => Number(v.val) || 0), 1);
  const W = 380, H = 162, padL = 18, padR = 18, padT = 26, padB = 30;
  const cw = W - padL - padR, ch = H - padT - padB, colW = cw / vals.length;

  return `<div class="svg-chart-wrap">
    <svg viewBox="0 0 ${W} ${H}" class="svg-chart" role="img" aria-label="项目收入开票回款与已付成本对比图">
      <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" class="v-line-grid"></line>
      ${vals.map((v, i) => {
        const cx = padL + i * colW + colW / 2;
        const bh = Math.max(3, ((Number(v.val) || 0) / maxV) * ch);
        const by = padT + ch - bh;
        return `<g>
          <rect x="${(cx - 20).toFixed(1)}" y="${by.toFixed(1)}" width="40" height="${bh.toFixed(1)}" rx="4" class="v-bar ${v.cls}"></rect>
          <text x="${cx.toFixed(1)}" y="${Math.max(14, by - 5).toFixed(1)}" text-anchor="middle" class="v-val-label ${v.cls}">${fmtMoney(v.val)}</text>
          <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" class="v-axis-text">${esc(v.label)}</text>
        </g>`;
      }).join('')}
    </svg>
  </div>`;
}

/** 10. 客户集中度 × 预计收款日账期堆叠帕累托图（合并客户表与账期表，点击联动筛选右侧项目表） */
export function htmlCustomerAgingPareto(records, totalFen, activeCustomer, activeAge, scopeHint = '') {
  const byCust = new Map();
  for (const r of records) {
    if (!byCust.has(r.customer)) {
      byCust.set(r.customer, { customer: r.customer, total: 0, b61: 0, b31: 0, b1: 0, projects: new Set() });
    }
    const item = byCust.get(r.customer);
    const amt = Number(r.outstandingAmountFen) || 0;
    item.total += amt;
    item.projects.add(String(r.project || '').replace(/-flt$/, '').replace(/\s+/g, ''));
    if (r.expectedReceiptAgeBand === '61天及以上') item.b61 += amt;
    else if (r.expectedReceiptAgeBand === '31–60天') item.b31 += amt;
    else item.b1 += amt;
  }
  const sorted = [...byCust.values()].sort((a, b) => b.total - a.total);
  const denom = Math.max(1, totalFen || 1);
  const topMax = Math.max(1, sorted[0]?.total || 1);
  const top3Pct = (sorted.slice(0, 3).reduce((s, x) => s + x.total, 0) / denom) * 100;
  const total61 = sorted.reduce((s, x) => s + x.b61, 0);
  const total31 = sorted.reduce((s, x) => s + x.b31, 0);
  const total1 = sorted.reduce((s, x) => s + x.b1, 0);

  let cum = 0;
  return `<div class="cust-pareto-card">
    <div class="svg-card-head">
      <div>
        <h3>客户未收集中度 × 账期堆叠帕累托</h3>
        <p>${sorted.length} 家客户 · Top 3 占 <b>${top3Pct.toFixed(1)}%</b> · 点击客户或账期筛选右侧项目</p>
      </div>
    </div>
    ${scopeHint ? `<div class="scope-hint-banner">${esc(scopeHint)}</div>` : ''}
    <div class="age-filter-pills" role="group" aria-label="按预计收款日分层筛选">
      <button type="button" class="age-pill ${!activeAge ? 'active' : ''}" data-action="financeage" data-value="${esc(JSON.stringify(''))}">全部账期 <b>${fmtMoney(denom)}万</b></button>
      <button type="button" class="age-pill bad ${activeAge === '61天及以上' ? 'active' : ''}" data-action="financeage" data-value="${esc(JSON.stringify('61天及以上'))}"><i class="swatch bad"></i>61天+ <b>${fmtMoney(total61)}万</b></button>
      <button type="button" class="age-pill warn ${activeAge === '31–60天' ? 'active' : ''}" data-action="financeage" data-value="${esc(JSON.stringify('31–60天'))}"><i class="swatch warn"></i>31–60天 <b>${fmtMoney(total31)}万</b></button>
      <button type="button" class="age-pill accent ${activeAge === '1–30天' ? 'active' : ''}" data-action="financeage" data-value="${esc(JSON.stringify('1–30天'))}"><i class="swatch accent"></i>1–30天 <b>${fmtMoney(total1)}万</b></button>
    </div>
    <div class="cust-pareto-list">
      ${sorted.map((c, idx) => {
        cum += c.total;
        const cumPct = (cum / denom) * 100;
        const shortName = c.customer.replace(/（上海）有限公司|股份有限公司|有限公司/g, '');
        const w61 = (c.b61 / topMax) * 100;
        const w31 = (c.b31 / topMax) * 100;
        const w1 = (c.b1 / topMax) * 100;
        const isSelected = activeCustomer === c.customer;
        return `<div class="cust-pareto-row ${isSelected ? 'selected' : ''}">
          <div class="cust-row-top">
            <button type="button" class="cust-filter-btn" data-action="financecust" data-value="${esc(JSON.stringify(c.customer))}" title="${esc(c.customer)}（点击筛选右侧项目表）">
              <span class="cust-rank num">${idx + 1}</span>
              <span class="cust-name">${esc(shortName)}</span>
              <small class="muted">${c.projects.size}项</small>
            </button>
            <div class="cust-row-nums num">
              <b>${fmtMoney(c.total)}万</b>
              <span class="cum-tag ${idx < 3 ? 'top' : ''}">累 ${cumPct.toFixed(0)}%</span>
              <button type="button" class="tiny-inspect-btn" data-action="customer" data-value="${esc(JSON.stringify(c.customer))}" title="在右侧检视器打开该客户明细">明细</button>
            </div>
          </div>
          <div class="cust-age-bar">
            ${w61 > 0 ? `<i class="seg-bad" style="width:${w61.toFixed(2)}%" title="61天及以上 ${fmtMoney(c.b61)}万"></i>` : ''}
            ${w31 > 0 ? `<i class="seg-warn" style="width:${w31.toFixed(2)}%" title="31–60天 ${fmtMoney(c.b31)}万"></i>` : ''}
            ${w1 > 0 ? `<i class="seg-accent" style="width:${w1.toFixed(2)}%" title="1–30天 ${fmtMoney(c.b1)}万"></i>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}
