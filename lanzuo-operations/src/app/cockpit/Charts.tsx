import type { DeptChartSpec, KpiItem, NativeStage, PairedColItem, ProjectRecord, RevCategory, SparkMode } from './types.js';

const SPARK_PATHS: Record<SparkMode, { line: string; area: string }> = {
  up: { line: 'M2 22 L14 18 L26 19 L38 12 L50 10 L58 5', area: 'M2 22 L14 18 L26 19 L38 12 L50 10 L58 5 L58 27 L2 27 Z' },
  down: { line: 'M2 8 L14 10 L26 13 L38 16 L50 15 L58 19', area: 'M2 8 L14 10 L26 13 L38 16 L50 15 L58 19 L58 27 L2 27 Z' },
  wave: { line: 'M2 18 L14 13 L26 19 L38 12 L50 16 L58 11', area: 'M2 18 L14 13 L26 19 L38 12 L50 16 L58 11 L58 27 L2 27 Z' },
};

export function SparkSvg({ mode, color }: { mode: SparkMode; color: string }) {
  const p = SPARK_PATHS[mode] || SPARK_PATHS.up;
  return (
    <svg width="58" height="28" viewBox="0 0 60 28" style={{ flexShrink: 0 }}>
      <path d={p.area} fill={color} opacity="0.14" />
      <path d={p.line} fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function KpiCardView({ item }: { item: KpiItem }) {
  const toneCls = item.tone === 'good' ? 'lz-tone-good' : item.tone === 'accent' ? 'lz-tone-accent' : item.tone === 'bad' ? 'lz-tone-bad' : 'lz-tone-muted';
  return (
    <div className="lz-kpi-card">
      <div>
        <div className="lz-kpi-label">{item.label}</div>
        <div className="lz-kpi-val lz-num">
          {item.main}
          {item.unit ? <small className="lz-kpi-unit">{item.unit}</small> : null}
        </div>
        <div className={`lz-kpi-sub lz-num ${toneCls}`}>{item.sub}</div>
      </div>
      <SparkSvg mode={item.spark} color={item.sparkColor} />
    </div>
  );
}

export function CashflowAreaSvg() {
  return (
    <svg viewBox="0 0 580 212" style={{ width: '100%', height: 'auto', display: 'block' }}>
      <line x1="42" y1="28" x2="556" y2="28" stroke="#f1f5f9" />
      <text x="6" y="32" fontSize="10.5" fill="#94a3b8">3,000</text>
      <line x1="42" y1="104" x2="556" y2="104" stroke="#f1f5f9" />
      <text x="6" y="108" fontSize="10.5" fill="#94a3b8">1,500</text>
      <line x1="42" y1="180" x2="556" y2="180" stroke="#e6ebf2" />
      <text x="24" y="184" fontSize="10.5" fill="#94a3b8">0</text>

      <path d="M 60 132 C 105 126, 120 116, 156 114 C 192 112, 215 98, 252 96 C 289 94, 312 86, 348 82 C 384 78, 410 70, 444 66 C 478 62, 505 44, 540 36 L 540 180 L 60 180 Z" fill="#6366f1" opacity="0.11" />
      <path d="M 60 138 C 105 132, 120 124, 156 122 C 192 120, 215 108, 252 104 C 289 100, 312 92, 348 90 C 384 88, 410 78, 444 74 C 478 70, 505 56, 540 48" fill="none" stroke="#14b8a6" strokeWidth="2" strokeDasharray="5 4" />
      <path d="M 60 132 C 105 126, 120 116, 156 114 C 192 112, 215 98, 252 96 C 289 94, 312 86, 348 82 C 384 78, 410 70, 444 66" fill="none" stroke="#4f46e5" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M 444 66 C 478 62, 505 44, 540 36" fill="none" stroke="#8b5cf6" strokeWidth="2.3" strokeDasharray="4 3" />

      <circle cx="60" cy="132" r="4" fill="#ffffff" stroke="#4f46e5" strokeWidth="2.2" />
      <circle cx="156" cy="114" r="4" fill="#ffffff" stroke="#4f46e5" strokeWidth="2.2" />
      <circle cx="252" cy="96" r="4" fill="#ffffff" stroke="#4f46e5" strokeWidth="2.2" />
      <circle cx="348" cy="82" r="4" fill="#ffffff" stroke="#4f46e5" strokeWidth="2.2" />
      <circle cx="444" cy="66" r="4" fill="#ffffff" stroke="#4f46e5" strokeWidth="2.2" />
      <circle cx="540" cy="36" r="4.5" fill="#ffffff" stroke="#8b5cf6" strokeWidth="2.4" />
      <text x="486" y="23" fontSize="10.5" fill="#6d28d9" style={{ fontWeight: 600 }}>+2,150万待释放</text>

      <text x="50" y="201" fontSize="11" fill="#64748b">7月</text>
      <text x="146" y="201" fontSize="11" fill="#64748b">8月</text>
      <text x="242" y="201" fontSize="11" fill="#64748b">9月</text>
      <text x="336" y="201" fontSize="11" fill="#64748b">10月</text>
      <text x="432" y="201" fontSize="11" fill="#0f172a" style={{ fontWeight: 600 }}>11月</text>
      <text x="524" y="201" fontSize="11" fill="#6366f1" style={{ fontWeight: 600 }}>12月E</text>
    </svg>
  );
}

export function RevCategoriesBarSvg({ items, activeKey, onSelect }: { items: RevCategory[]; activeKey: string; onSelect: (k: string) => void }) {
  const maxVal = 10000;
  return (
    <div>
      <div className="lz-legend-row" style={{ justifyContent: 'flex-end', marginBottom: 4 }}>
        <span><i className="lz-dot" style={{ background: '#94a3b8' }} />年度目标</span>
        <span><i className="lz-dot" style={{ background: '#7c5cfc' }} />实绩确认</span>
      </div>
      <svg viewBox="0 0 500 194" style={{ width: '100%', height: 'auto', display: 'block' }}>
        <line x1="36" y1="30" x2="480" y2="30" stroke="#f1f5f9" />
        <text x="4" y="34" fontSize="10" fill="#94a3b8">10,000</text>
        <line x1="36" y1="92" x2="480" y2="92" stroke="#f1f5f9" />
        <text x="8" y="96" fontSize="10" fill="#94a3b8">5,000</text>
        <line x1="36" y1="154" x2="480" y2="154" stroke="#e6ebf2" />
        <text x="20" y="158" fontSize="10" fill="#94a3b8">0</text>
        {items.map((c, idx) => {
          const xBase = 68 + idx * 108;
          const hTarget = Math.max(16, Math.round((c.target / maxVal) * 122));
          const hActual = Math.max(14, Math.round((c.actual / maxVal) * 122));
          const yTarget = 154 - hTarget;
          const yActual = 154 - hActual;
          const active = activeKey === c.key;
          const rate = Math.round((c.actual / c.target) * 100);
          return (
            <g key={c.key} style={{ cursor: 'pointer' }} onClick={() => onSelect(c.key)}>
              {active ? <rect x={xBase - 14} y={14} width={74} height={172} rx={8} fill="#eef2ff" /> : null}
              <rect x={xBase} y={yTarget} width={20} height={hTarget} rx={5} fill="#94a3b8" opacity="0.85" />
              <rect x={xBase + 26} y={yActual} width={20} height={hActual} rx={5} fill={active ? '#4f46e5' : '#7c5cfc'} />
              <text x={xBase + 23} y={Math.min(yTarget, yActual) - 7} textAnchor="middle" fontSize="10" fill="#4f46e5" style={{ fontWeight: 600 }}>{rate}%</text>
              <text x={xBase + 23} y={173} textAnchor="middle" fontSize="11" fill={active ? '#4f46e5' : '#475569'} style={{ fontWeight: active ? 600 : 500 }}>{c.key.replace('收入', '')}</text>
              <text x={xBase + 23} y={187} textAnchor="middle" fontSize="9.5" fill="#94a3b8">¥{c.actual}万</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function StageFunnelSvg({ stages, activeId, onSelect }: { stages: NativeStage[]; activeId: string; onSelect: (id: string) => void }) {
  const palette = ['#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#5b21b6'];
  const widths: [number, number, number, number][] = [
    [24, 436, 52, 408],
    [56, 404, 82, 378],
    [86, 374, 110, 350],
    [114, 346, 136, 324],
    [140, 320, 156, 304],
    [158, 302, 158, 302],
  ];
  return (
    <svg viewBox="0 0 460 194" style={{ width: '100%', height: 'auto', display: 'block' }}>
      {stages.map((s, i) => {
        const yTop = 5 + i * 31;
        const yBot = yTop + 27;
        const [x1, x2, x3, x4] = widths[i] ?? [158, 302, 158, 302];
        const active = activeId === s.id;
        return (
          <g key={s.id} style={{ cursor: 'pointer' }} onClick={() => onSelect(s.id)}>
            <polygon
              points={`${x1},${yTop} ${x2},${yTop} ${x4},${yBot} ${x3},${yBot}`}
              fill={palette[i] || '#6d28d9'}
              opacity={active ? '1' : '0.88'}
              stroke={active ? '#312e81' : 'none'}
              strokeWidth="1.5"
            />
            <text x="230" y={yTop + 17.5} textAnchor="middle" fontSize="11" fill="#ffffff" style={{ fontWeight: 600 }}>
              {s.name} · {s.count}项{s.tag ? ` (${s.tag})` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function MarginBridgeSvg() {
  return (
    <svg viewBox="0 0 460 192" style={{ width: '100%', height: 'auto', display: 'block' }}>
      <line x1="28" y1="152" x2="440" y2="152" stroke="#e6ebf2" />
      <line x1="28" y1="42" x2="440" y2="42" stroke="#f1f5f9" strokeDasharray="4 3" />
      <rect x="42" y="42" width="38" height="110" rx="5" fill="#94a3b8" />
      <text x="44" y="34" fontSize="10.5" fill="#475569" style={{ fontWeight: 600 }}>35.4%</text>
      <text x="48" y="171" fontSize="10.5" fill="#64748b">精算</text>

      <rect x="114" y="29" width="38" height="13" rx="4" fill="#10b981" />
      <text x="117" y="22" fontSize="10.5" fill="#059669" style={{ fontWeight: 600 }}>+1.4%</text>
      <text x="112" y="171" fontSize="10.5" fill="#64748b">比价降本</text>

      <rect x="186" y="29" width="38" height="28" rx="4" fill="#fb7185" />
      <text x="188" y="70" fontSize="10.5" fill="#e11d48" style={{ fontWeight: 600 }}>-2.6%</text>
      <text x="180" y="171" fontSize="10.5" fill="#64748b">七合一增配</text>

      <rect x="258" y="57" width="38" height="20" rx="4" fill="#fb7185" />
      <text x="260" y="90" fontSize="10.5" fill="#e11d48" style={{ fontWeight: 600 }}>-1.9%</text>
      <text x="256" y="171" fontSize="10.5" fill="#64748b">返工差旅</text>

      <rect x="326" y="77" width="38" height="12" rx="4" fill="#fbbf24" />
      <text x="329" y="102" fontSize="10.5" fill="#d97706" style={{ fontWeight: 600 }}>-1.1%</text>
      <text x="324" y="171" fontSize="10.5" fill="#64748b">指定采购</text>

      <rect x="392" y="89" width="38" height="63" rx="5" fill="#7c3aed" />
      <text x="394" y="81" fontSize="11" fill="#6d28d9" style={{ fontWeight: 700 }}>31.2%</text>
      <text x="400" y="171" fontSize="10.5" fill="#0f172a" style={{ fontWeight: 600 }}>实绩</text>
    </svg>
  );
}

export function MiniGanttCell({ p }: { p: ProjectRecord }) {
  const planW = Math.max(4, p.planEnd - p.planStart);
  const actW = Math.max(3, p.actPos - p.actStart);
  const slipW = p.slipEnd > p.actPos ? p.slipEnd - p.actPos : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div className="lz-gantt-track">
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: '91%', borderRight: '1px dashed #cbd5e1' }} />
        <div style={{ position: 'relative', height: 8, width: '100%' }}>
          <div style={{ position: 'absolute', height: 8, borderRadius: 999, background: '#e6ebf2', left: `${p.planStart}%`, width: `${planW}%` }} />
          <div style={{ position: 'absolute', height: 8, borderRadius: 999, background: '#6366f1', left: `${p.actStart}%`, width: `${actW}%` }} />
          {slipW > 0 ? <div style={{ position: 'absolute', height: 8, borderRadius: 999, background: '#fb7185', left: `${p.actPos}%`, width: `${slipW}%` }} /> : null}
          {p.diamonds.map((d, idx) => {
            const bg = d.st === 'paid' ? '#10b981' : d.st === 'blocked' ? '#f59e0b' : '#cbd5e1';
            return <span key={idx} className="lz-diamond" title={d.tip} style={{ position: 'absolute', top: -1, left: `${d.pos}%`, background: bg }} />;
          })}
        </div>
      </div>
      <span className={p.slipDays > 0 ? 'lz-tone-bad' : 'lz-tone-muted'} style={{ width: 38, textAlign: 'right', fontSize: 11, flexShrink: 0 }}>
        {p.slipDays > 0 ? `+${p.slipDays}d` : '准点'}
      </span>
    </div>
  );
}

export function CostBulletCell({ p }: { p: ProjectRecord }) {
  const maxRef = Math.max(p.estCost, p.actCost, 50) * 1.18;
  const actPct = Math.min(100, Math.round((p.actCost / maxRef) * 100));
  const targetPct = Math.min(96, Math.round((p.estCost / maxRef) * 100));
  const over = p.actCost > p.estCost * 1.03;
  return (
    <div style={{ minWidth: 110 }}>
      <div className="lz-bullet-track">
        <div style={{ height: '100%', borderRadius: 999, background: over ? '#fb7185' : '#7c5cfc', width: `${actPct}%` }} />
        <div style={{ position: 'absolute', top: -2, bottom: -2, width: 2, background: '#475569', left: `${targetPct}%` }} />
      </div>
      <div style={{ fontSize: 11, color: 'var(--lz-muted)', marginTop: 4 }}>{p.actCost.toFixed(0)} / {p.estCost.toFixed(0)}万</div>
    </div>
  );
}

export function DeptChartCard({ spec }: { spec: DeptChartSpec }) {
  return (
    <div className="lz-card lz-card-pad" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <div style={{ marginBottom: 8 }}>
        <h2 className="lz-h2">{spec.title}</h2>
        <p className="lz-card-sub">{spec.sub}</p>
      </div>
      {spec.kind === 'funnel' && spec.funnelSteps ? <DeptFunnelSvg steps={spec.funnelSteps} /> : null}
      {spec.kind === 'paired' && spec.paired ? (
        <PairedColsSvg items={spec.paired.items} maxVal={spec.paired.maxVal} legendA={spec.paired.legendA} legendB={spec.paired.legendB} />
      ) : null}
      {spec.kind === 'radar' && spec.radar ? (
        <Radar5Svg axes={spec.radar.axes} curVals={spec.radar.curVals} planVals={spec.radar.planVals} curLabel={spec.radar.curLabel} planLabel={spec.radar.planLabel} />
      ) : null}
    </div>
  );
}

function PairedColsSvg({ items, maxVal, legendA, legendB }: { items: PairedColItem[]; maxVal: number; legendA: string; legendB: string }) {
  const step = Math.floor(420 / items.length);
  return (
    <div>
      <div className="lz-legend-row" style={{ justifyContent: 'flex-end', marginBottom: 2 }}>
        <span><i className="lz-dot" style={{ background: '#94a3b8' }} />{legendA}</span>
        <span><i className="lz-dot" style={{ background: '#7c5cfc' }} />{legendB}</span>
      </div>
      <svg viewBox="0 0 470 182" style={{ width: '100%', height: 'auto', display: 'block' }}>
        <line x1="34" y1="32" x2="458" y2="32" stroke="#f1f5f9" />
        <text x="4" y="36" fontSize="9.5" fill="#94a3b8">{maxVal}</text>
        <line x1="34" y1="91" x2="458" y2="91" stroke="#f1f5f9" />
        <text x="8" y="95" fontSize="9.5" fill="#94a3b8">{Math.round(maxVal / 2)}</text>
        <line x1="34" y1="150" x2="458" y2="150" stroke="#e6ebf2" />
        <text x="18" y="154" fontSize="9.5" fill="#94a3b8">0</text>
        {items.map((it, i) => {
          const x = 48 + i * step;
          const hA = Math.max(12, Math.round((it.a / maxVal) * 118));
          const hB = Math.max(12, Math.round((it.b / maxVal) * 118));
          return (
            <g key={it.label}>
              <rect x={x} y={150 - hA} width={16} height={hA} rx={4} fill="#94a3b8" opacity="0.8" />
              <rect x={x + 21} y={150 - hB} width={16} height={hB} rx={4} fill={it.warn ? '#fb7185' : '#7c5cfc'} />
              <text x={x + 18.5} y={Math.min(150 - hA, 150 - hB) - 6} textAnchor="middle" fontSize="9.5" fill={it.warn ? '#e11d48' : '#4f46e5'} style={{ fontWeight: 600 }}>{it.top}</text>
              <text x={x + 18.5} y={170} textAnchor="middle" fontSize="10.5" fill="#475569">{it.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DeptFunnelSvg({ steps }: { steps: { val: string; label: string }[] }) {
  const cols = ['#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed'];
  const boxes: [number, number, number, number][] = [
    [26, 414, 58, 382],
    [62, 378, 92, 348],
    [96, 344, 122, 318],
    [126, 314, 126, 314],
  ];
  return (
    <svg viewBox="0 0 440 182" style={{ width: '100%', height: 'auto', display: 'block' }}>
      {steps.map((s, i) => {
        const y1 = 8 + i * 42;
        const y2 = y1 + 36;
        const [x1, x2, x3, x4] = boxes[i] ?? [126, 314, 126, 314];
        return (
          <g key={s.label}>
            <polygon points={`${x1},${y1} ${x2},${y1} ${x4},${y2} ${x3},${y2}`} fill={cols[i] ?? '#6d28d9'} />
            <text x="220" y={y1 + 16} textAnchor="middle" fontSize="11.5" fill="#ffffff" style={{ fontWeight: 700 }}>{s.val}</text>
            <text x="220" y={y1 + 29} textAnchor="middle" fontSize="9.5" fill="#f5f3ff">{s.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Radar5Svg({ axes, curVals, planVals, curLabel, planLabel }: { axes: string[]; curVals: number[]; planVals: number[]; curLabel: string; planLabel: string }) {
  const cx = 220;
  const cy = 92;
  const rMax = 62;
  const pt = (i: number, ratio: number): [string, string] => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [(cx + rMax * ratio * Math.cos(ang)).toFixed(1), (cy + rMax * ratio * Math.sin(ang)).toFixed(1)];
  };
  return (
    <div>
      <svg viewBox="0 0 440 182" style={{ width: '100%', height: 'auto', display: 'block' }}>
        {[0.35, 0.68, 1].map((lv) => (
          <polygon key={lv} points={[0, 1, 2, 3, 4].map((i) => pt(i, lv).join(',')).join(' ')} fill="none" stroke="#ebeff5" strokeWidth="1" />
        ))}
        {[0, 1, 2, 3, 4].map((i) => {
          const [ex, ey] = pt(i, 1);
          const [lx, ly] = pt(i, 1.25);
          return (
            <g key={i}>
              <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="#f1f5f9" />
              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize="10" fill="#64748b">{axes[i] ?? ''}</text>
            </g>
          );
        })}
        <polygon points={planVals.map((v, i) => pt(i, v).join(',')).join(' ')} fill="#94a3b8" opacity="0.16" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 2" />
        <polygon points={curVals.map((v, i) => pt(i, v).join(',')).join(' ')} fill="#7c5cfc" opacity="0.22" stroke="#7c5cfc" strokeWidth="2" />
      </svg>
      <div className="lz-legend-row" style={{ justifyContent: 'center' }}>
        <span><i className="lz-dot" style={{ background: '#94a3b8' }} />{planLabel}</span>
        <span><i className="lz-dot" style={{ background: '#7c5cfc' }} />{curLabel}</span>
      </div>
    </div>
  );
}
