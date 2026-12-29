import { AlertTriangle, CheckCircle2, OctagonAlert, WifiOff } from 'lucide-react';
import type { SystemStatus } from '../types';

interface StatusBadgeProps {
  status: SystemStatus;
  size?: 'sm' | 'md';
  pulse?: boolean;
}

export function StatusBadge({ status, size = 'md', pulse = true }: StatusBadgeProps) {
  const padding = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  const iconSize = size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5';

  if (status === 'CRITICAL') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-red-500/50 bg-red-500/15 font-semibold tracking-wider text-red-300 uppercase ${padding} ${pulse ? 'animate-alarm-pulse' : ''}`}
      >
        <OctagonAlert className={iconSize} />
        Critical
      </span>
    );
  }

  if (status === 'WARNING') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500/15 font-semibold tracking-wider text-amber-300 uppercase ${padding} ${pulse ? 'animate-warning-pulse' : ''}`}
      >
        <AlertTriangle className={iconSize} />
        Warning
      </span>
    );
  }

  if (status === 'NORMAL') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/12 font-semibold tracking-wider text-emerald-300 uppercase ${padding}`}
      >
        <CheckCircle2 className={iconSize} />
        Normal
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-slate-600/70 bg-slate-800/80 font-semibold tracking-wider text-slate-300 uppercase ${padding}`}
    >
      <WifiOff className={iconSize} />
      ESP32 Offline
    </span>
  );
}
