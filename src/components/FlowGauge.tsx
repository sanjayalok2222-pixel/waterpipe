interface FlowGaugeProps {
  value: number | null;
  max: number;
  label: string;
  accentColor: string;
  warningThreshold?: number;
  criticalThreshold?: number;
  status?: 'NORMAL' | 'WARNING' | 'CRITICAL' | 'OFFLINE';
}

/**
 * Precision 240-degree industrial SVG radial flow gauge with optional warning threshold tick.
 */
export function FlowGauge({
  value,
  max,
  label,
  accentColor,
  warningThreshold,
  criticalThreshold,
  status = 'OFFLINE',
}: FlowGaugeProps) {
  const size = 212;
  const cx = size / 2;
  const cy = size / 2 + 8;
  const r = 78;
  const startAngle = 150;
  const sweepAngle = 240;

  const safeMax = max > 0 ? max : 150;
  const clamped = value === null ? 0 : Math.max(0, Math.min(safeMax, value));
  const ratio = clamped / safeMax;

  const polar = (angleDeg: number, radius = r) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  };

  const describeArc = (fromDeg: number, toDeg: number, radius = r) => {
    const start = polar(fromDeg, radius);
    const end = polar(toDeg, radius);
    const largeArc = toDeg - fromDeg > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const activeColor =
    status === 'CRITICAL'
      ? '#ef4444'
      : status === 'WARNING'
        ? '#f59e0b'
        : value === null
          ? '#334155'
          : accentColor;

  const valueAngle = startAngle + sweepAngle * ratio;

  // Minor scale ticks (11 major ticks)
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const t = i / 10;
    const deg = startAngle + sweepAngle * t;
    const inner = polar(deg, r - 11);
    const outer = polar(deg, r - 4);
    return { x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y, major: i % 5 === 0 };
  });

  const warnMarker =
    typeof warningThreshold === 'number' && warningThreshold > 0 && warningThreshold <= safeMax
      ? {
          inner: polar(startAngle + sweepAngle * (warningThreshold / safeMax), r - 14),
          outer: polar(startAngle + sweepAngle * (warningThreshold / safeMax), r + 8),
        }
      : null;

  const critMarker =
    typeof criticalThreshold === 'number' && criticalThreshold > 0 && criticalThreshold <= safeMax
      ? {
          inner: polar(startAngle + sweepAngle * (criticalThreshold / safeMax), r - 14),
          outer: polar(startAngle + sweepAngle * (criticalThreshold / safeMax), r + 8),
        }
      : null;

  const gradId = `gauge-grad-${label.replace(/\s+/g, '-').toLowerCase()}`;

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg width={size} height={size - 16} viewBox={`0 0 ${size} ${size - 16}`} className="overflow-visible">
        <defs>
          <filter id={`${gradId}-glow`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Background track */}
        <path
          d={describeArc(startAngle, startAngle + sweepAngle)}
          fill="none"
          stroke="#19273b"
          strokeWidth={14}
          strokeLinecap="round"
        />

        {/* Warning zone arc for Motor 2 */}
        {typeof warningThreshold === 'number' && warningThreshold > 0 && (
          <path
            d={describeArc(startAngle, startAngle + sweepAngle * Math.min(1, warningThreshold / safeMax), r + 11)}
            fill="none"
            stroke="rgba(245, 158, 11, 0.45)"
            strokeWidth={3}
            strokeLinecap="round"
          />
        )}

        {/* Critical zone arc */}
        {typeof criticalThreshold === 'number' && criticalThreshold > 0 && (
          <path
            d={describeArc(startAngle, startAngle + sweepAngle * Math.min(1, criticalThreshold / safeMax), r + 11)}
            fill="none"
            stroke="rgba(239, 68, 68, 0.65)"
            strokeWidth={3}
            strokeLinecap="round"
          />
        )}

        {/* Active flow arc */}
        {value !== null && clamped > 0 && (
          <path
            d={describeArc(startAngle, Math.max(startAngle + 1.5, valueAngle))}
            fill="none"
            stroke={activeColor}
            strokeWidth={14}
            strokeLinecap="round"
            filter={`url(#${gradId}-glow)`}
            className="transition-all duration-500 ease-out"
          />
        )}

        {/* Ticks */}
        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.major ? '#64748b' : '#334155'}
            strokeWidth={t.major ? 2 : 1.2}
          />
        ))}

        {/* Threshold marker lines */}
        {warnMarker && (
          <line
            x1={warnMarker.inner.x}
            y1={warnMarker.inner.y}
            x2={warnMarker.outer.x}
            y2={warnMarker.outer.y}
            stroke="#f59e0b"
            strokeWidth={2.5}
          />
        )}
        {critMarker && (
          <line
            x1={critMarker.inner.x}
            y1={critMarker.inner.y}
            x2={critMarker.outer.x}
            y2={critMarker.outer.y}
            stroke="#ef4444"
            strokeWidth={2.5}
          />
        )}

        {/* Center readout */}
        <text
          x={cx}
          y={cy - 2}
          textAnchor="middle"
          className="fill-slate-100 font-mono text-[38px] font-bold tabular-nums"
          style={{ letterSpacing: '-0.03em' }}
        >
          {value === null ? '--' : value.toFixed(1)}
        </text>
        <text
          x={cx}
          y={cy + 20}
          textAnchor="middle"
          className="fill-slate-400 text-[12px] font-medium tracking-widest uppercase"
        >
          L / MIN
        </text>
        <text
          x={cx}
          y={cy + 44}
          textAnchor="middle"
          className="fill-slate-500 font-mono text-[11px] tabular-nums"
        >
          {value === null ? 'AWAITING SENSOR' : `${Math.round(ratio * 100)}% of ${safeMax} L/min`}
        </text>

        {/* Min / Max labels */}
        <text x={32} y={size - 28} className="fill-slate-500 font-mono text-[10px]">
          0
        </text>
        <text x={size - 48} y={size - 28} className="fill-slate-500 font-mono text-[10px]">
          {safeMax}
        </text>
      </svg>
    </div>
  );
}
