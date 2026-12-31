import { memo } from 'react';

interface LevelIndicatorProps {
  level: number | null;
  totalLevels: number;
  label: string;
  accent: 'cyan' | 'teal';
  status?: 'NORMAL' | 'WARNING' | 'CRITICAL' | 'OFFLINE';
  offsetNote?: string;
}

/**
 * Discrete 30-segment vertical LED-style flow level bar.
 * For Motor 2, backend strictly guarantees: m2Level = Math.max(0, m1Level - 5).
 */
export const LevelIndicator = memo(function LevelIndicator({
  level,
  totalLevels,
  label,
  accent,
  status = 'OFFLINE',
  offsetNote,
}: LevelIndicatorProps) {
  const safeTotal = Math.max(10, totalLevels);
  const activeCount = level === null ? 0 : Math.max(0, Math.min(safeTotal, level));
  // Render top-down so index 0 is the highest segment
  const segments = Array.from({ length: safeTotal }, (_, i) => safeTotal - i);

  const getSegmentColor = (segNum: number, isLit: boolean) => {
    if (!isLit) return 'bg-slate-800/75 border-slate-700/40';
    if (status === 'CRITICAL') return 'bg-red-500 border-red-400/70';
    if (status === 'WARNING') return 'bg-amber-400 border-amber-300/70';
    if (segNum >= safeTotal * 0.85) {
      return accent === 'cyan' ? 'bg-sky-400 border-sky-300/70' : 'bg-teal-300 border-teal-200/70';
    }
    return accent === 'cyan' ? 'bg-cyan-500 border-cyan-400/60' : 'bg-teal-500 border-teal-400/60';
  };

  return (
    <div className="flex flex-col items-center">
      <span className="mb-1.5 text-[10px] font-semibold tracking-widest text-slate-400 uppercase">
        {label}
      </span>

      <div className="flex w-14 flex-col gap-[3px] rounded-xl border border-slate-800/90 bg-[#080f1a] p-2 shadow-inner">
        {segments.map((segNum) => {
          const isLit = level !== null && segNum <= activeCount;
          return (
            <div
              key={segNum}
              title={`Level ${segNum} / ${safeTotal}`}
              className={`h-[4px] w-full rounded-[2px] border transition-colors duration-150 ${getSegmentColor(segNum, isLit)}`}
            />
          );
        })}
      </div>

      <div className="mt-2 text-center">
        <div className="font-mono text-sm font-bold text-slate-100 tabular-nums">
          {level === null ? '--' : level}
          <span className="text-xs font-normal text-slate-500"> / {safeTotal}</span>
        </div>
        <div className="text-[10px] text-slate-500">LEVELS</div>
        {offsetNote && (
          <div className="mt-1 rounded border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 text-[9px] font-medium text-cyan-300">
            {offsetNote}
          </div>
        )}
      </div>
    </div>
  );
});
